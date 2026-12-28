/* ============================================================
   ЭКЗАМЕН-ТРЕНАЖЁР · js/quiz.js  ·  редакция 3 (статистика)
   ------------------------------------------------------------
   Файл 12/30. Подключается после subjects.js:
   … → storage → state → sound → ui → subjects → quiz

   Движок тестирования:
   · билет: перемешивание вопросов и вариантов, пересчёт ключа;
   · карточка вопроса: одиночный и множественный выбор,
     мгновенная проверка с блокировкой ответа;
   · карта вопросов, легенда, прогресс, досрочное завершение;
   · таймер: минута на вопрос, предупреждения 5 и 1 минута,
     автозавершение по истечении;
   · раунды «работа над ошибками» до полной победы;
   · финиш: подсчёт результата, запись в историю, переход к разбору.

   ЧТО ДОБАВЛЕНО В РЕДАКЦИИ 3:
   · finishTest вызывает Store.recordRun — статистика по каждому
     вопросу завершённого билета (показы, верные, пропуски,
     коробка Лейтнера, серия). Копится между сессиями в itq_stats
     и станет основой режима «Слабые вопросы» и повторения.
     Прерванный тест статистику не трогает: показом считается
     только вопрос билета, дошедшего до финиша.

   СОХРАНЕНО ИЗ РЕДАКЦИИ 2 (мобильный скролл):
   · карта прокручивается ТОЛЬКО внутри своего контейнера
     (горизонтально на мобильных, вертикально на десктопе) —
     scrollIntoView больше не утаскивает страницу к нумерации;
   · возврат наверх страницы — только при смене вопроса,
     фиксация ответа позицию прокрутки не трогает.

   Экраны переключает app.js, разбор рисует results.js —
   обращения к ним ленивые, к моменту клика всё загружено.
   Зависимости: CONFIG, U, IC, Store, State, Sound, UI.
   ============================================================ */
