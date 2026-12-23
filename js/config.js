/* ============================================================
ЭКЗАМЕН-ТРЕНАЖЁР · js/config.js  ·  редакция 2 (адаптивный фон)
------------------------------------------------------------
Файл 1/30. Подключается ПЕРВЫМ, до всех остальных скриптов:
<script src="js/config.js"></script>
Единый источник констант: лимиты, ключи хранилища, цвета,
коды ИД, тайминги, пороги оценок, настройки фона и звука.
Обычный скрипт (без import/export) — работает и при открытии
index.html двойным кликом (file://), и через start.bat.
Зависимостей нет. Ничего не читает из DOM и localStorage.
ЧТО ДОБАВЛЕНО В РЕДАКЦИИ 2 (только внутри NET):
· lite      — лёгкий пресет для телефонов и слабых машин;
· tiers     — ступени качества для governor'а (множители);
· gov       — пороги и тайминги автопонижения качества;
· mobileQuery / coarseQuery / lowCores / lowMemory — автодетект;
· dprFloor / nodesFloor — нижние границы, ниже которых
  governor не опускается даже на самой слабой ступени.
Все прежние поля NET не изменились: текущий background.js
читает их как раньше и просто игнорирует новые ключи.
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

/* ============================================================
   CANVAS-ФОН · ЛЁГКИЙ ПРЕСЕТ
   Применяется вместо базовых значений, если автодетект решил,
   что устройство слабое: узкий экран, coarse pointer,
   мало ядер или мало памяти. Даёт ~14 узлов вместо 34–80
   и DPR 1 вместо 1.5 — это в разы меньше работы на кадр.
   ============================================================ */
const NET_LITE = {
  dprMax: 1,
  nodesMin: 14,
  nodesMax: 34,
  areaPerNode: 46000,
  linkDist: 104,
  linkAlpha: 0.13,
  nodeSizeMin: 6,
  nodeSizeVar: 8,
  sprite: 36
};

/* ============================================================
   CANVAS-ФОН · СТУПЕНИ КАЧЕСТВА
   Множители применяются к активному пресету (базовому или
   lite), поэтому одна лестница работает и на десктопе,
   и на телефоне. governor спускается по ней, если кадры
   не укладываются в бюджет.
   nodes — множитель nodesMin/nodesMax (не ниже nodesFloor)
   dpr   — множитель dprMax (не ниже dprFloor)
   link  — множитель linkDist (короче линии = меньше пар)
   mouse — реакция на курсор и нити к нему
   static— последняя ступень: один кадр, rAF остановлен
   ============================================================ */
const NET_TIERS = [
  { name: 'full',   nodes: 1,    dpr: 1,    link: 1,    mouse: true,  static: false },
  { name: 'high',   nodes: 0.62, dpr: 0.85, link: 0.90, mouse: true,  static: false },
  { name: 'medium', nodes: 0.42, dpr: 0.72, link: 0.82, mouse: false, static: false },
  { name: 'low',    nodes: 0.28, dpr: 0.60, link: 0.72, mouse: false, static: false },
  { name: 'still',  nodes: 0.28, dpr: 0.60, link: 0.72, mouse: false, static: true  }
];

/* ============================================================
   CANVAS-ФОН · GOVERNOR
   Замеряет среднее время кадра окнами и понижает ступень,
   если устройство не тянет. Только вниз — без «пилы».
   ============================================================ */
const NET_GOV = {
  windowMs: 900,      // окно усреднения времени кадра
  slowMs: 26,         // средний кадр медленнее → ступень вниз (~38 fps)
  fastMs: 17,         // порог «быстро» (для allowUpgrade)
  strikes: 2,         // столько подряд медленных окон до понижения
  cooldownMs: 2200,   // не чаще одной смены качества за это время
  warmupMs: 900,      // кадры после старта/ресайза не учитываем
  allowUpgrade: false,// обратный подъём качества выключен
  maxFrameMs: 100     // кадры дольше — выброс (сон вкладки), игнор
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
  resizeDelayMs: 150,    // debounce ресайза

  /* --- автодетект слабого устройства --- */
  mobileQuery: '(max-width: 980px)', // тот же порог, что в CSS и quiz.js
  coarseQuery: '(pointer: coarse)',  // палец вместо мыши
  lowCores: 4,           // navigator.hardwareConcurrency <= этого
  lowMemory: 4,          // navigator.deviceMemory <= этого (ГБ)

  /* --- нижние границы качества --- */
  dprFloor: 0.75,        // ниже — фон мылится, дальше не опускаемся
  nodesFloor: 8,         // меньше — сеть перестаёт читаться

  /* --- пресеты, ступени, governor --- */
  lite: NET_LITE,
  tiers: NET_TIERS,
  gov: NET_GOV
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