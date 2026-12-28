/* ============================================================
   ЭКЗАМЕН-ТРЕНАЖЁР · js/storage.js  ·  редакция 2 (статистика)
   ------------------------------------------------------------
   Файл 7/30. Подключается после data/bank-*.js:
   config → utils → icons → bank-it → bank-se → bank-pis → storage

   Единственная точка работы с данными:
   · санитизация банка, истории, профиля и статистики;
   · эталонный банк BUILTIN из window.BANKS (заморожен);
   · чтение/запись localStorage с безопасными фолбэками;
   · настройки (предмет, режим, показ ответов, звук);
   · профиль регистрации и проверка PIN;
   · СТАТИСТИКА ПО ВОПРОСАМ: накопление между сессиями.

   ЧТО ДОБАВЛЕНО В РЕДАКЦИИ 2:
   · sanitizeStats / loadStats / saveStats / reloadStats;
   · recordRun(sid, items) — обновление по завершённому билету;
   · statOf, weakQuestions, dueQuestions, masteryOf, statsSummary;
   · clearStats, dropSubjectStats.
   Кэш в памяти: loadStats() не парсит JSON на каждый вызов,
   поэтому выборки можно звать в цикле по всем вопросам.

   Контракт записи — см. шапку config.js:
   ключ "<idПредмета>:<номерВопроса>", значение — семь целых
   {n, ok, skip, first, last, box, streak}. Срок следующего
   показа не хранится, а вычисляется из box и last.

   Ошибки записи не роняют приложение: событие 'store:error'
   слушает ui.js и показывает тост.
   Зависимости: CONFIG, U, BANKS.
   ============================================================ */
