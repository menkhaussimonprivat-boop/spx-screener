/* Bereich „Spinnennetz“: Aktien über ihr Profil finden. Links oder oben das Netz zum Ziehen (net.js), daneben oder darunter die Treffer,
   die sich mit jeder Bewegung ändern. Der Filter dieses Bereichs (ScreenerApp.NET) ist eigen und berührt die Aktienliste nicht. */
(function (root) {
  'use strict';
  var A = root.ScreenerApp, L = root.ScreenerLogic, N = root.ScreenerNet, Q = root.ScreenerSearches, UI = root.ScreenerUI, esc = UI.esc, icon = UI.icon, $ = A.$;
  var web = null, LIKE = '', LIST = [], tick = 0;                    /* LIKE: Aktie, deren Profil übernommen wurde */

  function f() { return A.NET; }
  function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  function hint() { return f().netMode === 'like' ? 'Drag the handles to the profile you want. All the way in means the axis doesn’t matter.' : 'Drag each handle to the rank a stock should have at least. 50 is the middle of all stocks, 100 the best.'; }
  function cut() {
    return f().netMode !== 'like' ? '' : '<div class="netrow set cut"><label for="nCut">Match</label><input class="range1" id="nCut" type="range" min="60" max="97" step="1" value="' + f().netCut + '" style="--p:' + (f().netCut - 60) / 37 * 100 + '%"><output>from ' + f().netCut + '%</output></div>';
  }
  function presets() {
    var net = f().net;
    return N.PRESETS.map(function (p, i) { return '<button type="button" class="chip" data-act="nPreset" data-i="' + i + '" aria-pressed="' + (f().netMode === 'min' && same(net, p.net)) + '">' + esc(p.name) + '</button>'; }).join('') +
      '<button type="button" class="chip" data-act="nLike" aria-pressed="' + !!LIKE + '">' + (LIKE ? 'Like ' + esc(LIKE) : 'Like a stock') + '</button>';
  }
  /* Was außer dem Netz noch gilt */
  function rest() { return Q.conditions(f(), A.NAMES).filter(function (c) { return c.id !== 'netz'; }); }

  function card(x) {
    var r = x.row, like = f().netMode === 'like' && L.netSet(f().net);
    return '<button type="button" class="ncard" data-t="' + esc(r.ticker) + '">' + N.finger(L.radarValues(r), 116, L.netSet(f().net) ? f().net : null) + '<b>' + esc(r.ticker) + A.cc(r) + '</b><span>' + esc(r.name) + '</span><span class="m">' +
      (like ? Math.round(x.score) + '% similar' : 'average rank ' + Math.round(x.score)) + '</span></button>';
  }
  function results() {
    LIST = N.rank(A.ROWS.filter(function (r) { return L.matches(r, f()); }), f().net || N.blank(), f().netMode);
    var box = $('nHits'), n = LIST.length;
    $('nCount').innerHTML = '<b>' + A.int(n) + '</b> ' + (n === 1 ? 'stock matches' : 'stocks match');
    if (!n) { box.innerHTML = '<div class="group">' + A.empty('netz', 'No profile matches', f().netMode === 'like' ? 'Ask for a lower match or set an axis to “any”.' : 'Drag a handle further in.') + '</div>'; return; }
    box.innerHTML = '<div class="cards"></div>';
    A.chunks(box.firstChild, LIST, card, 24);
  }
  /* Beim Ziehen höchstens einmal je Bild neu suchen. */
  function soon() { if (!tick) tick = root.requestAnimationFrame(function () { tick = 0; if (A.area() === 'netz' && $('nHits')) results(); }); }
  function chrome() {
    $('nPresets').innerHTML = presets();
    var list = rest();
    $('nRest').innerHTML = list.map(function (c) { return '<span class="token"><button type="button" data-act="nFilter" data-c="' + esc(c.id) + '">' + esc(c.text) + '</button><button type="button" data-act="nDrop" data-c="' + esc(c.id) + '" aria-label="Remove: ' + esc(c.text) + '">' + icon('kreuz') + '</button></span>'; }).join('');
    $('nRest').hidden = !list.length;
  }
  function put(net, mode, like) {
    f().net = L.netSet(net) ? net : null; f().netMode = mode; LIKE = like || '';
    UI.segSet($('out').querySelector('[data-seg=nMode]'), mode);
    web.set(net, mode);
    $('nHint').textContent = hint();
    $('nCutBox').innerHTML = cut();
    changed();
  }
  function changed() { A.save(); chrome(); results(); }

  A.pages.netz = {
    key: function () { return 'netz' + (UI.phone.matches ? '-handy' : '-rechner'); },
    build: function (out) {
      var wide = !UI.phone.matches;
      out.innerHTML = '<div class="netpage"><section class="netside" aria-label="Target profile"><div class="chips" id="nPresets"></div><div class="netbox">' + UI.seg('nMode', [['min', 'At least'], ['like', 'Similar']], f().netMode, 'Type of search') +
        '<div id="nWeb"></div><p class="nethint" id="nHint">' + hint() + '</p><div id="nCutBox">' + cut() + '</div><details class="fold"' + (wide ? ' open' : '') + '><summary>Exact values' + icon('runter') + '</summary><div id="nRows"></div></details></div>' +
        '<div class="acts2"><button type="button" class="btn" data-act="nFilter">' + icon('filter') + 'More filters</button><button type="button" class="btn primary" data-act="nSave">Save as search</button></div></section>' +
        '<section class="netres" aria-label="Results"><div class="tokens" id="nRest" hidden></div><div class="tally"><span id="nCount" role="status"></span><button type="button" class="textbtn" data-act="nList"><span>Show in “Stocks”</span></button></div><div id="nHits"></div></section></div>';
      web = N.create($('nWeb'), { net: f().net, mode: f().netMode, rows: $('nRows'), input: function (net, done) {
        f().net = L.netSet(net) ? net : null; LIKE = '';
        if (done) changed(); else soon();
      } });
      out.querySelector('[data-seg=nMode]').addEventListener('click', function (ev) {
        var b = ev.target.closest('button');
        if (!b || b.dataset.v === f().netMode) return;
        /* „Mindestens 0“ gibt es nicht: Beim Wechsel fallen solche Achsen weg. */
        put(N.norm(f().net, b.dataset.v), b.dataset.v, '');
      });
      $('nCutBox').addEventListener('input', function (ev) {
        var t = ev.target;
        f().netCut = Number(t.value);
        t.style.setProperty('--p', (f().netCut - 60) / 37 * 100 + '%');
        t.nextElementSibling.textContent = 'from ' + f().netCut + '%';
        soon();
      });
      $('nCutBox').addEventListener('change', changed);
      chrome();
      results();
      A.leave = function () { web = null; };
    },
    head: function () {
      return { title: 'Spider chart', sub: 'Find stocks by their profile', right: '' };
    }
  };

  A.acts.nPreset = function (b) { var p = N.PRESETS[+b.dataset.i]; put(p.net.slice(), 'min', ''); };
  function likeStock(r) { put(N.norm(L.radarValues(r), 'like'), 'like', r.ticker); A.toTop(); }
  A.acts.nLike = function () { A.pickStock({ single: true, title: 'Use profile', pick: likeStock }); };
  /* Von der Aktienseite: Aktien mit ähnlichem Profil */
  A.similar = function (r) { A.go('netz', function () { setTimeout(function () { likeStock(r); }, 0); }); };
  A.acts.nDrop = function (b) { A.NET = Q.without(f(), b.dataset.c); changed(); };
  A.acts.nSave = function () { A.newSearch(f(), LIKE ? 'Like ' + LIKE : 'My profile'); };
  A.acts.nList = function () { var x = JSON.parse(JSON.stringify(f())); A.go('aktien', function () { A.STATE.filter = x; delete A.STATE.watch; }); };
  A.acts.nFilter = function (b) {
    var s = A.filterSheet({ title: 'More filters', left: true, page: b.dataset.c ? A.condPage(b.dataset.c) : '', form: { filter: f(), rows: function () { return A.ROWS; } },
      foot: function (x) { var n = A.ROWS.filter(function (r) { return L.matches(r, x); }).length; return '<button type="button" class="btn primary big" data-act="nDone">' + (n ? 'Show ' + A.plural(n, 'stock', 'stocks') : 'No results') + '</button>'; },
      onClose: function () { A.NET = s.form.get(); if (web) { UI.segSet($('out').querySelector('[data-seg=nMode]'), f().netMode); web.set(f().net, f().netMode); $('nHint').textContent = hint(); $('nCutBox').innerHTML = cut(); changed(); } } });
    A.acts.nDone = function () { s.sheet.close(); };
  };
})(window);