(function (global) {
'use strict';

if (global.Quiz) return;
if (!global.CONFIG || !global.U || !global.Store || !global.State || !global.UI) {
  throw new Error('quiz.js: подключите config, utils, storage, state и ui раньше');
}

const C = global.CONFIG;
const U = global.U;
const IC = global.IC;
const S = global.Store;
const St = global.State;
const UI = global.UI;
const Sound = global.Sound;
const $ = UI.$;
const st = St.state;

/* ---------- Ленивые обращения к соседним модулям ---------- */
function showScreen(name) {
  if (global.App && typeof global.App.showScreen === 'function') global.App.showScreen(name);
}
function renderResults() {
  if (global.Results && typeof global.Results.render === 'function') global.Results.render();
}

/* ============================================================
   БИЛЕТ
   ============================================================ */

/* Перемешиваем вопросы и варианты; ключ пересчитываем
   в новые индексы, чтобы правильность не зависела от порядка. */
function buildTicket() {
  const s = St.subj();
  const src = st.pool ? st.pool.slice() : (s ? s.questions.slice() : []);
  const pool = U.shuffle(src);

  return pool.slice(0, st.total).map(q => {
    const order = U.shuffle(q.o.map((_, i) => i));
    const out = {
      id: q.id,
      t: q.t,
      o: order.map(i => q.o[i]),
      c: q.c.map(ci => order.indexOf(ci)),
      k: q.k,
      m: q.m
    };
    if (q.warn) out.warn = 1;
    if (q.ex) out.ex = q.ex;
    if (q.src) out.src = q.src;
    return out;
  });
}

/* Запуск прогона: pool — раунд ошибок, иначе новый билет */
function initRun(pool) {
  St.startRun(pool);
  st.qs = buildTicket();

  const s = St.subj();
  const modeTag = st.round > 0
    ? '<span class="tag retry-tag">Ошибки · раунд ' + st.round + '</span><span class="tag">'
      + st.total + ' ' + U.plural(st.total, 'вопрос', 'вопроса', 'вопросов') + '</span>'
    : '<span class="tag">' + U.esc(s ? s.name : '') + ' · ' + st.total + '</span>';

  $('side-status').innerHTML = modeTag
    + '<span class="tag' + (st.feedback ? ' fb-on' : '') + '">ответы: '
    + (st.feedback ? 'сразу' : 'в разборе') + '</span>';

  buildLegend();
  buildMap();
  renderQuestion(0);
  startTimer();
}

function beginFromStart() {
  if (st.starting) return;
  const s = St.subj();
  if (!s || s.questions.length === 0) {
    UI.toast('В предмете нет вопросов — добавьте их в редакторе', 'warn');
    return;
  }
  st.starting = true;
  Sound.play('start');

  const tk = $('ticket');
  if (tk) tk.classList.add('torn');

  setTimeout(() => {
    if (tk) tk.classList.remove('torn');
    initRun();
    showScreen('quiz');
    st.starting = false;
  }, C.UI.ticketTearMs);
}

function restartRun() {
  const s = St.subj();
  if (!s || s.questions.length === 0) { UI.toast('В предмете нет вопросов', 'warn'); return; }
  Sound.play('start');
  initRun();
  showScreen('quiz');
}

/* Новый прогон только по неверным и пропущенным вопросам */
function startRetry() {
  if (!st.res) return;
  const s = St.subj();
  if (!s) return;
  const missed = st.res.items
    .filter(x => !x.ok)
    .map(x => s.questions.find(b => b.id === x.q.id))
    .filter(Boolean);
  if (!missed.length) return;

  Sound.play('start');
  initRun(missed);
  showScreen('quiz');
  UI.toast('Раунд ' + st.round + ': только ошибочные вопросы — ' + missed.length, 'info');
}

/* ============================================================
   КАРТОЧКА ВОПРОСА
   ============================================================ */
function renderQuestion(dir) {
  const idx = st.idx;
  const q = st.qs[idx];
  if (!q) return;

  const s = St.subj();
  const multi = q.c.length > 1;
  const sel = st.ans[idx];
  const locked = St.isLocked(idx);
  const ok = locked && St.isCorrect(idx);
  const pending = st.feedback && multi && !locked;
  const last = idx === st.total - 1;
  const tp = St.topicOf(s, q.id);

  const typeTxt = multi
    ? ('Несколько верных ответов — выберите все' + (pending ? ', затем нажмите «Ответить»' : ' подходящие'))
    : ('Один верный ответ' + (st.feedback ? ' — засчитывается сразу' : ''));

  const optsHtml = q.o.map((op, i) => {
    const cor = q.c.includes(i);
    const pick = sel.includes(i);
    let cls = 'opt' + (multi ? ' multi' : '');
    let mark = IC.check;
    let verdict = '';

    if (locked) {
      if (cor) { cls += ' rev-ok'; verdict = '<span class="opt-verdict v-ok">верный ответ</span>'; }
      else if (pick) { cls += ' rev-bad'; mark = IC.x; verdict = '<span class="opt-verdict v-bad">ваш ответ</span>'; }
      else cls += ' rev-dim';
    } else if (pick) cls += ' sel';

    return '<button type="button" class="' + cls + '" data-i="' + i + '" aria-pressed="' + pick + '"'
      + (locked ? ' disabled' : '') + '>'
      + '<span class="opt-key">' + (i + 1) + '</span>'
      + '<span class="opt-mark">' + mark + '</span>'
      + '<span class="opt-text' + (q.m ? ' mono' : '') + '">' + U.fmt(op) + '</span>'
      + verdict + '</button>';
  }).join('');

  const fbHtml = locked
    ? '<div class="q-feedback ' + (ok ? 'good' : 'bad') + '">' + (ok ? IC.okc : IC.alert)
      + '<div><b>' + (ok ? 'Верно!' : 'Неверно') + '</b><span>'
      + (ok
        ? 'Правильный ответ закреплён — так держать.'
        : (multi
          ? 'Нужно было выбрать все верные варианты — они подсвечены зелёным.'
          : 'Правильный ответ подсвечен зелёным.'))
      + '</span></div></div>'
    : '';

  const nextCls = last ? 'btn primary finish' : (pending ? 'btn ghost' : 'btn primary' + (sel.length ? ' ready' : ''));
  const nextInner = last
    ? '<span>Завершить тест</span>' + IC.flag
    : (pending ? '<span>Пропустить</span>' + IC.arrowR : '<span>Далее</span>' + IC.arrowR);

  const card = $('qcard');
  card.innerHTML =
    '<div class="q-top"><div class="q-num">ВОПРОС <b>' + U.pad(idx + 1) + '</b><span>/' + st.total + '</span></div>'
    + '<div class="q-tags"><span class="tag topic-tag" style="--tc:' + U.safeColor(tp.color) + '"><i></i>' + U.esc(tp.name) + '</span>'
    + '<span class="tag">' + U.esc(s ? s.code : '') + ' · ' + U.esc(q.k) + '</span>'
    + '<span class="tag dim">Банк №' + q.id + '</span></div></div>'
    + '<h2 class="q-text">' + U.fmt(q.t) + '</h2>'
    + '<div class="q-type' + (multi ? ' multi' : '') + '">' + (multi ? IC.checks : IC.dot) + '<span>' + typeTxt + '</span></div>'
    + '<div class="opts' + (locked ? ' locked' : '') + '">' + optsHtml + '</div>' + fbHtml
    + '<div class="q-nav">'
    + '<button type="button" id="btn-prev" class="btn ghost"' + (idx === 0 ? ' disabled' : '') + '>' + IC.arrowL + '<span>Назад</span></button>'
    + (pending ? '<button type="button" id="btn-answer" class="btn answer"' + (sel.length ? '' : ' disabled') + '>' + IC.check + '<span>Ответить</span></button>' : '')
    + '<button type="button" id="btn-next" class="' + nextCls + '">' + nextInner + '</button></div>';

  card.classList.remove('anim-next', 'anim-prev');
  void card.offsetWidth;
  if (dir > 0) card.classList.add('anim-next');
  else if (dir < 0) card.classList.add('anim-prev');

  $('top-progress').textContent = U.pad(idx + 1) + '/' + st.total;
  updateMap(true);
  updateSide();

  /* Наверх страницы — только при реальной смене вопроса.
     Фиксация ответа (dir = 0) позицию прокрутки не трогает. */
  if (dir !== 0) UI.scrollTopIfNeeded();
}

/* ---------- Выбор варианта ---------- */
function selectOption(i) {
  if (st.finished) return;
  const idx = st.idx;
  const q = st.qs[idx];
  if (!q || i < 0 || i >= q.o.length) return;
  if (St.isLocked(idx)) return;

  const multi = q.c.length > 1;
  const sel = st.ans[idx];

  /* Одиночный выбор с мгновенной проверкой — фиксируем сразу */
  if (!multi && st.feedback) {
    st.ans[idx] = [i];
    st.locked[idx] = true;
    revealAnswer();
    return;
  }

  let added = true;
  if (multi) {
    const p = sel.indexOf(i);
    if (p >= 0) { sel.splice(p, 1); added = false; } else sel.push(i);
  } else if (sel[0] !== i) {
    st.ans[idx] = [i];
  }

  Sound.play(added ? 'pick' : 'unpick');

  $('qcard').querySelectorAll('.opt').forEach((el, j) => {
    const on = st.ans[idx].includes(j);
    el.classList.toggle('sel', on);
    el.setAttribute('aria-pressed', String(on));
  });

  const nx = $('btn-next');
  if (nx && !st.feedback) nx.classList.toggle('ready', st.ans[idx].length > 0);
  const ab = $('btn-answer');
  if (ab) ab.disabled = st.ans[idx].length === 0;

  /* Без автопрокрутки: выбор ответа не должен двигать экран */
  updateMap();
  updateSide();
}

/* Фиксация множественного ответа в режиме мгновенной проверки */
function confirmAnswer() {
  const idx = st.idx;
  if (st.finished || !st.feedback || st.locked[idx] || !st.ans[idx].length) return;
  st.locked[idx] = true;
  revealAnswer();
}

function revealAnswer() {
  Sound.play(St.isCorrect(st.idx) ? 'good' : 'bad');
  renderQuestion(0);
}

/* ---------- Навигация ---------- */
function goNext() {
  if (st.idx < st.total - 1) {
    st.idx++;
    Sound.play('nav');
    renderQuestion(1);
  } else requestFinish(false);
}

function goPrev() {
  if (st.idx > 0) {
    st.idx--;
    Sound.play('nav');
    renderQuestion(-1);
  }
}

function gotoQuestion(i) {
  if (i < 0 || i >= st.total || i === st.idx) return;
  const dir = i > st.idx ? 1 : -1;
  st.idx = i;
  Sound.play('nav');
  renderQuestion(dir);
}

function requestFinish(early) {
  if (st.finished) return;
  const un = St.unansweredCount();
  if (un > 0 || early) {
    UI.confirm(
      'Завершить тест?',
      un > 0
        ? ('Без ответа: <b>' + un + ' ' + U.plural(un, 'вопрос', 'вопроса', 'вопросов') + '</b>. Они будут засчитаны как неверные.')
        : 'Все вопросы отвечены. Завершить тест и посмотреть результат?',
      'Завершить',
      false,
      () => finishTest(false)
    );
  } else finishTest(false);
}

/* ============================================================
   КАРТА ВОПРОСОВ
   ============================================================ */
function buildMap() {
  $('qmap').innerHTML = st.qs.map((q, i) =>
    '<button type="button" class="qchip" data-i="' + i + '" title="Вопрос ' + (i + 1)
    + '" aria-label="Вопрос ' + (i + 1) + '">' + (i + 1) + '</button>'
  ).join('');
}

function buildLegend() {
  $('legend').innerHTML = st.feedback
    ? '<span><i class="lg cur"></i>текущий</span><span><i class="lg good"></i>верно</span><span><i class="lg bad"></i>ошибка</span><span><i class="lg"></i>без ответа</span>'
    : '<span><i class="lg cur"></i>текущий</span><span><i class="lg done"></i>отвечен</span><span><i class="lg"></i>без ответа</span>';
}

/* Прокрутка ТОЛЬКО внутри контейнера карты — страница не двигается.
   horizontal: лента на мобильных; иначе вертикальная сетка десктопа. */
function scrollMapTo(map, chip, horizontal) {
  const mr = map.getBoundingClientRect();
  const cr = chip.getBoundingClientRect();
  const reduced = global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const behavior = reduced ? 'auto' : 'smooth';

  if (horizontal) {
    const left = map.scrollLeft + (cr.left - mr.left) - (map.clientWidth - cr.width) / 2;
    const max = Math.max(0, map.scrollWidth - map.clientWidth);
    const target = U.clamp(Math.round(left), 0, max);
    if (map.scrollTo) map.scrollTo({ left: target, behavior: behavior });
    else map.scrollLeft = target;
  } else {
    const top = map.scrollTop + (cr.top - mr.top) - (map.clientHeight - cr.height) / 2;
    const max = Math.max(0, map.scrollHeight - map.clientHeight);
    const target = U.clamp(Math.round(top), 0, max);
    if (map.scrollTo) map.scrollTo({ top: target, behavior: behavior });
    else map.scrollTop = target;
  }
}

/* scroll = true — поддержать текущий чип в видимой зоне контейнера
   (вызывается при смене вопроса); выбор ответа вызывает без scroll. */
function updateMap(scroll) {
  const map = $('qmap');
  if (!map) return;
  const chips = map.children;
  for (let i = 0; i < chips.length; i++) {
    const lk = St.isLocked(i);
    chips[i].classList.toggle('cur', i === st.idx);
    chips[i].classList.toggle('done', !st.feedback && st.ans[i].length > 0);
    chips[i].classList.toggle('good', lk && St.isCorrect(i));
    chips[i].classList.toggle('bad', lk && !St.isCorrect(i));
  }
  if (!scroll) return;
  const cur = chips[st.idx];
  if (!cur) return;
  if (global.matchMedia('(max-width: 980px)').matches) {
    scrollMapTo(map, cur, true);
  } else if (st.total > C.QUIZ.mapAutoScrollOver) {
    scrollMapTo(map, cur, false);
  }
}

function updateSide() {
  const a = St.answeredCount();
  $('side-count').textContent = a + '/' + st.total;
  $('side-bar').style.width = (st.total ? (a / st.total * 100) : 0) + '%';
}

/* ============================================================
   ТАЙМЕР
   ============================================================ */
function startTimer() {
  stopTimer();
  st.endAt = Date.now() + st.dur;
  tick();
  st.timer = setInterval(tick, C.QUIZ.tickMs);
}

function stopTimer() { St.clearTimer(); }

function tick() {
  if (!st.dur) return;
  const rem = Math.max(0, st.endAt - Date.now());
  const frac = rem / st.dur;

  $('timer-text').textContent = U.fmtTime(Math.ceil(rem / 1000));
  $('tring-fg').style.strokeDashoffset = (C.RING.timer * (1 - frac)).toFixed(2);
  $('timebar-fill').style.width = (frac * 100).toFixed(2) + '%';

  const cls = rem <= C.QUIZ.warnOneMs ? 'danger' : (rem <= C.QUIZ.warnFiveMs ? 'warn' : '');
  $('timer-chip').className = 'timer-chip' + (cls ? ' ' + cls : '');
  $('timebar').className = cls;

  if (rem <= C.QUIZ.warnFiveMs && rem > 0 && !st.w5 && st.dur > C.QUIZ.warnFiveMs) {
    st.w5 = true;
    UI.toast('Осталось 5 минут', 'warn');
    Sound.play('warn');
  }
  if (rem <= C.QUIZ.warnOneMs && rem > 0 && !st.w1 && st.dur > C.QUIZ.warnOneMs) {
    st.w1 = true;
    UI.toast('Осталась 1 минута!', 'danger');
    Sound.play('warn');
  }
  if (rem <= 0) finishTest(true);
}

/* ============================================================
   ЗАВЕРШЕНИЕ
   ============================================================ */
function finishTest(byTimeout) {
  if (st.finished || st.screen !== 'quiz') return;
  st.finished = true;
  stopTimer();
  UI.closeConfirm();

  const items = st.qs.map((q, i) => {
    const sel = st.ans[i].slice().sort((a, b) => a - b);
    const ok = sel.length === q.c.length && q.c.every(ci => sel.includes(ci));
    return { q: q, sel: sel, ok: ok, skip: sel.length === 0 };
  });

  const correct = items.filter(x => x.ok).length;
  const skip = items.filter(x => x.skip).length;
  const pct = st.total ? Math.round(correct / st.total * 100) : 0;
  const cap = Math.round(st.dur / 1000);
  const spent = byTimeout ? cap : Math.min(cap, Math.round((Date.now() - st.startedAt) / 1000));

  st.res = {
    items: items,
    correct: correct,
    skip: skip,
    wrong: st.total - correct - skip,
    pct: pct,
    spent: spent,
    byTimeout: !!byTimeout,
    when: Date.now()
  };

  const remaining = st.res.wrong + st.res.skip;
  st.chain.push(remaining);

  const s = St.subj();
  const sid = s ? s.id : C.DEFAULT_SUBJECT;

  S.addHist({
    d: Date.now(),
    p: pct,
    c: correct,
    s: spent,
    to: byTimeout ? 1 : 0,
    m: st.mode,
    n: st.total,
    rt: st.round,
    rem: remaining,
    sid: sid,
    sname: s ? s.name : 'Предмет',
    scolor: U.safeColor(s && s.color)
  });

  /* ---------- Статистика по вопросам ----------
     Единственная точка записи: билет дошёл до финиша, значит
     каждый его вопрос был показан по-настоящему. Верный ответ
     поднимает коробку Лейтнера, ошибка и пропуск роняют в первую.
     Раунды «работа над ошибками» пишутся так же — повторная
     победа над вопросом честно поднимает его наверх.
     Guard нужен только на случай прежней редакции storage.js. */
  if (typeof S.recordRun === 'function') {
    S.recordRun(sid, items, st.res.when);
  }

  renderResults();
  showScreen('result');

  Sound.play(byTimeout ? 'timeout' : (st.round > 0 && remaining === 0 ? 'win' : 'finish'));
  if (byTimeout) UI.toast('Время вышло — тест завершён автоматически', 'danger');
}

/* ============================================================
   КЛАВИАТУРА (вызывается из app.js)
   ============================================================ */
function onKey(e) {
  if (st.screen !== 'quiz' || st.finished) return false;

  if (e.key === 'ArrowRight') { e.preventDefault(); goNext(); return true; }
  if (e.key === 'ArrowLeft') { e.preventDefault(); goPrev(); return true; }

  if (e.key === 'Enter') {
    e.preventDefault();
    const q = st.qs[st.idx];
    if (st.feedback && q && q.c.length > 1 && !st.locked[st.idx]) {
      if (st.ans[st.idx].length) confirmAnswer();
    } else goNext();
    return true;
  }

  if (/^[1-9]$/.test(e.key)) {
    const i = +e.key - 1;
    const q = st.qs[st.idx];
    if (q && i < q.o.length) selectOption(i);
    return true;
  }
  return false;
}

/* ============================================================
   ПРИВЯЗКА СОБЫТИЙ
   ============================================================ */
function init() {
  const startA = $('start-btn'), startB = $('settings-start');
  if (startA) startA.addEventListener('click', beginFromStart);
  if (startB) startB.addEventListener('click', beginFromStart);

  const restart = $('restart-btn'), retry = $('retry-btn'), early = $('finish-early');
  if (restart) restart.addEventListener('click', restartRun);
  if (retry) retry.addEventListener('click', startRetry);
  if (early) early.addEventListener('click', () => requestFinish(true));

  const card = $('qcard');
  if (card) card.addEventListener('click', e => {
    const opt = e.target.closest('.opt');
    if (opt && !opt.disabled) { selectOption(+opt.dataset.i); return; }
    if (e.target.closest('#btn-answer')) { confirmAnswer(); return; }
    if (e.target.closest('#btn-next')) { goNext(); return; }
    if (e.target.closest('#btn-prev')) goPrev();
  });

  const map = $('qmap');
  if (map) map.addEventListener('click', e => {
    const ch = e.target.closest('.qchip');
    if (ch) gotoQuestion(+ch.dataset.i);
  });
}

/* ============================================================
   ЭКСПОРТ
   ============================================================ */
const Quiz = {
  init: init,
  onKey: onKey,
  buildTicket: buildTicket,
  initRun: initRun,
  beginFromStart: beginFromStart,
  restartRun: restartRun,
  startRetry: startRetry,
  renderQuestion: renderQuestion,
  selectOption: selectOption,
  confirmAnswer: confirmAnswer,
  goNext: goNext,
  goPrev: goPrev,
  gotoQuestion: gotoQuestion,
  requestFinish: requestFinish,
  finishTest: finishTest,
  buildMap: buildMap,
  buildLegend: buildLegend,
  updateMap: updateMap,
  updateSide: updateSide,
  startTimer: startTimer,
  stopTimer: stopTimer
};

Object.defineProperty(global, 'Quiz', {
  value: Object.freeze(Quiz),
  writable: false,
  configurable: false,
  enumerable: true
});

})(window);
