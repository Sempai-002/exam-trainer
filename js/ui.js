/* ============================================================
   ЭКЗАМЕН-ТРЕНАЖЁР · js/ui.js
   ------------------------------------------------------------
   Файл 10/30. Подключается после sound.js:
   config → utils → icons → data → storage → state → sound → ui

   Общий слой интерфейса:
   · $ / $$ — короткие селекторы;
   · toast — уведомления с кнопкой действия («Вернуть»),
     паузой при наведении и лимитом одновременных;
   · confirm — модалка подтверждения с колбэком;
   · openModal / closeModal — фокус-ловушка, Escape, клик по
     подложке, блокировка прокрутки, возврат фокуса;
   · replay / bump — перезапуск CSS-анимаций;
   · downloadText — выгрузка файла (экспорт JSON).

   Слушает 'store:error' и 'sound:changed' — сообщает пользователю
   о проблемах записи и переключении звука.
   Зависимости: CONFIG, U, IC, State, Sound.
   ============================================================ */
(function (global) {
'use strict';

if (global.UI) return;
if (!global.CONFIG || !global.U || !global.IC) {
  throw new Error('ui.js: подключите config.js, utils.js и icons.js перед ui.js');
}

const C = global.CONFIG;
const U = global.U;
const IC = global.IC;

/* ---------- Селекторы ---------- */
const $ = id => document.getElementById(id);
const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),' +
  'select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

/* ============================================================
   ТОСТЫ
   ============================================================ */
const timers = new Map();

function clearTimers(el) {
  const t = timers.get(el);
  if (t) { clearTimeout(t.t1); clearTimeout(t.t2); timers.delete(el); }
}

function removeNow(el) {
  if (!el) return;
  clearTimers(el);
  el.remove();
}

function dismiss(el) {
  if (!el || !el.isConnected) return;
  clearTimers(el);
  el.classList.add('out');
  const t2 = setTimeout(() => { timers.delete(el); el.remove(); }, C.UI.toastOutMs);
  timers.set(el, { t1: 0, t2: t2 });
}

/* toast(текст, тип, подпись кнопки, колбэк кнопки)
   тип: info | success | warn | danger */
function toast(msg, kind, action, cb) {
  const box = $('toasts');
  if (!box) return null;

  const k = ['info', 'success', 'warn', 'danger'].indexOf(kind) >= 0 ? kind : 'info';
  while (box.children.length >= C.UI.toastMax) removeNow(box.firstElementChild);

  const el = document.createElement('div');
  el.className = 'toast ' + k;
  el.setAttribute('role', 'status');

  const icon = k === 'success' ? IC.okc : (k === 'info' ? IC.info : IC.alert);
  el.innerHTML = icon + '<span>' + U.esc(msg) + '</span>';

  if (action) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'toast-act';
    btn.textContent = String(action);
    btn.addEventListener('click', () => {
      try { if (typeof cb === 'function') cb(); }
      finally { removeNow(el); }
    });
    el.appendChild(btn);
  }

  box.appendChild(el);

  const life = action ? C.UI.toastActionMs : C.UI.toastMs;
  const t1 = setTimeout(() => dismiss(el), life);
  timers.set(el, { t1: t1, t2: 0 });

  /* Наведение приостанавливает исчезновение — успеть нажать «Вернуть» */
  el.addEventListener('mouseenter', () => {
    const t = timers.get(el);
    if (t) { clearTimeout(t.t1); t.t1 = 0; }
  });
  el.addEventListener('mouseleave', () => {
    const t = timers.get(el);
    if (t && !t.t2) t.t1 = setTimeout(() => dismiss(el), 1600);
  });

  return el;
}

/* ============================================================
   МОДАЛЬНЫЕ ОКНА
   ============================================================ */
let scrollLocks = 0;
let lastFocus = null;

function lockScroll() {
  scrollLocks++;
  if (scrollLocks === 1) document.body.style.overflow = 'hidden';
}

function unlockScroll() {
  scrollLocks = Math.max(0, scrollLocks - 1);
  if (scrollLocks === 0) document.body.style.overflow = '';
}

function isOpen(id) {
  const el = $(id);
  return !!el && !el.classList.contains('hidden');
}

function anyModalOpen() {
  return !!document.querySelector('.modal-wrap:not(.hidden)');
}

/* Открыть модалку. focusSel — селектор элемента для фокуса. */
function openModal(id, focusSel) {
  const wrap = $(id);
  if (!wrap || isOpen(id)) return false;

  lastFocus = document.activeElement;
  wrap.classList.remove('hidden');
  lockScroll();

  setTimeout(() => {
    const target = (focusSel && wrap.querySelector(focusSel)) || wrap.querySelector(FOCUSABLE);
    if (target) target.focus();
  }, C.UI.focusDelayMs);

  return true;
}

function closeModal(id) {
  const wrap = $(id);
  if (!wrap || !isOpen(id)) return false;

  wrap.classList.add('hidden');
  unlockScroll();

  if (lastFocus && lastFocus.isConnected && typeof lastFocus.focus === 'function') {
    lastFocus.focus();
  }
  lastFocus = null;

  /* Владелец модалки сбрасывает своё состояние по этому событию */
  try {
    global.dispatchEvent(new CustomEvent('modal:closed', { detail: { id: id } }));
  } catch (e) { /* noop */ }

  return true;
}

