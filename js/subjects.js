/* ============================================================
   ЭКЗАМЕН-ТРЕНАЖЁР · js/subjects.js
   ------------------------------------------------------------
   Файл 11/30. Подключается после ui.js:
   config → utils → icons → data → storage → state → sound → ui
   → subjects

   Стартовый экран:
   · карточки предметов + кнопка «Новый предмет»;
   · выбор предмета, режимы (стандарт / марафон), переключатель
     мгновенного показа ответов;
   · билет: название, счётчики, время, штамп, попытка;
   · чипы тем с количеством вопросов;
   · модалка предмета: название, код, цвет (создание/настройки).

   История попыток на старте рендерится results.js по событию
   'start:render'. Редактор вызывается лениво (Editor.open) —
   к моменту клика все скрипты уже загружены.
   Зависимости: CONFIG, U, IC, Store, State, Sound, UI.
   ============================================================ */
(function (global) {
'use strict';

if (global.Subjects) return;
if (!global.CONFIG || !global.U || !global.Store || !global.State || !global.UI) {
  throw new Error('subjects.js: подключите config, utils, storage, state и ui раньше');
}

const C = global.CONFIG;
const U = global.U;
const IC = global.IC;
const S = global.Store;
const St = global.State;
const $ = global.UI.$;

/* id предмета в модалке: null — создание, строка — настройки */
let smEdit = null;

/* ---------- Сигнал смежным модулям ----------
   results.js перерисует историю, когда её блок существует. */
function emitStartRender() {
  try {
    global.dispatchEvent(new CustomEvent('start:render'));
  } catch (e) { /* среда без CustomEvent */ }
}

/* ============================================================
   КАРТОЧКИ ПРЕДМЕТОВ
   ============================================================ */
function renderSubjects() {
  const box = $('subjects');
  if (!box) return;

  const list = S.subjects;
  const full = list.length >= C.LIMITS.subjects;

  box.innerHTML = list.map(s => {
    const n = s.questions.length;
    const multi = s.questions.filter(q => q.c.length > 1).length;
    const col = U.safeColor(s.color);
    const active = s.id === St.state.sid;
    return '<div class="subj-card' + (active ? ' active' : '') + '" data-sid="' + U.esc(s.id) + '" style="--sc:' + col + '" role="radio" aria-checked="' + active + '" tabindex="0">'
      + '<div class="subj-name">' + U.esc(s.name) + '</div>'
      + '<div class="subj-meta"><span class="code">' + U.esc(s.code) + '</span><span>' + n + ' ' + U.plural(n, 'вопрос', 'вопроса', 'вопросов') + '</span><span>' + multi + ' multi</span></div>'
      + '<span class="subj-check">' + IC.check + '</span>'
      + '<button type="button" class="subj-edit" data-edit="' + U.esc(s.id) + '" title="Редактировать предмет" aria-label="Редактировать ' + U.esc(s.name) + '">' + IC.edit + '</button></div>';
  }).join('')
  + '<button type="button" class="subj-new" id="new-subj-btn"' + (full ? ' disabled title="Достигнут лимит предметов"' : '') + '>' + IC.plus + '<span>Новый предмет</span></button>';

  const badge = $('top-badge');
  if (badge) badge.textContent = 'БАНК · ' + list.length + ' ' + U.plural(list.length, 'ПРЕДМЕТ', 'ПРЕДМЕТА', 'ПРЕДМЕТОВ');
}

function selectSubject(sid) {
  if (!St.setSubject(sid)) return;
  renderSubjects();
  applySettings();
  renderTopics();
  emitStartRender();
  global.Sound.play('nav');
  global.UI.bump($('ticket'));
}

/* ============================================================
   НАСТРОЙКИ И БИЛЕТ
   ============================================================ */
function syncModeCards() {
  [C.MODES.std, C.MODES.adv].forEach(m => {
    const el = $('mode-' + m);
    if (!el) return;
    const on = St.state.mode === m;
    el.classList.toggle('active', on);
    el.setAttribute('aria-checked', String(on));
  });
}

function applySettings() {
  const s = St.subj();
  if (!s) return;

  const n = s.questions.length;
  const std = St.modeCount(C.MODES.std);
  const adv = St.modeCount(C.MODES.adv);
  const cnt = St.modeCount(St.state.mode);
  const col = U.safeColor(s.color);
  const isStd = St.state.mode === C.MODES.std;

  $('subj-title').textContent = s.name;
  $('overline').textContent = 'ТРЕНАЖЁР · ' + s.code + ' · ' + n + ' '
    + U.plural(n, 'ВОПРОС', 'ВОПРОСА', 'ВОПРОСОВ').toUpperCase()
    + (s.id === 'it' && s.builtin ? ' · ОФИЦИАЛЬНЫЙ КЛЮЧ' : '');

  $('t-title').textContent = s.name;
  const stamp = $('t-stamp');
  stamp.textContent = s.code;
  stamp.style.color = col;
  stamp.style.borderColor = col;
  $('t-count').innerHTML = cnt + ' <i>/ ' + n + '</i>';
  $('t-time').textContent = U.fmtTime(cnt * 60);
  $('t-mode').textContent = C.MODES.labels[St.state.mode];
  $('t-fb').textContent = St.state.feedback ? 'включён' : 'выключен';

  $('hs-count').textContent = String(cnt);
  $('hs-time').textContent = U.fmtTime(cnt * 60);

  $('std-num').textContent = String(std);
  $('adv-num').textContent = String(adv);
  $('std-meta').textContent = std + ' ' + U.plural(std, 'ВОПРОС', 'ВОПРОСА', 'ВОПРОСОВ').toUpperCase() + ' · ' + U.fmtTime(std * 60);
  $('adv-meta').textContent = adv + ' ' + U.plural(adv, 'ВОПРОС', 'ВОПРОСА', 'ВОПРОСОВ').toUpperCase() + ' · ' + U.fmtTime(adv * 60);

  $('lead-text').innerHTML = n === 0
    ? 'В предмете «<b>' + U.esc(s.name) + '</b>» пока нет вопросов. Откройте редактор банка и добавьте их — или импортируйте готовый JSON.'
    : (isStd
      ? 'Билет по предмету «<b>' + U.esc(s.name) + '</b>»: <b>' + std + ' ' + U.plural(std, 'вопрос', 'вопроса', 'вопросов') + '</b> и <b>' + U.fmtTime(std * 60) + '</b> на всё. Вопросы и варианты перемешиваются при каждом запуске.'
      : 'Марафон по предмету «<b>' + U.esc(s.name) + '</b>»: <b>все ' + adv + ' ' + U.plural(adv, 'вопрос', 'вопроса', 'вопросов') + '</b> за <b>' + U.fmtTime(adv * 60) + '</b>. Полная проверка знаний.');

  $('fb-switch').checked = St.state.feedback;
  $('cfg-summary').textContent = n === 0
    ? 'Нет вопросов — добавьте их в редакторе'
    : s.name + ' · ' + cnt + ' ' + U.plural(cnt, 'вопрос', 'вопроса', 'вопросов') + ' · ' + U.fmtTime(cnt * 60)
      + ' · ответы ' + (St.state.feedback ? 'сразу после ответа' : 'в разборе после теста');

  $('key-note').innerHTML = (s.id === 'it' && s.builtin)
    ? IC.okc + '<span><b>Ключ полностью синхронизирован с официальным блоком вопросов</b> (версия с пометками «верно»): ответы, формулировки и число верных вариантов — точно как в вашем тесте, включая нюансы №4, 52, 98, 107, 147 и 152.</span>'
    : ((s.id === 'pis' && s.builtin)
      ? IC.okc + '<span><b>Ключ сверен по шести студенческим пакам и Quizlet.</b> 108 вопросов без повторов; спорные места (№25, 39, 48, 57, 78, 87) перепроверены по реальному пробному тесту.</span>'
      : IC.edit + '<span><b>Свой банк.</b> Вопросы этого предмета можно редактировать, добавлять и удалять в редакторе банка. Исходные предметы всегда можно сбросить к эталону.</span>');

  const dis = n === 0;
  $('start-btn').disabled = dis;
  $('settings-start').disabled = dis;
}

function setMode(m) {
  if (!St.setMode(m)) return;
  syncModeCards();
  applySettings();
  global.Sound.play('nav');
  global.UI.bump($('ticket'));
}

function setFeedback(v) {
  St.setFeedback(v);
  applySettings();
  global.Sound.play(v ? 'pick' : 'unpick');
  global.UI.bump($('ticket'));
}

/* ============================================================
   ТЕМЫ
   ============================================================ */
function renderTopics() {
  const wrap = $('topics-wrap');
  if (!wrap) return;
  const s = St.subj();
  if (!s || !s.topics || !s.topics.length) { wrap.style.display = 'none'; return; }

  wrap.style.display = 'block';
  $('topics').innerHTML = s.topics.map(t => {
    const cnt = s.questions.filter(q => q.id >= t.a && q.id <= t.b).length;
    return '<span class="topic-chip" style="--tc:' + U.safeColor(t.color) + '"><i></i>' + U.esc(t.name) + '<b>' + cnt + '</b></span>';
  }).join('');
}

/* Полный рендер стартового экрана (вызывает app.js при показе) */
function renderStart() {
  syncModeCards();
  renderSubjects();
  applySettings();
  renderTopics();
  emitStartRender();
}

/* ============================================================
   МОДАЛКА ПРЕДМЕТА
   ============================================================ */
function openSubjectModal(sid) {
  smEdit = sid || null;
  const s = sid ? S.subjectById(sid) : null;

  $('sm-title').textContent = s ? 'Настройки предмета' : 'Новый предмет';
  $('sm-name').value = s ? s.name : '';
  $('sm-code').value = s ? (s.code || '') : '';

  const cur = s ? U.safeColor(s.color) : C.SUBJECT_COLORS[S.subjects.length % C.SUBJECT_COLORS.length];
  $('sm-colors').innerHTML = C.SUBJECT_COLORS.map(c =>
    '<label class="sm-color' + (c === cur ? ' checked' : '') + '" style="--c:' + c + '">'
    + '<input type="radio" name="smcolor" value="' + c + '"' + (c === cur ? ' checked' : '') + '><i></i></label>'
  ).join('');

  global.UI.openModal('smodal', '#sm-name');
}

function saveSubjectModal() {
  const name = U.cleanText($('sm-name').value, C.LIMITS.name).trim();
  if (!name) {
    global.UI.toast('Введите название предмета', 'warn');
    $('sm-name').focus();
    return;
  }
  const code = U.cleanText($('sm-code').value, C.LIMITS.code).trim() || 'БАНК';
  const r = document.querySelector('input[name=smcolor]:checked');
  const color = U.safeColor(r ? r.value : C.SUBJECT_COLORS[0]);

  if (smEdit) {
    const s = S.subjectById(smEdit);
    if (!s) return;
    s.name = name;
    s.code = code;
    s.color = color;
    S.saveDB();
    global.UI.closeModal('smodal');
    renderSubjects();
    applySettings();
    renderTopics();
    emitStartRender();
    if (St.state.screen === 'editor' && global.Editor) global.Editor.render();
    global.UI.toast('Предмет обновлён', 'success');
    global.Sound.play('save');
  } else {
    if (S.subjects.length >= C.LIMITS.subjects) {
      global.UI.toast('Достигнут лимит предметов', 'warn');
      return;
    }
    const id = U.newId();
    S.db.subjects.push({ id: id, name: name, code: code, color: color, builtin: false, topics: [], questions: [] });
    S.saveDB();
    global.UI.closeModal('smodal');
    selectSubject(id);
    if (global.Editor) global.Editor.open(id);
    global.UI.toast('Предмет создан — добавьте вопросы', 'success');
    global.Sound.play('save');
  }
}

/* ============================================================
   ПРИВЯЗКА СОБЫТИЙ
   ============================================================ */
function init() {
  /* Карточки предметов: клик и клавиатура */
  const box = $('subjects');
  if (box) {
    box.addEventListener('click', e => {
      const edBtn = e.target.closest('.subj-edit');
      if (edBtn) { e.stopPropagation(); openSubjectModal(edBtn.dataset.edit); return; }
      if (e.target.closest('#new-subj-btn')) { openSubjectModal(null); return; }
      const card = e.target.closest('.subj-card');
      if (card) selectSubject(card.dataset.sid);
    });
    box.addEventListener('keydown', e => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('subj-card')) {
        e.preventDefault();
        selectSubject(e.target.dataset.sid);
      }
    });
  }

  /* Режимы и мгновенные ответы */
  const std = $('mode-std'), adv = $('mode-adv'), fb = $('fb-switch');
  if (std) std.addEventListener('click', () => setMode(C.MODES.std));
  if (adv) adv.addEventListener('click', () => setMode(C.MODES.adv));
  if (fb) fb.addEventListener('change', e => setFeedback(e.target.checked));

  /* Модалка предмета */
  const save = $('sm-save'), cancel = $('sm-cancel'), colors = $('sm-colors');
  if (save) save.addEventListener('click', saveSubjectModal);
  if (cancel) cancel.addEventListener('click', () => global.UI.closeModal('smodal'));
  if (colors) colors.addEventListener('change', () => {
    document.querySelectorAll('.sm-color').forEach(l => {
      const inp = l.querySelector('input');
      l.classList.toggle('checked', !!(inp && inp.checked));
    });
  });

  /* Сброс контекста модалки после любого закрытия (Escape, подложка) */
  global.addEventListener('modal:closed', e => {
    if (e.detail && e.detail.id === 'smodal') smEdit = null;
  });
}

/* ============================================================
   ЭКСПОРТ
   ============================================================ */
const Subjects = {
  init: init,
  renderStart: renderStart,
  renderSubjects: renderSubjects,
  renderTopics: renderTopics,
  applySettings: applySettings,
  syncModeCards: syncModeCards,
  selectSubject: selectSubject,
  setMode: setMode,
  setFeedback: setFeedback,
  openSubjectModal: openSubjectModal,
  saveSubjectModal: saveSubjectModal
};

Object.defineProperty(global, 'Subjects', {
  value: Object.freeze(Subjects),
  writable: false,
  configurable: false,
  enumerable: true
});

})(window);