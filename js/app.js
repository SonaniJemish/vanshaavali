/*
 * App: connects the store, the two views, the name popup, import/export.
 */
(function () {
  'use strict';

  var FT = window.FT;
  var io = FT.io;
  var translit = FT.translit;

  function $(sel) { return document.querySelector(sel); }
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  var stage = $('#stage'), world = $('#world');
  var canvasLayer = $('#canvasLayer'), treeLayer = $('#treeLayer');
  var actionbar = $('#actionbar'), emptyEl = $('#empty');
  var titleEl = $('#title'), treeTitleInput = $('#treeTitleInput'), dirtyEl = $('#dirty');
  var fileInput = $('#fileInput');

  var store = new FT.Store();
  store.load();

  var pz = new FT.PanZoom(stage, world, { ignore: '.node, .actionbar, .empty-card, .zoombar, .historybar, .canvas-title-wrap' });
  var canvas = new FT.CanvasView(canvasLayer);

  var view = 'canvas';
  var selectedId = null;
  var viewStates = { canvas: null, tree: null };
  var treeBox = { width: 1100, height: 700 };

  /* ================= rendering ================= */

  /*
   * The tree is a big SVG (thousands of elements, patterns, 1 MB of pictures). Keeping it live in the page makes every
   * pan/zoom redraw it. So it is drawn ONCE into a bitmap (canvas) and the page only moves that bitmap: smooth on phones.
   * If the browser cannot make the bitmap, the live SVG is shown instead (slower, but it works).
   */
  var treeLoader = $('#treeLoader'), btnSkipLoader = $('#btnSkipLoader');
  var treeToken = 0;
  function setTreeLoading(on) {
    if (treeLoader) treeLoader.classList.toggle('hidden', !on);
    if (on && !treeLayer.querySelector('canvas, svg')) treeLayer.classList.add('loading');
  }
  if (btnSkipLoader) {
    btnSkipLoader.addEventListener('click', function () {
      treeToken++;
      setTreeLoading(false);
      if (treeLayer.querySelector('canvas, svg')) {
        treeLayer.classList.remove('loading');
      } else {
        setView('canvas');
      }
    });
  }
  function revealTree() {
    window.requestAnimationFrame(function () {
      treeLayer.classList.remove('loading');
      if (treeLoader) treeLoader.classList.add('hidden');
    });
  }
  function renderTree(showLoader) {
    var hasRendered = !!treeLayer.querySelector('canvas, svg');
    if (showLoader || !hasRendered) setTreeLoading(true);
    var b = FT.TreeView.build(store.data);
    treeBox = b;
    var my = ++treeToken;
    function live() {
      if (my !== treeToken) return;
      treeLayer.innerHTML = b.svg;
      revealTree();
    }
    var url = URL.createObjectURL(new Blob([b.svg], { type: 'image/svg+xml;charset=utf-8' }));
    var img = new Image();
    img.onerror = function () { URL.revokeObjectURL(url); live(); };
    img.onload = function () {
      URL.revokeObjectURL(url);
      if (my !== treeToken) return;                       // a newer tree is already on its way
      // sharp enough to zoom in, small enough for phones (iPhone limit is about 16 million pixels per canvas)
      var scale = Math.min(1.25, 5000 / Math.max(b.width, b.height), Math.sqrt(9000000 / (b.width * b.height)));
      var c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(b.width * scale));
      c.height = Math.max(1, Math.round(b.height * scale));
      var g = c.getContext('2d');
      if (!g) { live(); return; }
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, 0, 0, c.width, c.height);
      c.style.width = b.width + 'px';
      c.style.height = b.height + 'px';
      c.style.display = 'block';
      treeLayer.innerHTML = '';
      treeLayer.appendChild(c);
      revealTree();
    };
    img.src = url;
  }

  function render(animate) {
    var people = store.data.people;
    emptyEl.classList.toggle('hidden', people.length > 0);
    if (titleEl) titleEl.textContent = store.data.title;
    if (treeTitleInput && document.activeElement !== treeTitleInput) {
      treeTitleInput.value = store.data.title || '';
    }
    document.title = 'Pitrunama · પિતૃનામા';
    if (view === 'canvas') {
      if (treeLoader) treeLoader.classList.add('hidden');
      canvas.render(people, selectedId, animate);
    }
    else renderTree();
    updateToolbar();
    updateActionBar();
  }

  function fitView(animate) {
    if (view === 'canvas') {
      var bb = canvas.getBBox(), narrow = stage.clientWidth < 700;
      if (!narrow) { pz.fit(bb, animate, 70, 1.1); return; }
      // phone: never shrink the names to dots; keep them readable and let the person pan
      var st = pz.fitState(bb, 14, 1.1), MINK = 0.62;
      if (st.k < MINK) {
        st = { k: MINK, x: stage.clientWidth / 2 - ((bb.minX + bb.maxX) / 2) * MINK, y: 78 - bb.minY * MINK };
      }
      if (animate) pz.animateTo(st); else pz.setState(st);
    }
    else pz.fit({ minX: 0, minY: 0, maxX: treeBox.width, maxY: treeBox.height }, animate, 16, 1);
  }

  function updateToolbar() {
    $('#btnUndo').disabled = !store.canUndo();
    $('#btnRedo').disabled = !store.canRedo();
    dirtyEl.classList.toggle('hidden', !(store.dirtySinceExport && store.data.people.length));
  }

  function updateActionBar() {
    if (view !== 'canvas' || !selectedId || !canvas.disp[selectedId] || !canvas.layout || !canvas.layout.pos[selectedId]) {
      actionbar.classList.add('hidden');
      return;
    }
    var d = canvas.disp[selectedId];
    var h = canvas.layout.pos[selectedId].h;
    var s = pz.s;
    var p = store.get(selectedId);
    var wifeBtn = actionbar.querySelector('[data-act="wife"]');
    if (wifeBtn) wifeBtn.textContent = p && p.wife ? 'Edit Wife' : '+ Wife';
    actionbar.classList.remove('hidden');
    var barH = actionbar.offsetHeight || 44;
    var left = s.x + s.k * d.x;
    var top = s.y + s.k * (d.y + h) + 10;
    if (top + barH > stage.clientHeight - 8) top = s.y + s.k * d.y - barH - 10;
    actionbar.style.left = Math.round(left) + 'px';
    actionbar.style.top = Math.round(top) + 'px';
  }

  function select(id) {
    selectedId = id;
    canvas.setSelected(id);
    updateActionBar();
  }

  pz.onChange(updateActionBar);
  canvas.onDraw = updateActionBar;
  window.addEventListener('resize', updateActionBar);

  store.subscribe(function (info) {
    if (selectedId && !store.get(selectedId)) selectedId = null;
    if (info.type === 'add') selectedId = info.id;
    render(info.type !== 'replace');
    if (info.type === 'replace') fitView(false);
    if (info.type === 'add' && view === 'canvas') {
      var r = canvas.targetRect(info.id);
      if (r) pz.reveal(r, true);
    }
  });

  /* ================= views ================= */

  function setView(v) {
    if (v === view) return;
    viewStates[view] = pz.getState();
    view = v;
    stage.setAttribute('data-view', v);
    canvasLayer.classList.toggle('hidden', v !== 'canvas');
    treeLayer.classList.toggle('hidden', v !== 'tree');
    $('#tabCanvas').classList.toggle('active', v === 'canvas');
    $('#tabTree').classList.toggle('active', v === 'tree');
    render(false);
    if (viewStates[v]) pz.setState(viewStates[v]);
    else fitView(false);
  }

  $('#tabCanvas').addEventListener('click', function () { setView('canvas'); });
  $('#tabTree').addEventListener('click', function () { setView('tree'); });
  $('#zIn').addEventListener('click', function () { pz.zoomBy(1.25); });
  $('#zOut').addEventListener('click', function () { pz.zoomBy(0.8); });
  $('#zFit').addEventListener('click', function () { fitView(true); });

  /* ================= clicking on the canvas ================= */

  canvasLayer.addEventListener('click', function (e) {
    var n = e.target.closest('.node');
    if (n) select(n.getAttribute('data-id'));
  });
  canvasLayer.addEventListener('dblclick', function (e) {
    var n = e.target.closest('.node');
    if (n) openEdit(n.getAttribute('data-id'));
  });
  stage.addEventListener('click', function (e) {
    if (e.target.closest('.node, .actionbar, .zoombar, .historybar, .empty-card, .canvas-title-wrap')) return;
    if (pz.justDragged) return;
    if (view === 'canvas') select(null);
  });

  actionbar.addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b || !selectedId) return;
    var act = b.getAttribute('data-act');
    if (act === 'parent') openParent(selectedId);
    else if (act === 'child') openChild(selectedId);
    else if (act === 'sibling') openSibling(selectedId);
    else if (act === 'wife') openWife(selectedId);
    else if (act === 'edit') openEdit(selectedId);
    else if (act === 'delete') doDelete(selectedId);
  });

  /* ================= actions ================= */

  function openParent(id) { openModal('parent', id, ''); }
  function openChild(id) { openModal('child', id, ''); }
  function openSibling(id) { openModal('sibling', id, ''); }
  function openWife(id) { var p = store.get(id); if (p) openModal('wife', id, p.wife || ''); }
  function openEdit(id) { var p = store.get(id); if (p) openModal('edit', id, p.name); }

  var delModal = $('#delModal'), delTitle = $('#delTitle'), delMsg = $('#delMsg');
  var delConfirm = $('#delConfirm'), delCancel = $('#delCancel');
  var pendingDeleteId = null;

  function closeDeleteModal() {
    pendingDeleteId = null;
    delModal.classList.add('hidden');
  }

  function doDelete(id) {
    var p = store.get(id);
    if (!p) return;
    var n = store.countDescendants(id);
    pendingDeleteId = id;
    if (n > 0) {
      delTitle.textContent = '⚠️ ચેતવણી';
      delMsg.textContent = '"' + p.name + '" ની નીચે ' + n + ' સંતાનો/વંશજો છે! જો તમે આને ડિલીટ કરશો તો તેની નીચેના બધા જ ' + n + ' નામ પણ ડિલીટ થઈ જશે.';
      delConfirm.textContent = 'હા, બધું ડિલીટ કરો';
    } else {
      delTitle.textContent = 'ડિલીટ કરવું છે?';
      delMsg.textContent = '"' + p.name + '" ને ડિલીટ કરવું છે?';
      delConfirm.textContent = 'ડિલીટ કરો';
    }
    delModal.classList.remove('hidden');
    delCancel.focus();
  }

  delConfirm.addEventListener('click', function () {
    var id = pendingDeleteId;
    closeDeleteModal();
    if (!id) return;
    var p = store.get(id);
    if (!p) return;
    selectedId = p.parent && store.get(p.parent) ? p.parent : null;
    store.remove(id);
  });
  delCancel.addEventListener('click', closeDeleteModal);
  delModal.addEventListener('click', function (e) { if (e.target === delModal) closeDeleteModal(); });
  delModal.addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.stopPropagation(); closeDeleteModal(); } });

  $('#btnRoot').addEventListener('click', function () { openModal('root', null, ''); });
  $('#btnFirst').addEventListener('click', function () { openModal('root', null, ''); });
  $('#btnUndo').addEventListener('click', function () { store.undo(); });
  $('#btnRedo').addEventListener('click', function () { store.redo(); });
  /* ================= reusable Gujlish -> Gujarati suggestion helper ================= */

  function attachGujaratiSug(inputEl, listEl, hintEl, opts) {
    opts = opts || {};
    var st = { items: [], hi: 0, reqId: 0, pending: null, source: '' };

    function renderSug() {
      listEl.innerHTML = st.items.map(function (s, i) {
        return '<li class="' + (i === st.hi ? 'hi' : '') + '" data-i="' + i + '"><span class="num">' + (i + 1) + '</span><span class="gu">' + esc(s) + '</span></li>';
      }).join('');
      var hint = '';
      if (st.items.length) {
        if (st.source === 'pending') hint = 'Suggestions aa rahe hain...';
        else if (st.source === 'offline') hint = 'Offline suggestion (basic). Internet ho to behtar milenge.';
        else hint = 'Google suggestions';
      }
      if (hintEl) hintEl.textContent = hint;
      if (opts.onRender) opts.onRender(st.items.length > 0);
    }

    function clearSug() {
      st.items = []; st.hi = 0; st.reqId++; st.pending = null; st.source = '';
      renderSug();
    }

    function acceptSug(i) {
      var item = st.items[i];
      if (!item) return false;
      var sp = translit.splitTail(inputEl.value);
      inputEl.value = sp.head + item;
      clearSug();
      inputEl.focus();
      if (opts.onAccept) opts.onAccept(inputEl.value);
      return true;
    }

    function acceptReady(then) {
      var wait = st.pending || Promise.resolve();
      wait.then(function () {
        if (translit.splitTail(inputEl.value).tail && st.items.length) acceptSug(st.hi);
        if (then) then();
      });
    }

    inputEl.addEventListener('input', function () {
      var sp = translit.splitTail(inputEl.value);
      if (!sp.tail) { clearSug(); return; }
      var tail = sp.tail;
      st.items = [translit.offline(tail)];
      st.hi = 0;
      st.source = 'pending';
      renderSug();
      var id = ++st.reqId;
      st.pending = new Promise(function (res) { setTimeout(res, 120); })
        .then(function () { return id === st.reqId ? translit.suggest(tail) : null; })
        .then(function (r) {
          if (!r || id !== st.reqId) return;
          st.items = r.items;
          st.source = r.source;
          st.hi = 0;
          renderSug();
        });
    });

    inputEl.addEventListener('keydown', function (e) {
      var hasTail = !!translit.splitTail(inputEl.value).tail;
      if (e.key === 'Tab' && hasTail && st.items.length) {
        e.preventDefault(); acceptSug(st.hi); return;
      }
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && st.items.length) {
        e.preventDefault();
        st.hi = (st.hi + (e.key === 'ArrowDown' ? 1 : st.items.length - 1)) % st.items.length;
        renderSug();
        return;
      }
      if (/^[1-9]$/.test(e.key) && hasTail && st.items.length >= parseInt(e.key, 10) && st.source !== 'pending') {
        e.preventDefault();
        acceptSug(parseInt(e.key, 10) - 1);
      }
    });

    listEl.addEventListener('mousedown', function (e) {
      var li = e.target.closest('li');
      if (!li) return;
      e.preventDefault();
      acceptSug(parseInt(li.getAttribute('data-i'), 10));
    });

    return { clear: clearSug, acceptReady: acceptReady, hasItems: function () { return st.items.length > 0; } };
  }

  if (titleEl) titleEl.addEventListener('dblclick', function () { openModal('title', null, store.data.title); });
  if (treeTitleInput) {
    var titleBeforeEdit = '';
    var titleSugBox = $('#titleSugBox');
    var titleSug = attachGujaratiSug(treeTitleInput, $('#titleSugList'), $('#titleSugHint'), {
      onRender: function (has) { if (titleSugBox) titleSugBox.classList.toggle('hidden', !has); },
      onAccept: function (val) {
        store.data.title = val;
        store._persist();
        store.dirtySinceExport = true;
        updateToolbar();
      }
    });
    function commitTitleInput() {
      var next = treeTitleInput.value.trim() || io.DEFAULT_TITLE;
      if (next !== titleBeforeEdit) {
        store.data.title = titleBeforeEdit;
        store.setTitle(next);
        titleBeforeEdit = store.data.title;
      } else {
        treeTitleInput.value = store.data.title;
      }
    }
    treeTitleInput.addEventListener('focus', function () {
      titleBeforeEdit = store.data.title || '';
      if (treeTitleInput.value === io.DEFAULT_TITLE) treeTitleInput.select();
    });
    treeTitleInput.addEventListener('input', function () {
      store.data.title = treeTitleInput.value;
      store._persist();
      store.dirtySinceExport = true;
      updateToolbar();
    });
    treeTitleInput.addEventListener('blur', function () {
      if (titleSug.hasItems()) {
        titleSug.acceptReady(commitTitleInput);
      } else {
        titleSug.clear();
        commitTitleInput();
      }
    });
    treeTitleInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (translit.splitTail(treeTitleInput.value).tail) titleSug.acceptReady(null);
        else treeTitleInput.blur();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        if (titleSug.hasItems()) { titleSug.clear(); return; }
        treeTitleInput.value = titleBeforeEdit;
        store.data.title = titleBeforeEdit;
        store._persist();
        treeTitleInput.blur();
      }
    });
  }

  $('#btnSample').addEventListener('click', function () {
    var res = io.normalize(FT.sample.people, FT.sample.title);
    if (res.ok) { selectedId = null; store.replaceAll(res.data); }
  });

  /* ================= name popup with Gujlish suggestions ================= */

  var modal = $('#modal'), input = $('#nameInput'), sugList = $('#sugList'), sugHint = $('#sugHint');
  var m = { mode: null, target: null, items: [], hi: 0, reqId: 0, pending: null, source: '', finishing: false };

  function modalTexts() {
    var t = m.target ? store.get(m.target) : null;
    var name = t ? t.name : '';
    switch (m.mode) {
      case 'root': return ['Naya vyakti', 'Alag shuruaat (root) ke roop me add hoga'];
      case 'parent': return ['Parent ka naam', name + ' ke upar (parent) ke roop me add hoga'];
      case 'child': return ['Bache ka naam', name + ' ka bacha'];
      case 'sibling': return [t && t.parent ? 'Bhai / behen ka naam' : 'Naye root ka naam', t && t.parent ? name + ' ke saath, same parent ke neeche' : 'Alag shuruaat (root) ke roop me add hoga'];
      case 'wife': return ['Wife ka naam', name + ' ki wife (khali chhodoge to hat jayegi)'];
      case 'edit': return ['Naam badlo', 'Abhi ka naam: ' + name];
      case 'title': return ['Tree ka title', 'Ye tree design ke upar dikhega'];
      default: return ['', ''];
    }
  }

  function openModal(mode, target, initial) {
    m.mode = mode; m.target = target; m.items = []; m.hi = 0; m.reqId++; m.pending = null; m.finishing = false;
    var tx = modalTexts();
    $('#modalTitle').textContent = tx[0];
    $('#modalContext').textContent = tx[1];
    input.value = initial || '';
    renderSuggestions();
    modal.classList.remove('hidden');
    $('#mSaveMore').classList.toggle('hidden', mode === 'edit' || mode === 'title' || mode === 'wife');
    input.focus();
    input.select();
  }

  function closeModal() {
    modal.classList.add('hidden');
    m.mode = null; m.reqId++; m.items = []; m.pending = null;
  }

  function renderSuggestions() {
    sugList.innerHTML = m.items.map(function (s, i) {
      return '<li class="' + (i === m.hi ? 'hi' : '') + '" data-i="' + i + '"><span class="num">' + (i + 1) + '</span><span class="gu">' + esc(s) + '</span></li>';
    }).join('');
    var hint = '';
    if (m.items.length) {
      if (m.source === 'pending') hint = 'Suggestions aa rahe hain...';
      else if (m.source === 'offline') hint = 'Offline suggestion (basic). Internet ho to behtar milenge.';
      else hint = 'Google suggestions';
    }
    sugHint.textContent = hint;
  }

  function onInput() {
    var sp = translit.splitTail(input.value);
    if (!sp.tail) { m.items = []; m.reqId++; m.pending = null; renderSuggestions(); return; }
    var tail = sp.tail;
    m.items = [translit.offline(tail)];
    m.hi = 0;
    m.source = 'pending';
    renderSuggestions();
    var id = ++m.reqId;
    m.pending = new Promise(function (res) { setTimeout(res, 120); })
      .then(function () { return id === m.reqId ? translit.suggest(tail) : null; })
      .then(function (r) {
        if (!r || id !== m.reqId) return;
        m.items = r.items;
        m.source = r.source;
        m.hi = 0;
        renderSuggestions();
      });
  }

  function acceptSuggestion(i) {
    var item = m.items[i];
    if (!item) return;
    var sp = translit.splitTail(input.value);
    input.value = sp.head + item;
    m.items = [];
    m.reqId++;
    m.pending = null;
    renderSuggestions();
    input.focus();
  }

  function acceptWhenReady(then) {
    var wait = m.pending || Promise.resolve();
    wait.then(function () {
      if (translit.splitTail(input.value).tail && m.items.length) acceptSuggestion(m.hi);
      if (then) then();
    });
  }

  function save(more) {
    var name = input.value.trim();
    if (!name && m.mode !== 'wife') {
      input.classList.remove('shake');
      void input.offsetWidth;
      input.classList.add('shake');
      m.finishing = false;
      return;
    }
    var mode = m.mode, target = m.target, newId = null;
    if (mode === 'root') newId = store.addRoot(name);
    else if (mode === 'parent') newId = store.addParent(target, name);
    else if (mode === 'child') newId = store.addChild(target, name);
    else if (mode === 'sibling') newId = store.addSibling(target, name);
    else if (mode === 'wife') store.setWife(target, name);
    else if (mode === 'edit') store.rename(target, name);
    else if (mode === 'title') store.setTitle(name);

    if (more && newId && (mode === 'root' || mode === 'parent' || mode === 'child' || mode === 'sibling')) {
      if (mode === 'root' || mode === 'sibling') { m.mode = 'sibling'; m.target = newId; }
      else if (mode === 'parent') { m.target = newId; }
      var tx = modalTexts();
      $('#modalTitle').textContent = tx[0];
      $('#modalContext').textContent = tx[1];
      input.value = '';
      m.items = []; m.reqId++; m.pending = null; m.finishing = false;
      renderSuggestions();
      input.focus();
    } else {
      closeModal();
    }
  }

  function finish(more) {
    if (m.finishing) return;
    m.finishing = true;
    if (translit.splitTail(input.value).tail) acceptWhenReady(function () { save(more); });
    else save(more);
  }

  input.addEventListener('input', onInput);
  input.addEventListener('keydown', function (e) {
    var hasTail = !!translit.splitTail(input.value).tail;
    if (e.key === 'Escape') { e.preventDefault(); closeModal(); return; }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (e.shiftKey) { if (m.mode !== 'edit' && m.mode !== 'title') finish(true); else finish(false); return; }
      if (hasTail) acceptWhenReady(null);
      else finish(false);
      return;
    }
    if (e.key === 'Tab' && hasTail && m.items.length) { e.preventDefault(); acceptSuggestion(m.hi); return; }
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && m.items.length) {
      e.preventDefault();
      m.hi = (m.hi + (e.key === 'ArrowDown' ? 1 : m.items.length - 1)) % m.items.length;
      renderSuggestions();
      return;
    }
    if (/^[1-9]$/.test(e.key) && hasTail && m.items.length >= parseInt(e.key, 10) && m.source !== 'pending') {
      e.preventDefault();
      acceptSuggestion(parseInt(e.key, 10) - 1);
    }
  });

  sugList.addEventListener('mousedown', function (e) {
    var li = e.target.closest('li');
    if (!li) return;
    e.preventDefault();
    acceptSuggestion(parseInt(li.getAttribute('data-i'), 10));
  });
  $('#mSave').addEventListener('click', function () { finish(false); });
  $('#mSaveMore').addEventListener('click', function () { finish(true); });
  $('#mCancel').addEventListener('click', closeModal);
  modal.addEventListener('mousedown', function (e) { if (e.target === modal) closeModal(); });

  /* ================= keyboard shortcuts ================= */

  function moveSelection(key) {
    if (!store.data.people.length) return;
    if (!selectedId) {
      var firstRoot = store.data.people.filter(function (p) { return !p.parent; })[0];
      if (firstRoot) goTo(firstRoot.id);
      return;
    }
    var me = store.get(selectedId);
    var next = null;
    if (key === 'ArrowUp') next = me.parent ? store.get(me.parent) : null;
    else if (key === 'ArrowDown') next = store.childrenOf(me.id)[0] || null;
    else {
      var sibs = store.siblingsOf(me.id);
      var i = sibs.indexOf(me);
      next = sibs[i + (key === 'ArrowRight' ? 1 : -1)] || null;
    }
    if (next) goTo(next.id);
  }

  function goTo(id) {
    select(id);
    var r = canvas.targetRect(id);
    if (r) pz.reveal(r, true);
  }

  document.addEventListener('keydown', function (e) {
    var mod = e.ctrlKey || e.metaKey;
    if (mod && (e.key === 's' || e.key === 'S')) {
      e.preventDefault();
      if (!modal.classList.contains('hidden')) { finish(false); return; }
      if (treeTitleInput && document.activeElement === treeTitleInput) treeTitleInput.blur();
      if (needPeople()) exportJSON();
      return;
    }
    if (!delModal.classList.contains('hidden')) {
      if (e.key === 'Escape') { e.preventDefault(); closeDeleteModal(); }
      return;
    }
    if (!modal.classList.contains('hidden')) return;
    var tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    if (mod && (e.key === 'z' || e.key === 'Z')) { e.preventDefault(); if (e.shiftKey) store.redo(); else store.undo(); return; }
    if (mod && (e.key === 'y' || e.key === 'Y')) { e.preventDefault(); store.redo(); return; }
    if (mod || e.altKey || view !== 'canvas') return;

    if (e.key === 'Tab' && selectedId) { e.preventDefault(); openChild(selectedId); }
    else if (e.key === 'Enter' && selectedId) { e.preventDefault(); openSibling(selectedId); }
    else if (e.key === 'F2' && selectedId) { e.preventDefault(); openEdit(selectedId); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId) { e.preventDefault(); doDelete(selectedId); }
    else if (e.key === 'Escape') { select(null); }
    else if (/^Arrow(Up|Down|Left|Right)$/.test(e.key)) { e.preventDefault(); moveSelection(e.key); }
  });

  /* ================= import / export ================= */

  function stamp() { return new Date().toISOString().slice(0, 10); }

  function download(name, content, mime) {
    var blob = content instanceof Blob ? content : new Blob([content], { type: mime });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  }

  function needPeople() {
    if (store.data.people.length) return true;
    window.alert('Pehle koi vyakti add karo.');
    return false;
  }

  function exportJSON() {
    store._persist();
    download('family-tree-' + stamp() + '.json', io.toJSON(store.data), 'application/json;charset=utf-8');
    store.markExported();
  }

  /** Draws the tree picture on a canvas at ultra-high resolution, with safe fallback on memory-limited devices. */
  function drawTreePicture(whiteBack, done, fail) {
    var b = FT.TreeView.build(store.data);
    var blob = new Blob([b.svg], { type: 'image/svg+xml;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var img = new Image();
    img.onload = function () {
      function renderAt(maxSide, maxPixels, maxScale) {
        var scale = Math.min(maxScale, maxSide / Math.max(b.width, b.height), Math.sqrt(maxPixels / (b.width * b.height)));
        var c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(b.width * scale));
        c.height = Math.max(1, Math.round(b.height * scale));
        var g = c.getContext('2d');
        if (!g) return null;
        g.imageSmoothingEnabled = true;
        g.imageSmoothingQuality = 'high';
        if (whiteBack) { g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height); }
        g.drawImage(img, 0, 0, c.width, c.height);
        return c;
      }
      var c = renderAt(16000, 64000000, 3) || renderAt(8000, 16000000, 2);
      URL.revokeObjectURL(url);
      if (!c) { fail(); return; }
      done(c, b);
    };
    img.onerror = function () { URL.revokeObjectURL(url); fail(); };
    img.src = url;
  }

  function exportPNG() {
    drawTreePicture(false, function (c) {
      c.toBlob(function (png) {
        if (png) { download('family-tree-' + stamp() + '.png', png); return; }
        // Fallback if ultra-high canvas blob exceeds browser memory
        var b = FT.TreeView.build(store.data);
        var scale = Math.min(2, 8000 / Math.max(b.width, b.height), Math.sqrt(16000000 / (b.width * b.height)));
        var fb = document.createElement('canvas');
        fb.width = Math.max(1, Math.round(b.width * scale));
        fb.height = Math.max(1, Math.round(b.height * scale));
        var fg = fb.getContext('2d');
        fg.imageSmoothingEnabled = true;
        fg.imageSmoothingQuality = 'high';
        fg.drawImage(c, 0, 0, fb.width, fb.height);
        fb.toBlob(function (png2) {
          if (png2) download('family-tree-' + stamp() + '.png', png2);
          else window.alert('Image nahi ban payi.');
        }, 'image/png');
      }, 'image/png');
    }, function () { window.alert('Image nahi ban payi.'); });
  }

  /**
   * PDF: ONE page, same shape as the tree. The picture is drawn in strips (top to bottom) so it can be
   * much sharper than one phone canvas allows; the strips are put together again inside the PDF.
   */
  function exportPDF() {
    var b = FT.TreeView.build(store.data);
    var blob = new Blob([b.svg], { type: 'image/svg+xml;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var img = new Image();
    function fail() { window.alert('PDF nahi ban payi.'); }
    img.onerror = function () { URL.revokeObjectURL(url); fail(); };
    img.onload = function () {
      // ultra-high sharpness: up to 3x, at most 24000 px on the long side and ~180 million pixels across strips
      var scale = Math.min(3, 24000 / Math.max(b.width, b.height), Math.sqrt(180000000 / (b.width * b.height)));
      var W = Math.max(1, Math.round(b.width * scale)), H = Math.max(1, Math.round(b.height * scale));
      var rowsPerStrip = Math.max(256, Math.floor(12000000 / W));      // one strip canvas stays under ~12 million pixels
      var strips = [], y0 = 0;
      function next() {
        if (y0 >= H) {
          URL.revokeObjectURL(url);
          var pdf = FT.pdf.fromStrips(strips, W, H);
          download('family-tree-' + stamp() + '.pdf', new Blob([pdf.bytes], { type: 'application/pdf' }));
          return;
        }
        var h = Math.min(rowsPerStrip + 1, H - y0);                    // +1 row overlap: no hair-line between strips
        var c = document.createElement('canvas');
        c.width = W; c.height = h;
        var g = c.getContext('2d');
        g.imageSmoothingEnabled = true;
        g.imageSmoothingQuality = 'high';
        g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, h);
        var vy = H / b.height;
        g.drawImage(img, 0, y0 / vy, b.width, h / vy, 0, 0, W, h);
        c.toBlob(function (jpg) {
          if (!jpg) { URL.revokeObjectURL(url); fail(); return; }
          var rd = new FileReader();
          rd.onload = function () {
            strips.push({ jpeg: new Uint8Array(rd.result), w: W, h: h, y: y0 });
            y0 += rowsPerStrip;
            c.width = c.height = 1;                                     // free the memory before the next strip
            next();
          };
          rd.readAsArrayBuffer(jpg);
        }, 'image/jpeg', 0.96);
      }
      next();
    };
    img.src = url;
  }

  // phone: the extra buttons live behind one "more" button
  var morePanel = $('#morePanel'), btnMore = $('#btnMore');
  function closeMore() { morePanel.classList.remove('open'); btnMore.setAttribute('aria-expanded', 'false'); }
  btnMore.addEventListener('click', function (e) {
    e.stopPropagation();
    var on = morePanel.classList.toggle('open');
    btnMore.setAttribute('aria-expanded', on ? 'true' : 'false');
  });
  morePanel.addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (b && b.id !== 'btnExport') closeMore();
  });
  document.addEventListener('click', function (e) { if (!morePanel.contains(e.target)) closeMore(); });

  var exportMenu = $('#exportMenu');
  var btnSave = $('#btnSave');
  if (btnSave) {
    btnSave.addEventListener('click', function () {
      store._persist();
      store.markExported();
      btnSave.textContent = 'Saved \u2713';
      window.setTimeout(function () { btnSave.textContent = 'Save'; }, 1600);
    });
  }
  $('#btnExport').addEventListener('click', function (e) {
    e.stopPropagation();
    exportMenu.classList.toggle('hidden');
  });
  document.addEventListener('click', function () { exportMenu.classList.add('hidden'); });
  exportMenu.addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b) return;
    exportMenu.classList.add('hidden');
    if (!needPeople()) return;
    var kind = b.getAttribute('data-exp');
    if (kind === 'json') exportJSON();
    else if (kind === 'csv') { download('family-tree-' + stamp() + '.csv', io.toCSV(store.data), 'text/csv;charset=utf-8'); store.markExported(); }
    else if (kind === 'png') exportPNG();
    else if (kind === 'pdf') exportPDF();
  });

  function chooseFile() { fileInput.click(); }
  $('#btnImport').addEventListener('click', chooseFile);
  $('#btnImport2').addEventListener('click', chooseFile);
  fileInput.addEventListener('change', function () {
    var f = fileInput.files && fileInput.files[0];
    if (!f) return;
    var rd = new FileReader();
    rd.onload = function () {
      var res = io.parseAny(rd.result, f.name);
      fileInput.value = '';
      if (!res.ok) { window.alert('Import nahi hua: ' + res.error); return; }
      if (res.format === 'csv') res.data.title = store.data.title; // CSV me title nahi hota
      var cur = store.data.people.length;
      if (cur && !window.confirm('Abhi ke ' + cur + ' log ki jagah file ke ' + res.data.people.length + ' log aa jayenge. Aage badhein? (Undo se wapas aa sakta hai)')) return;
      selectedId = null;
      store.replaceAll(res.data);
    };
    rd.onerror = function () { fileInput.value = ''; window.alert('File padh nahi paya.'); };
    rd.readAsText(f, 'utf-8');
  });

  /* ================= live asset sync (assets/leaf-brush.svg) ================= */

  function syncLeafBrush(force) {
    if (!FT.assets || (location.protocol !== 'http:' && location.protocol !== 'https:')) return;
    var brushUrl = 'assets/leaf-brush.svg';
    var sigKey = 'ft_leaf_brush_sig';
    fetch(brushUrl, { method: 'HEAD', cache: 'no-store' })
      .then(function (hr) {
        if (!hr.ok) return null;
        var sig = (hr.headers.get('last-modified') || '') + '|' + (hr.headers.get('content-length') || '');
        var prev = null;
        try { prev = localStorage.getItem(sigKey); } catch (e) {}
        if (!force && FT.assets.leafBrush && sig && sig === prev) return null;
        return fetch(brushUrl + '?t=' + Date.now(), { cache: 'no-store' })
          .then(function (r) { return r.ok ? r.text() : null; })
          .then(function (svgText) {
            if (!svgText || svgText.indexOf('<svg') === -1) return;
            var blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
            var url = URL.createObjectURL(blob);
            var img = new Image();
            img.onload = function () {
              URL.revokeObjectURL(url);
              var w = 280;
              var h = Math.max(1, Math.round(w * (img.naturalHeight || 195) / (img.naturalWidth || 280)));
              var c = document.createElement('canvas');
              c.width = w; c.height = h;
              var g = c.getContext('2d');
              g.drawImage(img, 0, 0, w, h);
              var data = g.getImageData(0, 0, w, h).data;
              var minX = w, minY = h, maxX = 0, maxY = 0, found = false;
              for (var y = 0; y < h; y++) {
                for (var x = 0; x < w; x++) {
                  if (data[(y * w + x) * 4 + 3] > 12) {
                    found = true;
                    if (x < minX) minX = x; if (y < minY) minY = y;
                    if (x > maxX) maxX = x; if (y > maxY) maxY = y;
                  }
                }
              }
              if (!found) return;
              var cw = maxX - minX + 1, ch = maxY - minY + 1;
              var out = document.createElement('canvas');
              out.width = cw; out.height = ch;
              out.getContext('2d').drawImage(c, minX, minY, cw, ch, 0, 0, cw, ch);
              FT.assets.leafBrush = { uri: out.toDataURL('image/png'), w: cw, h: ch };
              try { if (sig) localStorage.setItem(sigKey, sig); } catch (e) {}
              if (view === 'tree') renderTree();
            };
            img.onerror = function () { URL.revokeObjectURL(url); };
            img.src = url;
          });
      })
      .catch(function () {});
  }

  /* ================= start ================= */

  render(false);
  fitView(false);
  syncLeafBrush();
  if (document.fonts && document.fonts.load) {
    document.fonts.load('400 72px "Shrikhand"').then(function () {
      if (view === 'tree') renderTree();
    }).catch(function () {});
  }

  // handy for tests / debugging in the browser console
  window.FTApp = { store: store, pz: pz, canvas: canvas, getView: function () { return view; }, getSelected: function () { return selectedId; } };
})();