(function (global) {
'use strict';

if (global.Store) return;
if (!global.CONFIG || !global.U) {
  throw new Error('storage.js: подключите config.js и utils.js перед storage.js');
}

const C = global.CONFIG;
const U = global.U;
const K = C.STORAGE;
const L = C.LIMITS;

/* Параметры статистики. Фолбэк нужен только на случай, если
   config.js ещё прежней редакции — сайт не должен падать. */
const ST = C.STATS || {
  schema: 1, maxEntries: 4000,
  boxes: 5, boxDays: [1, 2, 4, 8, 21], demoteTo: 1,
  weakAcc: 60, strongAcc: 85, minShows: 2,
  staleDays: 14, weakRunMax: 30, dayMs: 86400000
};
const STATS_KEY = K.stats || 'itq_stats';

/* ---------- Доступность localStorage ----------
   В приватном режиме или при запрете cookie хранилище может
   бросать исключение. Тогда работаем в памяти и предупреждаем. */
const available = (function () {
  try {
    const probe = '__itq_probe__';
    localStorage.setItem(probe, '1');
    localStorage.removeItem(probe);
    return true;
  } catch (e) { return false; }
})();

/* ---------- Низкоуровневый доступ ---------- */
let lastErrAt = 0;
function emit(message, kind) {
  const now = Date.now();
  if (now - lastErrAt < 4000) return; // не спамим одинаковыми тостами
  lastErrAt = now;
  try {
    global.dispatchEvent(new CustomEvent('store:error', {
      detail: { message: message, kind: kind || 'danger' }
    }));
  } catch (e) { /* среда без CustomEvent — молча продолжаем */ }
}

function readRaw(key) {
  if (!available) return null;
  try {
    const raw = localStorage.getItem(key);
    return (typeof raw === 'string' && raw.length < L.file) ? raw : null;
  } catch (e) { return null; }
}

function writeRaw(key, value) {
  if (!available) {
    emit('Хранилище недоступно — изменения не сохранятся после закрытия', 'warn');
    return false;
  }
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (e) {
    emit('Не удалось сохранить — хранилище браузера переполнено', 'danger');
    return false;
  }
}

function removeRaw(key) {
  try { localStorage.removeItem(key); } catch (e) { /* noop */ }
}

/* ============================================================
   САНИТИЗАЦИЯ
   ============================================================ */

/* Вопрос: текст, 2–10 вариантов, минимум один верный индекс.
   Служебные пометки банка (warn/ex/src) сохраняются. */
function sanitizeQuestion(q, id) {
  if (!q || typeof q !== 'object') return null;

  const t = U.cleanText(q.t, L.text).trim();
  if (!t) return null;
  if (!Array.isArray(q.o)) return null;

  const o = q.o.slice(0, L.options).map(x => U.cleanText(x, L.text).trim());
  if (o.length < 2 || o.some(x => !x)) return null;
  if (!Array.isArray(q.c)) return null;

  const c = [...new Set(q.c.filter(i => Number.isInteger(i) && i >= 0 && i < o.length))]
    .sort((a, b) => a - b);
  if (!c.length) return null;

  const nid = Number.isInteger(id) && id > 0
    ? id
    : (Number.isInteger(q.id) && q.id > 0 ? q.id : 0);
  if (!nid) return null;

  const out = {
    id: nid,
    t: t,
    o: o,
    c: c,
    k: C.K_SET.indexOf(q.k) >= 0 ? q.k : C.K_SET[0],
    m: q.m ? 1 : 0
  };

  /* Необязательные пометки сверки ключа */
  if (q.warn) out.warn = 1;
  const ex = U.cleanText(q.ex, L.text).trim();
  if (ex) out.ex = ex;
  const src = U.cleanText(q.src, L.text).trim();
  if (src) out.src = src;

  return out;
}

/* Предмет: имя, код, цвет, темы и вопросы без дублей id */
function sanitizeSubject(s) {
  if (!s || typeof s !== 'object') return null;

  const name = U.cleanText(s.name, L.name).trim();
  if (!name) return null;

  const id = /^[a-zA-Z0-9_-]{1,40}$/.test(String(s.id)) ? String(s.id) : U.newId();
  const code = U.cleanText(s.code, L.code).trim() || 'БАНК';
  const color = U.safeColor(s.color);
  const builtin = s.builtin === true && C.BUILTIN_IDS.indexOf(id) >= 0;

  const topics = (Array.isArray(s.topics) ? s.topics : [])
    .slice(0, L.topics)
    .map(t => ({
      name: U.cleanText(t && t.name, L.topicName).trim() || 'Тема',
      a: Number.isInteger(t && t.a) && t.a > 0 ? t.a : 1,
      b: Number.isInteger(t && t.b) && t.b > 0 ? t.b : 1,
      color: U.safeColor(t && t.color)
    }))
    .filter(t => t.a <= t.b);

  const qs = [];
  const seen = new Set();
  (Array.isArray(s.questions) ? s.questions : [])
    .slice(0, L.questions)
    .forEach((q, i) => {
      const fallback = (q && Number.isInteger(q.id) && q.id > 0) ? q.id : i + 1;
      const sq = sanitizeQuestion(q, fallback);
      if (sq && !seen.has(sq.id)) { seen.add(sq.id); qs.push(sq); }
    });

  return { id, name, code, color, builtin, topics, questions: qs };
}

/* База целиком: до 24 предметов, id уникальны */
function sanitizeDB(d) {
  if (!d || typeof d !== 'object' || !Array.isArray(d.subjects)) return null;
  const out = [];
  const seen = new Set();
  d.subjects.slice(0, L.subjects).forEach(s => {
    const ss = sanitizeSubject(s);
    if (ss && !seen.has(ss.id)) { seen.add(ss.id); out.push(ss); }
  });
  return out.length ? { subjects: out } : null;
}

/* История попыток */
function sanitizeHist(h) {
  if (!Array.isArray(h)) return [];
  return h.slice(0, L.hist).map(x => {
    if (!x || typeof x !== 'object') return null;
    return {
      d: Number.isFinite(x.d) ? x.d : Date.now(),
      p: Number.isInteger(x.p) && x.p >= 0 && x.p <= 100 ? x.p : 0,
      c: Number.isInteger(x.c) && x.c >= 0 ? x.c : 0,
      n: Number.isInteger(x.n) && x.n > 0 ? x.n : C.QUIZ.stdMax,
      s: Number.isInteger(x.s) && x.s >= 0 ? x.s : 0,
      to: x.to ? 1 : 0,
      m: x.m === C.MODES.adv ? C.MODES.adv : C.MODES.std,
      rt: Number.isInteger(x.rt) && x.rt >= 0 ? x.rt : 0,
      rem: Number.isInteger(x.rem) && x.rem >= 0 ? x.rem : 0,
      sid: /^[a-zA-Z0-9_-]{1,40}$/.test(String(x.sid)) ? String(x.sid) : C.DEFAULT_SUBJECT,
      sname: U.cleanText(x.sname, L.name) || 'Предмет',
      scolor: U.safeColor(x.scolor),
      u: U.cleanText(x.u, L.profileName)
    };
  }).filter(Boolean);
}

/* Профиль со страницы регистрации.
   PIN хранится только как SHA-256 от «соль + PIN». */
function sanitizeProfile(p) {
  if (!p || typeof p !== 'object') return null;
  const name = U.cleanText(p.name, L.profileName).trim();
  if (!name) return null;

  const hash = /^[0-9a-f]{64}$/.test(String(p.pinHash)) ? String(p.pinHash) : '';
  const salt = /^[0-9a-f]{16,64}$/.test(String(p.pinSalt)) ? String(p.pinSalt) : '';
  const hasPin = !!(hash && salt);
  const created = Number.isFinite(p.created) ? p.created : Date.now();

  return {
    v: 1,
    name: name,
    group: U.cleanText(p.group, L.profileGroup).trim(),
    color: U.safeColor(p.color),
    pinHash: hasPin ? hash : '',
    pinSalt: hasPin ? salt : '',
    created: created,
    updated: Number.isFinite(p.updated) ? p.updated : created
  };
}

/* ---------- Статистика по вопросам ----------
   Ключ "<sid>:<id>". Разделитель «:» запрещён в id предмета,
   поэтому ключ разбирается однозначно.
   Всё приводится к целым и согласуется между собой:
   ok + skip не может превысить n, first не позже last. */
const STAT_KEY_RE = /^[a-zA-Z0-9_-]{1,40}:[0-9]{1,6}$/;

function sanitizeStats(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};

  const out = {};
  const keys = Object.keys(raw).filter(k => STAT_KEY_RE.test(k));

  keys.forEach(k => {
    const x = raw[k];
    if (!x || typeof x !== 'object') return;

    const n = Number.isInteger(x.n) && x.n > 0 ? x.n : 0;
    if (!n) return;

    let ok = Number.isInteger(x.ok) && x.ok >= 0 ? x.ok : 0;
    if (ok > n) ok = n;
    let skip = Number.isInteger(x.skip) && x.skip >= 0 ? x.skip : 0;
    if (ok + skip > n) skip = n - ok;

    const last = Number.isFinite(x.last) && x.last > 0 ? Math.round(x.last) : Date.now();
    let first = Number.isFinite(x.first) && x.first > 0 ? Math.round(x.first) : last;
    if (first > last) first = last;

    let box = Number.isInteger(x.box) ? x.box : 1;
    box = U.clamp(box, 1, ST.boxes);

    let streak = Number.isInteger(x.streak) && x.streak >= 0 ? x.streak : 0;
    if (streak > ok) streak = ok;

    out[k] = { n, ok, skip, first, last, box, streak };
  });

  /* Переполнение: оставляем самые свежие по last.
     Так старые записи вытесняются, а не режутся случайно. */
  const all = Object.keys(out);
  if (all.length > ST.maxEntries) {
    all.sort((a, b) => out[b].last - out[a].last);
    const kept = {};
    all.slice(0, ST.maxEntries).forEach(k => { kept[k] = out[k]; });
    return kept;
  }
  return out;
}

/* ============================================================
   ЭТАЛОННЫЙ БАНК
   ============================================================ */
const BUILTIN = (function () {
  const src = global.BANKS || {};
  const list = [];
  C.BUILTIN_IDS.forEach(id => {
    const s = sanitizeSubject(src[id]);
    if (s) list.push(s);
  });
  return U.deepFreeze(list);
})();

function cloneBuiltin() { return U.clone(BUILTIN); }

/* Аварийный предмет: если эталон не загрузился и хранилище пусто,
   приложение всё равно откроется и предложит создать банк. */
function fallbackSubject() {
  return {
    id: 'mybank',
    name: 'Мой банк',
    code: 'БАНК',
    color: C.SUBJECT_COLORS[0],
    builtin: false,
    topics: [],
    questions: []
  };
}

/* ============================================================
   БАНК: чтение и запись
   ============================================================ */
let db = { subjects: [] };

function loadDB() {
  const raw = readRaw(K.db);
  if (raw) {
    try {
      const parsed = sanitizeDB(U.safeParse(raw));
      if (parsed) { db = parsed; return db; }
    } catch (e) { /* повреждённое хранилище — уходим на эталон */ }
  }
  const base = cloneBuiltin();
  db = { subjects: base.length ? base : [fallbackSubject()] };
  return db;
}

function saveDB() {
  const clean = sanitizeDB(db);
  if (!clean) {
    emit('Банк пуст или повреждён — сохранение отменено', 'danger');
    return false;
  }
  db = clean;
  return writeRaw(K.db, JSON.stringify(clean));
}

/* Полный сброс к эталону (используется при повреждении данных) */
function resetAll() {
  removeRaw(K.db);
  removeRaw(K.hist);
  return loadDB();
}

/* Восстановление одного встроенного предмета */
function resetSubject(id) {
  const base = BUILTIN.find(b => b.id === id);
  if (!base) return false;
  const i = db.subjects.findIndex(s => s.id === id);
  if (i < 0) return false;
  db.subjects[i] = U.clone(base);
  return saveDB();
}

function subjectById(id) { return db.subjects.find(s => s.id === id) || null; }
function hasSubject(id) { return db.subjects.some(s => s.id === id); }

/* ============================================================
   ИСТОРИЯ ПОПЫТОК
   ============================================================ */
function loadHist() {
  const raw = readRaw(K.hist);
  if (!raw) return [];
  try { return sanitizeHist(U.safeParse(raw)); } catch (e) { return []; }
}

function saveHist(h) {
  if (!Array.isArray(h)) return false;
  return writeRaw(K.hist, JSON.stringify(sanitizeHist(h).slice(0, L.hist)));
}

/* Добавить попытку в начало списка; автор — текущий профиль */
function addHist(entry) {
  const h = loadHist();
  const p = getProfile();
  h.unshift(Object.assign({}, entry, { u: p ? p.name : '' }));
  const trimmed = sanitizeHist(h).slice(0, L.hist);
  saveHist(trimmed);
  return trimmed;
}

function clearHist() { removeRaw(K.hist); }

/* ============================================================
   СТАТИСТИКА ПО ВОПРОСАМ
   Кэш в памяти: выборки зовутся в цикле по всем вопросам,
   парсить JSON каждый раз было бы расточительно.
   Возвращаемый объект считается read-only: менять его можно
   только через recordRun / saveStats.
   ============================================================ */
let statsCache = null;

function loadStats() {
  if (statsCache) return statsCache;
  const raw = readRaw(STATS_KEY);
  if (!raw) { statsCache = {}; return statsCache; }
  try { statsCache = sanitizeStats(U.safeParse(raw)); }
  catch (e) { statsCache = {}; }
  return statsCache;
}

function saveStats(map) {
  const clean = sanitizeStats(map);
  statsCache = clean;
  return writeRaw(STATS_KEY, JSON.stringify(clean));
}

/* Перечитать из хранилища (например, после импорта прогресса) */
function reloadStats() { statsCache = null; return loadStats(); }

function clearStats() {
  statsCache = {};
  removeRaw(STATS_KEY);
}

function statKey(sid, id) { return String(sid) + ':' + String(id); }

function statOf(sid, id) {
  const m = loadStats();
  return m[statKey(sid, id)] || null;
}

/* Убрать статистику предмета (после его удаления).
   Осиротевшие записи безвредны и уйдут по LRU, но так чище. */
function dropSubjectStats(sid) {
  const m = loadStats();
  const prefix = String(sid) + ':';
  const next = {};
  let changed = false;
  Object.keys(m).forEach(k => {
    if (k.indexOf(prefix) === 0) { changed = true; return; }
    next[k] = m[k];
  });
  if (changed) saveStats(next);
  return changed;
}

/* ---------- Запись по итогам завершённого билета ----------
   items — массив {q:{id}, ok, skip} из quiz.finishTest.
   Прерванный тест сюда не попадает: показом считаем только
   вопрос из билета, дошедшего до финиша.
   Верный ответ поднимает коробку, ошибка и пропуск роняют
   в первую и обнуляют серию. */
function recordRun(sid, items, when) {
  if (!Array.isArray(items) || !items.length) return loadStats();
  if (!/^[a-zA-Z0-9_-]{1,40}$/.test(String(sid))) return loadStats();

  const at = Number.isFinite(when) ? Math.round(when) : Date.now();
  const next = Object.assign({}, loadStats());
  const done = new Set();

  items.forEach(it => {
    const id = it && it.q && it.q.id;
    if (!Number.isInteger(id) || id < 1) return;
    if (done.has(id)) return;      // один вопрос — одна запись за прогон
    done.add(id);

    const key = statKey(sid, id);
    const prev = next[key];
    const good = !!it.ok;
    const skipped = !!it.skip;

    const n = (prev ? prev.n : 0) + 1;
    const ok = (prev ? prev.ok : 0) + (good ? 1 : 0);
    const skip = (prev ? prev.skip : 0) + (skipped ? 1 : 0);

    next[key] = {
      n: n,
      ok: ok,
      skip: skip,
      first: prev ? prev.first : at,
      last: at,
      box: good ? Math.min((prev ? prev.box : 1) + 1, ST.boxes) : ST.demoteTo,
      streak: good ? (prev ? prev.streak : 0) + 1 : 0
    };
  });

  saveStats(next);
  return statsCache;
}

/* ---------- Производные показатели ---------- */
function accOf(e) { return e && e.n ? Math.round(e.ok / e.n * 100) : 0; }
function dueAt(e) { return e.last + (ST.boxDays[e.box - 1] || ST.boxDays[0]) * ST.dayMs; }

/* Слабые вопросы: точность ниже порога при достаточном числе
   показов. Порядок — от самых провальных к менее. */
function weakQuestions(sid, limit) {
  const s = subjectById(sid);
  if (!s) return [];
  const m = loadStats();
  const max = Number.isInteger(limit) && limit > 0 ? limit : ST.weakRunMax;

  const rows = [];
  s.questions.forEach(q => {
    const e = m[statKey(sid, q.id)];
    if (!e || e.n < ST.minShows) return;
    const acc = accOf(e);
    if (acc >= ST.weakAcc) return;
    rows.push({ q: q, e: e, acc: acc });
  });

  rows.sort((a, b) =>
    a.acc - b.acc ||                 // хуже точность — раньше
    b.e.n - a.e.n ||                 // больше показов — надёжнее вывод
    a.e.last - b.e.last              // давнее — раньше
  );
  return rows.slice(0, max).map(r => r.q);
}

/* Вопросы к повторению: невиданные плюс те, у кого вышел срок
   коробки. Невиданные считаются «просроченными сильнее всех». */
function dueQuestions(sid, limit, now) {
  const s = subjectById(sid);
  if (!s) return [];
  const m = loadStats();
  const at = Number.isFinite(now) ? now : Date.now();
  const max = Number.isInteger(limit) && limit > 0 ? limit : ST.weakRunMax;

  const rows = [];
  s.questions.forEach(q => {
    const e = m[statKey(sid, q.id)];
    if (!e) { rows.push({ q: q, due: 0 }); return; }
    const d = dueAt(e);
    if (d <= at) rows.push({ q: q, due: d });
  });

  rows.sort((a, b) => a.due - b.due);
  return rows.slice(0, max).map(r => r.q);
}

/* Освоенность предмета — только сырые метрики, без весов:
   составной «прогноз готовности» появится вместе со своим
   экраном, и веса тогда лягут в config. */
function masteryOf(sid) {
  const s = subjectById(sid);
  const total = s ? s.questions.length : 0;
  const m = loadStats();
  const at = Date.now();
  const staleMs = ST.staleDays * ST.dayMs;

  let seen = 0, shows = 0, correct = 0, skipped = 0;
  let mastered = 0, weak = 0, fresh = 0, due = 0;

  if (s) {
    s.questions.forEach(q => {
      const e = m[statKey(sid, q.id)];
      if (!e) { due++; return; }
      seen++;
      shows += e.n;
      correct += e.ok;
      skipped += e.skip;
      const acc = accOf(e);
      if (e.n >= ST.minShows && acc >= ST.strongAcc) mastered++;
      if (e.n >= ST.minShows && acc < ST.weakAcc) weak++;
      if (at - e.last <= staleMs) fresh++;
      if (dueAt(e) <= at) due++;
    });
  }

  return {
    total: total,
    seen: seen,
    coverage: total ? Math.round(seen / total * 100) : 0,
    shows: shows,
    correct: correct,
    skip: skipped,
    acc: shows ? Math.round(correct / shows * 100) : 0,
    mastered: mastered,
    weak: weak,
    fresh: fresh,
    freshness: seen ? Math.round(fresh / seen * 100) : 0,
    due: due
  };
}

/* Диагностика в консоли: Store.statsSummary() */
function statsSummary() {
  const m = loadStats();
  const keys = Object.keys(m);
  const bySubject = {};
  let shows = 0, correct = 0, oldest = 0, newest = 0;

  keys.forEach(k => {
    const e = m[k];
    const sid = k.split(':')[0];
    bySubject[sid] = (bySubject[sid] || 0) + 1;
    shows += e.n;
    correct += e.ok;
    if (!oldest || e.first < oldest) oldest = e.first;
    if (e.last > newest) newest = e.last;
  });

  return {
    entries: keys.length,
    limit: ST.maxEntries,
    subjects: bySubject,
    shows: shows,
    correct: correct,
    acc: shows ? Math.round(correct / shows * 100) : 0,
    first: oldest ? U.dateStr(oldest) : '—',
    last: newest ? U.dateStr(newest) : '—'
  };
}

/* ============================================================
   НАСТРОЙКИ
   ============================================================ */
function getSel() {
  const v = readRaw(K.sel);
  return (typeof v === 'string' && /^[a-zA-Z0-9_-]{1,40}$/.test(v)) ? v : null;
}
function setSel(id) { return writeRaw(K.sel, String(id)); }

function getMode() { return readRaw(K.mode) === C.MODES.adv ? C.MODES.adv : C.MODES.std; }
function setMode(m) { return writeRaw(K.mode, m === C.MODES.adv ? C.MODES.adv : C.MODES.std); }

function getFeedback() { return readRaw(K.fb) === '1'; }
function setFeedback(v) { return writeRaw(K.fb, v ? '1' : '0'); }

function getSound() {
  const v = readRaw(K.sound);
  return v === null ? C.AUDIO.defaultOn : v !== '0';
}
function setSound(v) { return writeRaw(K.sound, v ? '1' : '0'); }

/* ============================================================
   ПРОФИЛЬ И PIN
   ============================================================ */
function getProfile() {
  const raw = readRaw(K.profile);
  if (!raw) return null;
  try { return sanitizeProfile(U.safeParse(raw)); } catch (e) { return null; }
}

function saveProfile(p) {
  const clean = sanitizeProfile(Object.assign({}, p, { updated: Date.now() }));
  if (!clean) return false;
  return writeRaw(K.profile, JSON.stringify(clean));
}

function clearProfile() { removeRaw(K.profile); }
function hasProfile() { return !!getProfile(); }

/* Случайная соль для PIN (16 hex-символов) */
function makeSalt() {
  try {
    const a = new Uint8Array(8);
    crypto.getRandomValues(a);
    return Array.from(a).map(b => b.toString(16).padStart(2, '0')).join('');
  } catch (e) {
    return (Date.now().toString(16) + Math.random().toString(16).slice(2, 10)).slice(0, 16);
  }
}

/* Хэш PIN: SHA-256(соль + PIN) */
function hashPin(pin, salt) { return U.sha256(String(salt) + String(pin)); }

/* Проверка PIN. Без PIN доступ всегда открыт. */
async function verifyPin(pin) {
  const p = getProfile();
  if (!p || !p.pinHash) return true;
  try { return (await hashPin(pin, p.pinSalt)) === p.pinHash; }
  catch (e) { return false; }
}

/* ============================================================
   ИНИЦИАЛИЗАЦИЯ И ЭКСПОРТ
   ============================================================ */
loadDB();

const Store = {
  /* данные */
  BUILTIN: BUILTIN,
  cloneBuiltin: cloneBuiltin,
  loadDB: loadDB,
  saveDB: saveDB,
  resetAll: resetAll,
  resetSubject: resetSubject,
  subjectById: subjectById,
  hasSubject: hasSubject,

  /* санитизация (нужна редактору и импорту) */
  sanitizeQuestion: sanitizeQuestion,
  sanitizeSubject: sanitizeSubject,
  sanitizeDB: sanitizeDB,
  sanitizeHist: sanitizeHist,
  sanitizeProfile: sanitizeProfile,
  sanitizeStats: sanitizeStats,

  /* история */
  loadHist: loadHist,
  saveHist: saveHist,
  addHist: addHist,
  clearHist: clearHist,

  /* статистика по вопросам */
  loadStats: loadStats,
  saveStats: saveStats,
  reloadStats: reloadStats,
  clearStats: clearStats,
  recordRun: recordRun,
  statOf: statOf,
  dropSubjectStats: dropSubjectStats,
  weakQuestions: weakQuestions,
  dueQuestions: dueQuestions,
  masteryOf: masteryOf,
  statsSummary: statsSummary,

  /* настройки */
  getSel: getSel, setSel: setSel,
  getMode: getMode, setMode: setMode,
  getFeedback: getFeedback, setFeedback: setFeedback,
  getSound: getSound, setSound: setSound,

  /* профиль */
  getProfile: getProfile,
  saveProfile: saveProfile,
  clearProfile: clearProfile,
  hasProfile: hasProfile,
  makeSalt: makeSalt,
  hashPin: hashPin,
  verifyPin: verifyPin,

  available: available
};

/* Текущая база — только чтение через геттер, чтобы ссылка
   всегда оставалась актуальной после перезагрузки хранилища. */
Object.defineProperty(Store, 'db', { get: () => db, enumerable: true });
Object.defineProperty(Store, 'subjects', { get: () => db.subjects, enumerable: true });

Object.defineProperty(global, 'Store', {
  value: Object.freeze(Store),
  writable: false,
  configurable: false,
  enumerable: true
});

})(window);
