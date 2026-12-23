/* ============================================================
   ЭКЗАМЕН-ТРЕНАЖЁР · js/state.js
   ------------------------------------------------------------
   Файл 8/30. Подключается после storage.js:
   config → utils → icons → data → storage → state

   Единственный владелец изменяемого состояния приложения:
   · state — экран, предмет, режим, билет, ответы, таймер, результат;
   · ed    — редактор: предмет, поиск, фильтр, черновик, выделение;
   · undo  — буфер отмены последнего удаления;
   · выборки: subj(), edSubj(), modeCount(), topicOf(), nextId(),
     isCorrect(), answeredCount().

   DOM не трогает. Персистентность — только через Store.
   Зависимости: CONFIG, U, Store.
   ============================================================ */
(function (global) {
'use strict';

if (global.State) return;
if (!global.CONFIG || !global.U || !global.Store) {
  throw new Error('state.js: подключите config.js, utils.js и storage.js перед state.js');
}

const C = global.CONFIG;
const U = global.U;
const S = global.Store;

/* Допустимые экраны приложения */
const SCREENS = ['start', 'quiz', 'result', 'editor'];

/* ---------- Состояние сессии ---------- */
const state = {
  screen: 'start',
  sid: C.DEFAULT_SUBJECT,
  mode: C.MODES.std,
  feedback: false,

  total: 0,
  dur: 0,
  pool: null,          // пул вопросов для раундов «работа над ошибками»
  round: 0,            // 0 — обычный билет, 1+ — раунд отработки ошибок
  chain: [],           // остатки ошибок по раундам
  chainBase: null,     // {label, total} — стартовая точка цепочки

  qs: [],              // билет с перемешанными вариантами
  ans: [],             // выбранные индексы по каждому вопросу
  locked: [],          // зафиксированные ответы (режим «показывать сразу»)
  idx: 0,

  endAt: 0,
  startedAt: 0,
  timer: null,
  finished: false,
  w5: false,           // предупреждение «5 минут» уже показано
  w1: false,           // предупреждение «1 минута» уже показано

  filter: 'all',
  expandAll: false,
  starting: false,
  res: null,
  pctRaf: 0
};

/* ---------- Состояние редактора ---------- */
const ed = {
  sid: C.DEFAULT_SUBJECT,
  search: '',
  filter: 'all',
  sort: 'num',
  viewId: null,        // раскрытый просмотр
  editId: null,        // id вопроса в редактировании либо 'new'
  draft: null,         // {t, k, m, opts:[{text, ok}]}
  sel: new Set()       // массовое выделение
};

/* ---------- Буфер отмены ---------- */
let undoBuf = null;

/* ============================================================
   ИНИЦИАЛИЗАЦИЯ ИЗ ХРАНИЛИЩА
   ============================================================ */
function initFromStorage() {
  const list = S.subjects;
  const saved = S.getSel();
  state.sid = (saved && list.some(s => s.id === saved))
    ? saved
    : (list[0] ? list[0].id : C.DEFAULT_SUBJECT);
  state.mode = S.getMode();
  state.feedback = S.getFeedback();
  ed.sid = state.sid;
  return state;
}

/* После удаления/импорта предметов: приводим ссылки к существующим */
function syncSubjects() {
  const list = S.subjects;
  if (!list.length) return state;
  if (!list.some(s => s.id === state.sid)) {
    state.sid = list[0].id;
    S.setSel(state.sid);
  }
  if (!list.some(s => s.id === ed.sid)) {
    ed.sid = state.sid;
    ed.sel.clear();
    ed.editId = null;
    ed.viewId = null;
    ed.draft = null;
  }
  return state;
}

/* ============================================================
   ПРОИЗВОДНЫЕ ВЫБОРКИ
   ============================================================ */
function subj() { return S.subjectById(state.sid) || S.subjects[0] || null; }

function edSubj() { return S.subjectById(ed.sid) || subj() || S.subjects[0] || null; }

/* Сколько вопросов будет в билете для указанного режима */
function modeCount(m) {
  const s = subj();
  const n = s ? s.questions.length : 0;
  return m === C.MODES.adv ? n : Math.min(C.QUIZ.stdMax, n);
}

/* Тема вопроса по диапазону id; вне диапазонов — «Без темы» */
function topicOf(s, id) {
  const list = (s && Array.isArray(s.topics)) ? s.topics : [];
  const t = list.find(t => id >= t.a && id <= t.b);
  return t || { name: 'Без темы', color: U.safeColor(s && s.color) };
}

/* Следующий свободный номер вопроса в предмете */
function nextId(s) {
  const list = (s && Array.isArray(s.questions)) ? s.questions : [];
  return list.reduce((m, q) => Math.max(m, q.id), 0) + 1;
}

function current() { return state.qs[state.idx] || null; }
function isMulti(i) { const q = state.qs[i]; return !!q && q.c.length > 1; }
function isLocked(i) { return state.feedback && !!state.locked[i]; }

/* Ответ верен только при полном совпадении набора вариантов */
function isCorrect(i) {
  const q = state.qs[i];
  const sel = state.ans[i];
  if (!q || !Array.isArray(sel)) return false;
  return sel.length === q.c.length && q.c.every(ci => sel.includes(ci));
}

function answeredCount() { return state.ans.filter(a => a && a.length > 0).length; }
function unansweredCount() { return state.total - answeredCount(); }

/* ============================================================
   ЖИЗНЕННЫЙ ЦИКЛ ПРОГОНА
   ============================================================ */
function clearTimer() {
  if (state.timer) { clearInterval(state.timer); state.timer = null; }
}

function clearPctRaf() {
  if (state.pctRaf) { cancelAnimationFrame(state.pctRaf); state.pctRaf = 0; }
}

function allocAnswers(n) {
  state.ans = Array.from({ length: n }, () => []);
  state.locked = Array.from({ length: n }, () => false);
}

/* Подготовка прогона. Сам билет (state.qs) строит quiz.js.
   pool передан — раунд «работа над ошибками», иначе новый билет. */
function startRun(pool) {
  const s = subj();
  clearTimer();
  clearPctRaf();

  if (pool && pool.length) {
    state.round++;
    state.total = pool.length;
    state.pool = pool.slice();
  } else {
    state.round = 0;
    state.total = modeCount(state.mode);
    state.pool = null;
    state.chain = [];
    state.chainBase = { label: s ? s.name : '', total: state.total };
  }

  state.dur = state.total * C.QUIZ.msPerQuestion;
  state.qs = [];
  allocAnswers(state.total);
  state.idx = 0;
  state.finished = false;
  state.w5 = false;
  state.w1 = false;
  state.filter = 'all';
  state.expandAll = false;
  state.res = null;
  state.startedAt = Date.now();
  state.endAt = 0;
  return state;
}

/* Полный сброс сессии (выход на главную, повреждение данных) */
function resetSession() {
  clearTimer();
  clearPctRaf();
  state.total = 0;
  state.dur = 0;
  state.pool = null;
  state.round = 0;
  state.chain = [];
  state.chainBase = null;
  state.qs = [];
  state.ans = [];
  state.locked = [];
  state.idx = 0;
  state.endAt = 0;
  state.startedAt = 0;
  state.finished = false;
  state.w5 = false;
  state.w1 = false;
  state.filter = 'all';
  state.expandAll = false;
  state.starting = false;
  state.res = null;
  return state;
}

/* ============================================================
   СЕТТЕРЫ СОСТОЯНИЯ
   ============================================================ */
function setScreen(name) {
  if (SCREENS.indexOf(name) < 0) return state.screen;
  state.screen = name;
  if (name !== 'quiz') clearTimer();
  return state.screen;
}

function setSubject(id) {
  if (!S.hasSubject(id)) return false;
  state.sid = id;
  S.setSel(id);
  return true;
}

function setMode(m) {
  const next = m === C.MODES.adv ? C.MODES.adv : C.MODES.std;
  if (state.mode === next) return false;
  state.mode = next;
  S.setMode(next);
  return true;
}

function setFeedback(v) {
  state.feedback = !!v;
  S.setFeedback(state.feedback);
  return state.feedback;
}

function setFilter(f) {
  state.filter = ['all', 'bad', 'skip', 'ok'].indexOf(f) >= 0 ? f : 'all';
  return state.filter;
}

function toggleExpandAll() {
  state.expandAll = !state.expandAll;
  return state.expandAll;
}

/* ============================================================
   РЕДАКТОР: состояние и черновики
   ============================================================ */
function resetEditor(sid) {
  ed.sid = sid || state.sid;
  ed.search = '';
  ed.filter = 'all';
  ed.sort = 'num';
  ed.viewId = null;
  ed.editId = null;
  ed.draft = null;
  ed.sel.clear();
  return ed;
}

function clearDraft() { ed.editId = null; ed.draft = null; }

/* Пустой черновик: два варианта, первый отмечен верным */
function newDraft() {
  return {
    t: '',
    k: C.K_SET[0],
    m: false,
    opts: [{ text: '', ok: true }, { text: '', ok: false }]
  };
}

/* Черновик из существующего вопроса */
function draftFrom(q) {
  return {
    t: q.t,
    k: q.k,
    m: !!q.m,
    opts: q.o.map((o, i) => ({ text: o, ok: q.c.includes(i) }))
  };
}

function toggleSel(id, on) {
  if (on) ed.sel.add(id); else ed.sel.delete(id);
  return ed.sel.size;
}

function selectIds(ids) { ids.forEach(id => ed.sel.add(id)); return ed.sel.size; }
function clearSel() { ed.sel.clear(); }

/* ============================================================
   ОТМЕНА УДАЛЕНИЯ
   ============================================================ */
function setUndo(buf) { undoBuf = buf || null; }
function peekUndo() { return undoBuf; }
function takeUndo() { const b = undoBuf; undoBuf = null; return b; }
function clearUndo() { undoBuf = null; }

/* ============================================================
   ЭКСПОРТ
   ============================================================ */
initFromStorage();

const State = {
  SCREENS: SCREENS,

  initFromStorage: initFromStorage,
  syncSubjects: syncSubjects,

  /* выборки */
  subj: subj,
  edSubj: edSubj,
  modeCount: modeCount,
  topicOf: topicOf,
  nextId: nextId,
  current: current,
  isMulti: isMulti,
  isLocked: isLocked,
  isCorrect: isCorrect,
  answeredCount: answeredCount,
  unansweredCount: unansweredCount,

  /* прогон */
  startRun: startRun,
  resetSession: resetSession,
  allocAnswers: allocAnswers,
  clearTimer: clearTimer,
  clearPctRaf: clearPctRaf,

  /* сеттеры */
  setScreen: setScreen,
  setSubject: setSubject,
  setMode: setMode,
  setFeedback: setFeedback,
  setFilter: setFilter,
  toggleExpandAll: toggleExpandAll,

  /* редактор */
  resetEditor: resetEditor,
  clearDraft: clearDraft,
  newDraft: newDraft,
  draftFrom: draftFrom,
  toggleSel: toggleSel,
  selectIds: selectIds,
  clearSel: clearSel,

  /* отмена */
  setUndo: setUndo,
  peekUndo: peekUndo,
  takeUndo: takeUndo,
  clearUndo: clearUndo
};

/* Живые объекты состояния: ссылки стабильны, содержимое изменяемо */
Object.defineProperty(State, 'state', { value: state, enumerable: true });
Object.defineProperty(State, 'ed', { value: ed, enumerable: true });

Object.defineProperty(global, 'State', {
  value: Object.freeze(State),
  writable: false,
  configurable: false,
  enumerable: true
});

})(window);