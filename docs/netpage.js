/* Bereich „Spinnennetz“: Aktien über ihr Profil finden. Links oder oben das Netz zum Ziehen (net.js), daneben oder darunter die Treffer,
   die sich mit jeder Bewegung ändern. Der Filter dieses Bereichs (ScreenerApp.NET) ist eigen und berührt die Aktienliste nicht. */
(function (root) {
  'use strict';
  var A = root.ScreenerApp, L = root.ScreenerLogic, N = root.ScreenerNet, Q = root.ScreenerSearches, UI = root.ScreenerUI, esc = UI.esc, icon = UI.icon, $ = A.$;
  var web = null, LIKE = '', LIST = [], tick = 0;                    /* LIKE: Aktie, deren Profil übernommen wurde */

  function f() { return A.NET; }
  function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  function hint() { return f().netMode === 'like' ? 'Zieh die Griffe auf das gesuchte Profil. Ganz innen heißt: Die Achse ist egal.' : 'Zieh jeden Griff auf den Rang, den eine Aktie mindestens haben soll. 50 ist die Mitte aller Aktien, 100 die beste.'; }
  function cut() {
    return f().netMode !== 'like' ? '' : '<div class="netrow set cut"><label for="nCut">Übereinstimmung</label><input class="range1" id="nCut" type="range" min="60" max="97" step="1" value="' + f().netCut + '" style="--p:' + (f().netCut - 60) / 37 * 100 + '%"><output>ab ' + f().netCut + '\u00a0%</output></div>';
  }
  function presets() {
    var net = f().net;
    return N.PRESETS.map(function (p, i) { return '<button type="button" class="chip" data-act="nPreset" data-i="' + i + '" aria-pressed="' + (f().netMode === 'min' && same(net, p.net)) + '">' + esc(p.name) + '</button>'; }).join('') +
      '<button type="button" class="chip" data-act="nLike" aria-pressed="' + !!LIKE + '">' + (LIKE ? 'Wie ' + esc(LIKE) : 'Wie eine Aktie') + '</button>';
  }
  /* Was außer dem Netz noch gilt */
  function rest() { return Q.conditions(f(), A.NAMES).filter(function (c) { return c.id !== 'netz'; }); }

  function card(x) {
    var r = x.row, like = f().netMode === 'like' && L.netSet(f().net);
    return '<button type="button" class="ncard" data-t="' + esc(r.ticker) + '">' + N.finger(L.radarValues(r), 116, L.netSet(f().net) ? f().net : null) + '<b>' + esc(r.ticker) + A.cc(r) + '</b><span>' + esc(r.name) + '</span><span class="m">' +
      (like ? Math.round(x.score) + '\u00a0% ähnlich' : 'im Schnitt Rang ' + Math.round(x.score)) + '</span></button>';
  }
  function results() {
    LIST = N.rank(A.ROWS.filter(function (r) { return L.matches(r, f()); }), f().net || N.blank(), f().netMode);
    var box = $('nHits'), n = LIST.length;
    $('nCount').innerHTML = '<b>' + A.int(n) + '</b> ' + (n === 1 ? 'Aktie passt' : 'Aktien passen');
    if (!n) { box.innerHTML = '<div class="group">' + A.empty('netz', 'Kein Profil passt', f().netMode === 'like' ? 'Verlange weniger Übereinstimmung oder stell eine Achse auf egal.' : 'Zieh einen Griff weiter nach innen.') + '</div>'; return; }
    box.innerHTML = '<div class="cards"></div>';
    A.chunks(box.firstChild, LIST, card, 24);
  }
  /* Beim Ziehen höchstens einmal je Bild neu suchen. */
  function soon() { if (!tick) tick = root.requestAnimationFrame(function () { tick = 0; if (A.area() === 'netz' && $('nHits')) results(); }); }
  function chrome() {
    $('nPresets').innerHTML = presets();
    var list = rest();
    $('nRest').innerHTML = list.map(function (c) { return '<span class="token"><button type="button" data-act="nFilter" data-c="' + esc(c.id) + '">' + esc(c.text) + '</button><button type="button" data-act="nDrop" data-c="' + esc(c.id) + '" aria-label="Entfernen: ' + esc(c.text) + '">' + icon('kreuz') + '</button></span>'; }).join('');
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
      out.innerHTML = '<div class="netpage"><section class="netside" aria-label="Gesuchtes Profil"><div class="chips" id="nPresets"></div><div class="netbox">' + UI.seg('nMode', [['min', 'Mindestens'], ['like', 'Ähnlich']], f().netMode, 'Art der Suche') +
        '<div id="nWeb"></div><p class="nethint" id="nHint">' + hint() + '</p><div id="nCutBox">' + cut() + '</div><details class="fold"' + (wide ? ' open' : '') + '><summary>Genaue Werte' + icon('runter') + '</summary><div id="nRows"></div></details></div>' +
        '<div class="acts2"><button type="button" class="btn" data-act="nFilter">' + icon('filter') + 'Weitere Filter</button><button type="button" class="btn primary" data-act="nSave">Als Suche sichern</button></div></section>' +
        '<section class="netres" aria-label="Treffer"><div class="tokens" id="nRest" hidden></div><div class="tally"><span id="nCount" role="status"></span><button type="button" class="textbtn" data-act="nList"><span>In „Aktien“ zeigen</span></button></div><div id="nHits"></div></section></div>';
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
        t.nextElementSibling.textContent = 'ab ' + f().netCut + '\u00a0%';
        soon();
      });
      $('nCutBox').addEventListener('change', changed);
      chrome();
      results();
      A.leave = function () { web = null; };
    },
    head: function () {
      return { title: 'Spinnennetz', sub: 'Aktien nach ihrem Profil finden', right: '' };
    }
  };

  A.acts.nPreset = function (b) { var p = N.PRESETS[+b.dataset.i]; put(p.net.slice(), 'min', ''); };
  function likeStock(r) { put(N.norm(L.radarValues(r), 'like'), 'like', r.ticker); A.toTop(); }
  A.acts.nLike = function () { A.pickStock({ single: true, title: 'Profil übernehmen', pick: likeStock }); };
  /* Von der Aktienseite: Aktien mit ähnlichem Profil */
  A.similar = function (r) { A.go('netz', function () { setTimeout(function () { likeStock(r); }, 0); }); };
  A.acts.nDrop = function (b) { A.NET = Q.without(f(), b.dataset.c); changed(); };
  A.acts.nSave = function () { A.newSearch(f(), LIKE ? 'Wie ' + LIKE : 'Mein Profil'); };
  A.acts.nList = function () { var x = JSON.parse(JSON.stringify(f())); A.go('aktien', function () { A.STATE.filter = x; delete A.STATE.watch; }); };
  A.acts.nFilter = function (b) {
    var s = A.filterSheet({ title: 'Weitere Filter', left: true, page: b.dataset.c ? A.condPage(b.dataset.c) : '', form: { filter: f(), rows: function () { return A.ROWS; } },
      foot: function (x) { var n = A.ROWS.filter(function (r) { return L.matches(r, x); }).length; return '<button type="button" class="btn primary big" data-act="nDone">' + (n ? A.plural(n, 'Aktie', 'Aktien') + ' zeigen' : 'Keine Treffer') + '</button>'; },
      onClose: function () { A.NET = s.form.get(); if (web) { UI.segSet($('out').querySelector('[data-seg=nMode]'), f().netMode); web.set(f().net, f().netMode); $('nHint').textContent = hint(); $('nCutBox').innerHTML = cut(); changed(); } } });
    A.acts.nDone = function () { s.sheet.close(); };
  };
})(window);
