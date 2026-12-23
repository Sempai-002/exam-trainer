/* ============================================================
   ЭКЗАМЕН-ТРЕНАЖЁР · js/app.js
   ------------------------------------------------------------
   Файл 16/30. Подключается ПОСЛЕДНИМ в index.html:
   … → quiz → results → editor → background → app
   Точка входа приложения:
   · проверка профиля: нет профиля → редирект register.html;
   · PIN-замок: профиль с PIN → разблокировка раз за сессию;
   · инициализация всех модулей в правильном порядке;
   · роутинг экранов App.showScreen(name) — его лениво зовут
     quiz.js, results.js и editor.js;
   · глобальная клавиатура (в тесте делегирует Quiz.onKey);
   · профиль в шапке: аватар, имя, выход;
   · предупреждение при закрытии вкладки с незавершённым тестом.
   Контракт разметки index.html (дополняет контракты модулей):
   · header#topbar: #brand-home, #top-badge, #top-progress,
     #timer-chip, #sound-btn, #user-chip (#user-dot, #user-name),
     #logout-btn;
   · секции #screen-start / #screen-quiz / #screen-result /
     #screen-editor — class="screen", tabindex="-1",
     все кроме start с классом hidden;
   · PIN-замок (НЕ modal-wrap, UI его не закрывает):
     #pinlock.pinlock.hidden → #pin-card → form#pin-form:
     #pin-name, #pin-input, #pin-ok, #pin-err, #pin-forgot.
   CSS-хуки: body[data-screen], body.locked, #topbar.scrolled,
   .screen.enter (вход), #pin-card.shake (ошибка PIN).
   Z-порядок: #pinlock ниже .modal-wrap ниже #toasts.
   Зависимости: все предыдущие модули.
   ============================================================ */
