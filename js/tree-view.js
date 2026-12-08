/*
 * "Ped" view: the same family data drawn as a big, hand-drawn style illustrated tree.
 *
 *  - a wide trunk with a flared foot (the oldest people sit on the trunk)
 *  - from the first fork the family spreads like a wide crown (see layout.computeFan)
 *  - every branch is a smooth tapered limb with a dark outline: thick at the parent, thin at the child
 *  - every branch carries twigs with pointed leaves (olive-yellow and green), like a drawn tree
 *  - a soft olive-green canopy sits BEHIND the limbs, so every parent-child connection stays visible
 *  - name tags sit on the limbs; tags on thick limbs tilt along the limb
 *  - calm pale sky, hazy hills and soft bushes in the corners
 *
 * Everything is generated from the data, so it re-grows by itself.
 * Later this default drawing can be swapped for your own illustration / Figma design.
 */
(function (root, factory) {
  var api = factory();
  root.FT = root.FT || {};
  root.FT.TreeView = api;
})(typeof self !== 'undefined' ? self : globalThis, function () {
  'use strict';

  var FT = (typeof self !== 'undefined' ? self : globalThis).FT;
  var FONT_ATTR = 'Noto Sans Gujarati, Nirmala UI, Shruti, Lohit Gujarati, Segoe UI, sans-serif';
  // rich dark green palette matching the original tree crown
  var LEAF_COLORS = ['#d4ca4b', '#c5c244', '#aac24b', '#8db646', '#72a841', '#5b9439', '#487f33'];
  var GH_SHADOW = ['#142a16', '#1c381e', '#254723'];
  var GH_MID_DARK = ['#2a4f20', '#335d27', '#3f6d2d'];
  var GH_MID = ['#487533', '#528238', '#5b9439'];
  var GH_HI = ['#679637', '#72a841', '#7aa044'];
  var GH_BOUNCE = '#2f5629';
  var LEAF_LINE = '#3f5a24';
  var WOOD = '#9b7548', WOOD_LIGHT = '#cfa56f', WOOD_DARK = '#3b2a1a';

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function hash(str) {
    var h = 2166136261 >>> 0;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h >>> 0;
  }
  function rng(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function r1(x) { return Math.round(x * 10) / 10; }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function leafColor(rnd) { return LEAF_COLORS[Math.floor(rnd() * LEAF_COLORS.length)]; }

  function bez(p0, c1, c2, p1, t) {
    var u = 1 - t;
    return {
      x: u * u * u * p0.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * p1.x,
      y: u * u * u * p0.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * p1.y
    };
  }

  /**
   * A filled ribbon along a centre line with a width at every point.
   * hi = 0: normal ribbon. hi > 0: the centre line is moved towards the light (used for highlights).
   */
  function ribbon(pts, ws, hi) {
    var L = [], R = [];
    for (var i = 0; i < pts.length; i++) {
      var a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      var dx = b.x - a.x, dy = b.y - a.y;
      var len = Math.sqrt(dx * dx + dy * dy) || 1;
      var nx = -dy / len, ny = dx / len;
      var cx = pts[i].x, cy = pts[i].y;
      if (hi) {
        var sgn = (nx * 0.6 + ny * -0.8) >= 0 ? 1 : -1;
        cx += nx * sgn * ws[i] * hi;
        cy += ny * sgn * ws[i] * hi;
      }
      var hw = ws[i] / 2;
      L.push(r1(cx + nx * hw) + ' ' + r1(cy + ny * hw));
      R.push(r1(cx - nx * hw) + ' ' + r1(cy - ny * hw));
    }
    return 'M' + L.join('L') + 'L' + R.reverse().join('L') + 'Z';
  }

  function leafUse(x, y, rotDeg, sc, fill) {
    return '<use href="#ft-lf" xlink:href="#ft-lf" transform="translate(' + r1(x) + ' ' + r1(y) +
      ') rotate(' + Math.round(rotDeg) + ') scale(' + r1(sc) + ')" fill="' + fill + '"/>';
  }

  function brushUse(x, y, rotDeg, sx, sy, idx, fill, op) {
    return '<use href="#ft-br' + idx + '" transform="translate(' + r1(x) + ' ' + r1(y) +
      ') rotate(' + Math.round(rotDeg) + ') scale(' + r1(sx) + ' ' + r1(sy) + ')" fill="' + fill + '"' +
      (op ? ' opacity="' + op + '"' : '') + '/>';
  }

  /** 4 leafy-spray brush symbols: delicate branching stems + overlapping pointed almond leaves. */
  function buildBrushDefs() {
    var defs = '<path id="ft-blf" d="M0 0C5 -5.5 14 -5.5 22 0C14 5.5 5 5.5 0 0Z"/>';
    var baseAngles = [-1.9, -1.35, -0.85, -2.35];
    for (var b = 0; b < 4; b++) {
      var rb = rng(hash('br' + b));
      var g = '<g id="ft-br' + b + '">';
      var shoots = 3 + (b % 2);
      for (var s = 0; s < shoots; s++) {
        var sa = baseAngles[b] + (s - (shoots - 1) / 2) * (0.72 + rb() * 0.25) + (rb() - 0.5) * 0.35;
        var slen = 36 + rb() * 18;
        var sx0 = (rb() - 0.5) * 8, sy0 = (rb() - 0.5) * 8;
        var ex = sx0 + Math.cos(sa) * slen, ey = sy0 + Math.sin(sa) * slen;
        var mx = (sx0 + ex) * 0.5 + (rb() - 0.5) * 10, my = (sy0 + ey) * 0.5 + (rb() - 0.5) * 10;
        var nx = -Math.sin(sa) * 0.7, ny = Math.cos(sa) * 0.7;
        g += '<path d="M' + r1(sx0 - nx) + ' ' + r1(sy0 - ny) + 'Q' + r1(mx) + ' ' + r1(my) + ' ' + r1(ex) + ' ' + r1(ey) +
          'Q' + r1(mx + nx) + ' ' + r1(my + ny) + ' ' + r1(sx0 + nx) + ' ' + r1(sy0 + ny) + 'Z" opacity="0.72"/>';
        var pairs = 4 + Math.floor(rb() * 2);
        for (var p = 0; p < pairs; p++) {
          var t = 0.2 + 0.76 * p / pairs;
          var u = 1 - t;
          var px = u * u * sx0 + 2 * u * t * mx + t * t * ex;
          var py = u * u * sy0 + 2 * u * t * my + t * t * ey;
          var tang = Math.atan2(ey - sy0, ex - sx0);
          var side = (p % 2 ? 1 : -1) * (0.48 + rb() * 0.42);
          var lsc = (0.68 + rb() * 0.52) * (1.05 - t * 0.25);
          var lop = (0.74 + rb() * 0.24).toFixed(2);
          g += '<use href="#ft-blf" transform="translate(' + r1(px) + ' ' + r1(py) + ') rotate(' +
            Math.round((tang + side) * 180 / Math.PI) + ') scale(' + r1(lsc) + ')" opacity="' + lop + '"/>';
        }
        g += '<use href="#ft-blf" transform="translate(' + r1(ex) + ' ' + r1(ey) + ') rotate(' +
          Math.round(sa * 180 / Math.PI) + ') scale(' + r1(0.7 + rb() * 0.25) + ')" opacity="0.92"/>';
      }
      g += '</g>';
      defs += g;
    }
    return defs;
  }

  function cloud(cx, cy, s) {
    return '<g fill="#fff" opacity="0.7">' +
      '<ellipse cx="' + r1(cx) + '" cy="' + r1(cy) + '" rx="' + r1(78 * s) + '" ry="' + r1(24 * s) + '"/>' +
      '<ellipse cx="' + r1(cx + 46 * s) + '" cy="' + r1(cy - 15 * s) + '" rx="' + r1(50 * s) + '" ry="' + r1(29 * s) + '"/>' +
      '<ellipse cx="' + r1(cx - 44 * s) + '" cy="' + r1(cy - 9 * s) + '" rx="' + r1(42 * s) + '" ry="' + r1(23 * s) + '"/></g>';
  }

  function bird(cx, cy, s, rot, op) {
    return '<path d="M0 0Q-11 -10 -24 -4Q-13 -15 0 -4Q13 -15 24 -4Q11 -10 0 0L2 3L0 1L-2 3Z" transform="translate(' +
      r1(cx) + ' ' + r1(cy) + ') rotate(' + Math.round(rot) + ') scale(' + r1(s) + ')" fill="#1d3852" opacity="' + op + '"/>';
  }

  /** A small far-away tree for the hills. */
  function farTree(x, y, h, rnd) {
    var tw = h * 0.09;
    var g = '<rect x="' + r1(x - tw / 2) + '" y="' + r1(y - h * 0.42) + '" width="' + r1(tw) + '" height="' + r1(h * 0.42) + '" fill="#7d6f58"/>';
    var cols = ['#86ac73', '#93b67b', '#779f66'];
    for (var i = 0; i < 4; i++) {
      var cx = x + (rnd() - 0.5) * h * 0.34, cy = y - h * (0.55 + rnd() * 0.3), rr = h * (0.2 + rnd() * 0.12);
      g += '<circle cx="' + r1(cx) + '" cy="' + r1(cy) + '" r="' + r1(rr) + '" fill="' + cols[i % 3] + '"/>';
    }
    return g;
  }

  /** A soft round bush for the corners. */
  function bush(cx, cy, r, rnd) {
    var g = '';
    for (var i = 0; i < 6; i++) {
      var bx = cx + (rnd() - 0.5) * r * 1.5, by = cy + (rnd() - 0.5) * r * 0.5, br = r * (0.45 + rnd() * 0.35);
      g += '<circle cx="' + r1(bx) + '" cy="' + r1(by) + '" r="' + r1(br) + '" fill="url(#ft-bd)"/>';
      g += '<circle cx="' + r1(bx + br * 0.2) + '" cy="' + r1(by - br * 0.22) + '" r="' + r1(br * 0.62) + '" fill="url(#ft-bm)"/>';
    }
    return g;
  }

  /** Returns { svg, width, height } for a data object { title, people }. */
  function build(data) {
    var people = data.people || [];
    var n = people.length;
    var has = n > 0;
    var TAGH = 46;
    var measure = FT.layout.makeMeasure('700 26px ' + FT.layout.FONT, 42, 96, 480);
    var F = FT.layout.computeFan(people, { measure: measure, nodeH: TAGH });

    var bb = has ? F.bbox : { minX: -260, maxX: 260, minY: 100, maxY: 420 };
    var padX = 900, padTop = 780, padBot = 520;
    var half = Math.max(Math.abs(bb.minX), Math.abs(bb.maxX));
    var W = Math.max(3600, Math.ceil(half * 2 + padX * 2));
    var ox = W / 2;
    var Yg = Math.max(1750, padTop + bb.maxY);      // ground line in picture coordinates
    var H = Math.ceil(Yg + padBot);
    function SX(x) { return ox + x; }
    function SY(y) { return Yg - y; }

    var scene = rng(hash('scene'));
    var trunkW = clamp(24 + 24 * Math.sqrt(n), 190, 380);
    var C = has ? { x: SX(F.center.x), y: SY(F.center.y) } : null;

    // Figma art (js/assets.js): real shaded leaves and a bark picture. Without it the flat drawing is used.
    var AS = FT.assets || null;
    var realLeaves = !!AS && n <= 500;      // very big trees keep the light flat leaves, so they stay fast

    var photo = !!(AS && AS.photo);

    // Everything the WebGL renderer (js/gl-tree.js) needs: the same drawing as numbers instead of SVG text.
    var G = { W: W, H: H, Yg: Yg, ox: ox, trunkW: trunkW, trunkTopW: trunkW * 0.7, limbs: [], twigs: [], back: [], front: [], crown: [], trunk: null, tags: [], scene: null, title: String(data.title || '') };
    G.cur = G.back;
    function assetDefs() {
      var d = '';
      AS.leaves.forEach(function (L, i) { d += '<image id="ft-leaf' + (i + 1) + '" width="' + L.w + '" height="' + L.h + '" href="' + L.uri + '"/>'; });
      if (AS.leafBrush) d += '<image id="ft-lbrush" width="' + AS.leafBrush.w + '" height="' + AS.leafBrush.h + '" href="' + AS.leafBrush.uri + '"/>';
      d += '<image id="ft-barkimg" width="' + AS.barkSize + '" height="' + AS.barkSize + '" href="' + AS.bark + '"/>';
      d += '<pattern id="ft-barkP" patternUnits="userSpaceOnUse" width="' + AS.barkSize + '" height="' + AS.barkSize + '" patternTransform="scale(' + AS.barkScale + ')"><use href="#ft-barkimg"/></pattern>';
      d += '<image id="ft-folimg" width="' + AS.foliageSize + '" height="' + AS.foliageSize + '" href="' + AS.foliage + '"/>';
      d += '<pattern id="ft-folP" patternUnits="userSpaceOnUse" width="' + AS.foliageSize + '" height="' + AS.foliageSize + '" patternTransform="scale(' + AS.foliageScale + ')"><use href="#ft-folimg"/></pattern>';
      return d;
    }

    var brushStamp = (AS && AS.leafBrush)
      ? function (x, y, rotDeg, sx, sy, idx, fill, op) {
          var lb = AS.leafBrush;
          var bs = 250 / lb.w;
          return '<use href="#ft-lbrush" transform="translate(' + r1(x) + ' ' + r1(y) +
            ') rotate(' + Math.round(rotDeg) + ') scale(' + (sx * bs).toFixed(3) + ' ' + (sy * bs).toFixed(3) +
            ') translate(' + r1(-lb.w / 2) + ' ' + r1(-lb.h / 2) + ')"' +
            (op ? ' opacity="' + op + '"' : '') + '/>';
        }
      : brushUse;

    /** One leaf: a real photographed leaf (tip up, stalk at its foot) turned so it points along rotDeg. */
    function leafAt(x, y, rotDeg, sc, rnd) {
      if (!realLeaves) return leafUse(x, y, rotDeg, sc, leafColor(rnd));
      var k = Math.floor(rnd() * AS.leaves.length);
      var L = AS.leaves[k];
      var s = (62 * sc / AS.leafLen).toFixed(3);               // about 62 px long at sc = 1
      var sx = rnd() < 0.5 ? -s : s;                           // mirror some leaves so they do not all look the same
      G.cur.push({ x: x, y: y, rot: rotDeg, sc: sc, k: k, flip: sx < 0 });
      return '<use href="#ft-leaf' + (k + 1) + '" transform="translate(' + r1(x) + ' ' + r1(y) + ') rotate(' + Math.round(rotDeg + 90) +
        ') scale(' + sx + ' ' + s + ') translate(' + r1(-L.w / 2) + ' ' + r1(-L.h * 0.985) + ')"/>';
    }

    var out = [];
    out.push('<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="' + W + '" height="' + H +
      '" viewBox="0 0 ' + W + ' ' + H + '" font-family="' + FONT_ATTR + '">');

    /* ---------- definitions ---------- */
    out.push('<defs>' +
      '<linearGradient id="ft-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#cde2ec"/><stop offset="0.55" stop-color="#e5eee9"/><stop offset="1" stop-color="#f3f2e4"/></linearGradient>' +
      '<linearGradient id="ft-hill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9cba7c"/><stop offset="1" stop-color="#6f9a52"/></linearGradient>' +
      '<linearGradient id="ft-trunk" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#5b4129"/><stop offset="0.25" stop-color="#8a6a45"/>' +
      '<stop offset="0.55" stop-color="#b08a5c"/><stop offset="0.78" stop-color="#977250"/><stop offset="1" stop-color="#5b4129"/></linearGradient>' +
      // soft canopy: dark base, mid tone, light yellow-green patches
      '<radialGradient id="ft-bd" cx="0.55" cy="0.4" r="0.75"><stop offset="0" stop-color="#6c9640"/><stop offset="0.65" stop-color="#5a8a3b"/><stop offset="1" stop-color="#487533"/></radialGradient>' +
      '<radialGradient id="ft-bm" cx="0.55" cy="0.4" r="0.75"><stop offset="0" stop-color="#8db04c"/><stop offset="0.65" stop-color="#7aa044"/><stop offset="1" stop-color="#679637"/></radialGradient>' +
      '<radialGradient id="ft-shade" cx="0.5" cy="0.45" r="0.62"><stop offset="0" stop-color="#0a2a08" stop-opacity="0"/><stop offset="0.62" stop-color="#0a2a08" stop-opacity="0"/><stop offset="1" stop-color="#0a2a08" stop-opacity="0.6"/></radialGradient>' +
      '<radialGradient id="ft-bl" cx="0.55" cy="0.4" r="0.7"><stop offset="0" stop-color="#bcc658"/><stop offset="0.7" stop-color="#a2b94b"/><stop offset="1" stop-color="#88aa45" stop-opacity="0.5"/></radialGradient>' +
      '<filter id="ft-vibrant"><feColorMatrix type="saturate" values="1.09"/></filter>' +
      (AS ? assetDefs() : '') +
      '<linearGradient id="ft-bg-hi" x1="0.06" y1="0.06" x2="0.94" y2="0.94">' +
        '<stop offset="0" stop-color="#79ad41"/><stop offset="0.45" stop-color="#3d6c29"/><stop offset="1" stop-color="#152b16"/>' +
      '</linearGradient>' +
      '<linearGradient id="ft-bg-mid" x1="0.06" y1="0.06" x2="0.94" y2="0.94">' +
        '<stop offset="0" stop-color="#639638"/><stop offset="0.48" stop-color="#305a24"/><stop offset="1" stop-color="#112413"/>' +
      '</linearGradient>' +
      '<linearGradient id="ft-bg-shd" x1="0.06" y1="0.06" x2="0.94" y2="0.94">' +
        '<stop offset="0" stop-color="#355f26"/><stop offset="0.52" stop-color="#1c381a"/><stop offset="1" stop-color="#0c1c0f"/>' +
      '</linearGradient>' +
      '<g id="ft-lf"><path d="M0 0C7 -12 28 -14 50 0C28 14 7 12 0 0Z"/><path d="M3 0L42 0" fill="none" stroke="' + LEAF_LINE + '" stroke-width="1" stroke-opacity="0.6"/></g>' +
      buildBrushDefs() +
      '</defs>');

    /* ---------- background ---------- */
    if (photo && AS.bg) {
      // a real landscape photo: sky, far hills and a meadow. It is as wide as the picture and sits on the bottom edge,
      // so the meadow is under the trunk; above it the sky colour simply goes on.
      var bgS = Math.max(W / AS.bg.w, H * 0.8 / AS.bg.h);
      var bgW = AS.bg.w * bgS, bgH = AS.bg.h * bgS, bgX = (W - bgW) / 2, bgY = H - bgH;
      out.push('<defs><linearGradient id="ft-bgfade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000"/><stop offset="0.16" stop-color="#fff"/></linearGradient>' +
        '<mask id="ft-bgmask" maskUnits="userSpaceOnUse" x="' + r1(bgX) + '" y="' + r1(bgY) + '" width="' + r1(bgW) + '" height="' + r1(bgH) + '">' +
        '<rect x="' + r1(bgX) + '" y="' + r1(bgY) + '" width="' + r1(bgW) + '" height="' + r1(bgH) + '" fill="url(#ft-bgfade)"/></mask></defs>');
      out.push('<rect width="' + W + '" height="' + H + '" fill="' + AS.bg.topColor + '"/>');
      out.push('<image x="' + r1(bgX) + '" y="' + r1(bgY) + '" width="' + r1(bgW) + '" height="' + r1(bgH) +
        '" preserveAspectRatio="none" href="' + AS.bg.uri + '" mask="url(#ft-bgmask)"/>');
    } else {
    out.push('<rect width="' + W + '" height="' + H + '" fill="url(#ft-sky)"/>');
    out.push(cloud(W * 0.12, 220, 1.1), cloud(W * 0.9, 150, 1), cloud(W * 0.76, 300, 0.7));

    /* ---------- hazy mountains, hills and far trees ---------- */
    var mt = 'M0 ' + (Yg - 60);
    var peaks = [0.1, 0.22, 0.36, 0.5, 0.64, 0.78, 0.9, 1];
    peaks.forEach(function (p, i) { mt += 'L' + r1(W * p) + ' ' + r1(Yg - (i % 2 ? 110 : 250) - scene() * 40); });
    mt += 'V' + H + 'H0Z';
    out.push('<path d="' + mt + '" fill="#b4cbcb" opacity="0.6"/>');
    out.push('<path d="M0 ' + (Yg - 50) + 'C' + (W * 0.2) + ' ' + (Yg - 200) + ' ' + (W * 0.38) + ' ' + (Yg - 70) + ' ' + (W * 0.55) + ' ' + (Yg - 130) +
      'S' + (W * 0.88) + ' ' + (Yg - 210) + ' ' + W + ' ' + (Yg - 80) + 'V' + H + 'H0Z" fill="#bcd0b4" opacity="0.85"/>');
    out.push('<path d="M0 ' + (Yg - 20) + 'C' + (W * 0.15) + ' ' + (Yg - 100) + ' ' + (W * 0.35) + ' ' + (Yg - 30) + ' ' + (W * 0.5) + ' ' + (Yg - 62) +
      'S' + (W * 0.85) + ' ' + (Yg - 110) + ' ' + W + ' ' + (Yg - 30) + 'V' + H + 'H0Z" fill="#a6c29c" opacity="0.92"/>');
    var farCount = Math.min(26, Math.round(W / 130));
    var farG = '<g opacity="0.85">';
    for (var fT = 0; fT < farCount; fT++) {
      var ftx = scene() * W, fth = 60 + scene() * 70;
      var fty = Yg - 22 - scene() * 28;
      farG += farTree(ftx, fty, fth, scene);
    }
    out.push(farG + '</g>');
    // near hill (the ground the tree stands on)
    out.push('<path d="M0 ' + (Yg + 10) + 'C' + (W * 0.25) + ' ' + (Yg - 56) + ' ' + (W * 0.75) + ' ' + (Yg - 56) + ' ' + W + ' ' + (Yg + 10) +
      'V' + H + 'H0Z" fill="url(#ft-hill)"/>');
    // soft bushes in the corners
    out.push(bush(W * 0.04, Yg + 20, 120, scene), bush(W * 0.96, Yg + 10, 130, scene));

    }

    /* ---------- flying birds in the upper-left and upper-right sky ---------- */
    var skyBirds = [
      // Upper-left flock
      [0.09, 210, 1.15, -8, 0.72], [0.115, 185, 0.92, -5, 0.65], [0.14, 235, 1.05, -10, 0.7],
      [0.165, 200, 0.8, -4, 0.58], [0.185, 255, 0.72, -12, 0.52],
      // Upper-right flock
      [0.80, 195, 0.85, 7, 0.6], [0.825, 170, 1.1, 5, 0.74], [0.855, 215, 0.95, 9, 0.68],
      [0.88, 180, 0.78, 4, 0.56], [0.905, 240, 1.2, 10, 0.76], [0.925, 205, 0.7, 6, 0.5],
      // Distant mid-sky birds
      [0.06, 470, 0.68, -6, 0.48], [0.08, 495, 0.58, -9, 0.42],
      [0.91, 430, 0.72, 8, 0.5], [0.935, 455, 0.6, 5, 0.44]
    ];
    var birdSvg = '';
    skyBirds.forEach(function (b) { birdSvg += bird(W * b[0], b[1], b[2], b[3], b[4]); });
    out.push('<g>' + birdSvg + '</g>');
    // soft shadow under the crown
    var shadowRx = Math.min(half * 0.95, 900);
    if (photo) {      // soft shadow: dark in the middle, fading to nothing (no hard edge)
      out.push('<defs><radialGradient id="ft-gshadow"><stop offset="0" stop-color="#1d3a12" stop-opacity="0.42"/><stop offset="0.6" stop-color="#1d3a12" stop-opacity="0.18"/><stop offset="1" stop-color="#1d3a12" stop-opacity="0"/></radialGradient></defs>');
      out.push('<ellipse cx="' + r1(ox) + '" cy="' + r1(Yg + 26) + '" rx="' + r1(shadowRx) + '" ry="40" fill="url(#ft-gshadow)"/>');
    } else out.push('<ellipse cx="' + r1(ox) + '" cy="' + r1(Yg + 26) + '" rx="' + r1(shadowRx) + '" ry="34" fill="#2f5a25" opacity="0.2"/>');

    /* ---------- the tree ---------- */
    var P = {};
    var tags = [];
    people.forEach(function (p) {
      var q = F.pos[p.id];
      P[p.id] = { x: SX(q.x), y: SY(q.y), a: q.angle, stem: q.stem || 0, chain: q.chain, desc: q.desc, parent: q.parent, w: q.w, rot: 0 };
    });

    var branchDark = [], branchMid = [], branchHi = [], branchBark = [], twigPaths = [], sprigLeaves = [];
    var limbTex = [], barkShared = [];      // limbs that get the bark picture: {d, a}
    var anchors = [];                       // places where foliage grows: {x, y, r, leaves}
    var nodeLeaves = Math.max(5, Math.min(20, Math.round(20 - n * 0.05)));
    /* The more names, the fuller the crown: 0 for a small tree .. 1 for ~130 names */
    var fullness = clamp((n - 17) / 110, 0, 1);
    var maxMid = fullness > 0.3 ? 1 : 0;
    var sprigTip = 1;
    var sprigAlong = n > 500 ? 0 : (n > 60 ? 1 : 2);
    var subBlobs = 0;
    var trunkTopW = trunkW * 0.7;           // ONE value: width of the trunk top = start width of every limb that leaves it
    var forkW0 = 0;                       // total thickness of the limbs that leave the trunk top

    function branchWidth(desc) { return Math.min(trunkW * 0.62, 12 + 14 * Math.sqrt(desc)); }

    /** A twig with pointed leaves on both sides, ending in one leaf. */
    function sprig(sx, sy, ang, len, rnd, nL, sc) {
      G.cur = G.front;
      var curve = (rnd() < 0.5 ? -1 : 1) * (0.2 + rnd() * 0.3);
      var ex = sx + Math.cos(ang) * len, ey = sy + Math.sin(ang) * len;
      var cx = sx + Math.cos(ang - curve) * len * 0.55, cy = sy + Math.sin(ang - curve) * len * 0.55;
      G.twigs.push({ sx: sx, sy: sy, cx: cx, cy: cy, ex: ex, ey: ey });
      twigPaths.push('M' + r1(sx) + ' ' + r1(sy) + 'Q' + r1(cx) + ' ' + r1(cy) + ' ' + r1(ex) + ' ' + r1(ey));
      var side = rnd() < 0.5 ? 1 : -1;
      for (var i = 0; i < nL; i++) {
        var t = 0.28 + 0.68 * i / nL;
        var u = 1 - t;
        var px = u * u * sx + 2 * u * t * cx + t * t * ex;
        var py = u * u * sy + 2 * u * t * cy + t * t * ey;
        var dx = 2 * u * (cx - sx) + 2 * t * (ex - cx);
        var dy = 2 * u * (cy - sy) + 2 * t * (ey - cy);
        var a = Math.atan2(dy, dx);
        side = -side;
        var la = a + side * (0.62 + rnd() * 0.4);
        var cs = sc * (1.22 - t * 0.14) * (0.9 + rnd() * 0.2);
        var grad = rnd() < 0.45 ? 'url(#ft-bg-hi)' : 'url(#ft-bg-mid)';
        sprigLeaves.push(brushStamp(px, py, (rnd() - 0.5) * 60, cs, cs * (0.9 + rnd() * 0.18), Math.floor(rnd() * 4), grad));
      }
      var tipS = sc * 1.35;
      sprigLeaves.push(brushStamp(ex, ey, (rnd() - 0.5) * 45, tipS, tipS * 0.92, Math.floor(rnd() * 4), 'url(#ft-bg-hi)'));
      G.cur = G.back;
    }

    /*
     * Shape of the limb that carries a person's tag. A child limb does NOT start from the parent's
     * tag: it grows out of the parent's own limb at a different spot for every child (a fishbone,
     * not a trident), so brothers and sisters leave the parent at different heights.
     */
    var LEGACY_MAX = 1e9;   // one design for every size: limb -> tag -> twigs
    var bezCache = {};
    var kidsOf = {};
    people.forEach(function (pp) {
      var qq = P[pp.id];
      if (qq.chain || !qq.parent || !P[qq.parent] || P[qq.parent].chain) return;
      (kidsOf[qq.parent] = kidsOf[qq.parent] || []).push(pp.id);
    });
    Object.keys(kidsOf).forEach(function (pid) {
      kidsOf[pid].sort(function (a, b) {
        return Math.abs(P[b].a - P[pid].a) - Math.abs(P[a].a - P[pid].a) || (P[a].a - P[b].a);
      });
    });
    function limbBez(id) {
      if (bezCache[id]) return bezCache[id];
      var q = P[id];
      var par = q.parent && P[q.parent] ? P[q.parent] : C;
      var parentIsFan = q.parent && P[q.parent] && !P[q.parent].chain;
      var uQ = { x: Math.sin(q.a), y: -Math.cos(q.a) };
      var p0, dir;
      if (parentIsFan && n <= LEGACY_MAX) {
        // small/medium family: the limb simply grows out of the parent's tag and bends to the child's tag
        // the twigs start AFTER the parent's tag (where the parent's limb carries on past the tag), never behind it
        p0 = limbBez(q.parent).p3;
        var pu = { x: Math.sin(par.a), y: -Math.cos(par.a) }, pv = { x: -pu.y, y: pu.x };
        // children leave side by side across the parent's limb (leftmost child at the left ...) and each one
        // already points towards its own tag, so a bundle of twigs fans out cleanly instead of knotting
        var sb = kidsOf[q.parent] || [];
        var latOf = function (zid) { return (P[zid].x - p0.x) * pv.x + (P[zid].y - p0.y) * pv.y; };
        var myLat = latOf(id), rk = 0;
        sb.forEach(function (zid) { if (zid !== id && (latOf(zid) < myLat || (latOf(zid) === myLat && zid < id))) rk++; });
        if (sb.length > 1) {
          var off = (rk / (sb.length - 1) - 0.5) * Math.min(110, 24 * (sb.length - 1));
          p0 = { x: p0.x + pv.x * off, y: p0.y + pv.y * off };
        }
        var fgx = q.x - p0.x, fgy = q.y - p0.y, fgl = Math.sqrt(fgx * fgx + fgy * fgy) || 1;
        var fdx = pu.x * 0.35 + fgx / fgl, fdy = pu.y * 0.35 + fgy / fgl, fdl = Math.sqrt(fdx * fdx + fdy * fdy) || 1;
        dir = { x: fdx / fdl, y: fdy / fdl };
      } else if (parentIsFan) {
        var pb = limbBez(q.parent);
        // Fork at the parent's tag, like a real branch: at most two children leave from the same point.
        // Further children leave from lower points of the parent limb (>= 90px apart). The children
        // that bend furthest away leave lowest, the straightest ones at the tag, so limbs never cross.
        var sibs = kidsOf[q.parent];
        var rank = sibs.indexOf(id), nS = sibs.length;
        var fromTip = nS - 1 - rank;                 // 0 = straightest child
        var slot = Math.floor(fromTip / 2), inSlot = fromTip % 2;
        var ta = clamp(1 - slot * 90 / Math.max(120, pb.d), 0.15, 1);
        p0 = pb.at(ta);
        var pa = pb.at(Math.max(0, ta - 0.03));
        var tl = Math.sqrt((p0.x - pa.x) * (p0.x - pa.x) + (p0.y - pa.y) * (p0.y - pa.y)) || 1;
        var tx = (p0.x - pa.x) / tl, ty = (p0.y - pa.y) / tl;
        // leave the parent with a clear angle on the side of the own tag; bend back to the tag afterwards
        var gx = q.x - p0.x, gy = q.y - p0.y, gl = Math.sqrt(gx * gx + gy * gy) || 1;
        gx /= gl; gy /= gl;
        var phi = Math.atan2(tx * gy - ty * gx, tx * gx + ty * gy);
        var side = Math.abs(phi) > 0.1 ? (phi > 0 ? 1 : -1) : (inSlot ? 1 : -1);
        var th = side * clamp(Math.max(Math.abs(phi), 0.5 + 0.3 * inSlot), 0, 1.2);
        dir = { x: tx * Math.cos(th) - ty * Math.sin(th), y: tx * Math.sin(th) + ty * Math.cos(th) };
      } else {
        // limbs from the trunk start just ABOVE the last trunk tag (after the name), not behind it
        p0 = (q.parent && P[q.parent] && P[q.parent].chain) ? { x: par.x, y: par.y - TAGH / 2 - 4 } : { x: par.x, y: par.y + 36 };
        // several limbs leave the trunk top: they start side by side across its width (left child on the left ...)
        // and each one leaves already pointing towards its own tag, so they fan out instead of twisting around each other
        var fk = people.filter(function (z) { var zq = P[z.id]; return !zq.chain && (zq.parent ? P[zq.parent] && P[zq.parent].chain : true) && z.id !== id; });
        var left = 0, tot = 1;
        fk.forEach(function (z) { tot++; if (P[z.id].x < q.x || (P[z.id].x === q.x && z.id < id)) left++; });
        if (tot > 1) p0 = { x: p0.x + (tot > 1 ? (left / (tot - 1) - 0.5) * trunkTopW * 0.7 : 0), y: p0.y };
        var tcx = q.x - p0.x, tcy = q.y - p0.y, tcl = Math.sqrt(tcx * tcx + tcy * tcy) || 1;
        var upness = clamp(-tcy / tcl, 0, 1);   // 1 = the tag is straight above
        var dx0 = tcx / tcl, dy0 = tcy / tcl - 0.5 * upness, dl0 = Math.sqrt(dx0 * dx0 + dy0 * dy0) || 1;
        dir = { x: dx0 / dl0, y: dy0 / dl0 };
      }
      // the tag sits ON the limb; the limb carries on a little way past it (the stem) and forks there
      var d1 = Math.sqrt((q.x - p0.x) * (q.x - p0.x) + (q.y - p0.y) * (q.y - p0.y));
      var k = d1 * 0.42;
      var c1 = { x: p0.x + dir.x * k, y: p0.y + dir.y * k };
      var c2 = { x: q.x - uQ.x * k, y: q.y - uQ.y * k };
      var poly = [], cum = [0], M = 40, stem = q.stem || 0;
      if (q.desc > 0 && !q.chain) {   // the limb runs on to the far edge of its own tag, so the children's twigs begin after the name
        var eux = Math.max(Math.abs(uQ.x), 0.001), euy = Math.max(Math.abs(uQ.y), 0.001);
        stem = Math.max(stem, Math.min((q.w || 80) / 2 / eux, TAGH / 2 / euy) + 5);
      }
      for (var mi = 0; mi <= M; mi++) poly.push(bez(p0, c1, c2, { x: q.x, y: q.y }, mi / M));
      if (stem > 1) for (var si = 1; si <= 6; si++) poly.push({ x: q.x + uQ.x * stem * si / 6, y: q.y + uQ.y * stem * si / 6 });
      for (var pi = 1; pi < poly.length; pi++) {
        cum.push(cum[pi - 1] + Math.sqrt((poly[pi].x - poly[pi - 1].x) * (poly[pi].x - poly[pi - 1].x) + (poly[pi].y - poly[pi - 1].y) * (poly[pi].y - poly[pi - 1].y)));
      }
      var total = cum[cum.length - 1] || 1;
      function at(t) {
        var sd = clamp(t, 0, 1) * total, lo = 0;
        while (lo < cum.length - 2 && cum[lo + 1] < sd) lo++;
        var seg = cum[lo + 1] - cum[lo] || 1, f = (sd - cum[lo]) / seg;
        return { x: poly[lo].x + (poly[lo + 1].x - poly[lo].x) * f, y: poly[lo].y + (poly[lo + 1].y - poly[lo].y) * f };
      }
      return (bezCache[id] = { d: total, p0: p0, at: at, p3: poly[poly.length - 1] });
    }

    if (has) {
      people.forEach(function (p) {
        var q = P[p.id];
        if (q.chain) return;
        var rnd = rng(hash(p.id));

        var parentIsFan = q.parent && P[q.parent] && !P[q.parent].chain;
        var lb = limbBez(p.id);
        var d = lb.d, p0 = lb.p0;

        // tapered limb: thick where it leaves the parent, thinner towards the child
        var bw = branchWidth(q.desc);
        // limbs leaving the trunk start exactly as wide as the trunk top, so trunk and limbs join with no step
        var sideOfTrunk = !parentIsFan && q.parent && F.forkId && q.parent !== F.forkId;   // small side twig of a trunk name
        var w0 = (parentIsFan || sideOfTrunk) ? bw * 1.1 * (parentIsFan ? clamp(2.4 / Math.max(1, (kidsOf[q.parent] || []).length), 0.55, 1) : 1) : (q.desc === 0 ? Math.min(trunkTopW, bw * 1.8) : trunkTopW);   // a childless name next to the trunk gets a thin twig, not a wing
        var w1 = Math.max(6, bw * 0.7);
        if (!parentIsFan) forkW0 += w0;
        var N = clamp(Math.ceil(d / 16), 8, 30);
        var pts = [], ws = [], wsMid = [], wsHi = [];
        for (var i = 0; i <= N; i++) {
          var t = i / N;
          pts.push(lb.at(t));
          var wi = lerp(w0, w1, Math.pow(t, 0.8));
          ws.push(wi + 5 * Math.min(1, i / 4));
          wsMid.push(wi);
          wsHi.push(Math.max(1.4, wi * 0.2));
        }
        branchDark.push(ribbon(pts, ws));
        G.limbs.push({ pts: pts, ws: ws, wm: wsMid, desc: q.desc });
        var midD = ribbon(pts, wsMid);
        if (AS && n <= 300) {
          // the bark grooves must run along the limb: turn the picture to the limb direction
          var ref = lb.at(parentIsFan ? 0.5 : 0.08);  // limbs from the trunk leave it straight up: grooves match the trunk
          limbTex.push({ d: midD, a: Math.atan2(ref.y - p0.y, ref.x - p0.x) * 180 / Math.PI - 90, px: p0.x, py: p0.y });
        } else if (AS) {
          barkShared.push(midD);               // very big trees: one shared picture for all limbs (same colour)
        } else {
          branchMid.push(midD);
        }
        branchHi.push(ribbon(pts, wsHi, 0.22));
        if (bw >= 22) {
          // rough bark lines along thick limbs
          var bk = '';
          for (var bl = 0; bl < 3; bl++) {
            var u = (bl - 1) * 0.28;
            bk += 'M';
            for (var bi = 0; bi <= N; bi += 1) {
              var a = pts[Math.max(0, bi - 1)], b = pts[Math.min(N, bi + 1)];
              var dx = b.x - a.x, dy = b.y - a.y, ln = Math.sqrt(dx * dx + dy * dy) || 1;
              var off = u * wsMid[bi];
              bk += (bi ? 'L' : '') + r1(pts[bi].x - dy / ln * off) + ' ' + r1(pts[bi].y + dx / ln * off);
            }
          }
          branchBark.push(bk);
        }

        var tn = pts[N], tp = pts[N - 1];
        var tAng = Math.atan2(tn.y - tp.y, tn.x - tp.x);

        // thick limbs: the name tag tilts along the limb (only when the limb is not close to vertical)
        if (q.desc >= 3) {
          var deg = tAng * 180 / Math.PI;
          while (deg > 90) deg -= 180;
          while (deg < -90) deg += 180;
          if (Math.abs(deg) <= 50) q.rot = clamp(deg * 0.7, -30, 30);
        }

        // twigs with foliage sprays only at outer leaf-end tips (never floating on top of thick limbs)
        if (sprigTip > 0 && q.desc === 0) {
          for (var tt = 0; tt < sprigTip; tt++) {
            var spread = (tt - (sprigTip - 1) / 2) * 0.8;
            sprig(tn.x, tn.y, tAng + spread + (rnd() - 0.5) * 0.35, 58 + rnd() * 30, rnd, 2, 0.9);
          }
        }

        // ~88% lush branch-anchored foliage with ~12% natural sky-holes
        var steps = Math.min(maxMid, Math.floor(d / 115));
        for (var s = 1; s <= steps; s++) {
          var bt = 0.24 + 0.66 * s / (steps + 1);
          var pt = lb.at(bt);
          anchors.push({ x: pt.x, y: pt.y, r: 64 + rnd() * 30, leaves: Math.round(nodeLeaves * 0.48) });
        }
        var endR = q.desc === 0 ? (92 + rnd() * 34) : (72 + rnd() * 26);
        anchors.push({ x: q.x, y: q.y, r: endR, leaves: nodeLeaves });
      });

      var cnR = rng(hash('crown-lop')), cp1 = cnR() * 6.28, cp2 = cnR() * 6.28, cp3 = cnR() * 6.28, cp4 = cnR() * 6.28;
      var crownNoise = function (ang) {   // 0 .. 1, changes smoothly with the direction
        return 0.5 + 0.5 * (0.45 * Math.sin(ang + cp1) + 0.3 * Math.sin(2 * ang + cp2) + 0.2 * Math.sin(3.7 * ang + cp3) + 0.15 * Math.sin(6.3 * ang + cp4)) / 1.1;
      };
      anchors.forEach(function (an0) {
        var ca = Math.atan2(an0.x - C.x, C.y - an0.y);
        an0.r *= (0.85 + 0.32 * crownNoise(ca)) * (1 + 0.3 * fullness);
        an0.leaves = Math.round(an0.leaves * (0.8 + 0.4 * crownNoise(ca)));
      });

      /* ---- light interior crown fill (~25% natural sky-holes) ---- */
      if (n <= 400) {
        var Rmax = 0, maxA = 0;
        people.forEach(function (pp) {
          var qq = P[pp.id];
          if (qq.chain) return;
          Rmax = Math.max(Rmax, Math.sqrt((qq.x - C.x) * (qq.x - C.x) + (qq.y - C.y) * (qq.y - C.y)));
          maxA = Math.max(maxA, Math.abs(qq.a));
        });
        var cell = 110, grid = {};
        var gkey = function (x, y) { return Math.floor(x / cell) + ',' + Math.floor(y / cell); };
        anchors.forEach(function (a) { var k = gkey(a.x, a.y); (grid[k] = grid[k] || []).push(a); });
        var covered = function (x, y) {
          var cx = Math.floor(x / cell), cy = Math.floor(y / cell);
          for (var dx = -2; dx <= 2; dx++) for (var dy = -2; dy <= 2; dy++) {
            var list = grid[(cx + dx) + ',' + (cy + dy)];
            if (!list) continue;
            for (var i = 0; i < list.length; i++) {
              var ddx = list[i].x - x, ddy = list[i].y - y;
              if (ddx * ddx + ddy * ddy < list[i].r * list[i].r * 0.72) return true;
            }
          }
          return false;
        };
        var added = 0, fillCap = Math.round(70 + 330 * fullness), holeSkip = 0.54 - 0.4 * fullness;
        var edgeR = rng(hash('crown-edge')), ph1 = edgeR() * 6.28, ph2 = edgeR() * 6.28, ph3 = edgeR() * 6.28, holeR = rng(hash('crown-holes'));
        var edgeAt = function (ang) {
          var w = 0.5 * Math.sin(ang * 3 + ph1) + 0.3 * Math.sin(ang * 5.3 + ph2) + 0.2 * Math.sin(ang * 8.1 + ph3);
          return Rmax * (0.55 + 0.4 * crownNoise(ang) + 0.1 * w);
        };
        for (var gy = C.y - Rmax * 1.1; gy < C.y - 20 && added < fillCap; gy += 140) {
          for (var gx = C.x - Rmax * 1.1; gx < C.x + Rmax * 1.1 && added < fillCap; gx += 140) {
            var pr = Math.sqrt((gx - C.x) * (gx - C.x) + (gy - C.y) * (gy - C.y));
            var gAng = Math.atan2(gx - C.x, C.y - gy);
            if (pr < Rmax * 0.18 || pr > edgeAt(gAng)) continue;
            if (Math.abs(gAng) > maxA) continue;
            if (covered(gx, gy)) continue;
            if (holeR() < holeSkip) continue;
            var fa = { x: gx + (holeR() - 0.5) * 40, y: gy + (holeR() - 0.5) * 40, r: 60 + holeR() * 34, leaves: Math.round(nodeLeaves * 0.4) };
            anchors.push(fa);
            var fk = gkey(gx, gy);
            (grid[fk] = grid[fk] || []).push(fa);
            added++;
          }
        }
      }

      /* ---- leafy-spray brush canopy (shadow -> bounce -> midtone -> sunlit highlight, behind limbs) ---- */
      var cx0 = 1e9, cx1 = -1e9, cy0 = 1e9, cy1 = -1e9;
      anchors.forEach(function (a) {
        cx0 = Math.min(cx0, a.x - a.r); cx1 = Math.max(cx1, a.x + a.r);
        cy0 = Math.min(cy0, a.y - a.r); cy1 = Math.max(cy1, a.y + a.r);
      });
      var crownCx = (cx0 + cx1) * 0.5, crownCy = (cy0 + cy1) * 0.5;
      var crownRx = Math.max(1, (cx1 - cx0) * 0.5), crownRy = Math.max(1, (cy1 - cy0) * 0.5);
      function sunAt(px, py) {
        var nx = (px - crownCx) / crownRx, ny = (py - crownCy) / crownRy;
        return clamp(0.54 - 0.48 * nx - 0.58 * ny, 0, 1);
      }

      var ghShadow = [], ghBounce = [], ghMid = [], ghHi = [];
      anchors.forEach(function (a, i) {
        var ra = rng(hash('b' + i));
        var blobs = [{ x: a.x, y: a.y, r: a.r * (0.94 + ra() * 0.16) }];
        for (var sb = 0; sb < subBlobs; sb++) {
          var an = ra() * Math.PI * 2;
          blobs.push({ x: a.x + Math.cos(an) * a.r * 0.62, y: a.y + Math.sin(an) * a.r * 0.54, r: a.r * (0.78 + ra() * 0.22) });
        }
        blobs.forEach(function (bo) {
          G.crown.push({ x: bo.x, y: bo.y, r: bo.r * 1.08 });
          var baseS = clamp(bo.r / 48, 1.35, 2.35);

          // 1. Deep shadow spray base on ~58% of clusters
          if (ra() < 0.58) {
            ghShadow.push(brushStamp(
              bo.x + bo.r * 0.06, bo.y + bo.r * 0.08,
              (ra() - 0.5) * 60, baseS * (1.0 + ra() * 0.14), baseS * (0.94 + ra() * 0.12),
              Math.floor(ra() * 4), 'url(#ft-bg-shd)'
            ));
          }

          // 2. Main brush spray
          var mx = bo.x + bo.r * (ra() - 0.5) * 0.22;
          var my = bo.y + bo.r * (-0.05 + (ra() - 0.5) * 0.22);
          var mScale = baseS * (0.92 + ra() * 0.16);
          ghMid.push(brushStamp(
            mx, my, (ra() - 0.5) * 65, mScale, mScale * 0.94,
            Math.floor(ra() * 4), 'url(#ft-bg-mid)'
          ));

          // 3. Local brush-tip highlight on ~28% of clusters
          if (ra() < 0.28) {
            var hx = bo.x - bo.r * (0.1 + ra() * 0.14) + (ra() - 0.5) * bo.r * 0.18;
            var hy = bo.y - bo.r * (0.12 + ra() * 0.14) + (ra() - 0.5) * bo.r * 0.18;
            var hScale = baseS * (0.85 + ra() * 0.16);
            ghHi.push(brushStamp(
              hx, hy, (ra() - 0.5) * 60, hScale, hScale * 0.92,
              Math.floor(ra() * 4), 'url(#ft-bg-hi)'
            ));
          }
        });
      });

      /* ---- airy outer-rim brush sprays (natural leafy crown edge) ---- */
      var rc = 120, rg = {};
      anchors.forEach(function (a) { var k = Math.floor(a.x / rc) + ',' + Math.floor(a.y / rc); (rg[k] = rg[k] || []).push(a); });
      var insideOther = function (x, y, self) {
        var cx = Math.floor(x / rc), cy = Math.floor(y / rc);
        for (var dx = -2; dx <= 2; dx++) for (var dy = -2; dy <= 2; dy++) {
          var list = rg[(cx + dx) + ',' + (cy + dy)];
          if (!list) continue;
          for (var q2 = 0; q2 < list.length; q2++) {
            if (list[q2] === self) continue;
            var ex = list[q2].x - x, ey = list[q2].y - y;
            if (ex * ex + ey * ey < list[q2].r * list[q2].r * 0.82) return true;
          }
        }
        return false;
      };
      var rimBudget = 1600, rimStep = anchors.length > 260 ? 2 : 1;
      for (var ri2 = 0; ri2 < anchors.length && ghHi.length + ghMid.length < rimBudget * 2; ri2 += rimStep) {
        var aRim = anchors[ri2];
        var rr = rng(hash('r' + ri2));
        if (rr() < 0.58) {
          var an = rr() * Math.PI * 2;
          var px = aRim.x + Math.cos(an) * aRim.r * (0.9 + rr() * 0.24);
          var py = aRim.y + Math.sin(an) * aRim.r * (0.86 + rr() * 0.22);
          if (!insideOther(px, py, aRim)) {
            var rScale = 1.2 + rr() * 0.45;
            var isHi = rr() < 0.45;
            var targetArr = isHi ? ghHi : ghMid;
            targetArr.push(brushStamp(px, py, (rr() - 0.5) * 65, rScale, rScale * 0.9, Math.floor(rr() * 4), isHi ? 'url(#ft-bg-hi)' : 'url(#ft-bg-mid)'));
          }
        }
      }

      out.push('<g filter="url(#ft-vibrant)">' + ghShadow.join('') + ghBounce.join('') + ghMid.join('') + ghHi.join('') + '</g>');

      /* ---- trunk: flared foot, slight sway, tapering up to the fork ---- */
      var wb = trunkW, fl = trunkW * 0.34;
      var wt = trunkTopW;                    // same value the limbs start with
      var yb = Yg + 24, yt = C.y - (F.virtual ? 14 : TAGH / 2 + 12);       // the trunk runs up into the fork, hidden under the limbs
      var rb = rng(hash('bark'));
      var SM = 26;
      var tl = [], tr = [], cen = [];
      var sway = function (t) { return Math.sin(t * 3.2 + 0.6) * wb * 0.03; };
      var halfW = function (t) { return lerp(wb / 2, wt / 2, Math.pow(t, 0.85)) + fl * Math.exp(-t * 11); };
      for (var si = 0; si <= SM; si++) {
        var tt2 = si / SM;
        var yy = lerp(yb, yt, tt2);
        var hw = halfW(tt2) + (rb() - 0.5) * wb * 0.012;
        var cx2 = ox + sway(tt2);
        tl.push(r1(cx2 - hw) + ' ' + r1(yy));
        tr.push(r1(cx2 + hw) + ' ' + r1(yy));
        cen.push({ x: cx2, y: yy, hw: hw });
      }
      var topCapY = yt - wt * 0.2;
      G.trunk = { cen: cen, wt: wt, wb: wb, topCapY: topCapY };
      var trunkD = 'M' + tl.join('L') + 'Q' + r1(ox + sway(1)) + ' ' + r1(topCapY) + ' ' + tr[SM] + 'L' + tr.slice().reverse().join('L') + 'Z';

      var trunk = [];
      // roots first, the trunk covers their start
      var rootPaths = '', rootDark = '';
      [-1, 1].forEach(function (sd) {
        for (var ri = 0; ri < 3; ri++) {
          var rr = rng(hash('root' + sd + ri));
          var sx0 = ox + sd * (halfW(0.03) * (0.7 + ri * 0.12));
          var sy0 = yb - 40 - ri * 12;
          var len = wb * (0.34 + rr() * 0.3) + ri * 26;
          var ex0 = ox + sd * (halfW(0) + len);
          var ey0 = yb + 6 + rr() * 16;
          var rp0 = { x: sx0, y: sy0 }, rc1 = { x: sx0 + sd * len * 0.2, y: yb - 6 }, rc2 = { x: ex0 - sd * len * 0.4, y: ey0 - 4 }, rp1 = { x: ex0, y: ey0 };
          var rpts = [], rws = [], rws2 = [];
          for (var rk = 0; rk <= 10; rk++) {
            rpts.push(bez(rp0, rc1, rc2, rp1, rk / 10));
            var rw = lerp(32 - ri * 4, 4, Math.pow(rk / 10, 0.7));
            rws.push(rw + 5);
            rws2.push(rw);
          }
          rootDark += ribbon(rpts, rws);
          rootPaths += ribbon(rpts, rws2);
        }
      });
      trunk.push('<path d="' + rootDark + '" fill="' + WOOD_DARK + '"/>');
      trunk.push('<path d="' + rootPaths + '" fill="' + (AS ? 'url(#ft-barkP)' : '#8a6a45') + '"/>');

      trunk.push('<path d="' + trunkD + '" fill="url(#' + (AS ? 'ft-barkP' : 'ft-trunk') + ')"/>');
      // outline only along the two sides (a line across the top would look like a cut)
      trunk.push('<path d="M' + tl.join('L') + 'M' + tr.join('L') + '" fill="none" stroke="' + WOOD_DARK + '" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>');
      // lit band on one side, shadow band on the other side
      var litD = '', shade = '';
      for (var li = 0; li <= SM; li++) litD += (li ? 'L' : 'M') + r1(cen[li].x + cen[li].hw * 0.28) + ' ' + r1(cen[li].y);
      for (var lj = SM; lj >= 0; lj--) litD += 'L' + r1(cen[lj].x + cen[lj].hw * 0.62) + ' ' + r1(cen[lj].y);
      for (var si2 = 0; si2 <= SM; si2++) shade += (si2 ? 'L' : 'M') + r1(cen[si2].x - cen[si2].hw * 1.0) + ' ' + r1(cen[si2].y);
      for (var sj = SM; sj >= 0; sj--) shade += 'L' + r1(cen[sj].x - cen[sj].hw * 0.55) + ' ' + r1(cen[sj].y);
      trunk.push('<path d="' + litD + 'Z" fill="#e6c88f" opacity="0.22"/>');
      trunk.push('<path d="' + shade + 'Z" fill="#2b1c0e" opacity="0.22"/>');
      // bark: long wavy grooves that follow the trunk, plus short cracks
      var grooves = '';
      for (var g = 0; g < 14; g++) {
        var gu = (rb() - 0.5) * 1.7;
        var from = Math.floor(rb() * SM * 0.5), to = Math.min(SM, from + 6 + Math.floor(rb() * 12));
        grooves += 'M';
        for (var gi = from; gi <= to; gi++) {
          var wob = Math.sin(gi * 1.3 + g) * 3;
          grooves += (gi > from ? 'L' : '') + r1(cen[gi].x + gu * cen[gi].hw + wob) + ' ' + r1(cen[gi].y);
        }
      }
      trunk.push('<path d="' + grooves + '" fill="none" stroke="' + WOOD_DARK + '" stroke-opacity="0.32" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>');
      var cracks = '';
      for (var cr = 0; cr < 22; cr++) {
        var ci2 = Math.floor(rb() * SM);
        var cx3 = cen[ci2].x + (rb() - 0.5) * 1.6 * cen[ci2].hw;
        cracks += 'M' + r1(cx3) + ' ' + r1(cen[ci2].y) + 'l' + r1((rb() - 0.5) * 16) + ' ' + r1(-5 - rb() * 9);
      }
      trunk.push('<path d="' + cracks + '" fill="none" stroke="' + WOOD_DARK + '" stroke-opacity="0.35" stroke-width="2" stroke-linecap="round"/>');
      // knot hole
      var ki = Math.floor(SM * 0.38);
      var kx = cen[ki].x - cen[ki].hw * 0.22, ky = cen[ki].y;
      trunk.push('<ellipse cx="' + r1(kx) + '" cy="' + r1(ky) + '" rx="15" ry="24" fill="#7a5a38" stroke="' + WOOD_DARK + '" stroke-width="2.5"/>' +
        '<ellipse cx="' + r1(kx + 1) + '" cy="' + r1(ky + 3) + '" rx="9" ry="17" fill="#2b1c0e"/>');
      // moss at the foot
      trunk.push('<g fill="#6a9a48" opacity="0.4"><ellipse cx="' + r1(ox - wb * 0.28) + '" cy="' + r1(yb - 22) + '" rx="' + r1(wb * 0.16) + '" ry="16"/>' +
        '<ellipse cx="' + r1(ox + wb * 0.05) + '" cy="' + r1(yb - 12) + '" rx="' + r1(wb * 0.1) + '" ry="11"/></g>');
      out.push(trunk.join(''));

      // the little leaf sprays at the tips go UNDER the limbs: a branch is never hidden behind leaves
      out.push('<g filter="url(#ft-vibrant)">' + sprigLeaves.join('') + '</g>');
      /* ---- limbs: dark outline first, then wood, then light edge and bark ---- */
      out.push('<path d="' + branchDark.join('') + '" fill="' + WOOD_DARK + '"/>');
      if (branchMid.length) out.push('<path d="' + branchMid.join('') + '" fill="' + WOOD + '"/>');
      if (barkShared.length) out.push('<path d="' + barkShared.join('') + '" fill="url(#ft-barkP)"/>');
      if (limbTex.length) {
        var pats = '', texD = '';
        limbTex.forEach(function (lt, i) {
          pats += '<pattern id="ft-bk' + i + '" patternUnits="userSpaceOnUse" width="' + AS.barkSize + '" height="' + AS.barkSize + '" patternTransform="translate(' + r1(lt.px) + ' ' + r1(lt.py) +
            ') rotate(' + r1(lt.a) + ') translate(' + r1(-lt.px) + ' ' + r1(-lt.py) + ') scale(' + AS.barkScale + ')"><use href="#ft-barkimg"/></pattern>';
          texD += '<path d="' + lt.d + '" fill="url(#ft-bk' + i + ')"/>';
        });
        out.push('<defs>' + pats + '</defs>' + texD);
      }
      out.push('<path d="' + branchHi.join('') + '" fill="' + WOOD_LIGHT + '" opacity="' + (AS ? 0.3 : 0.6) + '"/>');
      if (branchBark.length && !AS) {
        out.push('<path d="' + branchBark.join('') + '" fill="none" stroke="' + WOOD_DARK + '" stroke-opacity="0.28" stroke-width="2" stroke-dasharray="4 11" stroke-linecap="round"/>');
      }
      // subtle outer twigs behind/at limb tips, then their leafy brush sprays
      if (twigPaths.length) {
        out.push('<path d="' + twigPaths.join('') + '" fill="none" stroke="' + WOOD_DARK + '" stroke-width="2.8" stroke-linecap="round"/>');
        out.push('<path d="' + twigPaths.join('') + '" fill="none" stroke="#8a6840" stroke-width="1.5" stroke-linecap="round"/>');
      }
    }

    /* ---------- ground: soft grass only ---------- */
    if (photo) {       // on the real meadow: a soft dark contact shadow instead of a flat green patch
      out.push('<ellipse cx="' + r1(ox) + '" cy="' + r1(Yg + 24) + '" rx="' + r1(trunkW * 0.7) + '" ry="14" fill="#1d3a12" opacity="0.35"/>');
    } else {
      out.push('<ellipse cx="' + r1(ox) + '" cy="' + r1(Yg + 30) + '" rx="' + r1(trunkW * 0.62) + '" ry="11" fill="#5d8f45" opacity="0.9"/>');
    }
    function grass(count, y0, y1, color, hmin, hrng) {
      var tufts = '';
      for (var tI = 0; tI < count; tI++) {
        var tx = scene() * W, ty = Yg + y0 + scene() * (y1 - y0);
        if (photo || scene() < 0.4) { tx = ox + (scene() - 0.5) * trunkW * 3.4; ty = Yg + 14 + scene() * 40; }
        var hh = hmin + scene() * hrng;
        tufts += 'M' + r1(tx) + ' ' + r1(ty) + 'q-4 ' + r1(-hh * 0.6) + ' -8 ' + r1(-hh) +
          'M' + r1(tx) + ' ' + r1(ty) + 'q0 ' + r1(-hh * 0.7) + ' 1 ' + r1(-hh * 1.2) +
          'M' + r1(tx) + ' ' + r1(ty) + 'q4 ' + r1(-hh * 0.55) + ' 9 ' + r1(-hh * 0.95);
      }
      out.push('<path d="' + tufts + '" fill="none" stroke="' + color + '" stroke-width="2.6" stroke-linecap="round"/>');
    }
    var tuftCount = photo ? 36 : Math.min(150, Math.round(W / 16));
    grass(tuftCount, 4, 60, '#4f8040', 12, 12);
    grass(tuftCount, 40, 120, '#6aa04e', 14, 16);

    /* ---------- Krishna playing the flute, with cows, to the right of the trunk ---------- */
    if (photo && AS.scene) {
      var scW = Math.max(trunkW * 3.3, W * 0.105);
      var scLeft = ox + trunkW * 0.4;        // Krishna leans his back on the right edge of the trunk
      scW = Math.min(scW, W - scLeft - 20);
      var scH = scW * AS.scene.h / AS.scene.w;
      var scBottom = Yg + 38;
      out.push('<ellipse cx="' + r1(scLeft + scW * 0.5) + '" cy="' + r1(scBottom - scH * 0.03) + '" rx="' + r1(scW * 0.55) + '" ry="' + r1(scH * 0.09) + '" fill="url(#ft-gshadow)"/>');
      G.scene = { x: scLeft, y: scBottom - scH, w: scW, h: scH, bottom: scBottom };
      out.push('<image x="' + r1(scLeft) + '" y="' + r1(scBottom - scH) + '" width="' + r1(scW) + '" height="' + r1(scH) + '" href="' + AS.scene.uri + '"/>');
    }

    /* ---------- tiny grass and tiny flowers round the trunk and the scene (hide the edge of the cut-out) ---------- */
    if (photo) {
      var gx0 = ox - trunkW * 1.5, gx1 = (AS.scene ? scLeft + scW : ox + trunkW * 1.5) + trunkW * 0.5;
      var gcols = ['#4d7d36', '#5f9142', '#74a852', '#3f6d2d'], fcols = ['#fbfbf4', '#f3c6d4', '#f6e27a', '#e9a0bb'];
      var gcount = Math.round((gx1 - gx0) / 5.5), blades = ['', '', '', ''], dots = '';
      for (var gI = 0; gI < gcount; gI++) {
        var gx = gx0 + scene() * (gx1 - gx0), gy = Yg + 12 + Math.pow(scene(), 0.8) * 40;
        var gh = 6 + scene() * 9, gk = Math.floor(scene() * 4), lean = (scene() - 0.5) * 7;
        blades[gk] += 'M' + r1(gx) + ' ' + r1(gy) + 'q' + r1(lean * 0.3) + ' ' + r1(-gh * 0.6) + ' ' + r1(lean) + ' ' + r1(-gh) +
          'M' + r1(gx + 2) + ' ' + r1(gy) + 'q' + r1(-lean * 0.2) + ' ' + r1(-gh * 0.5) + ' ' + r1(-lean * 0.6 + 2) + ' ' + r1(-gh * 0.8);
        if (scene() < 0.16) dots += '<circle cx="' + r1(gx + (scene() - 0.5) * 6) + '" cy="' + r1(gy - gh * (0.7 + scene() * 0.3)) + '" r="' + r1(1.6 + scene() * 1.7) + '" fill="' + fcols[Math.floor(scene() * 4)] + '"/>';
      }
      blades.forEach(function (b, bi) {
        if (b) out.push('<path d="' + b + '" fill="none" stroke="' + gcols[bi] + '" stroke-width="1.7" stroke-linecap="round"/>');
      });
      out.push(dots);
    }

    /* ---------- name tags ---------- */
    people.forEach(function (p) {
      var q = P[p.id];
      var tw = q.w, tx = q.x - tw / 2, ty = q.y - TAGH / 2;
      var label = p.wife ? (p.name + ' & ' + p.wife) : p.name;
      G.tags.push({ x: q.x, y: q.y, w: tw, rot: q.rot || 0, label: label });
      var tr2 = q.rot ? ' transform="rotate(' + r1(q.rot) + ' ' + r1(q.x) + ' ' + r1(q.y) + ')"' : '';
      tags.push('<g' + tr2 + '><rect x="' + r1(tx + 2) + '" y="' + r1(ty + 3) + '" width="' + tw + '" height="' + TAGH + '" rx="11" fill="#000" opacity="0.16"/>' +
        '<rect x="' + r1(tx) + '" y="' + r1(ty) + '" width="' + tw + '" height="' + TAGH + '" rx="11" fill="#f7e9c6" stroke="#6b4a28" stroke-width="1.8"/>' +
        '<text x="' + r1(q.x) + '" y="' + r1(q.y + 1) + '" text-anchor="middle" dominant-baseline="central" font-size="26" font-weight="700" fill="#33220f">' +
        esc(label) + '</text></g>');
    });
    out.push(tags.join(''));

    /* ---------- title (large stylish text only, no badge/box) ---------- */
    var title = String(data.title || '').trim();
    if (title) {
      var chars = Array.from(title).length;
      var fs = Math.max(58, 108 - Math.max(0, chars - 14) * 2.1);
      var cx = W / 2, cy = 148;
      var titleFont = "'Shrikhand', 'Farsan', 'Noto Serif Gujarati', Shruti, 'Noto Sans Gujarati', Georgia, serif";

      out.push('<defs>' +
        '<linearGradient id="ft-title-grad" x1="0" y1="0" x2="0" y2="1">' +
        '<stop offset="0" stop-color="#fffef7"/><stop offset="0.55" stop-color="#fff2c6"/><stop offset="1" stop-color="#f3ca6b"/></linearGradient>' +
        '</defs>');

      out.push('<g>' +
        '<text x="' + r1(cx + 3) + '" y="' + r1(cy + 6) + '" text-anchor="middle" dominant-baseline="central" font-size="' + r1(fs) +
        '" font-weight="400" letter-spacing="2" style="font-family:' + titleFont + '" fill="#0d2a47" opacity="0.32">' + esc(title) + '</text>' +
        '<text x="' + r1(cx) + '" y="' + r1(cy) + '" text-anchor="middle" dominant-baseline="central" font-size="' + r1(fs) +
        '" font-weight="400" letter-spacing="2" style="font-family:' + titleFont + '" fill="url(#ft-title-grad)" stroke="#2c1a0c" stroke-width="3.4" stroke-linejoin="round" paint-order="stroke fill">' +
        esc(title) + '</text>' +
      '</g>');
    }

    out.push('</svg>');
    return { svg: out.join(''), width: W, height: H, geom: G };
  }

  return { build: build };
});
