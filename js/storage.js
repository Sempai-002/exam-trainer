/* ============================================================
   ЭКЗАМЕН-ТРЕНАЖЁР · js/storage.js  ·  редакция 3 (автосинхронизация)
   ------------------------------------------------------------
   Файл 7/30. Подключается после data/bank-*.js:
   config → utils → icons → bank-it → bank-se → bank-pis → storage

   ГЛАВНОЕ ИЗМЕНЕНИЕ РЕДАКЦИИ 3:
   раньше сохранённая в localStorage копия банка полностью
   перекрывала файлы сайта — чтобы увидеть новые вопросы,
   приходилось чистить данные сайта. Теперь при каждой загрузке
   выполняется сверка с эталоном (reconcile):

     · нового встроенного предмета нет локально → добавляется;
     · эталон изменился, пользователь предмет не правил →
       копия молча заменяется свежей;
     · эталон изменился, пользователь правил вопрос → правки
       сохраняются, остальные вопросы обновляются, новые
       добавляются, свои вопросы не теряются;
     · предмет удалён пользователем → не воскресает (tombstone).

   Что именно правил пользователь, storage определяет САМ:
   saveDB() сравнивает содержимое с эталоном и запоминает id
   изменённых вопросов. Поэтому editor.js, subjects.js и app.js
   менять не нужно — они продолжают звать saveDB() как раньше.

   Отпечатки (fingerprint) — FNV-1a по каноническому JSON:
   синхронно, без crypto, работает и по file://.

   Остальное сохранено 1:1: санитизация, история, настройки,
   профиль с PIN, статистика по вопросам и коробки Лейтнера.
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

const ST = C.STATS || {
  schema: 1, maxEntries: 4000,
  boxes: 5, boxDays: [1, 2, 4, 8, 21], demoteTo: 1,
  weakAcc: 60, strongAcc: 85, minShows: 2,
  staleDays: 14, weakRunMax: 30, dayMs: 86400000
};
const STATS_KEY = K.stats || 'itq_stats';

/* ---------- Доступность localStorage ---------- */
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
function emit(message, kind, force) {
  const now = Date.now();
  if (!force && now - lastErrAt < 4000) return;
  lastErrAt = now;
  try {
    global.dispatchEvent(new CustomEvent('store:error', {
      detail: { message: message, kind: kind || 'danger' }
    }));
  } catch (e) { /* среда без CustomEvent */ }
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
   ОТПЕЧАТКИ СОДЕРЖИМОГО
   Канонический JSON (ключи отсортированы) + FNV-1a.
   Служебные поля сверки в отпечаток не попадают.
   ============================================================ */
function stable(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) || 'null';
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  return '{' + Object.keys(v).sort()
    .map(k => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
}

function fp(v) {
  const s = stable(v);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/* Содержимое вопроса без служебных полей */
function qContent(q) {
  return {
    t: q.t, o: q.o, c: q.c, k: q.k, m: q.m || 0,
    warn: q.warn || 0, ex: q.ex || '', src: q.src || ''
  };
}

/* Отпечаток предмета: мета + темы + все вопросы по порядку id */
function subjectContent(s) {
  return {
    name: s.name, code: s.code, color: s.color,
    topics: (s.topics || []).map(t => ({ name: t.name, a: t.a, b: t.b, color: t.color })),
    questions: s.questions.slice().sort((a, b) => a.id - b.id)
      .map(q => Object.assign({ id: q.id }, qContent(q)))
  };
}

function metaContent(s) {
  return {
    name: s.name, code: s.code, color: s.color,
    topics: (s.topics || []).map(t => ({ name: t.name, a: t.a, b: t.b, color: t.color }))
  };
}

/* id вопроса → отпечаток содержимого */
function qMap(s) {
  const m = new Map();
  s.questions.forEach(q => m.set(q.id, fp(qContent(q))));
  return m;
}

/* ============================================================
   САНИТИЗАЦИЯ
   ============================================================ */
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
    id: nid, t: t, o: o, c: c,
    k: C.K_SET.indexOf(q.k) >= 0 ? q.k : C.K_SET[0],
    m: q.m ? 1 : 0
  };

  if (q.warn) out.warn = 1;
  const ex = U.cleanText(q.ex, L.text).trim();
  if (ex) out.ex = ex;
  const src = U.cleanText(q.src, L.text).trim();
  if (src) out.src = src;

  return out;
}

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

  const out = { id, name, code, color, builtin, topics, questions: qs };

  /* Поля сверки с эталоном — только у встроенных предметов */
  if (builtin) {
    out.base = /^[0-9a-f]{8}$/.test(String(s.base)) ? String(s.base) : '';
    out.edited = Array.isArray(s.edited)
      ? [...new Set(s.edited.filter(n => Number.isInteger(n) && n > 0))].slice(0, L.questions)
      : [];
    out.metaEdited = s.metaEdited === true;
  }
  return out;
}