function closeAllModals() {
  $$('.modal-wrap:not(.hidden)').forEach(w => closeModal(w.id));
}

/* ---------- Подтверждение ---------- */
let confirmCb = null;

function confirm(title, html, okLabel, danger, cb) {
  const t = $('modal-title'), p = $('modal-text'), ok = $('modal-ok');
  if (!t || !p || !ok) { if (typeof cb === 'function') cb(); return; }

  t.textContent = String(title);
  p.innerHTML = String(html); // разметка формируется только доверенным кодом через U.esc
  ok.textContent = String(okLabel || 'Подтвердить');
  ok.className = 'btn ' + (danger ? 'dangerbtn' : 'primary finish');

  confirmCb = typeof cb === 'function' ? cb : null;
  openModal('modal', '#modal-cancel');
}

function closeConfirm() {
  confirmCb = null;
  closeModal('modal');
}

function bindConfirm() {
  const ok = $('modal-ok'), cancel = $('modal-cancel'), wrap = $('modal');
  if (ok) ok.addEventListener('click', () => {
    const cb = confirmCb;
    confirmCb = null;
    closeModal('modal');
    if (cb) cb();
  });
  if (cancel) cancel.addEventListener('click', closeConfirm);
  if (wrap) wrap.addEventListener('click', e => { if (e.target === wrap) closeConfirm(); });
}

/* Подложка любой модалки закрывает её */
function bindBackdrops() {
  $$('.modal-wrap').forEach(wrap => {
    if (wrap.id === 'modal') return; // уже обработано в bindConfirm
    wrap.addEventListener('click', e => { if (e.target === wrap) closeModal(wrap.id); });
  });
}

/* ---------- Клавиатура: Escape и ловушка Tab ---------- */
document.addEventListener('keydown', e => {
  const wrap = document.querySelector('.modal-wrap:not(.hidden)');
  if (!wrap) return;

  if (e.key === 'Escape') {
    e.preventDefault();
    if (wrap.id === 'modal') closeConfirm(); else closeModal(wrap.id);
    return;
  }

  if (e.key !== 'Tab') return;
  const items = $$(FOCUSABLE, wrap).filter(el => el.offsetParent !== null);
  if (!items.length) return;

  const first = items[0], last = items[items.length - 1];
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault(); last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault(); first.focus();
  }
});

/* ============================================================
   АНИМАЦИИ И ПРОКРУТКА
   ============================================================ */

/* Перезапуск CSS-анимации: снять классы, форсировать reflow, вернуть */
function replay(el, ...classes) {
  if (!el) return;
  el.classList.remove(...classes);
  void el.offsetWidth;
  if (classes.length) el.classList.add(...classes);
}

/* Покачивание билета при смене настроек */
function bump(el) {
  if (!el) return;
  replay(el, 'bump');
  setTimeout(() => el.classList.remove('bump'), C.UI.bumpMs);
}

/* Наверх, только если страница уже прокручена */
function scrollTopIfNeeded() {
  if (global.scrollY > C.UI.scrollResetPx) {
    global.scrollTo({ top: 0, behavior: 'smooth' });
  }
}

/* Иконка в конкретный узел */
function setIcon(el, name) {
  if (el && Object.prototype.hasOwnProperty.call(IC, name)) el.innerHTML = IC[name];
}

/* ============================================================
   ВЫГРУЗКА ФАЙЛА
   ============================================================ */
function downloadText(filename, text, mime) {
  try {
    const blob = new Blob([String(text)], { type: mime || 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = String(filename);
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), C.EXPORT.revokeMs);
    return true;
  } catch (e) {
    toast('Браузер заблокировал сохранение файла', 'danger');
    return false;
  }
}

/* ============================================================
   СОБЫТИЯ ДРУГИХ СЛОЁВ
   ============================================================ */
global.addEventListener('store:error', e => {
  const d = (e && e.detail) || {};
  toast(d.message || 'Ошибка хранилища', d.kind || 'danger');
});

global.addEventListener('sound:changed', e => {
  const on = !!(e && e.detail && e.detail.on);
  toast(on ? 'Звук включён' : 'Звук выключен', 'info');
});

/* ============================================================
   ИНИЦИАЛИЗАЦИЯ И ЭКСПОРТ
   ============================================================ */
function init() {
  bindConfirm();
  bindBackdrops();
}

const UI = {
  $: $,
  $$: $$,
  init: init,

  toast: toast,
  dismissToast: dismiss,

  confirm: confirm,
  closeConfirm: closeConfirm,
  openModal: openModal,
  closeModal: closeModal,
  closeAllModals: closeAllModals,
  anyModalOpen: anyModalOpen,
  isModalOpen: isOpen,

  replay: replay,
  bump: bump,
  scrollTopIfNeeded: scrollTopIfNeeded,
  setIcon: setIcon,
  paint: global.paintIcons,

  downloadText: downloadText
};

Object.defineProperty(global, 'UI', {
  value: Object.freeze(UI),
  writable: false,
  configurable: false,
  enumerable: true
});

/* Короткий глобальный селектор — как в исходной версии */
if (!global.$) {
  Object.defineProperty(global, '$', {
    value: $, writable: false, configurable: false, enumerable: true
  });
}

})(window);