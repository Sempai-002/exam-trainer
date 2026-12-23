/* ============================================================
   ЭКЗАМЕН-ТРЕНАЖЁР · js/utils.js
   ------------------------------------------------------------
   Файл 2/30. Подключается вторым:
   <script src="js/config.js"></script>
   <script src="js/utils.js"></script>

   Чистые вспомогательные функции: экранирование, форматирование,
   санитизация текста, безопасный JSON, время, склонения,
   перемешивание, генерация ID, хэш PIN.
   Не трогает DOM и localStorage — только данные.
   Зависимость: CONFIG (config.js).
   ============================================================ */
(function (global) {
'use strict';

/* Защита от повторного подключения */
if (global.U) return;

/* Конфиг обязан быть загружен раньше */
if (!global.CONFIG) {
  throw new Error('utils.js: подключите config.js перед utils.js');
}
const C = global.CONFIG;

/* ---------- Экранирование HTML ----------
   Обязательное для любых пользовательских строк перед вставкой
   в innerHTML: банк, история, профиль, импорт. */
const esc = s => String(s)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

/* ---------- Форматирование текста вопроса ----------
   Экранирует, затем превращает `код` в <code>код</code>.
   Обратные кавычки — единственный разрешённый «тег». */
const fmt = s => esc(s)
  .split('`')
  .map((p, i) => i % 2 ? '<code>' + p + '</code>' : p)
  .join('');

/* ---------- Валидация цвета ----------
   Принимает только #rrggbb, иначе — первый цвет палитры. */
const safeColor = c => /^#[0-9a-fA-F]{6}$/.test(String(c))
  ? String(c).toLowerCase()
  : C.SUBJECT_COLORS[0];

/* ---------- Очистка текста ----------
   Убирает управляющие символы (кроме \t \n \r) и режет по лимиту.
   Нестроковые значения превращаются в ''. */
const cleanText = (v, max) => typeof v === 'string'
  ? v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').slice(0, max)
  : '';

/* ---------- Безопасный JSON.parse ----------
   Выбрасывает ключи прототипного загрязнения:
   __proto__, constructor, prototype. */
const safeParse = t => JSON.parse(t, (k, v) =>
  (k === '__proto__' || k === 'constructor' || k === 'prototype')
    ? undefined
    : v);

/* ---------- Числа и время ---------- */
const pad = n => String(n).padStart(2, '0');

/* Секунды → «мм:сс» или «ч:мм:сс» */
const fmtTime = s => {
  const h = Math.floor(s / 3600);
  const m = Math.floor(s % 3600 / 60);
  const x = s % 60;
  return h ? h + ':' + pad(m) + ':' + pad(x) : pad(m) + ':' + pad(x);
};

/* Русские склонения: plural(n,'вопрос','вопроса','вопросов') */
const plural = (n, a, b, c) => {
  const m = n % 100;
  if (m >= 11 && m <= 14) return c;
  const d = n % 10;
  return d === 1 ? a : (d >= 2 && d <= 4 ? b : c);
};

/* Метка времени → «7 дек, 14:30» */
const dateStr = ts => {
  const d = new Date(ts);
  return d.toLocaleDateString(C.APP.locale, { day: 'numeric', month: 'short' })
    + ', '
    + d.toLocaleTimeString(C.APP.locale, { hour: '2-digit', minute: '2-digit' });
};

/* ---------- Данные ---------- */

/* Глубокая копия через JSON (отбрасывает undefined и функции) */
const clone = x => JSON.parse(JSON.stringify(x));

/* Fisher–Yates: перемешивает массив на месте и возвращает его */
const shuffle = a => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
};

/* ID предмета: crypto.randomUUID, иначе время+случайность */
const newId = () => {
  try {
    if (global.crypto && crypto.randomUUID) {
      return 's' + crypto.randomUUID().replace(/-/g, '').slice(0, 16);
    }
  } catch (e) { /* fallback ниже */ }
  return 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
};

/* Глубокая заморозка объекта (для эталонного банка) */
const deepFreeze = o => {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    Object.keys(o).forEach(k => deepFreeze(o[k]));
  }
  return o;
};

/* ---------- Мелкие хелперы ---------- */

/* Зажать число в диапазон */
const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

/* Случайное целое включительно между min и max */
const randInt = (min, max) => min + Math.floor(Math.random() * (max - min + 1));

/* Имя файла для экспорта: безопасные символы, лимит длины */
const fileName = name => String(name)
  .replace(/[^\wа-яА-ЯёЁ-]+/g, '_')
  .slice(0, C.EXPORT.nameMax) || 'bank';

/* ---------- SHA-256 для PIN профиля ----------
   Возвращает hex-строку. Бросает ошибку, если WebCrypto недоступен
   (register.js покажет понятное сообщение). */
async function sha256(text) {
  if (!global.crypto || !crypto.subtle || !global.TextEncoder) {
    throw new Error('SHA-256 недоступен в этом браузере');
  }
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(text)));
  return Array.from(new Uint8Array(buf))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

/* ---------- Экспорт ---------- */
const U = {
  esc, fmt, safeColor, cleanText, safeParse,
  pad, fmtTime, plural, dateStr,
  clone, shuffle, newId, deepFreeze,
  clamp, randInt, fileName, sha256
};

Object.defineProperty(global, 'U', {
  value: Object.freeze(U),
  writable: false,
  configurable: false,
  enumerable: true
});

})(window);