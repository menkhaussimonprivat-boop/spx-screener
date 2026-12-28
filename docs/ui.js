/* Bausteine der Oberfläche, die jede Seite braucht: Symbole, Bögen, Menüs, Rückfragen, kurze Meldungen und Schieberegler.
   Dazu der Verlauf: Alles, was sich über die Seite legt, ist ein Schritt, den die Zurück-Geste des Handys wieder schließt. */
(function (root) {
  'use strict';
  var doc = root.document, UI = root.ScreenerUI = {};

  function esc(s) { return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  UI.esc = esc;

  /* ── Symbole: eigene Linienzeichnungen auf einem Raster von 24 × 24, eine Strichstärke für alle ── */
  var ICONS = {
    kandidaten: '<circle cx="12" cy="12" r="7.2"/><path d="M12 2.6v4.6M12 16.8v4.6M2.6 12h4.6M16.8 12h4.6"/><circle cx="12" cy="12" r="1.1" class="f"/>',
    aktien: '<path d="M3.4 4v14.2a2 2 0 0 0 2 2h15.2"/><path d="m7 14.6 3.9-4.4 3.3 2.9 5.4-6.6"/><path d="M16 6.4h3.8v3.8"/>',
    netz: '<path d="m12 2.8 8 4.6v9.2l-8 4.6-8-4.6V7.4z"/><path d="m12 7.2 4.6 1.7-.9 5.2-3.7 3-4.9-2.3.6-4.6z" class="t"/><path d="M12 12V2.8M12 12l8-4.6M12 12l8 4.6M12 12v9.2M12 12l-8 4.6M12 12 4 7.4" class="h"/>',
    tagebuch: '<path d="M5 18.6V5.2A2.2 2.2 0 0 1 7.2 3H19v15.4"/><path d="M19 18.4H6.6a1.6 1.6 0 0 0-1.6 1.4c0 .8.7 1.4 1.6 1.4H19v-2.8z"/><path d="M9 7.6h6M9 11h4"/>',
    analyse: '<path d="M3.4 20.4h17.2"/><rect x="5" y="11.4" width="3.4" height="6" rx="1"/><rect x="10.3" y="4" width="3.4" height="13.4" rx="1"/><rect x="15.6" y="8" width="3.4" height="9.4" rx="1"/>',
    makro: '<path d="M4.7 18.4a9 9 0 1 1 14.6 0"/><path d="m12 13.2 4-4.6"/><circle cx="12" cy="13.4" r="1.5"/>',
    backtest: '<path d="M4 8.6A9 9 0 1 1 3 12.4"/><path d="M3.4 4v4.8h4.8"/><path d="M12 7.6v4.8l3.2 1.9"/>',
    kombinationen: '<circle cx="8.8" cy="12" r="5.8"/><circle cx="15.2" cy="12" r="5.8"/>',
    suche: '<circle cx="10.6" cy="10.6" r="6.6"/><path d="m15.5 15.5 5 5"/>',
    filter: '<path d="M4 7h16M7 12h10M10 17h4"/>',
    sortieren: '<path d="M8 4.4v15.2M4.6 7.8 8 4.4l3.4 3.4M16 19.6V4.4M12.6 16.2l3.4 3.4 3.4-3.4"/>',
    person: '<circle cx="12" cy="8.4" r="4"/><path d="M4.4 20.4c.8-4 3.8-6 7.6-6s6.8 2 7.6 6"/>',
    weiter: '<path d="m9 4.8 7.2 7.2L9 19.2"/>', zurueck: '<path d="M15 4.8 7.8 12l7.2 7.2"/>', runter: '<path d="m5.6 9 6.4 6.4L18.4 9"/>',
    plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5.6 12h12.8"/>', haken: '<path d="m4.8 12.8 4.7 4.7L19.4 6.6"/>', kreuz: '<path d="m6 6 12 12M18 6 6 18"/>',
    mehr: '<circle cx="5.6" cy="12" r="1.5" class="f"/><circle cx="12" cy="12" r="1.5" class="f"/><circle cx="18.4" cy="12" r="1.5" class="f"/>',
    loeschen: '<path d="M4.4 6.6h15.2M9.2 6.4V4.6c0-.7.5-1.2 1.2-1.2h3.2c.7 0 1.2.5 1.2 1.2v1.8M6.2 6.8l.8 12c.1 1 .9 1.8 1.9 1.8h6.2c1 0 1.8-.8 1.9-1.8l.8-12M10 10.6v6M14 10.6v6"/>',
    bearbeiten: '<path d="M19.6 12.6v5.2a2.6 2.6 0 0 1-2.6 2.6H6.2a2.6 2.6 0 0 1-2.6-2.6V7a2.6 2.6 0 0 1 2.6-2.6h5.2"/><path d="m9.4 14.6.5-3 8.2-8.2a1.5 1.5 0 0 1 2.1 0l.4.4a1.5 1.5 0 0 1 0 2.1l-8.2 8.2z"/>',
    doppelt: '<rect x="8" y="8" width="12.4" height="12.4" rx="2.8"/><path d="M16 5.2a1.8 1.8 0 0 0-1.8-1.8H5.4a2 2 0 0 0-2 2v8.8A1.8 1.8 0 0 0 5.2 16"/>',
    merken: '<path d="M6.4 4.8c0-.9.7-1.6 1.6-1.6h8c.9 0 1.6.7 1.6 1.6v15.6L12 16.2l-5.6 4.2z"/>',
    liste: '<path d="M8.6 6.4h11.8M8.6 12h11.8M8.6 17.6h11.8"/><circle cx="4.4" cy="6.4" r="1.1" class="f"/><circle cx="4.4" cy="12" r="1.1" class="f"/><circle cx="4.4" cy="17.6" r="1.1" class="f"/>',
    besitz: '<path d="M4 8.6h16v9.2a2.2 2.2 0 0 1-2.2 2.2H6.2A2.2 2.2 0 0 1 4 17.8z"/><path d="M8.6 8.4V6.2A2.2 2.2 0 0 1 10.8 4h2.4a2.2 2.2 0 0 1 2.2 2.2v2.2M4 13h16"/>',
    kerzen: '<path d="M7.2 3v3.4M7.2 15.4V19M16.8 5v3.8M16.8 17.6V21"/><rect x="4.7" y="6.4" width="5" height="9" rx="1.2"/><rect x="14.3" y="8.8" width="5" height="8.8" rx="1.2"/>',
    raus: '<path d="M7.4 16.6 17 7M9 6.6h8.4V15"/>',
    handel: '<path d="M4 8.8h14.4M14.8 5l3.8 3.8-3.8 3.8M20 15.2H5.6M9.2 11.4l-3.8 3.8L9.2 19"/>',
    info: '<circle cx="12" cy="12" r="8.8"/><path d="M12 11v5.4"/><circle cx="12" cy="7.7" r=".9" class="f"/>',
    achtung: '<path d="M10.6 4.2 2.9 17.6a1.6 1.6 0 0 0 1.4 2.4h15.4a1.6 1.6 0 0 0 1.4-2.4L13.4 4.2a1.6 1.6 0 0 0-2.8 0z"/><path d="M12 9.2v4.6"/><circle cx="12" cy="16.7" r=".9" class="f"/>',
    laden: '<path d="M12 3.6v11.2M7.8 10.8l4.2 4.2 4.2-4.2M4.4 15.6v2.6a2.2 2.2 0 0 0 2.2 2.2h10.8a2.2 2.2 0 0 0 2.2-2.2v-2.6"/>',
    sichern: '<path d="M12 15V3.8M7.8 7.8 12 3.6l4.2 4.2M4.4 12.6v5.6a2.2 2.2 0 0 0 2.2 2.2h10.8a2.2 2.2 0 0 0 2.2-2.2v-5.6"/>',
    abgleich: '<path d="M19.8 10.4A8 8 0 0 0 5.2 8M4.2 13.6A8 8 0 0 0 18.8 16"/><path d="M4.8 3.8v4.4h4.4M19.2 20.2v-4.4h-4.4"/>',
    welt: '<circle cx="12" cy="12" r="8.8"/><path d="M3.4 12h17.2M12 3.2c2.6 2.4 3.8 5.4 3.8 8.8s-1.2 6.4-3.8 8.8c-2.6-2.4-3.8-5.4-3.8-8.8s1.2-6.4 3.8-8.8z"/>',
    blitz: '<path d="M13.2 2.8 5.2 13.4h6l-.8 7.8 8.4-11.2h-6.2z"/>',
    tag: '<path d="M11.2 3.6H5.6a2 2 0 0 0-2 2v5.6c0 .5.2 1 .6 1.4l7.6 7.6a2 2 0 0 0 2.8 0l5.6-5.6a2 2 0 0 0 0-2.8l-7.6-7.6a2 2 0 0 0-1.4-.6z"/><circle cx="8" cy="8" r="1.3" class="f"/>',
    coins: '<ellipse cx="12" cy="6.4" rx="7.4" ry="3"/><path d="M4.6 6.4v5.6c0 1.7 3.3 3 7.4 3s7.4-1.3 7.4-3V6.4M4.6 12v5.6c0 1.7 3.3 3 7.4 3s7.4-1.3 7.4-3V12"/>',
    trend: '<path d="m3.6 16.8 5.6-6 4 3.6 7-8"/><path d="M15.4 6h5v5"/>',
    down: '<path d="m3.6 7.2 5.6 6 4-3.6 7 8"/><path d="M15.4 18h5v-5"/>',
    web: '<path d="m12 2.8 8 4.6v9.2l-8 4.6-8-4.6V7.4z"/><path d="m12 7.2 4.6 1.7-.9 5.2-3.7 3-4.9-2.3.6-4.6z" class="t"/>',
    stern: '<path d="m12 3.4 2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z"/>',
    schild: '<path d="M12 3.2 5 5.8v5.6c0 4.4 2.9 7.6 7 9.4 4.1-1.8 7-5 7-9.4V5.8z"/><path d="m8.8 11.8 2.3 2.3 4.2-4.4"/>'
  };
  UI.icon = function (name, cls) { return '<svg class="ic' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" aria-hidden="true">' + (ICONS[name] || '') + '</svg>'; };
  UI.hasIcon = function (name) { return !!ICONS[name]; };

  function node(html) { var t = doc.createElement('template'); t.innerHTML = html.trim(); return t.content.firstChild; }
  UI.node = node;
  function calm() { return root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches; }
  UI.calm = calm;
  UI.phone = root.matchMedia('(max-width: 899px)');

  /* ── Verlauf ──
     Jede Ebene über der Seite (Aktie, Bogen, Trefferliste am Handy) ist ein Eintrag im Browserverlauf. Der Eintrag nennt alle offenen Ebenen:
     So lässt sich beim Zurück- und Vorblättern und nach dem Neuladen der passende Stand herstellen. */
  var STACK = [], waiting = null, busy = 0, works = true, HERE = root.location.href;          /* HERE: die Adresse, wie wir sie zuletzt gesetzt oder gelesen haben */
  UI.reopen = null;                                          /* setzt app.js: stellt eine Ebene aus { k, id } wieder her und liefert sie, oder null */
  UI.settled = null;                                         /* setzt app.js: läuft, wenn der Verlauf sich bewegt hat und alles auf- oder zugegangen ist */
  function bare() { return STACK.map(function (l) { return { k: l.k, id: l.id }; }); }
  UI.top = function () { return STACK[STACK.length - 1] || null; };
  UI.has = function (k) { return STACK.some(function (l) { return l.k === k; }); };
  UI.depth = function () { return STACK.length; };
  /* layer = { k, id, close(sofort) }. hash ändert die Adresse, damit sich die Ebene als Link weitergeben lässt. */
  UI.push = function (layer, hash) {
    STACK.push(layer);
    try { root.history.pushState({ stack: bare() }, '', hash || root.location.href); HERE = root.location.href; } catch (e) { works = false; }        /* z. B. in einer Vorschau ohne Adresszeile */
    lock();
  };
  /* Schließt die oberste Ebene über den Verlauf; then läuft, wenn sie zu ist. */
  UI.pop = function (then, n) {
    if (!STACK.length) { if (then) then(); return; }
    if (busy) { if (then) waiting = then; return; }          /* doppeltes Antippen: ein Schritt genügt */
    waiting = then || null;
    if (!works) { settle([].concat(bare()).slice(0, STACK.length - (n || 1)), false); return; }
    busy = setTimeout(function () { busy = 0; settle(bare().slice(0, STACK.length - (n || 1)), false); }, 700);             /* bleibt das Ereignis aus, geht es ohne */
    root.history.go(-(n || 1));
  };
  UI.popAll = function (then) { if (STACK.length) UI.pop(then, STACK.length); else if (then) then(); };
  /* link: Der Eintrag ist neu und kommt von einem Link. Seine Adresse wird erst noch gelesen (hashchange in app.js) und darf hier nicht überschrieben werden. */
  function settle(want, instant, link) {
    var i = 0, fn;
    while (i < want.length && i < STACK.length && want[i].k === STACK[i].k && want[i].id === STACK[i].id) i++;
    while (STACK.length > i) STACK.pop().close(instant);
    for (; i < want.length; i++) { var l = UI.reopen && UI.reopen(want[i]); if (!l) break; STACK.push(l); }
    lock();
    if (UI.settled && !link) UI.settled();
    fn = waiting; waiting = null;
    if (fn) fn();
  }
  root.addEventListener('popstate', function (ev) {
    clearTimeout(busy); busy = 0;
    UI.closeMenu();
    if (ALERT) ALERT(false);
    /* Ein Link auf genau die Adresse, die schon dasteht, etwa vom Chart zurück zur offenen Aktienseite: Der Browser ersetzt nur den Eintrag und
       meldet danach kein hashchange. Alles bleibt offen, der Eintrag bekommt seinen Stand zurück. */
    if (!ev.state && STACK.length && root.location.href === HERE) { UI.replace(HERE); return; }
    HERE = root.location.href;
    settle((ev.state && ev.state.stack) || [], !!ev.hasUAVisualTransition, !ev.state);
  });
  /* Nach dem Neuladen steht der Eintrag des Verlaufs noch auf der alten Tiefe. Die Ebene wird übernommen, ohne einen zweiten Eintrag anzulegen. */
  UI.adopt = function (layer) { STACK.push(layer); lock(); };
  UI.stored = function () { try { return (root.history.state && root.history.state.stack) || []; } catch (e) { return []; } };
  UI.replace = function (hash) { try { root.history.replaceState({ stack: bare() }, '', hash); HERE = root.location.href; } catch (e) { /* ohne Adresszeile */ } };
  /* Die Ebene bleibt, zeigt aber etwas anderes. */
  UI.rename = function (layer, id, hash) { layer.id = id; UI.replace(hash || root.location.href); };
  function lock() { doc.documentElement.classList.toggle('locked', !!doc.querySelector('dialog[open]:not(.gone)')); }

  /* ── Fenster: Öffnen mit showModal, Schließen erst nach der Bewegung ── */
  UI.show = function (d) {
    clearTimeout(d._t);
    d.classList.remove('gone');
    if (!d.open) d.showModal();
    lock();
  };
  UI.hide = function (d, instant, done) {
    function end() { if (d.open) d.close(); d.classList.remove('gone'); lock(); if (done) done(); }
    if (!d.open || instant || calm()) { end(); return; }
    d.classList.add('gone');
    lock();
    d._t = setTimeout(end, 260);
  };
  /* Escape und die Zurück-Geste von Android melden sich als „cancel“ am Fenster. Der Verlauf muss dabei mitgehen. */
  UI.guard = function (d, close) {
    d.addEventListener('cancel', function (ev) { if (ev.target !== d) return; ev.preventDefault(); close(); });
    d.addEventListener('close', function (ev) { if (ev.target === d && !d._ending) close(true); });
  };

  /* Bogen: am Handy von unten, am Rechner als Fenster in der Mitte.
     o = { k, id, title, html, foot, left: Text, right: Text, onLeft, onRight, onDismiss, onClose, onLost, cls }. Liefert { el, body, close(then), title(text), right(an, text) }.
     onLost läuft, wenn die Zurück-Geste oder ein Link den Bogen geschlossen hat: Dann konnte er nicht nachfragen und bietet an, weiterzumachen. */
  UI.sheet = function (o) {
    var titleId = 'bogen' + (++count), d = node('<dialog class="sheet ' + (o.cls || '') + '" aria-labelledby="' + titleId + '"><div class="sheet-in"><header class="sheet-head"><i class="grab" aria-hidden="true"></i>' +
      '<div class="sl"></div><h2 id="' + titleId + '" tabindex="-1"></h2><div class="sr2"></div></header><div class="sheet-body"></div>' + (o.foot ? '<footer class="sheet-foot">' + o.foot + '</footer>' : '') + '</div></dialog>');
    var head = d.querySelector('.sheet-head'), body = d.querySelector('.sheet-body'), api, layer, closed = false, meant = false;
    d.querySelector('h2').textContent = o.title || '';
    body.innerHTML = o.html || '';
    layer = { k: o.k || 'bogen', id: (o.id || '') + '#' + count, close: function (instant) { closed = true; d._ending = 1; UI.hide(d, instant, function () { d.remove(); }); if (o.onClose) o.onClose(); if (!meant && o.onLost) o.onLost(); } };
    api = {
      el: d, body: body,
      title: function (t) { d.querySelector('h2').textContent = t; },
      buttons: function (left, right) {
        head.querySelector('.sl').innerHTML = left ? button(left, 'left') : '';
        head.querySelector('.sr2').innerHTML = right ? button(right, 'right') : '';
      },
      /* Liegen Unterseiten darüber, gehen sie mit zu. */
      close: function (then) { if (closed) { if (then) then(); return; } meant = true; UI.pop(then, STACK.length - STACK.indexOf(layer)); },
      layer: layer,
      /* Wischen, Escape und Antippen daneben: Der Bogen darf nachfragen, bevor er zugeht. */
      ask: function () { if (o.onDismiss) o.onDismiss(); else api.close(); }
    };
    function button(b, side) {
      if (b === true) return '<button type="button" class="round" data-sheet="' + side + '" aria-label="Close">' + UI.icon('kreuz') + '</button>';
      return '<button type="button" class="textbtn' + (side === 'right' ? ' strong' : '') + '" data-sheet="' + side + '"' + (b.off ? ' disabled' : '') + '>' + (b.icon ? UI.icon(b.icon) : '') + esc(b.label || b) + '</button>';
    }
    api.buttons(o.left, o.right);
    head.addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-sheet]');
      if (!b) return;
      if (b.dataset.sheet === 'left') { if (o.onLeft) o.onLeft(api); else api.ask(); } else if (o.onRight) o.onRight(api); else api.close();
    });
    d.addEventListener('click', function (ev) { if (ev.target === d) api.ask(); });
    UI.guard(d, function (already) { if (already) { if (!closed) api.close(); } else if (UI.top() !== layer) UI.pop(); else api.ask(); });
    drag(d, head, api);
    doc.body.appendChild(d);
    UI.show(d);
    d.querySelector('h2').focus({ preventScroll: true });
    UI.push(layer);
    return api;
  };
  var count = 0;
  /* Bogen am Griff nach unten ziehen. */
  function drag(d, head, api) {
    var y0 = 0, t0 = 0, dy = 0, on = false, box = d.querySelector('.sheet-in');
    head.addEventListener('pointerdown', function (ev) {
      if (!UI.phone.matches || ev.target.closest('button')) return;
      on = true; y0 = ev.clientY; t0 = ev.timeStamp; dy = 0;
      head.setPointerCapture(ev.pointerId);
      box.style.transition = 'none';
    });
    head.addEventListener('pointermove', function (ev) { if (!on) return; dy = Math.max(0, ev.clientY - y0); box.style.transform = 'translateY(' + dy + 'px)'; });
    function up(ev) {
      if (!on) return;
      on = false;
      var fast = dy > 40 && dy / Math.max(1, ev.timeStamp - t0) > 0.5;
      box.style.transition = '';
      if (dy > 140 || fast) { box.style.transform = 'translateY(100%)'; api.ask(); setTimeout(function () { if (d.open && !d.classList.contains('gone')) box.style.transform = ''; }, 320); }
      else box.style.transform = '';
    }
    head.addEventListener('pointerup', up);
    head.addEventListener('pointercancel', up);
  }

  /* ── Menü zum Herunterklappen ──
     items: [{ label, icon, detail, on (Haken), danger, act }] oder „-“ für einen Trenner. */
  var MENU = null;
  UI.closeMenu = function (focus) {
    if (!MENU) return;
    var m = MENU;
    MENU = null;
    if (m.watch) m.watch.destroy();
    m.anchor.setAttribute('aria-expanded', 'false');
    m.el.remove();
    if (focus) m.anchor.focus({ preventScroll: true });
  };
  UI.menu = function (anchor, items, o) {
    o = o || {};
    var same = MENU && MENU.anchor === anchor;
    UI.closeMenu();
    if (same) return;
    var radio = items.some(function (i) { return i !== '-' && i.on !== undefined; });
    var el = node('<div class="menu" role="menu"></div>');
    if (o.title) el.appendChild(node('<div class="menu-t">' + esc(o.title) + '</div>'));
    items.forEach(function (it, i) {
      if (it === '-') { el.appendChild(node('<hr>')); return; }
      var b = node('<button type="button" role="' + (it.on !== undefined ? 'menuitemradio' : 'menuitem') + '" tabindex="-1"' + (it.on !== undefined ? ' aria-checked="' + !!it.on + '"' : '') + ' class="' + (it.danger ? 'danger' : '') + '">' +
        (radio ? '<span class="mc">' + (it.on ? UI.icon('haken') : '') + '</span>' : '') + '<span class="ml">' + esc(it.label) + (it.detail ? '<small>' + esc(it.detail) + '</small>' : '') + '</span>' + (it.icon ? UI.icon(it.icon) : '') + '</button>');
      b.addEventListener('click', function () { UI.closeMenu(true); if (it.act) it.act(); else if (o.pick) o.pick(it, i); });
      el.appendChild(b);
    });
    (anchor.closest('dialog') || doc.body).appendChild(el);
    if (el.showPopover) { el.setAttribute('popover', 'manual'); el.showPopover(); }
    var r = anchor.getBoundingClientRect(), W = doc.documentElement.clientWidth, H = root.innerHeight, w = Math.max(el.offsetWidth, o.min || 0), right = o.right || r.left + w > W - 12;
    var below = H - r.bottom - 16, above = r.top - 16, up = below < Math.min(el.offsetHeight, 260) && above > below;
    el.style.left = Math.max(12, Math.min(W - w - 12, right ? r.right - w : r.left)) + 'px';
    el.style.maxHeight = Math.max(160, up ? above : below) + 'px';
    if (up) el.style.bottom = H - r.top + 8 + 'px'; else el.style.top = r.bottom + 8 + 'px';
    el.style.transformOrigin = (right ? 'right ' : 'left ') + (up ? 'bottom' : 'top');
    anchor.setAttribute('aria-expanded', 'true');
    MENU = { el: el, anchor: anchor };
    try { if (root.CloseWatcher) { MENU.watch = new root.CloseWatcher(); MENU.watch.onclose = function () { UI.closeMenu(true); }; } } catch (e) { /* ohne: Escape und Antippen daneben */ }
    var first = el.querySelector('[aria-checked=true]') || el.querySelector('button');
    if (first) { first.focus({ preventScroll: true }); el.scrollTop = Math.max(0, first.offsetTop - el.clientHeight / 2 + 20); }
  };
  doc.addEventListener('pointerdown', function (ev) { if (MENU && !MENU.el.contains(ev.target) && !MENU.anchor.contains(ev.target)) { UI.closeMenu(); } }, true);
  root.addEventListener('resize', function () { UI.closeMenu(); });
  doc.addEventListener('scroll', function (ev) { if (MENU && !MENU.el.contains(ev.target)) UI.closeMenu(); }, true);
  doc.addEventListener('keydown', function (ev) {
    if (!MENU) return;
    var list = Array.prototype.slice.call(MENU.el.querySelectorAll('button')), i = list.indexOf(doc.activeElement), k = ev.key;
    if (k === 'Escape' || k === 'Tab') { ev.preventDefault(); ev.stopPropagation(); UI.closeMenu(true); return; }
    if (k !== 'ArrowDown' && k !== 'ArrowUp' && k !== 'Home' && k !== 'End') return;
    ev.preventDefault();
    list[k === 'Home' ? 0 : k === 'End' ? list.length - 1 : (i + (k === 'ArrowDown' ? 1 : list.length - 1)) % list.length].focus();
  }, true);

  /* ── Rückfrage ── Verspricht true, wenn der Nutzer zustimmt. */
  var ALERT = null;
  UI.ask = function (o) {
    return new Promise(function (resolve) {
      var d = node('<dialog class="alert" role="alertdialog" aria-labelledby="fragT" aria-describedby="fragB"><h2 id="fragT">' + esc(o.title) + '</h2><p id="fragB">' + esc(o.text || '') + '</p><div class="alert-b">' +
        (o.only ? '' : '<button type="button" data-a="0">' + esc(o.cancel || 'Cancel') + '</button>') + '<button type="button" class="' + (o.danger ? 'danger' : 'strong') + '" data-a="1">' + esc(o.ok || 'OK') + '</button></div></dialog>');
      function end(yes) { ALERT = null; d._ending = 1; UI.hide(d, false, function () { d.remove(); }); resolve(yes); }
      d.addEventListener('click', function (ev) { var b = ev.target.closest('[data-a]'); if (b) end(b.dataset.a === '1'); });
      UI.guard(d, function () { if (ALERT) end(false); });
      doc.body.appendChild(d);
      ALERT = end;
      UI.show(d);
    });
  };

  /* ── Kurze Meldung ──
     o = { bad, icon, act: Beschriftung, run }. Mit act steht ein Knopf daneben, und die Meldung bleibt länger stehen. */
  var toastEl = null, toastT = 0;
  UI.toast = function (text, o) {
    o = o || {};
    if (toastEl) toastEl.remove();
    clearTimeout(toastT);
    if (!text) return;
    var opened = Array.prototype.filter.call(doc.querySelectorAll('dialog[open]'), function (d) { return !d.classList.contains('gone'); });
    toastEl = node('<div class="toast' + (o.bad ? ' bad' : o.icon === 'info' ? ' note' : '') + '" role="' + (o.bad ? 'alert' : 'status') + '">' + UI.icon(o.bad ? 'achtung' : o.icon || 'haken') + '<span></span></div>');
    (opened[opened.length - 1] || doc.body).appendChild(toastEl);
    if (toastEl.showPopover) { toastEl.setAttribute('popover', 'manual'); toastEl.showPopover(); }
    toastEl.querySelector('span').textContent = text;                 /* nach dem Einhängen: So liest ein Vorleseprogramm die Meldung */
    if (o.act) toastEl.appendChild(node('<button type="button" class="textbtn strong">' + esc(o.act) + '</button>'));
    toastEl.addEventListener('click', function (ev) { UI.toast(''); if (o.act && ev.target.closest('button')) o.run(); });
    toastT = setTimeout(function () { if (toastEl) toastEl.classList.add('gone'); toastT = setTimeout(function () { UI.toast(''); }, 300); }, o.act ? 10000 : o.bad ? 7000 : 3200);
  };

  /* ── Umschalter: mehrere Möglichkeiten nebeneinander, eine gilt ── */
  UI.seg = function (name, options, value, label) {
    var i = Math.max(0, options.map(function (o) { return o[0]; }).indexOf(value));
    return '<div class="seg" role="radiogroup" aria-label="' + esc(label) + '" data-seg="' + esc(name) + '" style="--n:' + options.length + ';--i:' + i + '">' + options.map(function (o, k) {
      return '<button type="button" role="radio" aria-checked="' + (k === i) + '" tabindex="' + (k === i ? 0 : -1) + '" data-v="' + esc(o[0]) + '">' + esc(o[1]) + '</button>';
    }).join('') + '</div>';
  };
  UI.segSet = function (el, value) {
    Array.prototype.forEach.call(el.children, function (b, i) {
      var on = b.dataset.v === String(value);
      b.setAttribute('aria-checked', on);
      b.tabIndex = on ? 0 : -1;
      if (on) el.style.setProperty('--i', i);
    });
    fit(el);
  };
  /* Umschalter mit verschieden breiten Feldern (Klasse auto): Die gefüllte Fläche nimmt Platz und Breite des gewählten Felds an. */
  function fit(el) {
    var on = el.closest('.auto') && el.querySelector('[aria-checked=true]');
    if (on) { el.style.setProperty('--x', on.offsetLeft + 'px'); el.style.setProperty('--w', on.offsetWidth + 'px'); }
  }
  function fitAll() { Array.prototype.forEach.call(doc.querySelectorAll('.auto .seg'), fit); }
  root.addEventListener('resize', fitAll);
  if (doc.fonts && doc.fonts.ready) doc.fonts.ready.then(fitAll);                               /* mit der nachgeladenen Schrift sind die Felder anders breit */
  /* Pfeiltasten im Umschalter: weiter zum nächsten Feld und gleich auswählen, wie es Vorleseprogramme erwarten. */
  doc.addEventListener('keydown', function (ev) {
    var g = (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') && ev.target.closest && ev.target.closest('.seg[role=radiogroup]');
    if (!g || ev.target.tagName !== 'BUTTON') return;
    ev.preventDefault();
    var n = g.children.length, i = Array.prototype.indexOf.call(g.children, ev.target), b = g.children[(i + (ev.key === 'ArrowRight' ? 1 : n - 1)) % n];
    b.focus(); b.click();
  });

  /* Waagerecht wischen: run(1) nach links, also weiter, run(-1) nach rechts. Am Bildschirmrand beginnt die Zurück-Geste des Handys, und was selbst
     seitlich scrollt oder gezogen wird, behält seine Geste (skip: Auswahl solcher Stellen). */
  UI.swipe = function (el, skip, run) {
    var x0 = 0, y0 = 0, t0 = 0, on = false;
    el.addEventListener('touchstart', function (ev) {
      var t = ev.touches[0];
      on = ev.touches.length === 1 && t.clientX > 32 && t.clientX < root.innerWidth - 32 && !ev.target.closest(skip);
      x0 = t.clientX; y0 = t.clientY; t0 = ev.timeStamp;
    }, { passive: true });
    el.addEventListener('touchend', function (ev) {
      var t = ev.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0;
      if (on && Math.abs(dx) > 64 && Math.abs(dx) > 2.2 * Math.abs(dy) && ev.timeStamp - t0 < 700) run(dx < 0 ? 1 : -1);
      on = false;
    }, { passive: true });
    el.addEventListener('touchcancel', function () { on = false; }, { passive: true });
  };

  UI.toggle = function (attrs, on, label) { return '<input type="checkbox" role="switch" class="switch" ' + attrs + (on ? ' checked' : '') + ' aria-label="' + esc(label) + '">'; };
  UI.save = function (name, text, type) {
    var a = doc.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: type }));
    a.download = name;
    doc.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  };
})(window);
