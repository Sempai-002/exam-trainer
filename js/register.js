/* ============================================================
   ЭКЗАМЕН-ТРЕНАЖЁР · js/register.js
   ------------------------------------------------------------
   Файл 17/30. Последний скрипт register.html:
   config → utils → icons → storage → sound → ui → background
   → register
   Страница профиля, два режима:
   · создание — профиля нет (app.js редиректит сюда);
   · редактирование — профиль есть (клик по чипу в шапке).
   Имя и группа, цвет из палитры, живой предпросмотр аватара,
   опциональный PIN: 4–8 цифр, повтор, показ/скрытие, в хранилище
   только SHA-256(соль+PIN). В режиме редактирования пустые поля
   PIN сохраняют текущий, выключенный тумблер — снимает защиту.
   После сохранения — сессионная разблокировка и переход в index.
   Контракт разметки register.html:
   · canvas#net, #toasts, #modal (confirm: #modal-title,
     #modal-text, #modal-ok, #modal-cancel), кнопка #sound-btn;
   · герой: #reg-h1, #reg-lead;
   · карточка #reg-card: #reg-title, #reg-sub,
     предпросмотр #reg-preview → #reg-avatar, #reg-pv-name,
     #reg-pv-group, #reg-pv-pin (чип с data-ic="lock");
   · form#reg-form: #reg-name + #reg-name-n, #reg-group +
     #reg-group-n, #reg-colors (свотчи рисует модуль),
     тумблер #reg-pin-on, блок #pin-fields.hidden →
     #reg-pin + #reg-eye1, #reg-pin2 + #reg-eye2,
     #pin-hint, #pin-match;
   · #reg-meta (даты, только редактирование),
     #reg-cancel.hidden, #reg-save (submit) → .i +
     #reg-save-label, #reg-danger.hidden → #reg-delete.
   CSS-хуки: #reg-card.shake, input.bad, .dim, .pin-match.ok/.bad,
   .btn.ok, свотчи — общие .sm-color из components.css.
   Зависимости: CONFIG, U, IC, Store, Sound, UI, Background.
   ============================================================ */
