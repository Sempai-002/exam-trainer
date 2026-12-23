/* ============================================================
   ЭКЗАМЕН-ТРЕНАЖЁР · js/sound.js
   ------------------------------------------------------------
   Файл 9/30. Подключается после state.js:
   config → utils → icons → data → storage → state → sound

   Синтезированные эффекты на WebAudio — ни одного внешнего
   файла, работает офлайн. Каждый звук привязан к видимому
   действию: выбор ответа, навигация, верно/неверно, сохранение,
   удаление, старт, предупреждение таймера, финиш, победа, таймаут.

   AudioContext создаётся только после первого жеста пользователя
   (политика автоплея браузеров). До этого play() молчит.
   Зависимости: CONFIG, Store. DOM трогает только syncButton().
   ============================================================ */
(function (global) {
'use strict';

if (global.Sound) return;
if (!global.CONFIG || !global.Store) {
  throw new Error('sound.js: подключите config.js и storage.js перед sound.js');
}

const C = global.CONFIG;
const S = global.Store;

const AC = global.AudioContext || global.webkitAudioContext || null;

let on = C.AUDIO.defaultOn;
let ctx = null;
let master = null;
let unlocked = false;

/* ---------- Ленивое создание аудиографа ---------- */
function ensure() {
  if (!AC) return false;
  try {
    if (!ctx) {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = on ? 1 : 0;
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') {
      const p = ctx.resume();
      if (p && p.catch) p.catch(() => {});
    }
    unlocked = true;
    return true;
  } catch (e) {
    ctx = null;
    master = null;
    return false;
  }
}

/* ---------- Один тон с огибающей ----------
   f0 → f1: glide частоты; delay/dur в секундах;
   type: форма волны; vol: пиковая громкость. */
function tone(f0, f1, delay, dur, type, vol) {
  if (!ctx || !master) return;
  const t = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = type || 'sine';
  osc.frequency.setValueAtTime(f0, t);
  if (f1 && f1 !== f0) osc.frequency.exponentialRampToValueAtTime(f1, t + dur);

  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.linearRampToValueAtTime(vol, t + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

  osc.connect(gain);
  gain.connect(master);
  osc.start(t);
  osc.stop(t + dur + 0.06);
}

/* ---------- Библиотека эффектов ---------- */
function play(name) {
  if (!on || !ensure()) return;
  try {
    switch (name) {
      case 'pick':
        tone(740, 990, 0, 0.09, 'sine', 0.055);
        break;
      case 'unpick':
        tone(520, 370, 0, 0.08, 'sine', 0.045);
        break;
      case 'nav':
        tone(430, 540, 0, 0.07, 'triangle', 0.035);
        break;
      case 'good':
        tone(660, 660, 0, 0.10, 'sine', 0.05);
        tone(990, 990, 0.09, 0.18, 'sine', 0.055);
        break;
      case 'bad':
        tone(240, 165, 0, 0.22, 'square', 0.035);
        break;
      case 'save':
        tone(523, 784, 0, 0.12, 'sine', 0.05);
        break;
      case 'del':
        tone(300, 140, 0, 0.16, 'triangle', 0.045);
        break;
      case 'start':
        tone(392, 392, 0, 0.12, 'sine', 0.055);
        tone(523, 523, 0.10, 0.14, 'sine', 0.055);
        tone(784, 784, 0.20, 0.24, 'sine', 0.06);
        break;
      case 'warn':
        tone(880, 880, 0, 0.11, 'square', 0.03);
        tone(880, 880, 0.17, 0.11, 'square', 0.03);
        break;
      case 'finish':
        [523, 659, 784, 1047].forEach((f, i) => tone(f, f, i * 0.09, 0.32, 'sine', 0.055));
        break;
      case 'win':
        [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, f, i * 0.08, 0.34, 'sine', 0.055));
        break;
      case 'timeout':
        tone(440, 440, 0, 0.20, 'sine', 0.055);
        tone(349, 349, 0.20, 0.20, 'sine', 0.055);
        tone(294, 294, 0.40, 0.36, 'sine', 0.055);
        break;
      default:
        break;
    }
  } catch (e) { /* звук не критичен — интерфейс продолжает работать */ }
}

/* ---------- Кнопка звука в шапке ---------- */
function syncButton() {
  const btn = document.getElementById('sound-btn');
  if (!btn) return;
  btn.classList.toggle('off', !on);
  btn.setAttribute('aria-pressed', String(on));
  btn.title = on ? 'Выключить звук' : 'Включить звук';
}

/* ---------- Включение / выключение ----------
   Мастер-гейн гасит уже звучащие хвосты без щелчков.
   О факте переключения узнаёт ui.js через событие. */
function setOn(value) {
  on = !!value;
  S.setSound(on);

  if (ctx && master) {
    try {
      master.gain.setTargetAtTime(on ? 1 : 0, ctx.currentTime, 0.01);
    } catch (e) {
      master.gain.value = on ? 1 : 0;
    }
  }

  syncButton();
  try {
    global.dispatchEvent(new CustomEvent('sound:changed', { detail: { on: on } }));
  } catch (e) { /* среда без CustomEvent */ }
  return on;
}

function toggle() {
  const next = setOn(!on);
  if (next) play('pick');
  return next;
}

/* ---------- Разблокировка автоплея ----------
   Первый клик или клавиша создают контекст. Слушатели одноразовые. */
function installUnlock() {
  const unlock = () => { if (on) ensure(); };
  document.addEventListener('pointerdown', unlock, { once: true, passive: true });
  document.addEventListener('keydown', unlock, { once: true });
}

/* ---------- Уход со вкладки ----------
   Скрыв страницу — усыпляем граф, возвращаемся — будим,
   но только если он уже был разблокирован жестом. */
document.addEventListener('visibilitychange', () => {
  if (!ctx) return;
  try {
    if (document.hidden) {
      if (ctx.state === 'running') {
        const p = ctx.suspend();
        if (p && p.catch) p.catch(() => {});
      }
    } else if (unlocked && on && ctx.state === 'suspended') {
      const p = ctx.resume();
      if (p && p.catch) p.catch(() => {});
    }
  } catch (e) { /* noop */ }
});

/* ---------- Инициализация ---------- */
function init() {
  on = S.getSound();
  syncButton();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', installUnlock, { once: true });
  } else {
    installUnlock();
  }
}

/* ---------- Экспорт ---------- */
const Sound = {
  init: init,
  ensure: ensure,
  play: play,
  toggle: toggle,
  setOn: setOn,
  syncButton: syncButton,
  supported: !!AC
};

Object.defineProperty(Sound, 'on', { get: () => on, enumerable: true });
Object.defineProperty(Sound, 'ready', { get: () => !!ctx && unlocked, enumerable: true });

Object.defineProperty(global, 'Sound', {
  value: Object.freeze(Sound),
  writable: false,
  configurable: false,
  enumerable: true
});

})(window);