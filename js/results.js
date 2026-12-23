/* ============================================================
   ЭКЗАМЕН-ТРЕНАЖЁР · js/results.js
   ------------------------------------------------------------
   Файл 13/30. Подключается после quiz.js:
   … → sound → ui → subjects → quiz → results

   Итоговый экран и история:
   · кольцо результата с плавной анимацией и счётчиком процента;
   · оценка, штамп «ЗАЧТЁНО / НЕ ЗАЧТЁНО / ВСЁ ВЕРНО»;
   · баннер: финиш, таймаут, раунд ошибок, полная победа;
   · цепочка «Путь ошибок» по раундам;
   · статистика и кнопка «Работа над ошибками»;
   · разбор билета с фильтрами и раскрытием карточек;
   · пояснение к спорному ключу, если оно есть в банке;
   · история попыток на стартовом экране.

   Новые классы разметки: .rv-note, .rv-note i, .tag.warn-tag
   (стили — в css/results.css).
   Зависимости: CONFIG, U, IC, Store, State, Sound, UI.
   ============================================================ */
(function (global) {
'use strict';

if (global.Results) return;
if (!global.CONFIG || !global.U || !global.Store || !global.State || !global.UI) {
  throw new Error('results.js: подключите config, utils, storage, state и ui раньше');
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

function showScreen(name) {
  if (global.App && typeof global.App.showScreen === 'function') global.App.showScreen(name);
}

/* ---------- Оценка по проценту ---------- */
function gradeOf(p) {
  const row = C.GRADES.table.find(g => p >= g.min) || C.GRADES.table[C.GRADES.table.length - 1];
  return { t: row.label, m: row.mark, cls: row.cls, grad: row.grad };
}

/* ============================================================
   ИТОГОВЫЙ ЭКРАН
   ============================================================ */
function render() {
  const r = st.res;
  if (!r) return;

  const s = St.subj();
  const sName = s ? s.name : 'Предмет';
  const sCode = s ? s.code : 'БАНК';
  const g = gradeOf(r.pct);
  const mins = Math.round(st.dur / 60000);
  const remaining = r.wrong + r.skip;
  const isRetry = st.round > 0;
  const victory = isRetry && remaining === 0;

  /* ---------- Баннер ---------- */
  const bn = $('res-banner');
  bn.className = 'res-banner' + (victory ? ' victory' : (r.byTimeout ? ' timeout' : ''));

  let bTitle, bSub;
  if (victory) {
    bTitle = 'Все ошибки закрыты!';
    bSub = 'Раунд ' + st.round + ' · ' + st.total + ' '
      + U.plural(st.total, 'вопрос', 'вопроса', 'вопросов') + ' отработано без ошибок · ' + U.dateStr(r.when);
  } else if (r.byTimeout) {
    bTitle = 'Время вышло';
    bSub = 'Тестирование завершено автоматически: истекло ' + mins + ' '
      + U.plural(mins, 'минута', 'минуты', 'минут');
  } else if (isRetry) {
    bTitle = 'Раунд ' + st.round + ' завершён';
    bSub = 'Осталось ошибок: ' + remaining + ' из ' + st.total + ' · ' + U.dateStr(r.when);
  } else {
    bTitle = 'Тест завершён';
    bSub = 'Билет: ' + st.total + ' ' + U.plural(st.total, 'вопрос', 'вопроса', 'вопросов')
      + (remaining === 0 ? ' · без ошибок — блестяще!' : ' · ' + U.dateStr(r.when));
  }
  bn.innerHTML = (r.byTimeout && !victory ? IC.clock : IC.okc)
    + '<div><b>' + bTitle + '</b><span>' + U.esc(sName) + ' · ' + bSub + '</span></div>';

  /* ---------- Оценка и подзаголовок ---------- */
  const grade = $('res-grade');
  grade.className = 'grade-chip ' + g.cls;
  grade.textContent = g.t + ' · оценка ' + g.m;

  $('res-sub').textContent = sName + ' · '
    + (isRetry
      ? 'работа над ошибками · раунд ' + st.round
      : (st.mode === C.MODES.std ? 'стандартный' : 'продвинутый'))
    + ' · попытка №' + S.loadHist().length
    + ' · в среднем ' + (st.total ? Math.round(r.spent / st.total) : 0) + ' с на вопрос';

  /* ---------- Цепочка раундов ---------- */
  const ch = $('chain');
  if (isRetry && st.chainBase) {
    let html = '<span class="chain-label">Путь ошибок</span>'
      + '<span class="chain-node base">' + st.chainBase.total + '</span>';
    st.chain.forEach((n, i) => {
      html += '<span class="chain-arrow">→</span><span class="chain-node'
        + (n === 0 ? ' zero' : (i === st.chain.length - 1 ? ' last' : '')) + '">' + n + '</span>';
    });
    ch.innerHTML = html;
    ch.style.display = 'flex';
  } else {
    ch.innerHTML = '';
    ch.style.display = 'none';
  }

  /* ---------- Статистика ---------- */
  $('st-correct').innerHTML = r.correct + '<i>/' + st.total + '</i>';
  $('st-wrong').textContent = String(r.wrong);
  $('st-skip').textContent = String(r.skip);
  $('st-time').textContent = U.fmtTime(r.spent);

  /* ---------- Кнопка отработки ошибок ---------- */
  const rb = $('retry-btn');
  if (remaining > 0) {
    rb.style.display = 'inline-flex';
    rb.querySelector('.rb-label').textContent = 'Работа над ошибками · ' + remaining;
  } else {
    rb.style.display = 'none';
  }

  $('res-note').textContent = remaining > 0
    ? '«Работа над ошибками» — новый тест только по неверным и пропущенным вопросам, и так до полной победы. «Пройти ещё раз» начнёт полный билет заново.'
    : (victory
      ? 'Все ошибки отработаны за ' + st.round + ' ' + U.plural(st.round, 'раунд', 'раунда', 'раундов') + ' — цепочка закрыта. Можно начать новый полный билет.'
      : 'Новый билет — новое перемешивание вопросов и ответов. Результат сохранён в истории попыток.');

  /* ---------- Кольцо ---------- */
  const fg = $('ring-fg');
  fg.setAttribute('stroke', 'url(#' + g.grad + ')');
  fg.style.transition = 'none';
  fg.style.strokeDashoffset = String(C.RING.result);
  fg.getBoundingClientRect(); // форсируем reflow, иначе анимации не будет
  fg.style.transition = 'stroke-dashoffset ' + C.UI.resultAnimMs + 'ms cubic-bezier(.22,.9,.3,1)';
  fg.style.strokeDashoffset = (C.RING.result * (1 - r.pct / 100)).toFixed(1);

  /* ---------- Счётчик процента ---------- */
  St.clearPctRaf();
  const t0 = performance.now();
  const stepPct = t => {
    const k = Math.min(1, (t - t0) / C.UI.resultAnimMs);
    const eased = 1 - Math.pow(1 - k, 3);
    $('res-pct').textContent = Math.round(r.pct * eased) + '%';
    if (k < 1) st.pctRaf = requestAnimationFrame(stepPct);
    else st.pctRaf = 0;
  };
  st.pctRaf = requestAnimationFrame(stepPct);

  /* ---------- Штамп ---------- */
  const stamp = $('stamp');
  const passed = victory || r.pct >= C.GRADES.passMin;
  stamp.className = 'stamp ' + (passed ? 'pass' : 'fail');
  stamp.textContent = victory ? 'ВСЁ ВЕРНО' : (passed ? 'ЗАЧТЁНО' : 'НЕ ЗАЧТЁНО');
  UI.replay(stamp, 'show');

  $('expand-all').textContent = 'Раскрыть все';
  renderFilters();
  renderReview();
}

/* ============================================================
   ФИЛЬТРЫ РАЗБОРА
   ============================================================ */
function renderFilters() {
  const r = st.res;
  if (!r) return;
  const defs = [
    ['all', 'Все', st.total],
    ['bad', 'Ошибки', r.wrong],
    ['skip', 'Без ответа', r.skip],
    ['ok', 'Верные', r.correct]
  ];
  $('filters').innerHTML = defs.map(d =>
    '<button type="button" class="fchip' + (st.filter === d[0] ? ' active' : '') + '" data-f="' + d[0] + '">'
    + d[1] + '<i>' + d[2] + '</i></button>'
  ).join('');
}

/* ============================================================
   РАЗБОР БИЛЕТА
   ============================================================ */
function renderReview() {
  const r = st.res;
  if (!r) return;
  const s = St.subj();
  const box = $('review-list');

  const rows = r.items
    .map((it, i) => ({ it: it, i: i }))
    .filter(x => {
      if (st.filter === 'ok') return x.it.ok;
      if (st.filter === 'bad') return !x.it.ok && !x.it.skip;
      if (st.filter === 'skip') return x.it.skip;
      return true;
    });

  if (!rows.length) {
    box.innerHTML = '<div class="rv-empty">' + IC.okc + '<span>Здесь пусто — и это отлично!</span></div>';
    return;
  }

  box.innerHTML = rows.map(x => {
    const it = x.it, q = it.q;
    const tp = St.topicOf(s, q.id);
    const multi = q.c.length > 1;
    const stCls = it.ok ? 'ok' : (it.skip ? 'skip' : 'bad');
    const stTxt = it.ok ? 'Верно' : (it.skip ? 'Без ответа' : 'Ошибка');
    const stIc = it.ok ? IC.check : (it.skip ? IC.minus : IC.x);

    const opts = q.o.map((op, j) => {
      const cor = q.c.includes(j);
      const pick = it.sel.includes(j);
      const cls = 'ro' + (cor ? ' ok' : '') + (pick ? (cor ? ' pick' : ' bad') : '');
      const ic = cor ? IC.check : (pick ? IC.x : IC.dot);
      const tags = (cor ? '<i class="t-ok">верный ответ</i>' : '')
        + (pick ? '<i class="' + (cor ? 't-ok' : 't-bad') + '">ваш ответ</i>' : '');
      return '<div class="' + cls + '"><span class="ro-ic">' + ic + '</span>'
        + '<span class="ro-t' + (q.m ? ' mono' : '') + '">' + U.fmt(op) + '</span>'
        + '<span class="ro-tags">' + tags + '</span></div>';
    }).join('');

    /* Пояснение к спорному ключу — если оно есть в банке */
    const note = q.ex
      ? '<div class="rv-note">' + IC.info + '<div><b>'
        + (q.warn ? 'Спорный ключ — ответ перепроверен' : 'Пояснение к ответу')
        + '</b><span>' + U.esc(q.ex) + '</span>'
        + (q.src ? '<i>Источник: ' + U.esc(q.src) + '</i>' : '') + '</div></div>'
      : '';

    return '<div class="rv' + (st.expandAll ? ' open' : '') + '" data-q="' + x.i + '">'
      + '<button type="button" class="rv-head">'
      + '<span class="rv-num">' + U.pad(x.i + 1) + '</span>'
      + '<span class="rv-status ' + stCls + '">' + stIc + stTxt + '</span>'
      + '<span class="rv-q">' + U.fmt(q.t) + '</span>'
      + '<span class="rv-chev">' + IC.chev + '</span></button>'
      + '<div class="rv-body"><div class="rv-inner">'
      + '<div class="rv-meta">'
      + '<span class="tag topic-tag" style="--tc:' + U.safeColor(tp.color) + '"><i></i>' + U.esc(tp.name) + '</span>'
      + '<span class="tag">' + U.esc(s ? s.code : '') + ' · ' + U.esc(q.k) + '</span>'
      + '<span class="tag dim">Банк №' + q.id + '</span>'
      + (multi ? '<span class="tag multi-tag">несколько ответов</span>' : '')
      + (q.warn ? '<span class="tag warn-tag">спорный ключ</span>' : '')
      + '</div>' + opts + note + '</div></div></div>';
  }).join('');
}

/* ============================================================
   ИСТОРИЯ ПОПЫТОК (стартовый экран)
   ============================================================ */
function renderHistory() {
  const h = S.loadHist();
  const attempt = $('t-attempt');
  if (attempt) attempt.textContent = '#' + (h.length + 1);

  const best = $('hist-best'), list = $('hist-list'), empty = $('hist-empty');
  if (!best || !list || !empty) return;

  if (!h.length) {
    best.style.display = 'none';
    list.innerHTML = '';
    empty.style.display = 'block';
    return;
  }

  empty.style.display = 'none';
  best.style.display = 'inline-flex';

  /* Лучший результат: сначала полные билеты текущего предмета,
     затем любые полные билеты, иначе — всё, что есть. */
  const own = h.filter(x => !x.rt && x.sid === st.sid);
  const full = h.filter(x => !x.rt);
  const src = own.length ? own : (full.length ? full : h);
  best.textContent = 'Лучший результат: ' + Math.max.apply(null, src.map(x => x.p)) + '%';

  list.innerHTML = h.slice(0, C.HISTORY_SHOWN).map(x => {
    const g = gradeOf(x.p);
    const chip = x.rt
      ? '<span class="h-mode retry">Ошибки · Р' + x.rt + '</span>'
      : '<span class="h-mode' + (x.m === C.MODES.adv ? ' adv' : '') + '">'
        + (x.m === C.MODES.adv ? 'Марафон' : 'Стандарт') + '</span>';
    const who = x.u ? ' title="Профиль: ' + U.esc(x.u) + '"' : '';
    return '<div class="hist-row">'
      + '<span class="h-date"' + who + '>' + U.dateStr(x.d) + '</span>'
      + '<span class="h-subj" style="--sc:' + U.safeColor(x.scolor) + '">' + U.esc(x.sname) + '</span>'
      + chip
      + '<span class="h-score ' + g.cls + '">' + x.p + '%</span>'
      + '<span class="h-frac">' + x.c + '/' + x.n + '</span>'
      + '<span class="h-time">' + IC.clock + U.fmtTime(x.s) + '</span>'
      + '<span class="h-to">' + (x.to ? 'таймаут' : '') + '</span></div>';
  }).join('');
}

/* ============================================================
   ПРИВЯЗКА СОБЫТИЙ
   ============================================================ */
function init() {
  const home = $('home-btn');
  if (home) home.addEventListener('click', () => showScreen('start'));

  const filters = $('filters');
  if (filters) filters.addEventListener('click', e => {
    const chip = e.target.closest('.fchip');
    if (!chip) return;
    St.setFilter(chip.dataset.f);
    Sound.play('nav');
    renderFilters();
    renderReview();
  });

  const list = $('review-list');
  if (list) list.addEventListener('click', e => {
    const head = e.target.closest('.rv-head');
    if (head) head.parentElement.classList.toggle('open');
  });

  const expand = $('expand-all');
  if (expand) expand.addEventListener('click', () => {
    const on = St.toggleExpandAll();
    expand.textContent = on ? 'Свернуть все' : 'Раскрыть все';
    Sound.play('nav');
    renderReview();
  });

  /* Стартовый экран перерисован — обновляем историю и номер попытки */
  global.addEventListener('start:render', renderHistory);
}

/* ============================================================
   ЭКСПОРТ
   ============================================================ */
const Results = {
  init: init,
  render: render,
  renderFilters: renderFilters,
  renderReview: renderReview,
  renderHistory: renderHistory,
  gradeOf: gradeOf
};

Object.defineProperty(global, 'Results', {
  value: Object.freeze(Results),
  writable: false,
  configurable: false,
  enumerable: true
});

})(window);