(function (global) {
  'use strict';

  if (global.Register) return;

  const NEED = ['CONFIG', 'U', 'IC', 'Store', 'Sound', 'UI', 'Background'];
  const missing = NEED.filter(n => !global[n]);
  if (missing.length) {
    throw new Error('register.js: не загружены модули: ' + missing.join(', ') +
      '. Проверьте порядок <script> в register.html.');
  }

  const C = global.CONFIG;
  const U = global.U;
  const IC = global.IC;
  const S = global.Store;
  const Sound = global.Sound;
  const UI = global.UI;
  const $ = UI.$;
  const doc = document;

  /* Пауза между успехом и переходом — пользователь видит «Готово» */
  const GO_MS = 750;
  /* Тот же ключ сессии, что в app.js: значение — хэш PIN */
  const OK_KEY = C.STORAGE.profile + '_ok';

  let inited = false;
  let profile = null;
  let editMode = false;
  let color = C.SUBJECT_COLORS[0];
  let dirty = false;
  let saved = false;
  let busy = false;

  function markOk(hash) {
    try { sessionStorage.setItem(OK_KEY, hash); } catch (e) { /* noop */ }
  }
  function clearOk() {
    try { sessionStorage.removeItem(OK_KEY); } catch (e) { /* noop */ }
  }

  /* ---------- Иконка звука (в шапке страницы) ---------- */
  function renderSoundIcon() {
    const b = $('sound-btn');
    if (!b) return;
    b.innerHTML = Sound.on ? IC.vol : IC.volX;
    b.setAttribute('aria-label', Sound.on ? 'Выключить звук' : 'Включить звук');
  }

  /* ============================================================
     ЖИВОЙ ПРЕДПРОСМОТР
     ============================================================ */
  function preview() {
    const nm = $('reg-name').value.trim();
    const gr = $('reg-group').value.trim();
    const pv = $('reg-preview');
    if (pv) pv.style.setProperty('--uc', color);
    const av = $('reg-avatar');
    if (av) av.textContent = (nm[0] || '?').toUpperCase();
    const pn = $('reg-pv-name');
    if (pn) { pn.textContent = nm || 'Ваше имя'; pn.classList.toggle('dim', !nm); }
    const pg = $('reg-pv-group');
    if (pg) { pg.textContent = gr || 'группа не указана'; pg.classList.toggle('dim', !gr); }
    const chip = $('reg-pv-pin');
    if (chip) chip.classList.toggle('hidden', !$('reg-pin-on').checked);
  }

  function counters() {
    const n = $('reg-name-n'), g = $('reg-group-n');
    if (n) n.textContent = $('reg-name').value.length + '/' + C.LIMITS.profileName;
    if (g) g.textContent = $('reg-group').value.length + '/' + C.LIMITS.profileGroup;
  }

  /* ---------- Палитра ---------- */
  function buildColors() {
    const box = $('reg-colors');
    if (!box) return;
    box.innerHTML = C.SUBJECT_COLORS.map(c =>
      '<label class="sm-color' + (c === color ? ' checked' : '') + '" style="--c:' + c + '">' +
      '<input type="radio" name="regcolor" value="' + c + '"' +
      (c === color ? ' checked' : '') + ' aria-label="Цвет профиля ' + c + '"><i></i></label>'
    ).join('');
  }

  /* ============================================================
     PIN
     ============================================================ */
  function hasPin() { return !!(profile && profile.pinHash); }

  function updatePinUI() {
    const on = $('reg-pin-on').checked;
    const pf = $('pin-fields');
    if (pf) pf.classList.toggle('hidden', !on);
    const hint = $('pin-hint');
    if (hint) {
      hint.textContent = !on
        ? 'PIN необязателен: без него вход открыт сразу.'
        : (editMode && hasPin()
          ? 'PIN уже установлен. Оставьте оба поля пустыми — он сохранится. Введите новый, чтобы заменить.'
          : 'От ' + C.LIMITS.pinMin + ' до ' + C.LIMITS.pinMax +
            ' цифр. В хранилище попадает только хэш — сам PIN нигде не записывается.');
    }
    matchHint();
    preview();
  }

  function matchHint() {
    const el = $('pin-match');
    if (!el) return;
    const p1 = $('reg-pin').value, p2 = $('reg-pin2').value;
    if (!p2) { el.className = 'pin-match'; el.innerHTML = ''; return; }
    const ok = p1 === p2;
    el.className = 'pin-match ' + (ok ? 'ok' : 'bad');
    el.innerHTML = (ok ? IC.okc : IC.alert) +
      '<span>' + (ok ? 'PIN совпадает' : 'PIN пока не совпадает') + '</span>';
  }

  function pinError(msg, elId) {
    const e = new Error(msg);
    e.el = elId || 'reg-pin';
    return e;
  }

  /* Итог по PIN: сохранить текущий / поставить новый / снять */
  async function resolvePin() {
    const on = $('reg-pin-on').checked;
    const p1 = $('reg-pin').value, p2 = $('reg-pin2').value;
    if (!on) return { hash: '', salt: '', removed: hasPin() };
    if (editMode && hasPin() && !p1 && !p2) {
      return { hash: profile.pinHash, salt: profile.pinSalt, kept: true };
    }
    if (!p1 || !p2) {
      throw pinError('Заполните оба поля PIN' +
        (editMode && hasPin() ? ' — или оставьте оба пустыми, чтобы сохранить текущий' : ''));
    }
    if (p1.length < C.LIMITS.pinMin || p1.length > C.LIMITS.pinMax) {
      throw pinError('PIN — от ' + C.LIMITS.pinMin + ' до ' + C.LIMITS.pinMax + ' цифр');
    }
    if (p1 !== p2) throw pinError('PIN и повтор не совпадают', 'reg-pin2');
    const salt = S.makeSalt();
    let hash;
    try { hash = await S.hashPin(p1, salt); }
    catch (e) {
      throw pinError('Не удалось зашифровать PIN в этом браузере. Отключите PIN-защиту и сохраните профиль.');
    }
    return { hash: hash, salt: salt };
  }

  /* Показ/скрытие одного поля PIN */
  function bindEye(btnId, inputId) {
    const btn = $(btnId), inp = $(inputId);
    if (!btn || !inp) return;
    btn.innerHTML = IC.eye;
    btn.addEventListener('click', () => {
      const show = inp.type === 'password';
      inp.type = show ? 'text' : 'password';
      btn.innerHTML = show ? IC.eyeOff : IC.eye;
      btn.setAttribute('aria-pressed', String(show));
      btn.title = show ? 'Скрыть PIN' : 'Показать PIN';
      Sound.play('nav');
      inp.focus();
    });
  }

  /* ============================================================
     СОХРАНЕНИЕ / ОТМЕНА / УДАЛЕНИЕ
     ============================================================ */
  async function save(e) {
    e.preventDefault();
    if (busy || saved) return;

    const nameEl = $('reg-name');
    const name = U.cleanText(nameEl.value, C.LIMITS.profileName).trim();
    if (!name) {
      UI.toast('Введите имя — им подписываются попытки', 'warn');
      nameEl.classList.add('bad');
      nameEl.setAttribute('aria-invalid', 'true');
      nameEl.focus();
      UI.replay($('reg-card'), 'shake');
      Sound.play('bad');
      return;
    }
    const group = U.cleanText($('reg-group').value, C.LIMITS.profileGroup).trim();

    busy = true;
    const btn = $('reg-save'), lbl = $('reg-save-label');
    const oldLabel = lbl.textContent;
    btn.disabled = true;
    lbl.textContent = 'Сохраняем…';

    let pin;
    try { pin = await resolvePin(); }
    catch (err) {
      busy = false; btn.disabled = false; lbl.textContent = oldLabel;
      UI.toast(err.message, 'danger');
      UI.replay($('reg-card'), 'shake');
      Sound.play('bad');
      const el = $(err.el || 'reg-pin');
      if (el) { el.focus(); if (el.select) el.select(); }
      return;
    }

    const ok = S.saveProfile({
      v: 1,
      name: name,
      group: group,
      color: color,
      pinHash: pin.hash,
      pinSalt: pin.salt,
      created: profile ? profile.created : Date.now()
    });
    if (!ok) {
      busy = false; btn.disabled = false; lbl.textContent = oldLabel;
      UI.toast('Не удалось сохранить профиль — хранилище недоступно', 'danger');
      Sound.play('bad');
      return;
    }

    /* Свежий PIN не спрашиваем при входе в этой же сессии */
    if (pin.hash) markOk(pin.hash); else clearOk();

    saved = true;
    busy = false;
    btn.classList.add('ok');
    UI.setIcon(btn.querySelector('.i'), 'okc');
    lbl.textContent = 'Готово';
    Sound.play('good');
    UI.toast(editMode
      ? (pin.removed ? 'Профиль обновлён — PIN отключён' : 'Изменения профиля сохранены')
      : 'Профиль создан — добро пожаловать, ' + name + '!', 'success');
    setTimeout(() => global.location.replace('index.html'), GO_MS);
  }

  function cancel() {
    if (!dirty) { global.location.replace('index.html'); return; }
    UI.confirm(
      'Выйти без сохранения?',
      'Изменения профиля не будут применены.',
      'Выйти',
      false,
      () => global.location.replace('index.html')
    );
  }

  function removeProfile() {
    UI.confirm(
      'Удалить профиль?',
      'Имя, группа и PIN будут удалены. <b>Банк вопросов и история попыток останутся.</b> ' +
      'После удаления профиль нужно будет создать заново.',
      'Удалить',
      true,
      () => {
        S.clearProfile();
        clearOk();
        global.location.replace('register.html');
      }
    );
  }

  /* ============================================================
     РЕЖИМ СТРАНИЦЫ
     ============================================================ */
  function applyMode() {
    const set = (id, text) => { const el = $(id); if (el) el.textContent = text; };
    if (editMode) {
      set('reg-h1', 'Ваш профиль');
      set('reg-lead', 'Поменяйте имя, группу, цвет или PIN — история попыток останется на месте.');
      set('reg-title', 'Настройки профиля');
      set('reg-sub', 'Изменения применятся сразу после сохранения');
      set('reg-save-label', 'Сохранить изменения');
      const meta = $('reg-meta');
      if (meta) {
        meta.textContent = 'Создан: ' + U.dateStr(profile.created) +
          ' · обновлён: ' + U.dateStr(profile.updated);
        meta.classList.remove('hidden');
      }
      const c = $('reg-cancel'); if (c) c.classList.remove('hidden');
      const d = $('reg-danger'); if (d) d.classList.remove('hidden');
    } else {
      set('reg-h1', 'Создайте профиль');
      set('reg-lead', 'Пара полей — и тренажёр ваш. Всё останется только на этом компьютере.');
      set('reg-title', 'Регистрация');
      set('reg-sub', 'Имя обязательно, остальное — по желанию');
      set('reg-save-label', 'Создать профиль');
    }
  }

  /* ============================================================
     СОБЫТИЯ
     ============================================================ */
  function bind() {
    const form = $('reg-form');
    if (form) {
      form.addEventListener('submit', save);
      form.addEventListener('input', e => {
        dirty = true;
        const t = e.target;
        if (t.id === 'reg-name') {
          t.classList.remove('bad');
          t.removeAttribute('aria-invalid');
          counters(); preview();
        } else if (t.id === 'reg-group') {
          counters(); preview();
        } else if (t.id === 'reg-pin' || t.id === 'reg-pin2') {
          t.value = t.value.replace(/\D/g, '').slice(0, C.LIMITS.pinMax);
          matchHint();
        }
      });
      form.addEventListener('change', e => {
        if (e.target.id === 'reg-pin-on') {
          dirty = true;
          updatePinUI();
          Sound.play(e.target.checked ? 'pick' : 'unpick');
        }
      });
    }

    const colors = $('reg-colors');
    if (colors) colors.addEventListener('change', () => {
      const r = colors.querySelector('input:checked');
      color = U.safeColor(r ? r.value : C.SUBJECT_COLORS[0]);
      colors.querySelectorAll('.sm-color').forEach(l => {
        const inp = l.querySelector('input');
        l.classList.toggle('checked', !!(inp && inp.checked));
      });
      dirty = true;
      preview();
      Sound.play('pick');
    });

    bindEye('reg-eye1', 'reg-pin');
    bindEye('reg-eye2', 'reg-pin2');

    const cancelBtn = $('reg-cancel');
    if (cancelBtn) cancelBtn.addEventListener('click', cancel);
    const del = $('reg-delete');
    if (del) del.addEventListener('click', removeProfile);

    const snd = $('sound-btn');
    if (snd) snd.addEventListener('click', () => Sound.toggle());
    global.addEventListener('sound:changed', renderSoundIcon);

    /* Escape — выход из редактирования; создание не пропускаем */
    doc.addEventListener('keydown', e => {
      if (e.defaultPrevented || UI.anyModalOpen()) return;
      if (e.key === 'Escape' && editMode && !saved) {
        e.preventDefault();
        cancel();
      }
    });

    /* Несохранённые изменения — предупреждаем при закрытии */
    global.addEventListener('beforeunload', e => {
      if (dirty && !saved) { e.preventDefault(); e.returnValue = ''; }
    });
  }

  /* ============================================================
     ИНИЦИАЛИЗАЦИЯ
     ============================================================ */
  function init() {
    if (inited) return;
    inited = true;

    profile = S.getProfile();
    editMode = !!profile;

    if (typeof global.paintIcons === 'function') global.paintIcons();
    UI.init();
    Sound.init();
    renderSoundIcon();
    global.Background.init();

    /* Предзаполнение (программно — события не fires, dirty чист) */
    $('reg-name').value = profile ? profile.name : '';
    $('reg-group').value = profile ? profile.group : '';
    color = profile ? U.safeColor(profile.color)
      : C.SUBJECT_COLORS[U.randInt(0, C.SUBJECT_COLORS.length - 1)];
    $('reg-pin-on').checked = hasPin();

    applyMode();
    buildColors();
    counters();
    updatePinUI();
    bind();

    /* Хранилище недоступно — профиль не переживёт переход,
       блокируем сохранение, чтобы не гонять по редиректам */
    if (!S.available) {
      UI.toast('Хранилище браузера недоступно — профиль не сможет сохраниться', 'danger');
      const b = $('reg-save');
      if (b) { b.disabled = true; b.title = 'localStorage недоступен'; }
    }

    setTimeout(() => {
      const n = $('reg-name');
      if (n) { n.focus(); if (editMode) n.select(); }
    }, C.UI.focusDelayMs);
  }

  /* ---------- Экспорт и самозапуск ---------- */
  const Register = { init: init };
  Object.defineProperty(Register, 'mode', {
    get: () => editMode ? 'edit' : 'create', enumerable: true
  });
  Object.defineProperty(global, 'Register', {
    value: Object.freeze(Register),
    writable: false,
    configurable: false,
    enumerable: true
  });

  if (doc.readyState === 'loading') {
    doc.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})(window);