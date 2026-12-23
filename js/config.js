/* ============================================================
   ЭКЗАМЕН-ТРЕНАЖЁР · js/config.js
   ------------------------------------------------------------
   Файл 1/30. Подключается ПЕРВЫМ, до всех остальных скриптов:
   <script src="js/config.js"></script>

   Единый источник констант: лимиты, ключи хранилища, цвета,
   коды ИД, тайминги, пороги оценок, настройки фона и звука.
   Обычный скрипт (без import/export) — работает и при открытии
   index.html двойным кликом (file://), и через start.bat.

   Зависимостей нет. Ничего не читает из DOM и localStorage.
   ============================================================ */
(function (global) {
'use strict';

/* Защита от повторного подключения файла */
if (global.CONFIG) return;

/* ---------- Приложение ---------- */
const APP = {
  name: 'Экзамен-тренажёр',
  version: '4.0.0',
  locale: 'ru-RU'
};

/* ---------- Ключи localStorage ----------
   Старые ключи сохранены без изменений — банк, история и
   настройки из монолитной версии не пропадут после разбивки. */
const STORAGE = {
  db: 'itq_db_v3',
  hist: 'itq_hist',
  sel: 'itq_sel',
  sound: 'itq_sound',
  fb: 'itq_fb',
  mode: 'itq_mode',
  profile: 'itq_profile'   // новый ключ: профиль со страницы регистрации
};

/* ---------- Лимиты и санитизация ---------- */
const LIMITS = {
  file: 2 * 1024 * 1024, // макс. размер импортируемого JSON (2 МБ)
  subjects: 24,          // предметов в банке
  questions: 1000,       // вопросов на предмет
  options: 10,           // вариантов ответа на вопрос
  text: 2000,            // длина текста вопроса / варианта
  name: 80,              // название предмета
  code: 16,              // код / компетенция
  hist: 14,              // записей в истории попыток
  topics: 12,            // тем у предмета
  topicName: 40,         // длина названия темы
  search: 200,           // длина поискового запроса в редакторе
  profileName: 40,       // имя на странице регистрации
  profileGroup: 20,      // группа
  pinMin: 4,             // PIN (опционально): мин. длина
  pinMax: 8              // PIN: макс. длина
};

/* ---------- Палитра предметов ---------- */
const SUBJECT_COLORS = [
  '#22d3ee', '#5b8cff', '#8b5cf6', '#e858d6',
  '#f472b6', '#fbbf24', '#34d399', '#fb5e7e'
];

/* Встроенные предметы — их можно сбросить к эталону */
const BUILTIN_IDS = ['it', 'se', 'pis'];
const DEFAULT_SUBJECT = 'it';

/* ---------- Коды ИД вопросов ----------
   З — знания, У — умения, Н — навыки */
const K_SET = ['З1', 'З2', 'У1', 'У2', 'Н1', 'Н2'];

/* ---------- Режимы теста ---------- */
const MODES = {
  std: 'std',
  adv: 'adv',
  labels: { std: 'Стандартный', adv: 'Продвинутый' }
};

/* ---------- Движок теста ---------- */
const QUIZ = {
  stdMax: 30,             // вопросов в стандартном билете
  msPerQuestion: 60000,   // минута на вопрос
  tickMs: 250,            // частота обновления таймера
  warnFiveMs: 300000,     // предупреждение «осталось 5 минут»
  warnOneMs: 60000,       // предупреждение «осталась 1 минута»
  mapAutoScrollOver: 36   // автопрокрутка карты при длинном билете
};

/* ---------- Длины окружностей SVG-колец (2πr) ---------- */
const RING = {
  timer: 97.389,   // r = 15.5 — кольцо таймера в шапке
  result: 527.788  // r = 84 — кольцо результата
};

/* ---------- Оценки ---------- */
const GRADES = {
  passMin: 50, // порог штампа «ЗАЧТЁНО»
  table: [
    { min: 90, label: 'Отлично',             mark: '5', cls: 'g-green', grad: 'rgGreen' },
    { min: 75, label: 'Хорошо',              mark: '4', cls: 'g-cyan',  grad: 'rgCyan'  },
    { min: 50, label: 'Удовлетворительно',   mark: '3', cls: 'g-amber', grad: 'rgAmber' },
    { min: 0,  label: 'Неудовлетворительно', mark: '2', cls: 'g-red',   grad: 'rgRed'   }
  ]
};

const HISTORY_SHOWN = 6; // строк истории на главной

/* ---------- UI-тайминги и мелочи ---------- */
const UI = {
  toastMax: 3,          // одновременных тостов
  toastMs: 3800,        // жизнь обычного тоста
  toastActionMs: 6500,  // жизнь тоста с кнопкой «Вернуть»
  toastOutMs: 320,      // длительность анимации исчезновения
  focusDelayMs: 30,     // задержка фокуса в модалках
  ticketTearMs: 340,    // анимация «отрыва» билета перед стартом
  bumpMs: 420,          // анимация покачивания билета
  resultAnimMs: 1150,   // анимация кольца и процента результата
  scrollResetPx: 160,   // порог прокрутки для возврата наверх
  serialPrefix: 'IT-',  // префикс номера билета
  serialMin: 1000,
  serialRange: 9000
};

/* ---------- Canvas-фон (сеть частиц) ---------- */
const NET = {
  hues: [190, 262, 318], // cyan / violet / magenta
  dprMax: 1.5,           // потолок devicePixelRatio
  nodesMin: 34,
  nodesMax: 80,
  areaPerNode: 24000,    // пикселей площади на одну частицу
  linkDist: 130,         // дистанция соединения линиями
  linkAlpha: 0.15,
  mouseDist: 110,        // радиус реакции на курсор
  mouseForce: 0.02,
  speedMax: 0.65,
  drift: 0.3,            // разброс начальной скорости
  nodeSizeMin: 7,
  nodeSizeVar: 11,
  sprite: 48,            // размер спрайта свечения
  resizeDelayMs: 150     // debounce ресайза
};

/* ---------- Звук ---------- */
const AUDIO = { defaultOn: true };

/* ---------- Экспорт JSON ---------- */
const EXPORT = {
  indent: 2,      // отступ в экспортируемом JSON
  nameMax: 60,    // длина имени файла
  revokeMs: 1000  // задержка отзыва ObjectURL
};

/* ---------- Сборка и глубокая заморозка ----------
   CONFIG нельзя случайно изменить ни из одного другого файла. */
function deepFreeze(obj) {
  if (obj && typeof obj === 'object' && !Object.isFrozen(obj)) {
    Object.freeze(obj);
    Object.keys(obj).forEach(k => deepFreeze(obj[k]));
  }
  return obj;
}

const CONFIG = deepFreeze({
  APP, STORAGE, LIMITS, SUBJECT_COLORS, BUILTIN_IDS, DEFAULT_SUBJECT,
  K_SET, MODES, QUIZ, RING, GRADES, HISTORY_SHOWN, UI, NET, AUDIO, EXPORT
});

Object.defineProperty(global, 'CONFIG', {
  value: CONFIG,
  writable: false,
  configurable: false,
  enumerable: true
});

})(window);