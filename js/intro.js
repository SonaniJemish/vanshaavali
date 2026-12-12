/* Pitrunama intro page.
 * A tree grows from a seed while you scroll (or by itself if you wait a moment).
 * 80 small frames are drawn on a canvas, so it is smooth on every phone.
 * Everything is optional: if anything fails, the intro just closes and the app is there. */
(function () {
  'use strict';
  var intro = document.getElementById('intro');
  if (!intro) return;

  var KEY = 'pitrunama-intro-seen';
  function seen() { try { return sessionStorage.getItem(KEY) === '1'; } catch (e) { return false; } }
  function markSeen() { try { sessionStorage.setItem(KEY, '1'); } catch (e) { /* private mode */ } }

  function close(now) {
    markSeen();
    document.body.classList.remove('intro-open');
    if (now) { intro.remove(); return; }
    intro.classList.add('leaving');
    setTimeout(function () { if (intro.parentNode) intro.remove(); }, 900);
  }

  if (seen() || /[#&?]skipintro\b/.test(location.href)) { close(true); return; }
  document.body.classList.add('intro-open');

  var N = 80, FRAMES = [], loaded = 0;
  var canvas = intro.querySelector('.intro-tree');
  var ctx = canvas.getContext('2d');
  var titleLetters = intro.querySelectorAll('.intro-title span');
  var subEl = intro.querySelector('.intro-sub');
  var hintEl = intro.querySelector('.intro-hint');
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
    ctx.drawImage(FRAMES[k].img, 0, 0, canvas.width, canvas.height);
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
    hintEl.style.setProperty('--o', clamp(1 - p / 0.06, 0, 1).toFixed(3));
    return p;
  }

  var raf = 0;
  function onScroll() {
    if (raf) return;
    raf = requestAnimationFrame(function () { raf = 0; render(); });
  }
  intro.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', function () { lastIdx = -1; onScroll(); });

  // ---- gentle auto-play: if nobody touches anything, the tree grows by itself ----
  var userTouched = false, autoTimer = 0, autoRaf = 0;
  function stopAuto() { userTouched = true; clearTimeout(autoTimer); if (autoRaf) cancelAnimationFrame(autoRaf); autoRaf = 0; }
  ['wheel', 'touchstart', 'mousedown', 'keydown'].forEach(function (ev) {
    intro.addEventListener(ev, stopAuto, { passive: true });
    window.addEventListener(ev, function (e) { if (ev === 'keydown') stopAuto(); }, { passive: true });
  });
  function autoPlay() {
    if (userTouched || reduce) return;
    var max = intro.scrollHeight - intro.clientHeight;
    var target = max * 0.88, start = intro.scrollTop, t0 = performance.now(), dur = 9500;
    function step(now) {
      if (userTouched) return;
      var t = clamp((now - t0) / dur, 0, 1);
      intro.scrollTop = start + (target - start) * (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2) * 1;
      if (t < 1) autoRaf = requestAnimationFrame(step);
    }
    autoRaf = requestAnimationFrame(step);
  }

  // ---- load the frames (first ones first, so something shows quickly) ----
  function src(i) { return 'assets/intro/f' + ('00' + (i + 1)).slice(-3) + '.webp'; }
  function load(i) {
    var img = new Image();
    FRAMES[i] = { img: img, ok: false };
    img.onload = function () {
      FRAMES[i].ok = true; loaded++;
      if (loaded === 1) { loadEl.classList.add('done'); render(); autoTimer = setTimeout(autoPlay, 1400); }
      else if (i === lastIdx || loaded % 6 === 0) { lastIdx = -1; render(); }
    };
    img.onerror = function () { loaded++; if (loaded >= N) fallbackCheck(); };
    img.src = src(i);
  }
  function fallbackCheck() {
    var any = FRAMES.some(function (f) { return f && f.ok; });
    if (!any) close(true);                               // nothing could load: just open the app
  }
  var order = [], i;
  for (i = 0; i < N; i += 8) order.push(i);              // spread first, then fill in
  for (var s = 4; s >= 1; s = Math.floor(s / 2)) for (i = 0; i < N; i += s) if (order.indexOf(i) < 0) order.push(i);
  order.forEach(load);

  // ---- leaving the intro ----
  function enter() { close(false); }
  ctaEl.addEventListener('click', enter);
  intro.querySelector('.intro-skip').addEventListener('click', enter);
  intro.addEventListener('keydown', function (e) { if (e.key === 'Escape') enter(); });
  // scrolling a little past the end also opens the app
  var endWheel = 0;
  intro.addEventListener('wheel', function (e) {
    var max = intro.scrollHeight - intro.clientHeight;
    if (intro.scrollTop >= max - 2 && e.deltaY > 0) { endWheel += e.deltaY; if (endWheel > 260) enter(); } else endWheel = 0;
  }, { passive: true });

  if (reduce) { intro.scrollTop = intro.scrollHeight; }
  render();
})();