function sanitizeDB(d) {
  if (!d || typeof d !== 'object' || !Array.isArray(d.subjects)) return null;
  const out = [];
  const seen = new Set();
  d.subjects.slice(0, L.subjects).forEach(s => {
    const ss = sanitizeSubject(s);
    if (ss && !seen.has(ss.id)) { seen.add(ss.id); out.push(ss); }
  });
  if (!out.length) return null;

  /* Tombstones: встроенные предметы, удалённые пользователем.
     Без них сверка воскресала бы удалённый предмет. */
  const removed = Array.isArray(d.removed)
    ? [...new Set(d.removed.filter(x =>
        typeof x === 'string' && C.BUILTIN_IDS.indexOf(x) >= 0))]
    : [];

  return { subjects: out, removed: removed };
}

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

/* Отпечатки эталона считаем один раз при загрузке */
const BASE_FP = new Map();
const BASE_META = new Map();
const BASE_QMAP = new Map();
BUILTIN.forEach(b => {
  BASE_FP.set(b.id, fp(subjectContent(b)));
  BASE_META.set(b.id, fp(metaContent(b)));
  BASE_QMAP.set(b.id, qMap(b));
});

function cloneBuiltin() { return U.clone(BUILTIN); }

/* Копия эталона с проставленной отметкой сверки */
function freshCopy(b) {
  const s = U.clone(b);
  s.base = BASE_FP.get(b.id) || '';
  s.edited = [];
  s.metaEdited = false;
  return s;
}

function fallbackSubject() {
  return {
    id: 'mybank', name: 'Мой банк', code: 'БАНК',
    color: C.SUBJECT_COLORS[0], builtin: false,
    topics: [], questions: []
  };
}

/* ============================================================
   СВЕРКА С ЭТАЛОНОМ
   Выполняется при каждой загрузке. Именно она убирает
   необходимость чистить данные сайта после обновления банка.
   ============================================================ */
let syncReport = null;

function reconcile() {
  const report = { added: [], refreshed: [], merged: [], newQuestions: 0, changed: false };
  const removed = new Set(db.removed || []);

  BUILTIN.forEach(b => {
    if (removed.has(b.id)) return;               // удалён пользователем — не воскрешаем

    const i = db.subjects.findIndex(s => s.id === b.id);
    const curFp = BASE_FP.get(b.id);

    /* 1. Предмета нет локально — добавляем (новый предмет на сайте) */
    if (i < 0) {
      if (db.subjects.length >= L.subjects) return;
      db.subjects.push(freshCopy(b));
      report.added.push(b.name);
      report.changed = true;
      return;
    }

    const local = db.subjects[i];

    /* 2. Эталон не менялся с прошлой сверки — ничего не делаем */
    if (local.base === curFp) return;

    const edited = new Set(local.edited || []);
    const localMap = qMap(local);

    /* 3. Первая сверка после обновления версии storage:
          отметки base нет. Если содержимое совпадает с эталоном —
          пользователь ничего не правил, берём эталон молча.
          Если отличается — считаем различия его правками. */
    if (!local.base) {
      if (fp(subjectContent(local)) === curFp) {
        db.subjects[i] = freshCopy(b);
        return;                                   // визуально ничего не изменилось
      }
      const bMap = BASE_QMAP.get(b.id);
      local.questions.forEach(q => {
        const bf = bMap.get(q.id);
        if (bf === undefined || bf !== fp(qContent(q))) edited.add(q.id);
      });
      if (fp(metaContent(local)) !== BASE_META.get(b.id)) local.metaEdited = true;
    }

    /* 4. Пользователь не правил предмет — берём свежий эталон целиком */
    if (!edited.size && !local.metaEdited) {
      const before = local.questions.length;
      db.subjects[i] = freshCopy(b);
      report.refreshed.push(b.name);
      report.newQuestions += Math.max(0, b.questions.length - before);
      report.changed = true;
      return;
    }

    /* 5. Пользователь правил — сливаем, сохраняя его работу */
    const bMap = BASE_QMAP.get(b.id);
    const byId = new Map(local.questions.map(q => [q.id, q]));
    const merged = [];
    let touched = 0;

    b.questions.forEach(bq => {
      const mine = byId.get(bq.id);
      if (mine && edited.has(bq.id)) {
        merged.push(mine);                        // его правка неприкосновенна
        return;
      }
      const fresh = U.clone(bq);
      if (!mine || fp(qContent(mine)) !== fp(qContent(bq))) touched++;
      merged.push(fresh);
    });

    /* Свои вопросы, которых в эталоне нет, остаются */
    local.questions.forEach(q => { if (!bMap.has(q.id)) merged.push(q); });
    merged.sort((a, b2) => a.id - b2.id);

    const meta = local.metaEdited
      ? { name: local.name, code: local.code, color: local.color, topics: local.topics }
      : { name: b.name, code: b.code, color: b.color, topics: U.clone(b.topics) };

    db.subjects[i] = {
      id: b.id, builtin: true,
      name: meta.name, code: meta.code, color: meta.color, topics: meta.topics,
      questions: merged.slice(0, L.questions),
      base: curFp,
      edited: [...edited].filter(id => merged.some(q => q.id === id)),
      metaEdited: !!local.metaEdited
    };

    if (touched > 0) {
      report.merged.push(b.name);
      report.newQuestions += touched;
      report.changed = true;
    }
  });

  syncReport = report.changed ? report : null;
  return db;
}

