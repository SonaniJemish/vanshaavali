/*
 * Automatic tree layout. Nobody places nodes by hand.
 *
 * Every person gets a "slot" as wide as their whole family below them,
 * the parent sits in the middle above the children. Nodes never overlap.
 *
 * Output positions: x = centre of the node, y = top of the node (top-down tree).
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.FT = root.FT || {};
  root.FT.layout = api;
})(typeof self !== 'undefined' ? self : globalThis, function () {
  'use strict';

  function approxMeasure(name) {
    return Math.max(96, Array.from(String(name)).length * 13 + 40);
  }

  function buildTree(people) {
    var nodes = {};
    var roots = [];
    people.forEach(function (p) {
      nodes[p.id] = { id: p.id, name: p.name, parent: p.parent, wife: p.wife || '', children: [] };
    });
    people.forEach(function (p) {
      var n = nodes[p.id];
      if (p.parent && nodes[p.parent]) nodes[p.parent].children.push(n);
      else roots.push(n);
    });
    return { nodes: nodes, roots: roots };
  }

  /**
   * opts: measure(name)->width, nodeH, gapX, rootGapX, levelGap
   * returns { pos: {id:{x,y,w,h,depth,desc}}, rootIds, bbox, maxDepth }
   */
  function computeLayout(people, opts) {
    var o = {
      measure: approxMeasure,
      nodeH: 52,
      gapX: 28,
      rootGapX: 64,
      levelGap: 64
    };
    if (opts) for (var k in opts) if (Object.prototype.hasOwnProperty.call(opts, k) && opts[k] !== undefined) o[k] = opts[k];

    var tree = buildTree(people);
    var pos = {};
    var maxDepth = 0;

    function measureNode(n) {
      n.w = n.wife ? Math.max(o.measure(n.name), o.measure(n.wife)) : o.measure(n.name);
      var cw = 0;
      var desc = 0;
      for (var i = 0; i < n.children.length; i++) {
        measureNode(n.children[i]);
        cw += n.children[i].sub + (i ? o.gapX : 0);
        desc += 1 + n.children[i].desc;
      }
      n.cw = cw;
      n.desc = desc;
      n.sub = Math.max(n.w, cw);
    }

    function place(n, left, depth) {
      n.depth = depth;
      if (depth > maxDepth) maxDepth = depth;
      var x = left + (n.sub - n.cw) / 2;
      for (var i = 0; i < n.children.length; i++) {
        place(n.children[i], x, depth + 1);
        x += n.children[i].sub + o.gapX;
      }
      var cx;
      if (n.children.length) {
        cx = (n.children[0].cx + n.children[n.children.length - 1].cx) / 2;
        cx = Math.max(left + n.w / 2, Math.min(left + n.sub - n.w / 2, cx));
      } else {
        cx = left + n.sub / 2;
      }
      n.cx = cx;
      pos[n.id] = { x: cx, y: depth * (o.nodeH + o.levelGap), w: n.w, h: o.nodeH, depth: depth, desc: n.desc };
    }

    var cursor = 0;
    tree.roots.forEach(function (r, i) {
      measureNode(r);
      if (i) cursor += o.rootGapX;
      place(r, cursor, 0);
      cursor += r.sub;
    });

    var bbox = { minX: 0, minY: 0, maxX: 0, maxY: 0 };
    var first = true;
    Object.keys(pos).forEach(function (id) {
      var p = pos[id];
      var l = p.x - p.w / 2, r = p.x + p.w / 2, t = p.y, b = p.y + p.h;
      if (first) { bbox = { minX: l, minY: t, maxX: r, maxY: b }; first = false; }
      else {
        bbox.minX = Math.min(bbox.minX, l); bbox.maxX = Math.max(bbox.maxX, r);
        bbox.minY = Math.min(bbox.minY, t); bbox.maxY = Math.max(bbox.maxY, b);
      }
    });

    return {
      pos: pos,
      rootIds: tree.roots.map(function (r) { return r.id; }),
      bbox: bbox,
      maxDepth: maxDepth,
      options: o
    };
  }

  /*
   * Round "fan" layout for the tree (ped) view.
   *
   * A single oldest person (and anyone who has only one child) forms the trunk: they are
   * stacked straight up from the ground. The first person with 2+ children is the fork.
   * From the fork every generation sits on a bigger circle, children share the angle of
   * their parent, so the whole family spreads like a round crown.
   *
   * Coordinates: x to the right, y UP, the ground is y = 0, the trunk is at x = 0.
   * Returns { pos, chain, forkId, virtual, center, bbox, rings }.
   */
  function computeFan(people, opts) {
    var o = {
      measure: approxMeasure, nodeH: 40, pad: 16, gapW: 22,
      chainStep: 112, trunkLen: 190, ringMin: 138, maxAngleDeg: 100, shortKeep: 0.35
    };
    if (opts) for (var key in opts) if (Object.prototype.hasOwnProperty.call(opts, key) && opts[key] !== undefined) o[key] = opts[key];

    var out = {
      pos: {}, chain: [], forkId: null, virtual: false,
      center: { x: 0, y: 0 }, bbox: { minX: 0, maxX: 0, minY: 0, maxY: 0 }, rings: [0]
    };
    if (!people.length) return out;

    var tree = buildTree(people);

    function prep(nd) {
      nd.w = nd.wife ? o.measure(nd.name + ' & ' + nd.wife) : o.measure(nd.name);
      nd.desc = 0;
      nd.wt = 0;
      nd.leaves = 0;
      for (var i = 0; i < nd.children.length; i++) {
        prep(nd.children[i]);
        nd.desc += 1 + nd.children[i].desc;
        nd.wt += nd.children[i].wt;
        nd.leaves += nd.children[i].leaves;
      }
      if (!nd.children.length) { nd.wt = nd.w + o.gapW; nd.leaves = 1; }
    }
    tree.roots.forEach(prep);

    var virtual = tree.roots.length !== 1;
    var chain = [];
    var forkChildren;
    var forkNode = null;
    if (virtual) {
      forkChildren = tree.roots;
    } else {
      var cur = tree.roots[0];
      chain.push(cur);
      while (cur.children.length === 1) { cur = cur.children[0]; chain.push(cur); }
      forkNode = cur;
      forkChildren = cur.children;
    }
    var centerY = virtual ? o.trunkLen : chain.length * o.chainStep;

    var leafCount = 0;
    forkChildren.forEach(function (c) { leafCount += c.leaves; });
    var maxA = Math.min(o.maxAngleDeg, 40 + 12 * leafCount) * Math.PI / 180;

    // Deterministic per-node 0..1 pseudo-random helper so organic placement is stable across renders
    function nodeRand(str) {
      var h = 2166136261 >>> 0;
      for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
      h = Math.imul(h ^ (h >>> 15), h | 1) >>> 0;
      h ^= h + Math.imul(h ^ (h >>> 7), h | 61);
      return ((h ^ (h >>> 14)) >>> 0) / 4294967296;
    }

    var items = [];
    var byRing = [];
    function assign(nodes, a0, a1, ring, parentId, parentNd) {
      var total = 0;
      nodes.forEach(function (x) { total += x.wt; });
      var at = a0;
      nodes.forEach(function (nd, si) {
        nd.sib = si; nd.sibN = nodes.length;
        var span = (a1 - a0) * nd.wt / total;
        nd.span = span;
        nd.angle = at + span / 2;
        nd.ring = ring;
        nd.parentId = parentId;
        nd.par = parentNd || null;
        (byRing[ring] = byRing[ring] || []).push(nd);
        items.push(nd);
        var s0 = at;
        at += span;
        assign(nd.children, s0, at, ring + 1, nd.id, nd);
      });
    }
    assign(forkChildren, -maxA, maxA, 1, forkNode ? forkNode.id : null);

    // Break rigid concentric rings and uniform spokes for real crowns (keep tiny symmetric test trees exact)
    var organic = items.length > 4;
    if (organic) {
      items.forEach(function (nd) {
        var aj = (nodeRand(nd.id + ':a') - 0.5) * nd.span * 0.18;
        nd.angle += aj;
      });
    }

    var BIG = organic && items.length > (o.legacyMax || 80);
    // radius of every ring: big enough that neighbours on the ring do not touch
    var R = [0];
    for (var k = 1; k < byRing.length; k++) {
      var list = (byRing[k] || []).slice().sort(function (a, b) { return a.angle - b.angle; });
      var need = 0;
      list.forEach(function (nd, li) { nd.row = li % 2; });
      var gap = BIG ? 2 : 1;   // big families: tags of a ring sit on two alternating rows, so neighbours of the same row are 2 apart
      for (var i = gap; i < list.length; i++) {
        var a = list[i - gap], b = list[i];
        var X = (a.w + b.w) / 2 + o.pad, Y = o.nodeH + o.pad;
        var ds = Math.abs(Math.sin(b.angle) - Math.sin(a.angle));
        var dc = Math.abs(Math.cos(b.angle) - Math.cos(a.angle));
        var rx = ds > 1e-9 ? X / ds : Infinity;
        var ry = dc > 1e-9 ? Y / dc : Infinity;
        var r = Math.min(rx, ry);
        if (isFinite(r)) need = Math.max(need, r);
      }
      R[k] = Math.max(R[k - 1] + o.ringMin, need);
    }

    // Give each node its own organic radius while guaranteeing a visible branch from its parent
    function assignRadii(nodes, parentNd) {
      nodes.forEach(function (nd) {
        var base = R[nd.ring];
        if (organic) {
          var minR = parentNd
            ? parentNd.r + Math.max(o.ringMin * 0.98, 138)
            : Math.max(R[1] * 0.94, o.ringMin * 1.15);
          var spread = nd.children.length ? o.ringMin * 0.55 : o.ringMin * 0.95;
          var jitter = (nodeRand(nd.id + ':r') - 0.25) * spread;
          nd.r = Math.max(minR, base + jitter);
          // brothers/sisters alternate long and short: not every twig of a family is equally long
          if (parentNd && nd.sibN >= 2 && nd.sib % 2 === 1) nd.r = minR + (nd.r - minR) * o.shortKeep;

          // Ensure 2D distance between parent tag and child tag leaves a clear visible limb
          var px = parentNd ? parentNd.r * Math.sin(parentNd.angle) : 0;
          var py = parentNd ? parentNd.r * Math.cos(parentNd.angle) : 0;
          var minDist = parentNd ? Math.max(145, (parentNd.w + nd.w) * 0.26 + 96) : Math.max(160, nd.w * 0.4 + 115);
          var dx = nd.r * Math.sin(nd.angle) - px;
          var dy = nd.r * Math.cos(nd.angle) - py;
          var dist = Math.sqrt(dx * dx + dy * dy);
          if (dist < minDist) nd.r += (minDist - dist);
          if (BIG && nd.row) nd.r += o.nodeH + o.pad + 12;   // outer row of the zig-zag
        } else {
          nd.r = base;
        }
        assignRadii(nd.children, nd);
      });
    }
    var STEMFORK = false;   // big families only
    if (!STEMFORK) assignRadii(forkChildren, null);


    /*
     * Big families: every person sits on a SHORT twig from the fork of its parent. The parent's
     * own limb carries on a little way past its tag (the "stem") and only then splits into one twig
     * per child. When the neighbourhood is crowded the STEM is made longer (the whole family moves
     * outwards together); the twigs to the children stay short.
     */
    function packGroups() {
      var placedR = [];
      chain.forEach(function (nd, i) {
        placedR.push({ x: 0, y: (i + 1) * o.chainStep - centerY, w: nd.w });
      });
      var padX = o.pad + 26, padY = o.pad + 14;
      function clash(list, x, y, w) {
        for (var q = 0; q < list.length; q++) {
          var t = list[q];
          if (Math.abs(t.x - x) < (t.w + w) / 2 + padX && Math.abs(t.y - y) < o.nodeH + padY) return true;
        }
        return false;
      }
      for (var k = 1; k < byRing.length; k++) {
        var groups = [], byPar = {};
        (byRing[k] || []).forEach(function (nd) {
          var key = nd.par ? nd.par.id : '#';
          if (!byPar[key]) { byPar[key] = { par: nd.par, kids: [] }; groups.push(byPar[key]); }
          byPar[key].kids.push(nd);
        });
        groups.sort(function (a, b) { return a.kids[0].angle - b.kids[0].angle; });
        groups.forEach(function (g) {
          var kids = g.kids.slice().sort(function (a, b) { return a.angle - b.angle; });
          var par = g.par, r0 = par ? par.r : 0;
          var sMin = par ? 70 : 0;
          // a family stays inside the angle of its parent, so limbs of different families do not cross
          var lo = par ? par.angle - par.span / 2 - 0.10 : -maxA - 0.4, hi = par ? par.angle + par.span / 2 + 0.10 : maxA + 0.4;
          // try the family at its own angle first, then turned a little to either side; take the
          // cheapest way (short stem, small turn) that leaves every tag clear of the others
          function evalGroup(delta, sCap) {
            for (var s = sMin; s <= sCap; s += 14) {
              var tmp = [], rs = [], ok = true;
              for (var i = 0; i < kids.length && ok; i++) {
                var L = par ? (kids.length === 1 ? 130 : 150 + (i % 2 ? 60 : 0)) : 190 + (i % 2 ? 70 : 0);
                var R = r0 + s + L, an = kids[i].angle + delta;
                var x = R * Math.sin(an), y = R * Math.cos(an);
                if (an < lo || an > hi || clash(placedR, x, y, kids[i].w) || clash(tmp, x, y, kids[i].w)) ok = false;
                else { tmp.push({ x: x, y: y, w: kids[i].w }); rs.push(R); }
              }
              if (ok) return { s: s, rs: rs, tmp: tmp, cost: (s - sMin) + Math.abs(delta) * (r0 + 220) * 0.7, delta: delta };
            }
            return null;
          }
          var best = null;
          [0, 0.03, -0.03, 0.06, -0.06, 0.1, -0.1, 0.15, -0.15, 0.22, -0.22, 0.3, -0.3].forEach(function (dl) {
            var r = evalGroup(dl, 420);
            if (r && (!best || r.cost < best.cost)) best = r;
          });
          if (!best) best = evalGroup(0, 9000);
          if (!best) {   // cannot happen in practice: accept the plain position
            best = { s: sMin, rs: kids.map(function (k) { return r0 + sMin + 150; }), tmp: [], delta: 0 };
          }
          function turn(nd, dl) { nd.angle += dl; nd.children.forEach(function (c) { turn(c, dl); }); }
          if (best.delta) kids.forEach(function (nd) { turn(nd, best.delta); });
          placedR = placedR.concat(best.tmp);
          kids.forEach(function (nd, i) { nd.r = best.rs[i]; });
          if (par) par.stem = best.s;
        });
      }
    }

    if (STEMFORK) packGroups();

    function place(scale) {
      var arr = [];
      chain.forEach(function (nd, i) { arr.push({ nd: nd, x: 0, y: (i + 1) * o.chainStep }); });
      items.forEach(function (nd) {
        var r = nd.r * scale;
        arr.push({ nd: nd, x: r * Math.sin(nd.angle), y: centerY + r * Math.cos(nd.angle) });
      });
      return arr;
    }

    // safety net: if anything still touches (different rings near the sides), open the crown a bit
    function touching(arr) {
      if (arr.length > 2500) return false;
      var s = arr.slice().sort(function (p, q) { return (p.x - p.nd.w / 2) - (q.x - q.nd.w / 2); });
      for (var i = 0; i < s.length; i++) {
        var right = s[i].x + s[i].nd.w / 2 + 6;
        for (var j = i + 1; j < s.length; j++) {
          if (s[j].x - s[j].nd.w / 2 >= right) break;
          if (Math.abs(s[j].y - s[i].y) < o.nodeH + 6) return true;
        }
      }
      return false;
    }

    var scale = 1;
    var placed = place(scale);
    for (var guard = 0; guard < 60 && touching(placed); guard++) {
      scale *= 1.06;
      placed = place(scale);
    }

    // Big families: pull every family in towards its parent (whole sub-families move together), as far as the
    // tags allow. So the twigs of one parent stay short and equally long, and nothing ever overlaps.
    var pulled = false;
    if (BIG && items.length <= 700) {
      pulled = true;
      var byId = {}, kidsMap = {};
      placed.forEach(function (e) { byId[e.nd.id] = e; });
      placed.forEach(function (e) {
        var pid = e.nd.parent || null;
        (kidsMap[pid || '_'] = kidsMap[pid || '_'] || []).push(e);
      });
      var isChainId = {}; chain.forEach(function (c) { isChainId[c.id] = true; });
      var forkE = forkNode ? byId[forkNode.id] : null;
      var anchorOf = function (e) {
        var pe = e.nd.parent ? byId[e.nd.parent] : null;
        return pe || { x: 0, y: centerY };
      };
      var subtree = function (e) {
        var out2 = [e], stack = [e];
        while (stack.length) { var c = stack.pop(); (kidsMap[c.nd.id] || []).forEach(function (k) { out2.push(k); stack.push(k); }); }
        return out2;
      };
      var padPull = 26;   // a clear gap between neighbouring tags
      var clash = function (a, b) {
        return Math.abs(a.x - b.x) < (a.nd.w + b.nd.w) / 2 + padPull && Math.abs(a.y - b.y) < o.nodeH + padPull;
      };
      var order = items.slice().sort(function (a, b) { return a.ring - b.ring; });
      for (var pass = 0; pass < 70; pass++) {
        var any = false;
        order.forEach(function (nd) {
          var e = byId[nd.id]; if (!e) return;
          var an = anchorOf(e);
          var vx = e.x - an.x, vy = e.y - an.y, d = Math.sqrt(vx * vx + vy * vy);
          var forkKid = !nd.parent || (forkNode && nd.parent === forkNode.id);
          var Lmin = forkKid ? 340 : 285;
          if (d <= Lmin + 4) return;
          var st = Math.min(40, d - Lmin), sx = -vx / d * st, sy = -vy / d * st;
          var sub = subtree(e), inSub = {};
          sub.forEach(function (z) { inSub[z.nd.id] = true; });
          for (var i = 0; i < sub.length; i++) {
            var z = sub[i], nz = { x: z.x + sx, y: z.y + sy, nd: z.nd };
            if (nz.y < 80) return;                                   // never under the ground line
            for (var j = 0; j < placed.length; j++) {
              var w2 = placed[j];
              if (inSub[w2.nd.id]) continue;
              if (clash(nz, w2)) return;
            }
          }
          sub.forEach(function (z) { z.x += sx; z.y += sy; });
          any = true;
        });
        if (!any) break;
      }
      // final polish: wherever two tags are still closer than the gap, push them a little apart
      var G2 = 110, isFixed = {};
      chain.forEach(function (c) { isFixed[c.id] = true; });
      for (var it2 = 0; it2 < 300; it2++) {
        var moved2 = false;
        for (var a1 = 0; a1 < placed.length; a1++) {
          for (var b1 = a1 + 1; b1 < placed.length; b1++) {
            var A = placed[a1], B = placed[b1];
            var ox = (A.nd.w + B.nd.w) / 2 + G2 - Math.abs(A.x - B.x), oy = o.nodeH + G2 - Math.abs(A.y - B.y);
            if (ox <= 0 || oy <= 0) continue;
            var fa = isFixed[A.nd.id], fb = isFixed[B.nd.id];
            if (fa && fb) continue;
            var wa2 = fa ? 0 : (fb ? 1 : 0.5), wb2 = fb ? 0 : (fa ? 1 : 0.5);
            if (ox < oy) { var sx2 = A.x <= B.x ? -1 : 1; A.x += sx2 * ox * wa2; B.x -= sx2 * ox * wb2; }
            else { var sy2 = A.y <= B.y ? -1 : 1; A.y += sy2 * oy * wa2; B.y -= sy2 * oy * wb2; }
            moved2 = true;
          }
        }
        placed.forEach(function (e) { if (!isFixed[e.nd.id] && e.y < 80) e.y = 80; });
        if (!moved2) break;
      }
    }

    var minY = Infinity;
    placed.forEach(function (p) { minY = Math.min(minY, p.y - o.nodeH / 2); });
    var lift = Math.max(0, 80 - minY);

    var bb = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
    placed.forEach(function (p) {
      var nd = p.nd;
      var isChain = chain.indexOf(nd) !== -1;
      var depthIdx = isChain ? chain.indexOf(nd) : (virtual ? nd.ring - 1 : chain.length - 1 + nd.ring);
      var y = p.y + lift;
      out.pos[nd.id] = {
        x: p.x, y: y, w: nd.w, h: o.nodeH,
        depth: depthIdx, ring: isChain ? 0 : nd.ring,
        angle: isChain ? 0 : (pulled ? Math.atan2(p.x, y - lift - centerY) : nd.angle),
        stem: isChain ? 0 : (nd.stem || 0) * scale,
        desc: nd.desc, parent: nd.parent || null,
        chain: isChain
      };
      bb.minX = Math.min(bb.minX, p.x - nd.w / 2);
      bb.maxX = Math.max(bb.maxX, p.x + nd.w / 2);
      bb.minY = Math.min(bb.minY, y - o.nodeH / 2);
      bb.maxY = Math.max(bb.maxY, y + o.nodeH / 2);
    });

    out.chain = chain.map(function (c) { return c.id; });
    out.forkId = forkNode ? forkNode.id : null;
    out.virtual = virtual;
    out.center = { x: 0, y: centerY + lift };
    out.bbox = bb;
    out.rings = R.map(function (r) { return r * scale; });
    return out;
  }

  var FONT = '"Noto Sans Gujarati","Nirmala UI","Shruti","Lohit Gujarati","Segoe UI",system-ui,sans-serif';

  /** Browser only: measures the real text width with the real font. */
  function makeMeasure(fontCss, extra, min, max) {
    var ctx = null;
    try {
      ctx = document.createElement('canvas').getContext('2d');
      ctx.font = fontCss;
    } catch (e) { ctx = null; }
    return function (name) {
      var w = ctx ? ctx.measureText(String(name)).width : Array.from(String(name)).length * 13;
      return Math.min(max, Math.max(min, Math.ceil(w + extra)));
    };
  }

  return {
    computeLayout: computeLayout,
    computeFan: computeFan,
    buildTree: buildTree,
    approxMeasure: approxMeasure,
    makeMeasure: makeMeasure,
    FONT: FONT
  };
});
