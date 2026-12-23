/* ============================================================
   ЭКЗАМЕН-ТРЕНАЖЁР · js/storage.js
   ------------------------------------------------------------
   Файл 7/30. Подключается после data/bank-*.js:
   config → utils → icons → bank-it → bank-se → bank-pis → storage

   Единственная точка работы с данными:
   · санитизация банка, истории и профиля (защита от XSS и
     прототипного загрязнения, лимиты размеров);
   · эталонный банк BUILTIN из window.BANKS (заморожен);
   · чтение/запись localStorage с безопасными фолбэками;
   · настройки (предмет, режим, показ ответов, звук);
   · профиль регистрации и проверка PIN.

   Ошибки записи не роняют приложение: событие 'store:error'
   listened в ui.js и показывается тостом.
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

  /* история */
  loadHist: loadHist,
  saveHist: saveHist,
  addHist: addHist,
  clearHist: clearHist,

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