/* Отметить, что пользователь изменил встроенный предмет.
   Вызывается из saveDB — редактору достаточно звать saveDB(). */
function stampEdits() {
  const present = new Set(db.subjects.map(s => s.id));
  db.removed = C.BUILTIN_IDS.filter(id =>
    BUILTIN.some(b => b.id === id) && !present.has(id));

  db.subjects.forEach(s => {
    if (!s.builtin) return;
    const bMap = BASE_QMAP.get(s.id);
    if (!bMap) return;

    const edited = [];
    s.questions.forEach(q => {
      const bf = bMap.get(q.id);
      if (bf === undefined || bf !== fp(qContent(q))) edited.push(q.id);
    });
    s.edited = edited;
    s.metaEdited = fp(metaContent(s)) !== BASE_META.get(s.id);
    if (!s.base) s.base = BASE_FP.get(s.id) || '';
  });
}

/* ============================================================
   БАНК: чтение и запись
   ============================================================ */
let db = { subjects: [], removed: [] };

function loadDB() {
  const raw = readRaw(K.db);
  if (raw) {
    try {
      const parsed = sanitizeDB(U.safeParse(raw));
      if (parsed) {
        db = parsed;
        reconcile();
        return db;
      }
    } catch (e) { /* повреждённое хранилище — уходим на эталон */ }
  }
  const base = cloneBuiltin();
  db = {
    subjects: base.length ? base.map(freshCopy) : [fallbackSubject()],
    removed: []
  };
  return db;
}

function saveDB() {
  stampEdits();
  const clean = sanitizeDB(db);
  if (!clean) {
    emit('Банк пуст или повреждён — сохранение отменено', 'danger');
    return false;
  }
  db = clean;
  return writeRaw(K.db, JSON.stringify(clean));
}

function resetAll() {
  removeRaw(K.db);
  removeRaw(K.hist);
  syncReport = null;
  return loadDB();
}

function resetSubject(id) {
  const base = BUILTIN.find(b => b.id === id);
  if (!base) return false;
  const i = db.subjects.findIndex(s => s.id === id);
  if (i < 0) {
    db.removed = (db.removed || []).filter(x => x !== id);
    db.subjects.push(freshCopy(base));
    return saveDB();
  }
  db.subjects[i] = freshCopy(base);
  db.removed = (db.removed || []).filter(x => x !== id);
  return saveDB();
}

function subjectById(id) { return db.subjects.find(s => s.id === id) || null; }
function hasSubject(id) { return db.subjects.some(s => s.id === id); }

/* Принудительная сверка (например, после импорта) */
function syncNow() {
  reconcile();
  if (syncReport) saveDB();
  return syncReport;
}

function takeSyncReport() { const r = syncReport; syncReport = null; return r; }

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

