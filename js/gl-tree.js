/*
 * WebGL2 renderer for the family tree (prototype). No library: plain WebGL2.
 * It draws the SAME tree as the SVG renderer: FT.TreeView.build(data).geom holds all the numbers
 * (limbs, trunk, crown circles, leaves, tags, Krishna scene). Front view only, no animation.
 *
 *   FT.glTree.render(geom, FT.assets, container) -> Promise<{ canvas, overlay, toPNG() }>
 *
 * What the GPU adds compared with the SVG drawing:
 *  - round shading on limbs and trunk (light from the upper left), soft contact shadows
 *  - every leaf is one instanced sprite with its own light, so thousands are cheap
 *  - depth of field in the background: sharp at the ground line of the tree, blurred far away and very near
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.FT = root.FT || {};
  root.FT.glTree = api;
})(typeof self !== 'undefined' ? self : globalThis, function () {
  'use strict';

  function rng(seed) {
    var s = seed >>> 0 || 1;
    return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  }

  /* ---------- shaders ---------- */
  var VS_PX = '#version 300 es\nprecision highp float;\nuniform vec2 uRes;\n' +
    'vec4 toClip(vec2 p) { return vec4(p.x / uRes.x * 2.0 - 1.0, 1.0 - p.y / uRes.y * 2.0, 0.0, 1.0); }\n';

  // full picture quad with depth of field
  var VS_BG = VS_PX + 'in vec2 aPos; out vec2 vPx;\nvoid main() { vPx = aPos; gl_Position = toClip(aPos); }';
  var FS_BG = '#version 300 es\nprecision highp float;\nuniform sampler2D uTex; uniform vec4 uRect; uniform vec2 uRes; uniform float uFocusY; uniform vec3 uTop;\n' +
    'in vec2 vPx; out vec4 o;\n' +
    'void main() {\n' +
    '  float dFar = max(0.0, uFocusY - vPx.y) / (uRes.y * 0.5);\n' +
    '  float dNear = max(0.0, vPx.y - uFocusY) / (uRes.y * 0.25);\n' +
    '  float rad = 0.6 + 26.0 * pow(smoothstep(0.0, 1.0, dFar), 1.1) + 16.0 * pow(smoothstep(0.0, 1.0, dNear), 1.2);\n' +
    '  vec2 px = 1.0 / uRect.zw;\n' +
    '  vec3 acc = vec3(0.0); float wsum = 0.0;\n' +
    '  float lod = max(0.0, log2(max(rad, 1.0)) - 1.0);\n' +
    '  for (int i = 0; i < 36; i++) {\n' +
    '    float fi = float(i) + 0.5; float r = sqrt(fi / 36.0) * rad; float a = fi * 2.39996323;\n' +
    '    vec2 q = vPx + vec2(cos(a), sin(a)) * r;\n' +
    '    vec2 uv = (q - uRect.xy) / uRect.zw;\n' +
    '    acc += textureLod(uTex, clamp(uv, 0.001, 0.999), lod).rgb; wsum += 1.0;\n' +
    '  }\n' +
    '  vec3 c = acc / wsum;\n' +
    '  float fade = smoothstep(0.0, 0.16, (vPx.y - uRect.y) / uRect.w);\n' +
    '  o = vec4(mix(uTop, c, fade), 1.0);\n' +
    '}';

  // plain textured sprite (premultiplied alpha), optional radial soft shadow
  var VS_SPR = VS_PX + 'in vec2 aPos; in vec2 aUV; out vec2 vUV;\nvoid main() { vUV = aUV; gl_Position = toClip(aPos); }';
  var FS_SPR = '#version 300 es\nprecision highp float;\nuniform sampler2D uTex; uniform float uMode; uniform float uAlpha;\nin vec2 vUV; out vec4 o;\n' +
    'void main() {\n' +
    '  if (uMode > 0.5) { float d = length(vUV * 2.0 - 1.0); float a = (1.0 - smoothstep(0.0, 1.0, d)); a = a * a * uAlpha; o = vec4(vec3(0.114, 0.227, 0.07) * a, a); return; }\n' +
    '  o = texture(uTex, vUV);\n' +
    '}';

  // plain coloured triangles (grass)
  var VS_COL = VS_PX + 'in vec2 aPos; in vec4 aCol; out vec4 vCol;\nvoid main() { vCol = aCol; gl_Position = toClip(aPos); }';
  var FS_COL = '#version 300 es\nprecision highp float;\nin vec4 vCol; out vec4 o;\nvoid main() { o = vec4(vCol.rgb * vCol.a, vCol.a); }';

  // limbs / trunk / twigs: ribbon mesh with round shading
  var VS_MESH = VS_PX + 'in vec2 aPos; in vec4 aA; in vec3 aB; out vec4 vA; out vec3 vB;\n' +
    'void main() { vA = aA; vB = aB; gl_Position = toClip(aPos); }';
  var FS_MESH = '#version 300 es\nprecision highp float;\nuniform sampler2D uBark; uniform float uTile; uniform float uMode; uniform float uAlpha;\nin vec4 vA; in vec3 vB; out vec4 o;\n' +
    // vA = (u across -1..1, s along, width, 0), vB = (normal x, normal y, 0)
    'void main() {\n' +
    '  if (uMode > 1.5) { o = vec4(vec3(0.09, 0.07, 0.03) * uAlpha, uAlpha); return; }\n' +       // soft shadow
    '  if (uMode > 0.5) { o = vec4(0.23, 0.157, 0.078, 1.0); return; }\n' +                          // dark outline
    '  float u = clamp(vA.x, -1.0, 1.0);\n' +
    '  vec2 uv = vec2(u * vA.z * 0.5, vA.y) / uTile;\n' +
    '  vec3 c = texture(uBark, uv).rgb;\n' +
    '  vec3 N = normalize(vec3(vB.xy * u, sqrt(max(0.02, 1.0 - u * u))));\n' +
    '  vec3 L = normalize(vec3(-0.55, -0.6, 0.62));\n' +
    '  float dif = clamp(dot(N, L), 0.0, 1.0);\n' +
    '  float edge = smoothstep(1.0, 0.8, abs(u));\n' +
    '  vec3 col = c * (0.34 + 0.95 * dif) * mix(0.62, 1.0, edge);\n' +
    '  col += vec3(1.0, 0.92, 0.7) * pow(dif, 8.0) * 0.06;\n' +
    '  o = vec4(col, 1.0);\n' +
    '}';

  // crown: one instanced quad per circle, foliage picture + shade + sun
  var VS_CROWN = VS_PX + 'in vec2 aCorner; in vec3 aC; uniform float uPad; out vec2 vPx; out vec3 vC;\n' +
    'void main() { vec2 p = aC.xy + aCorner * aC.z * uPad; vPx = p; vC = aC; gl_Position = toClip(p); }';
  var FS_CROWN = '#version 300 es\nprecision highp float;\nuniform sampler2D uFol; uniform float uTile; uniform vec4 uBox;\nin vec2 vPx; in vec3 vC; out vec4 o;\n' +
    'void main() {\n' +
    '  float d = length(vPx - vC.xy) / vC.z;\n' +
    '  float a = 1.0 - smoothstep(0.985, 1.0, d);\n' +
    '  if (a <= 0.0) discard;\n' +
    '  vec3 base = vec3(0.165, 0.31, 0.125);\n' +
    '  vec3 fol = texture(uFol, vPx / uTile).rgb;\n' +
    '  vec3 c = mix(base, fol, 0.42);\n' +
    '  c *= mix(1.0, 0.62, smoothstep(0.55, 1.0, d) * 0.55);\n' +                                     // darker towards the circle edge
    '  vec2 g = (vPx - uBox.xy) / uBox.zw; float t = clamp((g.x + g.y) * 0.5, 0.0, 1.0);\n' +        // sun: upper left bright, lower right dark
    '  c = mix(c, vec3(1.0, 0.95, 0.69), 0.2 * (1.0 - smoothstep(0.0, 0.45, t)));\n' +
    '  c = mix(c, vec3(0.047, 0.165, 0.047), 0.42 * smoothstep(0.45, 1.0, t));\n' +
    '  o = vec4(c * a, a);\n' +
    '}';

  // leaves: one instanced sprite each
  var VS_LEAF = VS_PX + 'uniform vec2 uOff;\n' +
    'in vec2 aCorner; in vec4 aP; in vec4 aS; in vec4 aT; out vec2 vUV; out vec2 vPx; out float vRnd;\n' +
    // aP = x, y, rot(rad), size scale ; aS = leaf w, leaf h, flip, random ; aT = atlas u0, v0, u1, v1
    'void main() {\n' +
    '  vec2 loc = (aCorner * vec2(aS.x, aS.y) - vec2(aS.x * 0.5, aS.y * 0.985)) * vec2(aP.w * aS.z, aP.w);\n' +
    '  float cr = cos(aP.z), sr = sin(aP.z);\n' +
    '  vec2 p = vec2(loc.x * cr - loc.y * sr, loc.x * sr + loc.y * cr) + aP.xy + uOff;\n' +
    '  vUV = mix(aT.xy, aT.zw, aCorner); vPx = p; vRnd = aS.w;\n' +
    '  gl_Position = toClip(p);\n' +
    '}';
  var FS_LEAF = '#version 300 es\nprecision highp float;\nuniform sampler2D uAtlas; uniform float uShadow; uniform vec4 uBox;\nin vec2 vUV; in vec2 vPx; in float vRnd; out vec4 o;\n' +
    'void main() {\n' +
    '  vec4 t = texture(uAtlas, vUV);\n' +
    '  if (uShadow > 0.5) { float a = t.a * 0.3; o = vec4(vec3(0.02, 0.07, 0.02) * a, a); return; }\n' +
    '  vec2 g = (vPx - uBox.xy) / uBox.zw; float s = clamp((g.x + g.y) * 0.5, 0.0, 1.0);\n' +
    '  float light = mix(1.16, 0.74, smoothstep(0.1, 1.0, s)) * (0.88 + 0.24 * vRnd);\n' +
    '  o = vec4(t.rgb * light, t.a);\n' +
    '}';

  /* ---------- helpers ---------- */
  function compile(gl, type, src) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('shader: ' + gl.getShaderInfoLog(s));
    return s;
  }
  function program(gl, vs, fs) {
    var p = gl.createProgram();
    gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
    gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('link: ' + gl.getProgramInfoLog(p));
    var loc = {};
    var n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (var i = 0; i < n; i++) { var u = gl.getActiveUniform(p, i); loc[u.name] = gl.getUniformLocation(p, u.name); }
    p.u = loc; p.gl = gl;
    return p;
  }
  function loadImage(uri) {
    return new Promise(function (ok, bad) {
      var im = new Image();
      im.onload = function () { ok(im); };
      im.onerror = function () { bad(new Error('image')); };
      im.src = uri;
    });
  }
  function texture(gl, img, opt) {
    var t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, !!opt.premul);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    var wrap = opt.repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    return t;
  }
  function buf(gl, data) {
    var b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, data instanceof Float32Array ? data : new Float32Array(data), gl.STATIC_DRAW);
    return b;
  }
  function attr(gl, prog, name, b, size, stride, offset, divisor) {
    var l = gl.getAttribLocation(prog, name);
    if (l < 0) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.enableVertexAttribArray(l);
    gl.vertexAttribPointer(l, size, gl.FLOAT, false, stride * 4, offset * 4);
    gl.vertexAttribDivisor(l, divisor || 0);
  }

  /** Ribbon along points: floats per vertex = x y | u s w 0 | nx ny 0  (10 floats). Triangle strip. */
  function ribbon(pts, ws, sExtra) {
    var out = [], s = 0;
    for (var i = 0; i < pts.length; i++) {
      var a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      var dx = b.x - a.x, dy = b.y - a.y, ln = Math.sqrt(dx * dx + dy * dy) || 1;
      var nx = -dy / ln, ny = dx / ln;
      if (i > 0) { var ddx = pts[i].x - pts[i - 1].x, ddy = pts[i].y - pts[i - 1].y; s += Math.sqrt(ddx * ddx + ddy * ddy); }
      var h = ws[i] / 2;
      out.push(pts[i].x - nx * h, pts[i].y - ny * h, -1, s + (sExtra || 0), ws[i], 0, -nx, -ny, 0, 0);
      out.push(pts[i].x + nx * h, pts[i].y + ny * h, 1, s + (sExtra || 0), ws[i], 0, nx, ny, 0, 0);
    }
    return out;
  }

  /* ---------- main ---------- */
  function render(geom, AS, container, opts) {
    opts = opts || {};
    var W = geom.W, H = geom.H;
    var canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    canvas.style.cssText = 'width:100%;height:auto;display:block';
    var gl = canvas.getContext('webgl2', { antialias: true, premultipliedAlpha: true, preserveDrawingBuffer: true, alpha: false });
    if (!gl) return Promise.reject(new Error('no webgl2'));

    var imgs = [AS.bark, AS.foliage, AS.bg && AS.bg.uri, AS.scene && AS.scene.uri].concat(AS.leaves.map(function (l) { return l.uri; }));
    return Promise.all(imgs.map(function (u) { return u ? loadImage(u) : Promise.resolve(null); })).then(function (im) {
      var barkImg = im[0], folImg = im[1], bgImg = im[2], sceneImg = im[3], leafImgs = im.slice(4);

      gl.viewport(0, 0, W, H);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

      // leaf atlas (shelf packing, 8 px padding so mip-maps do not bleed)
      var PAD = 8, AW = 2048, ax = 0, ay = 0, rowH = 0, rects = [];
      leafImgs.forEach(function (L) {
        if (ax + L.width + PAD * 2 > AW) { ax = 0; ay += rowH; rowH = 0; }
        rects.push({ x: ax + PAD, y: ay + PAD, w: L.width, h: L.height });
        ax += L.width + PAD * 2; rowH = Math.max(rowH, L.height + PAD * 2);
      });
      var AH = 1; while (AH < ay + rowH) AH *= 2;
      var ac = document.createElement('canvas'); ac.width = AW; ac.height = AH;
      var actx = ac.getContext('2d');
      leafImgs.forEach(function (L, i) { actx.drawImage(L, rects[i].x, rects[i].y); });
      var atlasTex = texture(gl, ac, { premul: true });
      var texBark = texture(gl, barkImg, { repeat: true });
      var texFol = texture(gl, folImg, { repeat: true });
      var texBg = bgImg && texture(gl, bgImg, {});
      var texScene = sceneImg && texture(gl, sceneImg, { premul: true });

      var pBg = program(gl, VS_BG, FS_BG), pSpr = program(gl, VS_SPR, FS_SPR), pCol = program(gl, VS_COL, FS_COL);
      var pMesh = program(gl, VS_MESH, FS_MESH), pCrown = program(gl, VS_CROWN, FS_CROWN), pLeaf = program(gl, VS_LEAF, FS_LEAF);
      var quad = buf(gl, [0, 0, 1, 0, 0, 1, 1, 1]);
      var vaoOf = function () { var v = gl.createVertexArray(); gl.bindVertexArray(v); return v; };

      /* ----- background ----- */
      var bgS = AS.bg ? Math.max(W / AS.bg.w, H * 0.8 / AS.bg.h) : 1;
      var bgW = AS.bg ? AS.bg.w * bgS : W, bgH = AS.bg ? AS.bg.h * bgS : H, bgX = (W - bgW) / 2, bgY = H - bgH;
      var top = (AS.bg && AS.bg.topColor || '#3891df').replace('#', '');
      var topRGB = [parseInt(top.substr(0, 2), 16) / 255, parseInt(top.substr(2, 2), 16) / 255, parseInt(top.substr(4, 2), 16) / 255];
      gl.disable(gl.BLEND);
      var vaoBg = vaoOf();
      attr(gl, pBg, 'aPos', buf(gl, [0, 0, W, 0, 0, H, W, H]), 2, 2, 0);
      gl.useProgram(pBg);
      gl.uniform2f(pBg.u.uRes, W, H);
      gl.uniform4f(pBg.u.uRect, bgX, bgY, bgW, bgH);
      gl.uniform1f(pBg.u.uFocusY, geom.Yg);
      gl.uniform3f(pBg.u.uTop, topRGB[0], topRGB[1], topRGB[2]);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texBg);
      gl.uniform1i(pBg.u.uTex, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.enable(gl.BLEND);

      /* ----- sprite helper ----- */
      function sprite(x, y, w, h, tex, mode, alpha) {
        var v = vaoOf();
        attr(gl, pSpr, 'aPos', buf(gl, [x, y, x + w, y, x, y + h, x + w, y + h]), 2, 2, 0);
        attr(gl, pSpr, 'aUV', buf(gl, [0, 0, 1, 0, 0, 1, 1, 1]), 2, 2, 0);
        gl.useProgram(pSpr);
        gl.uniform2f(pSpr.u.uRes, W, H);
        gl.uniform1f(pSpr.u.uMode, mode || 0);
        gl.uniform1f(pSpr.u.uAlpha, alpha || 1);
        if (tex) { gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(pSpr.u.uTex, 0); }
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }

      // soft ground shadow under the tree
      sprite(geom.ox - geom.trunkW * 2.1, geom.Yg + 26 - 46, geom.trunkW * 4.2, 92, null, 1, 0.5);

      /* ----- crown (union of circles, one picture of foliage over all) ----- */
      var cb = [1e9, 1e9, -1e9, -1e9];
      geom.crown.forEach(function (c) { cb[0] = Math.min(cb[0], c.x - c.r); cb[1] = Math.min(cb[1], c.y - c.r); cb[2] = Math.max(cb[2], c.x + c.r); cb[3] = Math.max(cb[3], c.y + c.r); });
      var box = [cb[0], cb[1], Math.max(1, cb[2] - cb[0]), Math.max(1, cb[3] - cb[1])];
      var crownData = new Float32Array(geom.crown.length * 3);
      geom.crown.forEach(function (c, i) { crownData[i * 3] = c.x; crownData[i * 3 + 1] = c.y; crownData[i * 3 + 2] = c.r; });
      if (geom.crown.length) {
        var vCrown = vaoOf();
        attr(gl, pCrown, 'aCorner', buf(gl, [-1, -1, 1, -1, -1, 1, 1, 1]), 2, 2, 0);
        attr(gl, pCrown, 'aC', buf(gl, crownData), 3, 3, 0, 1);
        gl.useProgram(pCrown);
        gl.uniform2f(pCrown.u.uRes, W, H);
        gl.uniform1f(pCrown.u.uPad, 1.03);
        gl.uniform1f(pCrown.u.uTile, AS.foliageSize * AS.foliageScale);
        gl.uniform4f(pCrown.u.uBox, box[0], box[1], box[2], box[3]);
        gl.bindTexture(gl.TEXTURE_2D, texFol); gl.uniform1i(pCrown.u.uFol, 0);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, geom.crown.length);
      }

      /* ----- leaves ----- */
      function leafBuffers(list, seed) {
        var r = rng(seed), d = new Float32Array(list.length * 12);
        list.forEach(function (L, i) {
          var rc = rects[L.k], img = leafImgs[L.k];
          var s = 62 * L.sc / AS.leafLen;
          d.set([L.x, L.y, (L.rot + 90) * Math.PI / 180, s,
            img.width, img.height, L.flip ? -1 : 1, r(),
            rc.x / AW, rc.y / AH, (rc.x + rc.w) / AW, (rc.y + rc.h) / AH], i * 12);
        });
        return buf(gl, d);
      }
      function drawLeaves(list, b, shadow) {
        if (!list.length) return;
        var v = vaoOf();
        attr(gl, pLeaf, 'aCorner', quad, 2, 2, 0);
        attr(gl, pLeaf, 'aP', b, 4, 12, 0, 1);
        attr(gl, pLeaf, 'aS', b, 4, 12, 4, 1);
        attr(gl, pLeaf, 'aT', b, 4, 12, 8, 1);
        gl.useProgram(pLeaf);
        gl.uniform2f(pLeaf.u.uRes, W, H);
        gl.uniform2f(pLeaf.u.uOff, shadow ? 5 : 0, shadow ? 7 : 0);
        gl.uniform1f(pLeaf.u.uShadow, shadow ? 1 : 0);
        gl.uniform4f(pLeaf.u.uBox, box[0], box[1], box[2], box[3]);
        gl.bindTexture(gl.TEXTURE_2D, atlasTex); gl.uniform1i(pLeaf.u.uAtlas, 0);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, list.length);
      }
      var bBack = leafBuffers(geom.back, 7), bFront = leafBuffers(geom.front, 9);

      /* ----- meshes: limbs, trunk, twigs ----- */
      function meshDraw(verts, mode, alpha, tile) {
        var b = buf(gl, verts);
        gl.bindVertexArray(vaoOf());
        attr(gl, pMesh, 'aPos', b, 2, 10, 0);
        attr(gl, pMesh, 'aA', b, 4, 10, 2);
        attr(gl, pMesh, 'aB', b, 3, 10, 6);
        gl.useProgram(pMesh);
        gl.uniform2f(pMesh.u.uRes, W, H);
        gl.uniform1f(pMesh.u.uMode, mode);
        gl.uniform1f(pMesh.u.uAlpha, alpha || 1);
        gl.uniform1f(pMesh.u.uTile, tile);
        gl.bindTexture(gl.TEXTURE_2D, texBark); gl.uniform1i(pMesh.u.uBark, 0);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, verts.length / 10);
      }
      var barkTile = AS.barkSize * AS.barkScale;
      var limbOut = geom.limbs.map(function (l) { return ribbon(l.pts, l.ws); });
      var limbWood = geom.limbs.map(function (l) { return ribbon(l.pts, l.wm); });
      var limbShadow = geom.limbs.map(function (l) { return ribbon(l.pts.map(function (p) { return { x: p.x + 6, y: p.y + 9 }; }, 0), l.ws.map(function (w) { return w + 10; })); });

      // soft shadow of the limbs on the crown, then the back leaves with their own small shadows
      limbShadow.forEach(function (v) { meshDraw(v, 2, 0.28, barkTile); });
      drawLeaves(geom.back, bBack, true);
      drawLeaves(geom.back, bBack, false);

      // trunk
      var T = geom.trunk;
      if (T) {
        var tv = [], s = 0;
        T.cen.forEach(function (c, i) {
          if (i > 0) s += Math.abs(c.y - T.cen[i - 1].y);
          var o = 0.07;
          tv.push(c.x - c.hw - 4, c.y, -1, s, c.hw * 2 + 8, 0, -1, 0, 0, 0);
          tv.push(c.x + c.hw + 4, c.y, 1, s, c.hw * 2 + 8, 0, 1, 0, 0, 0);
        });
        var tw = [], s2 = 0;
        T.cen.forEach(function (c, i) {
          if (i > 0) s2 += Math.abs(c.y - T.cen[i - 1].y);
          tw.push(c.x - c.hw, c.y, -1, s2, c.hw * 2, 0, -1, 0, 0, 0);
          tw.push(c.x + c.hw, c.y, 1, s2, c.hw * 2, 0, 1, 0, 0, 0);
        });
        // limbs: dark outline, then wood (the trunk is drawn between so the joint is seamless)
        limbOut.forEach(function (v) { meshDraw(v, 1, 1, barkTile); });
        meshDraw(tv, 1, 1, barkTile);
        meshDraw(tw, 0, 1, barkTile);
        limbWood.forEach(function (v) { meshDraw(v, 0, 1, barkTile); });
      }

      /* ----- Krishna and the cows, then tiny grass over their base ----- */
      var S = geom.scene;
      if (S && texScene) {
        sprite(S.x - S.w * 0.05, S.bottom - S.h * 0.14, S.w * 1.1, S.h * 0.2, null, 1, 0.55);
        sprite(S.x, S.y, S.w, S.h, texScene, 0, 1);
      }
      var gr = rng(4242), gv = [], gx0 = geom.ox - geom.trunkW * 1.5, gx1 = (S ? S.x + S.w : geom.ox + geom.trunkW * 1.5) + geom.trunkW * 0.5;
      var cols = [[0.30, 0.49, 0.21], [0.37, 0.57, 0.26], [0.45, 0.66, 0.32], [0.25, 0.43, 0.18]];
      var count = Math.round((gx1 - gx0) / 3.2);
      for (var gi = 0; gi < count; gi++) {
        var gx = gx0 + gr() * (gx1 - gx0), gy = geom.Yg + 12 + Math.pow(gr(), 0.8) * 40, gh = 6 + gr() * 10, lean = (gr() - 0.5) * 8, c = cols[Math.floor(gr() * 4)];
        gv.push(gx - 1.2, gy, c[0], c[1], c[2], 1, gx + 1.2, gy, c[0], c[1], c[2], 1, gx + lean, gy - gh, c[0] * 1.15, c[1] * 1.15, c[2] * 1.1, 1);
      }
      var gb = buf(gl, gv);
      gl.bindVertexArray(vaoOf());
      attr(gl, pCol, 'aPos', gb, 2, 6, 0); attr(gl, pCol, 'aCol', gb, 4, 6, 2);
      gl.useProgram(pCol); gl.uniform2f(pCol.u.uRes, W, H);
      gl.drawArrays(gl.TRIANGLES, 0, gv.length / 6);

      /* ----- twigs and front leaves ----- */
      var tv2 = [];
      geom.twigs.forEach(function (t) {
        var pts = [], ws = [];
        for (var i = 0; i <= 8; i++) {
          var u = i / 8, v = 1 - u;
          pts.push({ x: v * v * t.sx + 2 * v * u * t.cx + u * u * t.ex, y: v * v * t.sy + 2 * v * u * t.cy + u * u * t.ey });
          ws.push(Math.max(1.6, 5.5 * (1 - u)));
        }
        var r = ribbon(pts, ws);
        meshDraw(r, 0, 1, barkTile);
      });
      drawLeaves(geom.front, bFront, true);
      drawLeaves(geom.front, bFront, false);

      /* ----- name tags (2D canvas on top: crisp text, same font as the SVG version) ----- */
      var overlay = document.createElement('canvas');
      overlay.width = W; overlay.height = H;
      overlay.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:auto;pointer-events:none';
      var c2 = overlay.getContext('2d');
      var font = '700 26px ' + ((typeof FT !== 'undefined' && FT.layout && FT.layout.FONT) || 'sans-serif');
      function roundRect(x, y, w, h, r) {
        c2.beginPath(); c2.moveTo(x + r, y); c2.arcTo(x + w, y, x + w, y + h, r); c2.arcTo(x + w, y + h, x, y + h, r); c2.arcTo(x, y + h, x, y, r); c2.arcTo(x, y, x + w, y, r); c2.closePath();
      }
      geom.tags.forEach(function (t) {
        var h = 46, x = t.x - t.w / 2, y = t.y - h / 2;
        c2.save();
        if (t.rot) { c2.translate(t.x, t.y); c2.rotate(t.rot * Math.PI / 180); c2.translate(-t.x, -t.y); }
        c2.fillStyle = 'rgba(0,0,0,0.16)'; roundRect(x + 2, y + 3, t.w, h, 11); c2.fill();
        c2.fillStyle = '#f7e9c6'; roundRect(x, y, t.w, h, 11); c2.fill();
        c2.lineWidth = 1.8; c2.strokeStyle = '#6b4a28'; c2.stroke();
        c2.font = font; c2.textAlign = 'center'; c2.textBaseline = 'middle'; c2.fillStyle = '#33220f';
        c2.fillText(t.label, t.x, t.y + 1);
        c2.restore();
      });

      var wrap = document.createElement('div');
      wrap.style.cssText = 'position:relative;width:100%';
      wrap.appendChild(canvas); wrap.appendChild(overlay);
      if (container) container.appendChild(wrap);

      return {
        canvas: canvas, overlay: overlay, element: wrap,
        /** the finished picture (tree + tags) as one canvas, for PNG / PDF */
        flatten: function () {
          var f = document.createElement('canvas'); f.width = W; f.height = H;
          var fc = f.getContext('2d'); fc.drawImage(canvas, 0, 0); fc.drawImage(overlay, 0, 0);
          return f;
        }
      };
    });
  }

  return { render: render };
});