(function (global) {
  'use strict';

  if (global.App) return;

  /* Явная диагностика, если нарушен порядок <script> */
  const NEED = ['CONFIG', 'U', 'IC', 'Store', 'State', 'Sound', 'UI',
    'Subjects', 'Quiz', 'Results', 'Editor', 'Background'];
  const missing = NEED.filter(n => !global[n]);
  if (missing.length) {
    throw new Error('app.js: не загружены модули: ' + missing.join(', ') +
      '. Проверьте порядок <script> в index.html.');
  }

  const C = global.CONFIG;
  const U = global.U;
  const IC = global.IC;
  const S = global.Store;
  const St = global.State;
  const Sound = global.Sound;
  const UI = global.UI;
  const $ = UI.$;
  const st = St.state;
  const SCREENS = St.SCREENS;
  const doc = document;

  let inited = false;
  let profile = null;

  /* ---------- Флаг разблокировки на сессию вкладки ----------
     Значение — хэш PIN: смена PIN автоматически пере-lock'ает. */
  const OK_KEY = C.STORAGE.profile + '_ok';
  function sessionOk(p) {
    try { return sessionStorage.getItem(OK_KEY) === p.pinHash; }
    catch (e) { return false; }
  }
  function markOk(p) {
    try { sessionStorage.setItem(OK_KEY, p.pinHash); } catch (e) { /* noop */ }
  }
  function clearOk() {
    try { sessionStorage.removeItem(OK_KEY); } catch (e) { /* noop */ }
  }

  /* ============================================================
     РОУТИНГ ЭКРАНОВ
     ============================================================ */
  function showScreen(name) {
    if (SCREENS.indexOf(name) < 0) return st.screen;
    UI.closeAllModals();
    St.setScreen(name);                    // таймер гаснет при уходе из quiz
    if (name === 'start') St.resetSession();

    SCREENS.forEach(n => {
      const el = $('screen-' + n);
      if (el) el.classList.toggle('hidden', n !== name);
    });
    doc.body.setAttribute('data-screen', name);

    /* quiz и result уже отрисованы вызывающим модулем */
    if (name === 'start') global.Subjects.renderStart();
    else if (name === 'editor') global.Editor.render();

    const el = $('screen-' + name);
    if (el) {
      UI.replay(el, 'enter');              // ступенчатый вход экрана
      el.focus({ preventScroll: true });   // контекст для скринридера
    }
    global.scrollTo(0, 0);
    return name;
  }

  /* Выход на главную с защитой незавершённой попытки */
  function goHome() {
    if (st.screen === 'quiz' && !st.finished && st.total > 0) {
      UI.confirm(
        'Прервать тест?',
        'Текущая попытка не будет сохранена в истории. Вернуться к билету после выхода нельзя.',
        'Прервать',
        true,
        () => showScreen('start')
      );
      return;
    }
    showScreen('start');
  }

  /* ============================================================
     ПРОФИЛЬ В ШАПКЕ
     ============================================================ */
  function renderProfile(p) {
    const chip = $('user-chip');
    if (chip) {
      chip.classList.remove('hidden');
      chip.title = p.group ? p.name + ' · ' + p.group : p.name;
    }
    const dot = $('user-dot');
    if (dot) {
      dot.style.setProperty('--uc', U.safeColor(p.color));
      dot.textContent = (p.name.trim()[0] || '?').toUpperCase();
    }
    const nm = $('user-name');
    if (nm) nm.textContent = p.name;
  }

  function logout() {
    UI.confirm(
      'Выйти из профиля?',
      'Профиль «<b>' + U.esc(profile.name) + '</b>» будет удалён с этого компьютера. ' +
      'Банк вопросов и история попыток сохранятся — новый профиль можно создать на странице регистрации.',
      'Выйти',
      false,
      () => {
        S.clearProfile();
        clearOk();
        global.location.replace('register.html');
      }
    );
  }

  /* ---------- Иконка звука: Sound сам ведёт класс/aria,
     app меняет саму пиктограмму vol / volX ---------- */
  function renderSoundIcon() {
    const b = $('sound-btn');
    if (!b) return;
    b.innerHTML = Sound.on ? IC.vol : IC.volX;
    b.setAttribute('aria-label', Sound.on ? 'Выключить звук' : 'Включить звук');
  }

  /* ============================================================
     PIN-ЗАМОК
     ============================================================ */
  let pinVisible = false;
  let pinBusy = false;

  function pinErr(msg) {
    const e = $('pin-err');
    if (!e) return;
    e.textContent = msg || '';
    e.classList.toggle('on', !!msg);
  }

  function showPinLock(p) {
    const wrap = $('pinlock');
    if (!wrap) return;                     // разметка обязательна (контракт выше)
    pinVisible = true;
    doc.body.classList.add('locked');
    wrap.classList.remove('hidden');
    const nm = $('pin-name');
    if (nm) nm.textContent = p.name;
    const inp = $('pin-input');
    if (inp) {
      inp.value = '';
      inp.maxLength = C.LIMITS.pinMax;
      setTimeout(() => inp.focus(), C.UI.focusDelayMs);
    }
    pinErr('');
  }

  function hidePinLock() {
    pinVisible = false;
    doc.body.classList.remove('locked');
    const wrap = $('pinlock');
    if (wrap) wrap.classList.add('hidden');
    const sc = $('screen-' + st.screen);
    if (sc) sc.focus({ preventScroll: true });
  }

  async function tryPin(e) {
    if (e) e.preventDefault();
    if (pinBusy || !pinVisible) return;
    const inp = $('pin-input'), btn = $('pin-ok');
    const v = inp ? inp.value : '';
    if (v.length < C.LIMITS.pinMin) {
      pinErr('PIN — от ' + C.LIMITS.pinMin + ' до ' + C.LIMITS.pinMax + ' цифр');
      if (inp) inp.focus();
      return;
    }
    pinBusy = true;
    if (btn) btn.disabled = true;
    let good = false;
    try { good = await S.verifyPin(v); } catch (err) { good = false; }
    pinBusy = false;
    if (btn) btn.disabled = false;

    if (good) {
      markOk(profile);
      hidePinLock();
      Sound.play('good');
      UI.toast('С возвращением, ' + profile.name + '!', 'success');
    } else {
      pinErr('Неверный PIN — попробуйте ещё раз');
      Sound.play('bad');
      UI.replay($('pin-card'), 'shake');
      if (inp) { inp.select(); inp.focus(); }
    }
  }

  function forgotPin() {
    UI.confirm(
      'Сбросить профиль?',
      'PIN хранится только на этом компьютере — восстановить его нельзя. ' +
      'Профиль будет удалён, а <b>банк вопросов и история попыток останутся</b>. ' +
      'Создайте профиль заново на странице регистрации.',
      'Сбросить',
      true,
      () => {
        S.clearProfile();
        clearOk();
        global.location.replace('register.html');
      }
    );
  }

  /* Ловушка Tab внутри замка — фокус не уходит в приложение */
  function pinTrap(e) {
    if (e.key !== 'Tab') return;
    const items = [$('pin-input'), $('pin-ok'), $('pin-forgot')]
      .filter(el => el && !el.disabled);
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    if (e.shiftKey && doc.activeElement === first) {
      e.preventDefault(); last.focus();
    } else if (!e.shiftKey && doc.activeElement === last) {
      e.preventDefault(); first.focus();
    }
  }

  function bindPin() {
    const form = $('pin-form');
    if (form) form.addEventListener('submit', tryPin);
    const inp = $('pin-input');
    if (inp) inp.addEventListener('input', () => {
      inp.value = inp.value.replace(/\D/g, '').slice(0, C.LIMITS.pinMax);
      pinErr('');
    });
    const forgot = $('pin-forgot');
    if (forgot) forgot.addEventListener('click', forgotPin);
    const wrap = $('pinlock');
    if (wrap) wrap.addEventListener('keydown', pinTrap);
  }

  /* ============================================================
     ГЛОБАЛЬНЫЕ СОБЫТИЯ
     ============================================================ */
  function bindGlobal() {
    /* Шапка */
    const brand = $('brand-home');
    if (brand) brand.addEventListener('click', goHome);
    const snd = $('sound-btn');
    if (snd) snd.addEventListener('click', () => Sound.toggle());
    const chip = $('user-chip');
    if (chip) chip.addEventListener('click', () => {
      global.location.href = 'register.html';   // редактирование профиля
    });
    const out = $('logout-btn');
    if (out) out.addEventListener('click', logout);
    global.addEventListener('sound:changed', renderSoundIcon);

    /* Тень шапки при прокрутке */
    const bar = $('topbar');
    if (bar) {
      const onScroll = () => bar.classList.toggle('scrolled', global.scrollY > 8);
      global.addEventListener('scroll', onScroll, { passive: true });
      onScroll();
    }

    /* Клавиатура. UI уже обработал модалки (defaultPrevented),
       ввод в поля не перехватываем, тест делегируем Quiz. */
    doc.addEventListener('keydown', e => {
      if (e.defaultPrevented || pinVisible || UI.anyModalOpen()) return;
      const t = e.target;
      const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' ||
        t.tagName === 'SELECT' || t.isContentEditable);
      if (typing) {
        if (e.key === 'Escape') { e.preventDefault(); t.blur(); }
        return;
      }
      if (st.screen === 'quiz' && global.Quiz.onKey(e)) return;
      if (e.key === 'Escape' && (st.screen === 'editor' || st.screen === 'result')) {
        e.preventDefault();
        goHome();
      }
    });

    /* Незавершённая попытка — предупреждаем при закрытии вкладки */
    global.addEventListener('beforeunload', e => {
      if (st.screen === 'quiz' && !st.finished && st.total > 0) {
        e.preventDefault();
        e.returnValue = '';
      }
    });
  }

  /* ============================================================
     ИНИЦИАЛИЗАЦИЯ
     ============================================================ */
  function init() {
    if (inited) return;
    inited = true;

    /* Профиль обязателен: регистрация — отдельная страница */
    profile = S.getProfile();
    if (!profile) {
      global.location.replace('register.html');
      return;
    }

    if (typeof global.paintIcons === 'function') global.paintIcons();
    UI.init();
    Sound.init();
    renderSoundIcon();
    renderProfile(profile);

    global.Subjects.init();
    global.Quiz.init();
    global.Results.init();     // подписка на start:render — до первого рендера
    global.Editor.init();
    global.Background.init();

    bindGlobal();
    bindPin();
    St.syncSubjects();
    showScreen('start');

    /* PIN-замок: один раз на сессию вкладки */
    if (profile.pinHash && !sessionOk(profile)) showPinLock(profile);

    if (!S.available) {
      UI.toast('Хранилище браузера недоступно — прогресс не сохранится после закрытия', 'warn');
    }
  }

  /* ---------- Экспорт ---------- */
  const App = {
    init: init,
    showScreen: showScreen,
    goHome: goHome
  };
  Object.defineProperty(App, 'screen', { get: () => st.screen, enumerable: true });
  Object.defineProperty(global, 'App', {
    value: Object.freeze(App),
    writable: false,
    configurable: false,
    enumerable: true
  });

  /* Самозапуск: app.js — последний скрипт, DOM уже готов */
  if (doc.readyState === 'loading') {
    doc.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})(window);