function recordRun(sid, items, when) {
  if (!Array.isArray(items) || !items.length) return loadStats();
  if (!/^[a-zA-Z0-9_-]{1,40}$/.test(String(sid))) return loadStats();

  const at = Number.isFinite(when) ? Math.round(when) : Date.now();
  const next = Object.assign({}, loadStats());
  const done = new Set();

  items.forEach(it => {
    const id = it && it.q && it.q.id;
    if (!Number.isInteger(id) || id < 1) return;
    if (done.has(id)) return;
    done.add(id);

    const key = statKey(sid, id);
    const prev = next[key];
    const good = !!it.ok;
    const skipped = !!it.skip;

    next[key] = {
      n: (prev ? prev.n : 0) + 1,
      ok: (prev ? prev.ok : 0) + (good ? 1 : 0),
      skip: (prev ? prev.skip : 0) + (skipped ? 1 : 0),
      first: prev ? prev.first : at,
      last: at,
      box: good ? Math.min((prev ? prev.box : 1) + 1, ST.boxes) : ST.demoteTo,
      streak: good ? (prev ? prev.streak : 0) + 1 : 0
    };
  });

  saveStats(next);
  return statsCache;
}

function accOf(e) { return e && e.n ? Math.round(e.ok / e.n * 100) : 0; }
function dueAt(e) { return e.last + (ST.boxDays[e.box - 1] || ST.boxDays[0]) * ST.dayMs; }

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

  rows.sort((a, b) => a.acc - b.acc || b.e.n - a.e.n || a.e.last - b.e.last);
  return rows.slice(0, max).map(r => r.q);
}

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
    total: total, seen: seen,
    coverage: total ? Math.round(seen / total * 100) : 0,
    shows: shows, correct: correct, skip: skipped,
    acc: shows ? Math.round(correct / shows * 100) : 0,
    mastered: mastered, weak: weak, fresh: fresh,
    freshness: seen ? Math.round(fresh / seen * 100) : 0,
    due: due
  };
}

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
    entries: keys.length, limit: ST.maxEntries, subjects: bySubject,
    shows: shows, correct: correct,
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

function makeSalt() {
  try {
    const a = new Uint8Array(8);
    crypto.getRandomValues(a);
    return Array.from(a).map(b => b.toString(16).padStart(2, '0')).join('');
  } catch (e) {
    return (Date.now().toString(16) + Math.random().toString(16).slice(2, 10)).slice(0, 16);
  }
}

function hashPin(pin, salt) { return U.sha256(String(salt) + String(pin)); }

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
  BUILTIN: BUILTIN,
  cloneBuiltin: cloneBuiltin,
  loadDB: loadDB,
  saveDB: saveDB,
  resetAll: resetAll,
  resetSubject: resetSubject,
  subjectById: subjectById,
  hasSubject: hasSubject,
  syncNow: syncNow,
  takeSyncReport: takeSyncReport,

  sanitizeQuestion: sanitizeQuestion,
  sanitizeSubject: sanitizeSubject,
  sanitizeDB: sanitizeDB,
  sanitizeHist: sanitizeHist,
  sanitizeProfile: sanitizeProfile,
  sanitizeStats: sanitizeStats,

  loadHist: loadHist,
  saveHist: saveHist,
  addHist: addHist,
  clearHist: clearHist,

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

  getSel: getSel, setSel: setSel,
  getMode: getMode, setMode: setMode,
  getFeedback: getFeedback, setFeedback: setFeedback,
  getSound: getSound, setSound: setSound,

  getProfile: getProfile,
  saveProfile: saveProfile,
  clearProfile: clearProfile,
  hasProfile: hasProfile,
  makeSalt: makeSalt,
  hashPin: hashPin,
  verifyPin: verifyPin,

  available: available
};

Object.defineProperty(Store, 'db', { get: () => db, enumerable: true });
Object.defineProperty(Store, 'subjects', { get: () => db.subjects, enumerable: true });

Object.defineProperty(global, 'Store', {
  value: Object.freeze(Store),
  writable: false,
  configurable: false,
  enumerable: true
});

/* ---------- Сообщение об обновлении банка ----------
   Отложено, чтобы ui.js успел подключиться и подписаться.
   Пользователь видит, что сайт подхватил свежую версию сам. */
if (syncReport) {
  const r = syncReport;
  const parts = [];
  if (r.added.length) parts.push('новые предметы: ' + r.added.join(', '));
  if (r.refreshed.length) parts.push('обновлены: ' + r.refreshed.join(', '));
  if (r.merged.length) parts.push('дополнены: ' + r.merged.join(', '));
  const msg = 'Банк обновлён автоматически — ' + parts.join('; ')
    + (r.newQuestions ? ' · вопросов добавлено/изменено: ' + r.newQuestions : '');

  setTimeout(() => {
    emit(msg, 'success', true);
    saveDB();
    try { global.dispatchEvent(new CustomEvent('bank:synced', { detail: r })); }
    catch (e) { /* noop */ }
  }, 1400);
}

})(window);
