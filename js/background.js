/* ============================================================
ЭКЗАМЕН-ТРЕНАЖЁР · js/background.js  ·  редакция 2 (governor)
------------------------------------------------------------
Файл 15/30. Подключается после editor.js, перед app.js:
… → quiz → results → editor → background → app
Canvas-фон «сеть частиц» с адаптивным качеством.
ЧТО ДОБАВЛЕНО В РЕДАКЦИИ 2:
· автодетект слабого устройства (узкий экран, палец, мало ядер
  или памяти) → стартовый пресет CONFIG.NET.lite;
· governor: замеряет среднее время кадра окнами и спускается
  по CONFIG.NET.tiers, если устройство не тянет. Множители
  применяются к активному пресету, поэтому одна лестница
  работает и на десктопе, и на телефоне;
· последняя ступень — статичный кадр: rAF остановлен полностью;
· нижние границы dprFloor / nodesFloor не дают фону рассыпаться.
Прежнее поведение сохранено: спрайты свечения вместо градиентов
в кадре, сон вместе со вкладкой, debounce ресайза, статичный
кадр при системном «меньше движения».
Разметка (index.html и register.html, сразу после <body>):
<canvas id="net" aria-hidden="true"></canvas>
Позиционирование задаёт css/base.css. Размер буфера — здесь.
Все настройки — CONFIG.NET. Зависимости: CONFIG, U.
============================================================ */
(function (global) {
'use strict';
if (global.Background) return;
if (!global.CONFIG || !global.U) {
throw new Error('background.js: подключите config.js и utils.js перед background.js');
}
const C = global.CONFIG;
const U = global.U;
const N = C.NET;
const G = N.gov;
const TIERS = N.tiers;
const doc = document;
const nav = global.navigator || {};

let canvas = null;
let ctx = null;
let enabled = false;
let w = 0, h = 0, dpr = 1;
let nodes = [];
let sprites = [];
let raf = 0;
let lastT = 0;
let resizeTimer = 0;
let eventsBound = false;
const mouse = { x: 0, y: 0, on: false };

/* Системная настройка «меньше движения» — можно менять на лету */
const mq = global.matchMedia ? global.matchMedia('(prefers-reduced-motion: reduce)') : null;
let reduced = !!(mq && mq.matches);

/* ============================================================
   ПРЕСЕТ И СТУПЕНЬ КАЧЕСТВА
   ============================================================ */
function matches(q) {
return !!(global.matchMedia && q && global.matchMedia(q).matches);
}
/* Слабое устройство: узкий экран, палец вместо мыши,
   мало ядер или мало памяти. Решаем один раз при загрузке. */
function detectLite() {
if (matches(N.mobileQuery)) return true;
if (matches(N.coarseQuery)) return true;
if (nav.hardwareConcurrency && nav.hardwareConcurrency <= N.lowCores) return true;
if (nav.deviceMemory && nav.deviceMemory <= N.lowMemory) return true;
return false;
}
const lite = detectLite();
/* Активный пресет: базовые значения + лёгкиеoverrides */
const P = Object.assign({}, N, lite ? N.lite : {});

let tierIdx = 0;
let Q = null;
/* Разрешённые параметры текущей ступени */
function resolveQuality() {
const t = TIERS[tierIdx] || TIERS[0];
const nMin = Math.max(N.nodesFloor, Math.round(P.nodesMin * t.nodes));
const nMax = Math.max(N.nodesFloor, Math.round(P.nodesMax * t.nodes));
Q = {
name: t.name,
nodesMin: Math.min(nMin, nMax),
nodesMax: nMax,
dprMax: Math.max(N.dprFloor, P.dprMax * t.dpr),
linkDist: P.linkDist * t.link,
mouse: !!t.mouse,
still: !!t.static
};
}
resolveQuality();

/* ---------- Governor ---------- */
let acc = 0, frames = 0, winStart = 0, bad = 0, lastChange = 0, warmUntil = 0;
function resetGovernor() {
acc = 0; frames = 0; winStart = 0; bad = 0;
warmUntil = (global.performance ? performance.now() : Date.now()) + G.warmupMs;
}
function govern(t, dtMs) {
if (Q.still) return;
/* Первые кадры после старта/ресайза/смены ступени не считаем */
if (t < warmUntil) { acc = 0; frames = 0; winStart = t; return; }
if (!winStart) { winStart = t; return; }
/* Выброс (сон вкладки, сворачивание) — не показатель нагрузки */
if (dtMs > G.maxFrameMs) return;
acc += dtMs; frames++;
if (t - winStart < G.windowMs) return;
const avg = acc / Math.max(1, frames);
acc = 0; frames = 0; winStart = t;
const cooled = (t - lastChange) >= G.cooldownMs;
if (avg > G.slowMs) {
bad++;
if (bad >= G.strikes && cooled && tierIdx < TIERS.length - 1) {
tierIdx++;
lastChange = t;
bad = 0;
applyQuality();
}
} else {
bad = 0;
if (G.allowUpgrade && avg < G.fastMs && cooled && tierIdx > 0) {
tierIdx--;
lastChange = t;
applyQuality();
}
}
}
/* Смена ступени: пересчитать параметры, буфер и число узлов */
function applyQuality() {
resolveQuality();
if (!enabled) return;
measure();
resetGovernor();
if (Q.still) { stop(); draw(); }
else if (!raf) start();
}

/* ============================================================
   СПРАЙТЫ СВЕЧЕНИЯ
   Радиальный градиент рисуется один раз на оттенок,
   в кадре остаётся только дешёвый drawImage.
   ============================================================ */
function makeSprite(hue) {
const s = Math.max(2, Math.round(P.sprite * dpr));
const cv = doc.createElement('canvas');
cv.width = s; cv.height = s;
const g = cv.getContext('2d');
if (!g) return null;
const r = s / 2;
const grad = g.createRadialGradient(r, r, 0, r, r, r);
grad.addColorStop(0,    'hsla(' + hue + ',95%,74%,0.9)');
grad.addColorStop(0.25, 'hsla(' + hue + ',90%,62%,0.45)');
grad.addColorStop(0.6,  'hsla(' + hue + ',90%,55%,0.12)');
grad.addColorStop(1,    'hsla(' + hue + ',90%,50%,0)');
g.fillStyle = grad;
g.fillRect(0, 0, s, s);
return cv;
}
function buildSprites() { sprites = P.hues.map(makeSprite); }

/* ============================================================
   УЗЛЫ
   ============================================================ */
function makeNode() {
const vx = (Math.random() * 2 - 1) * P.drift;
const vy = (Math.random() * 2 - 1) * P.drift;
return {
x: Math.random() * w,
y: Math.random() * h,
vx: vx,
vy: vy,
/* крейсерская скорость: к ней узел возвращается после разгона */
sp: Math.max(Math.sqrt(vx * vx + vy * vy), P.drift / 3),
size: P.nodeSizeMin + Math.random() * P.nodeSizeVar,
hi: U.randInt(0, P.hues.length - 1)
};
}
function targetCount() {
return U.clamp(Math.round(w * h / P.areaPerNode), Q.nodesMin, Q.nodesMax);
}
/* При ресайзе и смене ступени сеть не пересоздаётся — только правится */
function syncCount() {
const n = targetCount();
while (nodes.length < n) nodes.push(makeNode());
if (nodes.length > n) nodes.length = n;
}

/* ---------- Размеры и DPR ---------- */
function measure() {
const nd = U.clamp(global.devicePixelRatio || 1, N.dprFloor, Q.dprMax);
const rebuild = nd !== dpr || !sprites.length;
w = Math.max(1, doc.documentElement.clientWidth || global.innerWidth || 1);
h = Math.max(1, doc.documentElement.clientHeight || global.innerHeight || 1);
dpr = nd;
canvas.width = Math.round(w * dpr);
canvas.height = Math.round(h * dpr);
canvas.style.width = w + 'px';
canvas.style.height = h + 'px';
ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
if (rebuild) buildSprites();
syncCount();
nodes.forEach(p => { p.x = U.clamp(p.x, 0, w); p.y = U.clamp(p.y, 0, h); });
}

/* ============================================================
   ФИЗИКА
   dt нормирован под 60 Гц: 1 = один кадр 16.7 мс.
   ============================================================ */
function step(dt) {
const useMouse = Q.mouse && mouse.on;
const mD2 = P.mouseDist * P.mouseDist;
for (let i = 0; i < nodes.length; i++) {
const p = nodes[i];
/* Курсор мягко расталкивает сеть */
if (useMouse) {
const dx = p.x - mouse.x;
const dy = p.y - mouse.y;
const d2 = dx * dx + dy * dy;
if (d2 > 0.01 && d2 < mD2) {
const d = Math.sqrt(d2);
const f = (1 - d / P.mouseDist) * P.mouseForce * dt;
p.vx += (dx / d) * f;
p.vy += (dy / d) * f;
}
}
/* Потолок скорости */
let sp = Math.sqrt(p.vx * p.vx + p.vy * p.vy);
if (sp > P.speedMax) {
const k = P.speedMax / sp;
p.vx *= k; p.vy *= k;
sp = P.speedMax;
}
/* Разогнанный узел плавно успокаивается до крейсерской скорости */
if (sp > 1e-4 && sp !== p.sp) {
const k = 1 + (p.sp / sp - 1) * Math.min(1, P.mouseForce * dt);
p.vx *= k; p.vy *= k;
}
p.x += p.vx * dt;
p.y += p.vy * dt;
/* Мягкое отражение от краёв экрана */
if (p.x < 0)      { p.x = 0; p.vx = Math.abs(p.vx); }
else if (p.x > w) { p.x = w; p.vx = -Math.abs(p.vx); }
if (p.y < 0)      { p.y = 0; p.vy = Math.abs(p.vy); }
else if (p.y > h) { p.y = h; p.vy = -Math.abs(p.vy); }
}
}

/* ============================================================
   ОТРИСОВКА
   Аддитивное смешение 'lighter': свечения складываются
   в неон поверх тёмного aurora-фона из base.css.
   ============================================================ */
function draw() {
ctx.clearRect(0, 0, w, h);
ctx.globalCompositeOperation = 'lighter';
ctx.lineWidth = 1;
const L = Q.linkDist;
const L2 = L * L;
const useMouse = Q.mouse && mouse.on;
/* Линии между близкими узлами + нити к курсору */
for (let i = 0; i < nodes.length; i++) {
const a = nodes[i];
const hue = P.hues[a.hi];
for (let j = i + 1; j < nodes.length; j++) {
const b = nodes[j];
const dx = a.x - b.x;
const dy = a.y - b.y;
const d2 = dx * dx + dy * dy;
if (d2 >= L2) continue;
const k = 1 - Math.sqrt(d2) / L;
ctx.strokeStyle = 'hsla(' + hue + ',90%,65%,' + (P.linkAlpha * k).toFixed(3) + ')';
ctx.beginPath();
ctx.moveTo(a.x, a.y);
ctx.lineTo(b.x, b.y);
ctx.stroke();
}
if (useMouse) {
const dx = a.x - mouse.x;
const dy = a.y - mouse.y;
const d2 = dx * dx + dy * dy;
if (d2 < L2) {
const k = 1 - Math.sqrt(d2) / L;
ctx.strokeStyle = 'hsla(' + hue + ',95%,72%,' + (P.linkAlpha * 2 * k).toFixed(3) + ')';
ctx.beginPath();
ctx.moveTo(a.x, a.y);
ctx.lineTo(mouse.x, mouse.y);
ctx.stroke();
}
}
}
/* Узлы: разогнанные курсором светятся ярче */
for (let i = 0; i < nodes.length; i++) {
const p = nodes[i];
const sprite = sprites[p.hi];
if (!sprite) continue;
const sp = Math.sqrt(p.vx * p.vx + p.vy * p.vy);
const heat = U.clamp(sp / P.speedMax, 0, 1);
ctx.globalAlpha = 0.5 + heat / 2;
const s = p.size;
ctx.drawImage(sprite, p.x - s / 2, p.y - s / 2, s, s);
}
ctx.globalAlpha = 1;
ctx.globalCompositeOperation = 'source-over';
}

/* ============================================================
   ЦИКЛ
   ============================================================ */
function frame(t) {
raf = global.requestAnimationFrame(frame);
/* потолок dt — без рывка частиц после пробуждения вкладки */
const dtMs = lastT ? (t - lastT) : (1000 / 60);
lastT = t;
step(Math.min(3, dtMs / (1000 / 60)));
draw();
govern(t, dtMs);
}
function start() {
if (!enabled || raf || reduced || Q.still || doc.hidden) return;
lastT = 0;
resetGovernor();
raf = global.requestAnimationFrame(frame);
}
function stop() {
if (raf) { global.cancelAnimationFrame(raf); raf = 0; }
}
function resize() {
if (!enabled) return;
measure();
resetGovernor();
if (reduced || Q.still || !raf) draw();
}

/* ============================================================
   СОБЫТИЯ
   ============================================================ */
function onPointerMove(e) {
if (!Q.mouse) { mouse.on = false; return; }
mouse.x = e.clientX;
mouse.y = e.clientY;
mouse.on = true;
}
/* Палец поднят — курсора больше нет; мышь остаётся активной */
function onPointerEnd(e) {
if (e.pointerType && e.pointerType !== 'mouse') mouse.on = false;
}
function onPointerOut(e) {
if (!e.relatedTarget) mouse.on = false;
}
function bindEvents() {
if (eventsBound) return;
eventsBound = true;
/* Ресайз с debounce из конфига */
global.addEventListener('resize', () => {
clearTimeout(resizeTimer);
resizeTimer = setTimeout(resize, P.resizeDelayMs);
}, { passive: true });
/* Курсор слушаем на window: сам canvas — pointer-events:none */
global.addEventListener('pointermove', onPointerMove, { passive: true });
global.addEventListener('pointerdown', onPointerMove, { passive: true });
global.addEventListener('pointerup', onPointerEnd, { passive: true });
global.addEventListener('pointercancel', onPointerEnd, { passive: true });
doc.addEventListener('pointerout', onPointerOut, { passive: true });
global.addEventListener('blur', () => { mouse.on = false; });
/* Сон/пробуждение вместе со вкладкой — как sound.js */
doc.addEventListener('visibilitychange', () => {
if (doc.hidden) { stop(); mouse.on = false; }
else if (reduced || Q.still) { resetGovernor(); draw(); }
else start();
});
global.addEventListener('pagehide', stop);
global.addEventListener('pageshow', () => {
if (reduced || Q.still) draw(); else start();
});
/* Переключение системного «меньше движения» на лету */
if (mq) {
const onMq = () => {
reduced = mq.matches;
if (reduced) { stop(); mouse.on = false; draw(); }
else start();
};
if (mq.addEventListener) mq.addEventListener('change', onMq);
else if (mq.addListener) mq.addListener(onMq);
}
}

/* ============================================================
   ИНИЦИАЛИЗАЦИЯ
   Вызывается из app.js (и register.js) после готовности DOM.
   Нет canvas или 2d-контекста — молча выходим, сайт работает.
   ============================================================ */
function init() {
if (enabled) return true;
canvas = doc.getElementById('net');
if (!canvas || !canvas.getContext) return false;
ctx = canvas.getContext('2d');
if (!ctx) return false;
enabled = true;
resolveQuality();
measure();
bindEvents();
resetGovernor();
if (reduced || Q.still) draw(); else start();
return true;
}

/* ============================================================
   ЭКСПОРТ
   ============================================================ */
const Background = {
init: init,
start: start,
stop: stop,
resize: resize
};
Object.defineProperty(Background, 'running', { get: () => !!raf, enumerable: true });
Object.defineProperty(Background, 'enabled', { get: () => enabled, enumerable: true });
Object.defineProperty(Background, 'reduced', { get: () => reduced, enumerable: true });
/* Диагностика: текущая ступень, пресет и число узлов.
   В консоли: Background.quality / Background.lite / Background.nodes */
Object.defineProperty(Background, 'quality', { get: () => Q.name, enumerable: true });
Object.defineProperty(Background, 'lite', { get: () => lite, enumerable: true });
Object.defineProperty(Background, 'nodes', { get: () => nodes.length, enumerable: true });
Object.defineProperty(global, 'Background', {
value: Object.freeze(Background),
writable: false,
configurable: false,
enumerable: true
});
})(window);