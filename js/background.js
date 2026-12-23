/* ============================================================
   ЭКЗАМЕН-ТРЕНАЖЁР · js/background.js
   ------------------------------------------------------------
   Файл 15/30. Подключается после editor.js, перед app.js:
   … → quiz → results → editor → background → app
   Canvas-фон «сеть частиц»:
   · узлы трёх оттенков (cyan / violet / magenta) дрейфуют,
     близкие соединяются линиями; курсор расталкивает сеть
     и тянет к себе светящиеся нити;
   · свечение — предрендеренные спрайты (по одному на оттенок),
     никаких градиентов внутри кадра;
   · потолок DPR 1.5, число узлов от площади экрана, скорости
     нормализованы под 60 Гц — одинаково на 60 и 144 Гц;
   · один rAF-цикл, сон при уходе со вкладки, debounce ресайза;
   · prefers-reduced-motion: статичный кадр без анимации.
   Разметка (index.html и register.html, сразу после <body>):
   <canvas id="net" aria-hidden="true"></canvas>
   Позиционирование задаёт css/base.css:
   position:fixed; inset:0; z-index:1; pointer-events:none.
   Размер буфера модуль синхронизирует сам.
   Все настройки — CONFIG.NET. Зависимости: CONFIG, U.
   DOM трогает только свой canvas.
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
  const doc = document;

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

  /* ---------- Спрайты свечения ----------
     Радиальный градиент рисуется один раз на оттенок,
     в кадре остаётся только дешёвый drawImage. */
  function makeSprite(hue) {
    const s = Math.max(2, Math.round(N.sprite * dpr));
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

  function buildSprites() { sprites = N.hues.map(makeSprite); }

  /* ---------- Узлы ---------- */
  function makeNode() {
    const vx = (Math.random() * 2 - 1) * N.drift;
    const vy = (Math.random() * 2 - 1) * N.drift;
    return {
      x: Math.random() * w,
      y: Math.random() * h,
      vx: vx,
      vy: vy,
      /* крейсерская скорость: к ней узел возвращается после разгона */
      sp: Math.max(Math.sqrt(vx * vx + vy * vy), N.drift / 3),
      size: N.nodeSizeMin + Math.random() * N.nodeSizeVar,
      hi: U.randInt(0, N.hues.length - 1)
    };
  }

  function targetCount() {
    return U.clamp(Math.round(w * h / N.areaPerNode), N.nodesMin, N.nodesMax);
  }

  /* При ресайзе сеть не пересоздаётся — только дозаполняется */
  function syncCount() {
    const n = targetCount();
    while (nodes.length < n) nodes.push(makeNode());
    if (nodes.length > n) nodes.length = n;
  }

  /* ---------- Размеры и DPR ---------- */
  function measure() {
    const nd = U.clamp(global.devicePixelRatio || 1, 1, N.dprMax);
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

  /* ---------- Физика ----------
     dt нормирован под 60 Гц: 1 = один кадр 16.7 мс. */
  function step(dt) {
    const mD2 = N.mouseDist * N.mouseDist;
    for (let i = 0; i < nodes.length; i++) {
      const p = nodes[i];

      /* Курсор мягко расталкивает сеть */
      if (mouse.on) {
        const dx = p.x - mouse.x;
        const dy = p.y - mouse.y;
        const d2 = dx * dx + dy * dy;
        if (d2 > 0.01 && d2 < mD2) {
          const d = Math.sqrt(d2);
          const f = (1 - d / N.mouseDist) * N.mouseForce * dt;
          p.vx += (dx / d) * f;
          p.vy += (dy / d) * f;
        }
      }

      /* Потолок скорости */
      let sp = Math.sqrt(p.vx * p.vx + p.vy * p.vy);
      if (sp > N.speedMax) {
        const k = N.speedMax / sp;
        p.vx *= k; p.vy *= k;
        sp = N.speedMax;
      }

      /* Разогнанный узел плавно успокаивается до крейсерской
         скорости; темп релаксации задаёт та же NET.mouseForce */
      if (sp > 1e-4 && sp !== p.sp) {
        const k = 1 + (p.sp / sp - 1) * Math.min(1, N.mouseForce * dt);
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

  /* ---------- Отрисовка ----------
     Аддитивное смешение 'lighter': свечения складываются
     в неон поверх тёмного aurora-фона из base.css. */
  function draw() {
    ctx.clearRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineWidth = 1;

    const L = N.linkDist;
    const L2 = L * L;

    /* Линии между близкими узлами + нити к курсору */
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      const hue = N.hues[a.hi];
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j];
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const d2 = dx * dx + dy * dy;
        if (d2 >= L2) continue;
        const k = 1 - Math.sqrt(d2) / L;
        ctx.strokeStyle = 'hsla(' + hue + ',90%,65%,' + (N.linkAlpha * k).toFixed(3) + ')';
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      if (mouse.on) {
        const dx = a.x - mouse.x;
        const dy = a.y - mouse.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < L2) {
          const k = 1 - Math.sqrt(d2) / L;
          ctx.strokeStyle = 'hsla(' + hue + ',95%,72%,' + (N.linkAlpha * 2 * k).toFixed(3) + ')';
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(mouse.x, mouse.y);
          ctx.stroke();
        }
      }
    }

    /* Узлы: разогнанные курсором светятся ярче — сеть «оживает»
       под рукой, потом плавно гаснет обратно */
    for (let i = 0; i < nodes.length; i++) {
      const p = nodes[i];
      const sprite = sprites[p.hi];
      if (!sprite) continue;
      const sp = Math.sqrt(p.vx * p.vx + p.vy * p.vy);
      const heat = U.clamp(sp / N.speedMax, 0, 1);
      ctx.globalAlpha = 0.5 + heat / 2;
      const s = p.size;
      ctx.drawImage(sprite, p.x - s / 2, p.y - s / 2, s, s);
    }

    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  /* ---------- Цикл ---------- */
  function frame(t) {
    raf = global.requestAnimationFrame(frame);
    /* потолок dt — без рывка частиц после пробуждения вкладки */
    const dt = lastT ? Math.min(3, (t - lastT) / (1000 / 60)) : 1;
    lastT = t;
    step(dt);
    draw();
  }

  function start() {
    if (!enabled || raf || reduced || doc.hidden) return;
    lastT = 0;
    raf = global.requestAnimationFrame(frame);
  }

  function stop() {
    if (raf) { global.cancelAnimationFrame(raf); raf = 0; }
  }

  function resize() {
    if (!enabled) return;
    measure();
    if (reduced || !raf) draw();
  }

  /* ---------- События ---------- */
  function onPointerMove(e) {
    mouse.x = e.clientX;
    mouse.y = e.clientY;
    mouse.on = true;
  }
  /* Палец lifted — курсора больше нет; мышь остаётся активной */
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
      resizeTimer = setTimeout(resize, N.resizeDelayMs);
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
      else if (reduced) draw();
      else start();
    });
    global.addEventListener('pagehide', stop);
    global.addEventListener('pageshow', () => { if (reduced) draw(); else start(); });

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

  /* ---------- Инициализация ----------
     Вызывается из app.js (и register.js) после готовности DOM.
     Нет canvas или 2d-контекста — молча выходим, сайт работает. */
  function init() {
    if (enabled) return true;
    canvas = doc.getElementById('net');
    if (!canvas || !canvas.getContext) return false;
    ctx = canvas.getContext('2d');
    if (!ctx) return false;
    enabled = true;
    measure();
    bindEvents();
    if (reduced) draw(); else start();
    return true;
  }

  /* ---------- Экспорт ---------- */
  const Background = {
    init: init,
    start: start,
    stop: stop,
    resize: resize
  };
  Object.defineProperty(Background, 'running', { get: () => !!raf, enumerable: true });
  Object.defineProperty(Background, 'enabled', { get: () => enabled, enumerable: true });
  Object.defineProperty(Background, 'reduced', { get: () => reduced, enumerable: true });

  Object.defineProperty(global, 'Background', {
    value: Object.freeze(Background),
    writable: false,
    configurable: false,
    enumerable: true
  });
})(window);