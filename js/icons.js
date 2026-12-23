/* ============================================================
   ЭКЗАМЕН-ТРЕНАЖЁР · js/icons.js
   ------------------------------------------------------------
   Файл 3/30. Подключается третьим:
   <script src="js/config.js"></script>
   <script src="js/utils.js"></script>
   <script src="js/icons.js"></script>

   Единый набор SVG-иконок. Строки готовы к вставке в innerHTML.
   Все пути статические и доверенные — пользовательские данные
   сюда никогда не попадают.
   Зависимостей нет.
   ============================================================ */
(function (global) {
'use strict';

/* Защита от повторного подключения */
if (global.IC) return;

/* ---------- Обёртка контурной иконки ----------
   24×24, толщина 2.2, круглые концы — общий язык всего сайта. */
const svgW = p =>
  '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
  'stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  p + '</svg>';

const IC = {

  /* ---------- Навигация ---------- */
  arrowL: svgW('<path d="M19 12H5m6-7-7 7 7 7"/>'),
  arrowR: svgW('<path d="M5 12h14m-6-7 7 7-7 7"/>'),
  chev:   svgW('<path d="M6 9l6 6 6-6"/>'),
  home:   svgW('<path d="M3 11l9-8 9 8"/><path d="M5 10v10h5v-6h4v6h5V10"/>'),
  book:   svgW('<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2V5z"/><path d="M4 19a2 2 0 0 1 2-2h13"/>'),

  /* ---------- Отметки и статусы ---------- */
  check:  svgW('<path d="M4 12.5l5 5L20 6.5"/>'),
  checks: svgW('<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><path d="M14.5 17.5l2 2 4.5-5"/>'),
  okc:    svgW('<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.8 2.8L16.5 9"/>'),
  x:      svgW('<path d="M6 6l12 12M18 6L6 18"/>'),
  minus:  svgW('<path d="M5 12h14"/>'),
  dot:    svgW('<circle cx="12" cy="12" r="4" fill="currentColor" stroke="none"/>'),
  alert:  svgW('<path d="M12 3l10 18H2L12 3z"/><path d="M12 10v5"/><path d="M12 18.2v.1"/>'),
  info:   svgW('<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 7.8v.1"/>'),
  shield: svgW('<path d="M12 3l8 3v6c0 4.5-3.2 7.6-8 9-4.8-1.4-8-4.5-8-9V6l8-3z"/><path d="M8.5 12l2.5 2.5 4.5-4.5"/>'),

  /* ---------- Тест ---------- */
  play:   '<svg class="ic" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 5v14l12-7L7 5z"/></svg>',
  flag:   svgW('<path d="M5 21V4"/><path d="M5 5h12l-2.5 4L17 13H5"/>'),
  clock:  svgW('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>'),
  target: svgW('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.5"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3"/>'),
  refresh:svgW('<path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/>'),

  /* ---------- Редактор банка ---------- */
  edit:   svgW('<path d="M4 20h4L19.5 8.5a2.1 2.1 0 0 0-3-3L5 17v3z"/><path d="M13.5 6.5l3 3"/>'),
  trash:  svgW('<path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/><path d="M10 11v6M14 11v6"/>'),
  copy:   svgW('<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h9"/>'),
  plus:   svgW('<path d="M12 5v14M5 12h14"/>'),
  search: svgW('<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>'),
  download: svgW('<path d="M12 4v11"/><path d="M7 11l5 5 5-5"/><path d="M4 20h16"/>'),
  upload:   svgW('<path d="M12 15V4"/><path d="M7 8l5-5 5 5"/><path d="M4 20h16"/>'),
  sliders:  svgW('<path d="M4 8h10M18 8h2M4 16h4M12 16h8"/><circle cx="16" cy="8" r="2"/><circle cx="10" cy="16" r="2"/>'),
  save:     svgW('<path d="M5 4h11l4 4v12H5z"/><path d="M8.5 4v5h7V4"/><path d="M8 20v-6h8v6"/>'),

  /* ---------- Звук ---------- */
  vol:  svgW('<path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7"/><path d="M19 6a8.5 8.5 0 0 1 0 12"/>'),
  volX: svgW('<path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M17 9l5 6m0-6-5 6"/>'),

  /* ---------- Профиль и регистрация ---------- */
  user:   svgW('<circle cx="12" cy="8" r="4"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/>'),
  users:  svgW('<circle cx="9" cy="7.5" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 5.2a3.5 3.5 0 0 1 0 6.6"/><path d="M17.5 14.4A6.5 6.5 0 0 1 21.5 20"/>'),
  lock:   svgW('<rect x="4.5" y="10.5" width="15" height="10" rx="2.5"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/><path d="M12 14.5v2.5"/>'),
  eye:    svgW('<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3.2"/>'),
  eyeOff: svgW('<path d="M4 4l16 16"/><path d="M9.9 5.9A9.6 9.6 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-3.3 4.1"/><path d="M6.4 7.9A16.6 16.6 0 0 0 2.5 12S6 18.5 12 18.5c1.2 0 2.3-.2 3.3-.6"/><path d="M9.9 10.2a3.2 3.2 0 0 0 4.3 4.4"/>'),
  logout: svgW('<path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4"/><path d="M9 8l-4 4 4 4"/><path d="M5 12h10"/>'),
  palette:svgW('<path d="M12 3a9 9 0 1 0 0 18c1.2 0 1.8-.8 1.8-1.7 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.1 0-.9.8-1.7 1.8-1.7H16a5 5 0 0 0 5-5c0-4-4-7.3-9-7.3z"/><circle cx="7.5" cy="11" r="1.2" fill="currentColor" stroke="none"/><circle cx="10.5" cy="7" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="7.5" r="1.2" fill="currentColor" stroke="none"/>')
};

/* ---------- Заполнение плейсхолдеров ----------
   В HTML: <span class="i" data-ic="book"></span>
   Вызов:  paintIcons()        — вся страница
           paintIcons(root)    — только внутри узла
   Подставляет только известные иконки, неизвестные имена игнорирует. */
function paintIcons(root) {
  const scope = (root && root.querySelectorAll) ? root : document;
  scope.querySelectorAll('[data-ic]').forEach(el => {
    const name = el.getAttribute('data-ic');
    if (Object.prototype.hasOwnProperty.call(IC, name)) el.innerHTML = IC[name];
  });
}

/* ---------- Экспорт ---------- */
Object.defineProperty(global, 'IC', {
  value: Object.freeze(IC),
  writable: false,
  configurable: false,
  enumerable: true
});

Object.defineProperty(global, 'paintIcons', {
  value: paintIcons,
  writable: false,
  configurable: false,
  enumerable: true
});

})(window);