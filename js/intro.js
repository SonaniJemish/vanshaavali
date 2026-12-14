/* Pitrunama intro page.
 * Mandatory: a tree grows from a seed BY ITSELF. No skip, no scrolling through it.
 * Only when the animation ends does the "open your tree" button appear.
 * 80 small frames are drawn on a canvas, so it is smooth on every phone.
 * Only safety valve: if no frame can be loaded at all, the app opens (so nobody is stuck). */
(function () {
  'use strict';
  var intro = document.getElementById('intro');
  if (!intro) return;

  function close(now) {
    document.body.classList.remove('intro-open');
    if (now) { intro.remove(); return; }
    intro.classList.add('leaving');
    setTimeout(function () { if (intro.parentNode) intro.remove(); }, 900);
  }

  document.body.classList.add('intro-open');

  var N = 64, FRAMES = [], loaded = 0;
  var canvas = intro.querySelector('.intro-tree');
  var ctx = canvas.getContext('2d');
  var titleLetters = intro.querySelectorAll('.intro-title span');
  var subEl = intro.querySelector('.intro-sub');
  var ctaEl = intro.querySelector('.intro-cta');
  var loadEl = intro.querySelector('.intro-load');
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function ease(t) { return t * t * (3 - 2 * t); }

  function sizeCanvas() {
    var r = canvas.getBoundingClientRect();
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = Math.max(2, Math.round(r.width * dpr)), h = Math.max(2, Math.round(r.height * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  }

  var lastIdx = -1;
  function drawFrame(idx) {
    // nearest frame that is already loaded
    var k = idx;
    while (k >= 0 && !(FRAMES[k] && FRAMES[k].ok)) k--;
    if (k < 0) k = 0;
    if (!(FRAMES[k] && FRAMES[k].ok)) return;
    if (k === lastIdx && canvas.width) return;
    lastIdx = k;
    sizeCanvas();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(FRAMES[k].src, 0, 0, canvas.width, canvas.height);
  }

  var entered = false;
  function render() {
    var max = intro.scrollHeight - intro.clientHeight;
    var p = max > 0 ? clamp(intro.scrollTop / max, 0, 1) : 0;
    var g = ease(clamp(p / 0.72, 0, 1));                 // growth 0..1
    drawFrame(Math.round(g * (N - 1)));
    // letters of PITRUNAMA appear one after the other
    var n = titleLetters.length;
    for (var i = 0; i < n; i++) {
      var a = 0.06 + (i / n) * 0.42;
      titleLetters[i].style.setProperty('--o', clamp((p - a) / 0.16, 0, 1).toFixed(3));
    }
    subEl.style.setProperty('--o', clamp((p - 0.66) / 0.14, 0, 1).toFixed(3));
    var c = clamp((p - 0.8) / 0.12, 0, 1);
    ctaEl.style.setProperty('--o', c.toFixed(3));
    ctaEl.classList.toggle('on', c > 0.6);
    return p;
  }

  var raf = 0;
  function onScroll() {
    if (raf) return;
    raf = requestAnimationFrame(function () { raf = 0; render(); });
  }
  intro.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', function () { lastIdx = -1; onScroll(); });

  // ---- the intro plays by itself; the visitor cannot scroll, swipe or key through it ----
  function block(e) { e.preventDefault(); }
  ['wheel', 'touchmove'].forEach(function (ev) { intro.addEventListener(ev, block, { passive: false }); });
  window.addEventListener('keydown', function (e) {
    if (document.body.classList.contains('intro-open') && e.target !== ctaEl) e.preventDefault();
  });
  var autoTimer = 0, autoRaf = 0, DUR = 11000;
  function autoPlay() {
    if (reduce) { intro.scrollTop = intro.scrollHeight; render(); return; }
    var max = intro.scrollHeight - intro.clientHeight, t0 = performance.now();
    function step(now) {
      var t = clamp((now - t0) / DUR, 0, 1);
      intro.scrollTop = max * (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
      if (t < 1) autoRaf = requestAnimationFrame(step);
    }
    autoRaf = requestAnimationFrame(step);
  }

  // ---- load the frames (first ones first, so something shows quickly) ----
  function src(i) { return 'assets/intro/f' + ('00' + (i + 1)).slice(-3) + '.webp?v=3'; }
  var started = false;
  function maybeStart(force) {
    if (started) return;
    if (!force && loaded < N) return;
    if (!FRAMES.some(function (f) { return f && f.ok; })) return;
    started = true;
    clearTimeout(forceTimer);
    loadEl.classList.add('done'); lastIdx = -1; render();
    autoTimer = setTimeout(autoPlay, 500);
  }
  var forceTimer = setTimeout(function () { maybeStart(true); }, 7000);   // slow network: start with what we have
  function frameDone(i, ok, source) {
    FRAMES[i].ok = ok; if (ok) FRAMES[i].src = source;
    loaded++;
    loadEl.textContent = 'Loading ' + Math.round(loaded / N * 100) + '%';
    if (loaded >= N) { if (!FRAMES.some(function (f) { return f && f.ok; })) close(true); else maybeStart(true); }
  }
  function load(i) {
    var img = new Image();
    FRAMES[i] = { src: null, ok: false };
    img.onload = function () {
      // decode now (off the animation path) so drawing a frame later is instant
      if (window.createImageBitmap) {
        createImageBitmap(img).then(function (bm) { frameDone(i, true, bm); }, function () { frameDone(i, true, img); });
      } else frameDone(i, true, img);
    };
    img.onerror = function () { frameDone(i, false); };
    img.src = src(i);
  }
  for (var fi = 0; fi < N; fi++) load(fi);

  // ---- leaving the intro: only through the button that appears at the very end ----
  ctaEl.addEventListener('click', function () { if (ctaEl.classList.contains('on')) close(false); });

  render();
})();
