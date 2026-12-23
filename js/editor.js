/* ============================================================
   ЭКЗАМЕН-ТРЕНАЖЁР · js/editor.js
   ------------------------------------------------------------
   Файл 14/30. Подключается после results.js:
   … → sound → ui → subjects → quiz → results → editor

   Редактор банка:
   · выбор предмета, настройки, новый предмет, удаление;
   · список вопросов: поиск, фильтр «один/несколько», сортировка;
   · просмотр, редактирование, дублирование, удаление;
   · черновик вопроса: текст, варианты, отметки верных, ИД,
     моноширинный режим (код);
   · массовое выделение и удаление;
   · отмена последнего удаления (тост «Вернуть»);
   · сброс встроенного предмета к эталону;
   · экспорт предмета в JSON и импорт JSON с полной проверкой.

   Все пользовательские строки проходят U.cleanText / U.esc,
   импорт — U.safeParse + Store.sanitizeQuestion.
   Зависимости: CONFIG, U, IC, Store, State, Sound, UI.
   ============================================================ */
(function (global) {
'use strict';

if (global.Editor) return;
if (!global.CONFIG || !global.U || !global.Store || !global.State || !global.UI) {
  throw new Error('editor.js: подключите config, utils, storage, state и ui раньше');
}

const C = global.CONFIG;
const U = global.U;
const IC = global.IC;
const S = global.Store;
const St = global.State;
const UI = global.UI;
const Sound = global.Sound;
const $ = UI.$;
const ed = St.ed;

/* ---------- Ленивые обращения к соседним модулям ---------- */
function showScreen(name) {
  if (global.App && typeof global.App.showScreen === 'function') global.App.showScreen(name);
}
function refreshStart() {
  if (global.Subjects) global.Subjects.renderStart();
}

/* Привести поля поиска и сортировки к состоянию редактора */
function syncInputs() {
  const search = $('ed-search'), sort = $('ed-sort');
  if (search) search.value = ed.search;
  if (sort) sort.value = ed.sort;
}

/* ============================================================
   ОТКРЫТИЕ И СПИСОК
   ============================================================ */
function open(sid) {
  St.resetEditor(sid);
  syncInputs();
  showScreen('editor');
}

function list() {
  const s = St.edSubj();
  let qs = s ? s.questions.slice() : [];

  const q = ed.search.trim().toLowerCase();
  if (q) qs = qs.filter(x => x.t.toLowerCase().includes(q) || x.o.some(o => o.toLowerCase().includes(q)));

  if (ed.filter === 'single') qs = qs.filter(x => x.c.length === 1);
  if (ed.filter === 'multi') qs = qs.filter(x => x.c.length > 1);

  if (ed.sort === 'num') qs.sort((a, b) => a.id - b.id);
  else if (ed.sort === 'numdesc') qs.sort((a, b) => b.id - a.id);
  else qs.sort((a, b) => a.t.localeCompare(b.t, C.APP.locale));

  return qs;
}

/* ============================================================
   РЕНДЕР
   ============================================================ */
function render() {
  const s = St.edSubj();
  if (!s) return;
  ed.sid = s.id;

  $('ed-subj').innerHTML = S.subjects.map(x =>
    '<option value="' + U.esc(x.id) + '"' + (x.id === s.id ? ' selected' : '') + '>'
    + U.esc(x.name) + ' (' + x.questions.length + ')</option>'
  ).join('');

  $('ed-dot').style.setProperty('--sc', U.safeColor(s.color));
  $('ed-reset').style.display = s.builtin ? 'inline-flex' : 'none';
  $('ed-del-subj').disabled = S.subjects.length <= 1;

  const all = s.questions;
  const single = all.filter(q => q.c.length === 1).length;
  const multi = all.length - single;

  $('ed-filters').innerHTML = [['all', 'Все', all.length], ['single', 'Один ответ', single], ['multi', 'Несколько', multi]]
    .map(d => '<button type="button" class="fchip' + (ed.filter === d[0] ? ' active' : '') + '" data-ef="' + d[0] + '">'
      + d[1] + '<i>' + d[2] + '</i></button>').join('');

  const rows = list();
  $('ed-count').textContent = 'Показано ' + rows.length + ' из ' + all.length;

  const bulk = $('ed-bulk');
  if (ed.sel.size > 0) {
    bulk.classList.add('on');
    $('ed-bulk-n').textContent = 'Выбрано: ' + ed.sel.size;
  } else bulk.classList.remove('on');

  let html = '';
  if (ed.editId === 'new') html += formHtml('new');

  if (!rows.length && ed.editId !== 'new') {
    html += '<div class="ed-empty">' + IC.search + '<span>'
      + (all.length
        ? 'Ничего не найдено — измените поиск или фильтр.'
        : 'В предмете пока нет вопросов. Нажмите «Добавить вопрос» или импортируйте JSON.')
      + '</span></div>';
  }

  html += rows.map(q => {
    const isView = ed.viewId === q.id;
    const isEdit = ed.editId === q.id;
    const open = isView || isEdit;
    const body = isEdit ? formHtml(q.id) : (isView ? viewHtml(q) : '');

    return '<div class="eq' + (open ? ' open' : '') + (isEdit ? ' editing' : '') + '" data-id="' + q.id + '">'
      + '<div class="eq-head" data-head="' + q.id + '">'
      + '<input type="checkbox" class="eq-sel" data-sel="' + q.id + '"' + (ed.sel.has(q.id) ? ' checked' : '')
      + ' aria-label="Выбрать вопрос ' + q.id + '">'
      + '<span class="eq-num">№' + q.id + '</span>'
      + '<span class="eq-type ' + (q.c.length > 1 ? 'multi' : 'one') + '">' + (q.c.length > 1 ? 'несколько' : 'один') + '</span>'
      + '<span class="eq-text">' + U.fmt(q.t) + '</span>'
      + '<span class="eq-actions">'
      + '<button type="button" class="eq-act" data-act="edit" data-id="' + q.id + '" title="Изменить">' + IC.edit + '</button>'
      + '<button type="button" class="eq-act" data-act="dup" data-id="' + q.id + '" title="Дублировать">' + IC.copy + '</button>'
      + '<button type="button" class="eq-act del" data-act="del" data-id="' + q.id + '" title="Удалить">' + IC.trash + '</button>'
      + '</span></div>'
      + '<div class="eq-body"><div class="eq-inner">' + body + '</div></div></div>';
  }).join('');

  $('elist').innerHTML = html;
}

/* ---------- Просмотр вопроса ---------- */
function viewHtml(q) {
  return '<div class="rv-meta" style="margin:4px 0 10px">'
    + '<span class="tag">' + U.esc(q.k) + '</span>'
    + (q.m ? '<span class="tag dim">моноширинные варианты</span>' : '')
    + '<span class="tag dim">верных: ' + q.c.length + '</span></div>'
    + q.o.map((op, j) => {
      const cor = q.c.includes(j);
      return '<div class="ro' + (cor ? ' ok' : '') + '">'
        + '<span class="ro-ic">' + (cor ? IC.check : IC.dot) + '</span>'
        + '<span class="ro-t' + (q.m ? ' mono' : '') + '">' + U.fmt(op) + '</span>'
        + '<span class="ro-tags">' + (cor ? '<i class="t-ok">верный ответ</i>' : '') + '</span></div>';
    }).join('');
}

/* ---------- Форма вопроса ---------- */
function formHtml(id) {
  const d = ed.draft;
  if (!d) return '';
  const isNew = id === 'new';

  const opts = d.opts.map((o, i) =>
    '<div class="eq-optrow">'
    + '<input type="checkbox" class="eq-ok" data-oiok="' + i + '"' + (o.ok ? ' checked' : '')
    + ' title="Верный ответ" aria-label="Верный вариант ' + (i + 1) + '">'
    + '<input type="text" data-oi="' + i + '" value="' + U.esc(o.text) + '" placeholder="Вариант ' + (i + 1)
    + '" maxlength="' + C.LIMITS.text + '" aria-label="Вариант ' + (i + 1) + '">'
    + '<button type="button" class="eq-rm" data-act="delopt" data-oi="' + i + '" title="Убрать вариант">' + IC.x + '</button>'
    + '</div>').join('');

  return '<div class="eq-form">'
    + '<div><label class="eq-label">Текст вопроса</label>'
    + '<textarea data-f="t" maxlength="' + C.LIMITS.text + '" placeholder="Введите формулировку вопроса…">' + U.esc(d.t) + '</textarea></div>'
    + '<div><span class="eq-label">Варианты ответа — отметьте верные галочкой</span>' + opts
    + '<button type="button" class="btn ghost small" data-act="addopt">' + IC.plus + '<span>Добавить вариант</span></button></div>'
    + '<p class="eq-hint">Одна галочка — вопрос с одним верным ответом; несколько — с несколькими (в тесте нужно выбрать все).</p>'
    + '<div class="eq-formfoot">'
    + '<label class="eq-mono"><input type="checkbox" data-f="m"' + (d.m ? ' checked' : '') + '><span>Моноширинные варианты (код)</span></label>'
    + '<span class="eq-kwrap"><span class="eq-label" style="margin:0">ИД</span><select data-f="k">'
    + C.K_SET.map(k => '<option' + (d.k === k ? ' selected' : '') + '>' + k + '</option>').join('')
    + '</select></span>'
    + '<span class="spacer"></span>'
    + '<button type="button" class="btn ghost" data-act="cancel">Отмена</button>'
    + '<button type="button" class="btn primary" data-act="save">' + IC.check
    + '<span>' + (isNew ? 'Добавить вопрос' : 'Сохранить') + '</span></button>'
    + '</div></div>';
}

/* ============================================================
   CRUD ВОПРОСОВ
   ============================================================ */
function startEdit(id) {
  const s = St.edSubj();
  if (!s) return;

  if (id === 'new') {
    ed.draft = St.newDraft();
  } else {
    const q = s.questions.find(x => x.id === id);
    if (!q) return;
    ed.draft = St.draftFrom(q);
  }

  ed.editId = id;
  ed.viewId = null;
  render();

  const ta = document.querySelector('#elist textarea[data-f="t"]');
  if (ta) { ta.focus(); ta.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
}

function saveDraft() {
  const d = ed.draft;
  if (!d) return;

  const t = U.cleanText(d.t, C.LIMITS.text).trim();
  if (!t) { UI.toast('Введите текст вопроса', 'warn'); return; }

  const opts = d.opts.map(o => ({ text: U.cleanText(o.text, C.LIMITS.text).trim(), ok: !!o.ok }));
  if (opts.length < 2 || opts.some(o => !o.text)) {
    UI.toast('Нужно минимум два непустых варианта ответа', 'warn');
    return;
  }

  const c = opts.map((o, i) => o.ok ? i : -1).filter(i => i >= 0);
  if (!c.length) { UI.toast('Отметьте хотя бы один верный вариант', 'warn'); return; }

  const k = C.K_SET.indexOf(d.k) >= 0 ? d.k : C.K_SET[0];
  const s = St.edSubj();
  if (!s) return;

  if (ed.editId === 'new') {
    if (s.questions.length >= C.LIMITS.questions) {
      UI.toast('Достигнут лимит вопросов в предмете', 'warn');
      return;
    }
    const id = St.nextId(s);
    s.questions.push({ id: id, t: t, o: opts.map(o => o.text), c: c, k: k, m: d.m ? 1 : 0 });
    UI.toast('Вопрос №' + id + ' добавлен', 'success');
  } else {
    const q = s.questions.find(x => x.id === ed.editId);
    if (!q) return;
    q.t = t;
    q.o = opts.map(o => o.text);
    q.c = c;
    q.k = k;
    q.m = d.m ? 1 : 0;
    /* Пометки сверки ключа (warn/ex/src) сохраняем как есть */
    UI.toast('Вопрос №' + q.id + ' сохранён', 'success');
  }

  S.saveDB();
  St.clearDraft();
  render();
  refreshStart();
  Sound.play('save');
}

function deleteQ(id) {
  const s = St.edSubj();
  if (!s) return;
  const idx = s.questions.findIndex(x => x.id === id);
  if (idx < 0) return;

  const removed = s.questions.splice(idx, 1)[0];
  St.setUndo({ kind: 'q', sid: s.id, items: [{ q: removed, index: idx }] });

  ed.sel.delete(id);
  if (ed.editId === id) St.clearDraft();
  if (ed.viewId === id) ed.viewId = null;

  S.saveDB();
  render();
  refreshStart();
  Sound.play('del');
  UI.toast('Вопрос №' + id + ' удалён', 'info', 'Вернуть', undo);
}

function duplicateQ(id) {
  const s = St.edSubj();
  if (!s) return;
  const idx = s.questions.findIndex(x => x.id === id);
  if (idx < 0) return;
  if (s.questions.length >= C.LIMITS.questions) {
    UI.toast('Достигнут лимит вопросов в предмете', 'warn');
    return;
  }

  const src = s.questions[idx];
  const cp = Object.assign({}, U.clone(src), { id: St.nextId(s) });
  s.questions.splice(idx + 1, 0, cp);

  S.saveDB();
  render();
  refreshStart();
  Sound.play('save');
  UI.toast('Создана копия — вопрос №' + cp.id, 'success');
}

function bulkDelete() {
  const s = St.edSubj();
  const ids = [...ed.sel];
  if (!s || !ids.length) return;

  UI.confirm(
    'Удалить выбранные?',
    'Будет удалено вопросов: <b>' + ids.length + '</b>. Действие можно отменить сразу после удаления.',
    'Удалить',
    true,
    () => {
      const items = [];
      ids.map(id => s.questions.findIndex(x => x.id === id))
        .filter(i => i >= 0)
        .sort((a, b) => b - a)
        .forEach(i => { items.push({ q: s.questions[i], index: i }); s.questions.splice(i, 1); });

      St.setUndo({ kind: 'q', sid: s.id, items: items });
      St.clearSel();
      St.clearDraft();
      ed.viewId = null;

      S.saveDB();
      render();
      refreshStart();
      Sound.play('del');
      UI.toast('Удалено вопросов: ' + items.length, 'info', 'Вернуть', undo);
    }
  );
}

/* ============================================================
   ОПЕРАЦИИ С ПРЕДМЕТОМ
   ============================================================ */
function resetSubject() {
  const s = St.edSubj();
  if (!s) return;
  const base = S.BUILTIN.find(b => b.id === s.id);
  if (!base) return;

  UI.confirm(
    'Сбросить предмет?',
    'Все изменения в «<b>' + U.esc(s.name) + '</b>» будут заменены исходным банком ('
      + base.questions.length + ' ' + U.plural(base.questions.length, 'вопрос', 'вопроса', 'вопросов') + ').',
    'Сбросить',
    true,
    () => {
      if (!S.resetSubject(s.id)) return;
      ed.viewId = null;
      St.clearDraft();
      St.clearSel();
      render();
      refreshStart();
      UI.toast('Банк предмета восстановлен', 'success');
      Sound.play('save');
    }
  );
}

function deleteSubject() {
  if (S.subjects.length <= 1) { UI.toast('Нельзя удалить единственный предмет', 'warn'); return; }
  const s = St.edSubj();
  if (!s) return;

  UI.confirm(
    'Удалить предмет?',
    '«<b>' + U.esc(s.name) + '</b>» и все его вопросы (' + s.questions.length
      + ') будут удалены. Действие можно отменить сразу после удаления.',
    'Удалить',
    true,
    () => {
      const index = S.db.subjects.findIndex(x => x.id === s.id);
      if (index < 0) return;
      const removed = S.db.subjects.splice(index, 1)[0];

      St.setUndo({ kind: 'subj', items: [{ subject: removed, index: index }] });
      St.syncSubjects();
      St.clearSel();
      St.clearDraft();
      ed.viewId = null;

      S.saveDB();
      render();
      refreshStart();
      Sound.play('del');
      UI.toast('Предмет «' + removed.name + '» удалён', 'info', 'Вернуть', undo);
    }
  );
}

/* ---------- Отмена последнего удаления ---------- */
function undo() {
  const buf = St.takeUndo();
  if (!buf) return;

  if (buf.kind === 'subj') {
    buf.items.forEach(it => {
      S.db.subjects.splice(Math.min(it.index, S.db.subjects.length), 0, it.subject);
    });
  } else {
    const s = S.subjectById(buf.sid);
    if (s) {
      buf.items.slice().sort((a, b) => a.index - b.index).forEach(it => {
        s.questions.splice(Math.min(it.index, s.questions.length), 0, it.q);
      });
    }
  }

  S.saveDB();
  St.syncSubjects();
  refreshStart();
  if (St.state.screen === 'editor') render();
  UI.toast('Восстановлено', 'success');
  Sound.play('save');
}

/* ============================================================
   ЭКСПОРТ / ИМПОРТ
   ============================================================ */
function exportSubject() {
  const s = St.edSubj();
  if (!s) return;

  const data = {
    name: s.name,
    code: s.code,
    color: U.safeColor(s.color),
    topics: (s.topics || []).map(t => ({ name: t.name, a: t.a, b: t.b, color: U.safeColor(t.color) })),
    questions: s.questions.map(q => {
      const out = { t: q.t, o: q.o, c: q.c, k: q.k, m: q.m };
      if (q.warn) out.warn = 1;
      if (q.ex) out.ex = q.ex;
      if (q.src) out.src = q.src;
      return out;
    })
  };

  const ok = UI.downloadText(
    U.fileName(s.name) + '.json',
    JSON.stringify(data, null, C.EXPORT.indent),
    'application/json'
  );

  if (ok) {
    UI.toast('Экспортировано: ' + s.questions.length
      + ' ' + U.plural(s.questions.length, 'вопрос', 'вопроса', 'вопросов'), 'success');
    Sound.play('save');
  }
}

function importFile(file) {
  if (!file) return;
  if (file.size > C.LIMITS.file) { UI.toast('Файл слишком большой (максимум 2 МБ)', 'danger'); return; }

  const rd = new FileReader();

  rd.onload = () => {
    try {
      const data = U.safeParse(String(rd.result));
      let qs, name = null, code = 'БАНК', topics = [];
      let color = C.SUBJECT_COLORS[S.subjects.length % C.SUBJECT_COLORS.length];

      if (Array.isArray(data)) {
        qs = data;
      } else if (data && typeof data === 'object' && Array.isArray(data.questions)) {
        qs = data.questions;
        name = data.name;
        code = data.code;
        color = data.color;
        topics = data.topics;
      } else throw new Error('bad');

      if (qs.length > C.LIMITS.questions) throw new Error('many');

      const clean = [];
      qs.forEach((q, i) => {
        const sq = S.sanitizeQuestion(q, i + 1);
        if (!sq) throw new Error('q');
        clean.push(sq);
      });
      if (!clean.length) throw new Error('empty');

      if (name) {
        /* Новый предмет из файла */
        if (S.subjects.length >= C.LIMITS.subjects) throw new Error('limit');

        const raw = {
          id: U.newId(),
          name: U.cleanText(name, C.LIMITS.name).trim() || 'Импорт',
          code: U.cleanText(code, C.LIMITS.code).trim() || 'БАНК',
          color: U.safeColor(color),
          builtin: false,
          topics: Array.isArray(topics) ? topics : [],
          questions: clean.map((q, i) => Object.assign({}, q, { id: i + 1 }))
        };
        const sub = S.sanitizeSubject(raw);
        if (!sub) throw new Error('bad');

        S.db.subjects.push(sub);
        S.saveDB();
        St.resetEditor(sub.id);
        syncInputs();
        render();
        refreshStart();
        UI.toast('Файл проверен. Импортирован предмет: ' + clean.length
          + ' ' + U.plural(clean.length, 'вопрос', 'вопроса', 'вопросов'), 'success');
      } else {
        /* Добавление в текущий предмет */
        const s = St.edSubj();
        if (!s) throw new Error('bad');
        if (s.questions.length + clean.length > C.LIMITS.questions) throw new Error('limit');

        let nid = St.nextId(s);
        clean.forEach(q => { s.questions.push(Object.assign({}, q, { id: nid++ })); });

        S.saveDB();
        render();
        refreshStart();
        UI.toast('Файл проверен. Добавлено: ' + clean.length
          + ' ' + U.plural(clean.length, 'вопрос', 'вопроса', 'вопросов'), 'success');
      }

      Sound.play('save');
    } catch (e) {
      UI.toast('Импорт отклонён: неверный или небезопасный формат JSON', 'danger');
    }
  };

  rd.onerror = () => UI.toast('Не удалось прочитать файл', 'danger');
  rd.readAsText(file);
}

/* ============================================================
   ПРИВЯЗКА СОБЫТИЙ
   ============================================================ */
function init() {
  const back = $('ed-back');
  if (back) back.addEventListener('click', () => showScreen('start'));

  const subj = $('ed-subj');
  if (subj) subj.addEventListener('change', e => {
    ed.sid = e.target.value;
    St.clearSel();
    St.clearDraft();
    ed.viewId = null;
    render();
  });

  const settings = $('ed-settings'), newSubj = $('ed-new-subj');
  if (settings) settings.addEventListener('click', () => global.Subjects.openSubjectModal(ed.sid));
  if (newSubj) newSubj.addEventListener('click', () => global.Subjects.openSubjectModal(null));

  const add = $('ed-add'), exp = $('ed-export'), imp = $('ed-import'), file = $('ed-file');
  if (add) add.addEventListener('click', () => startEdit('new'));
  if (exp) exp.addEventListener('click', exportSubject);
  if (imp && file) imp.addEventListener('click', () => file.click());
  if (file) file.addEventListener('change', e => {
    const f = e.target.files[0];
    if (f) importFile(f);
    e.target.value = '';
  });

  const reset = $('ed-reset'), delSubj = $('ed-del-subj');
  if (reset) reset.addEventListener('click', resetSubject);
  if (delSubj) delSubj.addEventListener('click', deleteSubject);

  const search = $('ed-search'), sort = $('ed-sort'), filters = $('ed-filters');
  if (search) search.addEventListener('input', e => {
    ed.search = U.cleanText(e.target.value, C.LIMITS.search);
    render();
  });
  if (sort) sort.addEventListener('change', e => { ed.sort = e.target.value; render(); });
  if (filters) filters.addEventListener('click', e => {
    const ch = e.target.closest('.fchip');
    if (!ch) return;
    ed.filter = ch.dataset.ef;
    Sound.play('nav');
    render();
  });

  const selAll = $('ed-sel-all'), selNone = $('ed-sel-none'), bulkDel = $('ed-bulk-del');
  if (selAll) selAll.addEventListener('click', () => { St.selectIds(list().map(q => q.id)); render(); });
  if (selNone) selNone.addEventListener('click', () => { St.clearSel(); render(); });
  if (bulkDel) bulkDel.addEventListener('click', bulkDelete);

  const elist = $('elist');
  if (!elist) return;

  /* ---------- Клики по списку ---------- */
  elist.addEventListener('click', e => {
    const act = e.target.closest('[data-act]');
    if (act) {
      const a = act.dataset.act;
      if (a === 'edit') startEdit(+act.dataset.id);
      else if (a === 'dup') duplicateQ(+act.dataset.id);
      else if (a === 'del') deleteQ(+act.dataset.id);
      else if (a === 'save') saveDraft();
      else if (a === 'cancel') { St.clearDraft(); render(); }
      else if (a === 'addopt') {
        if (!ed.draft) return;
        if (ed.draft.opts.length >= C.LIMITS.options) {
          UI.toast('Максимум ' + C.LIMITS.options + ' вариантов', 'warn');
          return;
        }
        ed.draft.opts.push({ text: '', ok: false });
        render();
        const ins = document.querySelectorAll('#elist input[data-oi]');
        if (ins.length) ins[ins.length - 1].focus();
      } else if (a === 'delopt') {
        if (!ed.draft) return;
        if (ed.draft.opts.length <= 2) { UI.toast('Нужно минимум два варианта', 'warn'); return; }
        ed.draft.opts.splice(+act.dataset.oi, 1);
        render();
      }
      return;
    }

    if (e.target.closest('.eq-sel')) return;

    const head = e.target.closest('.eq-head');
    if (head) {
      const id = +head.dataset.head;
      ed.viewId = ed.viewId === id ? null : id;
      render();
    }
  });

  /* ---------- Чекбоксы и селекты ---------- */
  elist.addEventListener('change', e => {
    const t = e.target;

    if (t.classList.contains('eq-sel')) {
      St.toggleSel(+t.dataset.sel, t.checked);
      const bulk = $('ed-bulk');
      if (ed.sel.size > 0) {
        bulk.classList.add('on');
        $('ed-bulk-n').textContent = 'Выбрано: ' + ed.sel.size;
      } else bulk.classList.remove('on');
      return;
    }

    if (!ed.draft) return;
    if (t.dataset.oiok !== undefined) { ed.draft.opts[+t.dataset.oiok].ok = t.checked; return; }
    if (t.dataset.f === 'm') { ed.draft.m = t.checked; return; }
    if (t.dataset.f === 'k') { ed.draft.k = t.value; }
  });

  /* ---------- Ввод текста ---------- */
  elist.addEventListener('input', e => {
    if (!ed.draft) return;
    const t = e.target;
    if (t.dataset.f === 't') { ed.draft.t = t.value; return; }
    if (t.dataset.oi !== undefined) { ed.draft.opts[+t.dataset.oi].text = t.value; }
  });
}

/* ============================================================
   ЭКСПОРТ
   ============================================================ */
const Editor = {
  init: init,
  open: open,
  render: render,
  list: list,
  syncInputs: syncInputs,
  startEdit: startEdit,
  saveDraft: saveDraft,
  deleteQ: deleteQ,
  duplicateQ: duplicateQ,
  bulkDelete: bulkDelete,
  resetSubject: resetSubject,
  deleteSubject: deleteSubject,
  undo: undo,
  exportSubject: exportSubject,
  importFile: importFile
};

Object.defineProperty(global, 'Editor', {
  value: Object.freeze(Editor),
  writable: false,
  configurable: false,
  enumerable: true
});

})(window);