/* Watchlists in der Oberfläche: Liste wählen, anlegen, bearbeiten, Aktien suchen und hinzufügen. Gerechnet und gespeichert wird in watchlists.js.
   Die gewählte Liste schränkt die Aktien ein, bevor die Filter greifen (poolRows). Darum folgen ihr alle Ansichten von allein. */
(function (root) {
  'use strict';
  var A = root.ScreenerApp, L = root.ScreenerLogic, W = root.ScreenerWatchlists, UI = root.ScreenerUI, esc = UI.esc, icon = UI.icon, $ = A.$, doc = root.document;
  var WD = null;                                                    /* zuletzt gelesener Stand für die Anzeige; geändert wird immer über update, das vorher neu liest */

  A.wlData = function () { return WD || (WD = W.withOwned(A.WS.get())); };
  A.wlActive = function () { return A.STATE.watch ? W.find(A.wlData(), A.STATE.watch) : null; };
  A.poolRows = function () { var l = A.wlActive(); return l ? l.tickers.map(function (t) { return A.BY[t]; }).filter(Boolean) : A.ROWS; };
  /* Liest vorher neu: Zwei Tabs überschreiben sich so nicht. */
  function update(fn) {
    var res = A.WS.update(function (d) { return fn(W.withOwned(d)); });
    WD = W.withOwned(res.data);
    if (!res.error && A.KONTO) A.KONTO.touch();
    if (!res.error && res.saved === false) UI.toast('Dieser Browser speichert die Listen nicht. Beim Schließen der Seite sind sie weg.', { bad: true });
    return res;
  }
  A.wlUpdate = update;
  A.wlReplace = function (lists) { WD = W.withOwned(A.WS.update(function () { return { data: { v: 1, lists: lists } }; }).data); };
  /* Das Charting-Tool schreibt Aktienklassen wie Yahoo (BRK-B). Hier gilt die Schreibweise der Daten, sonst stünde dieselbe Aktie zweimal in der Liste. */
  A.wlAlign = function () { if (W.mapTickers(A.wlData(), A.resolve).changed) update(function (d) { return W.mapTickers(d, A.resolve); }); };
  /* Eine gewählte Liste, die es nicht mehr gibt (gelöscht, anderes Gerät), wird still verlassen. */
  function check() { if (A.STATE.watch && !A.wlActive()) delete A.STATE.watch; }
  A.listsReady = function () { A.wlAlign(); check(); side(); };
  A.listsChanged = function (reload) {
    if (reload) WD = null;
    check();
    side();
    if (EDIT) EDIT.draw();
    if (A.stockChanged) A.stockChanged();
    if (A.area() === 'aktien') A.render(); else A.mark();
  };

  function side() {
    var box = $('sideLists');
    if (!box) return;
    box.innerHTML = A.wlData().lists.map(function (l) {
      return '<button type="button" class="sitem" data-act="wlGo" data-wl="' + esc(l.id) + '">' + icon(l.id === W.OWNED ? 'besitz' : 'liste') + '<span>' + esc(l.name) + '</span><em class="num">' + (l.tickers.length || '') + '</em></button>';
    }).join('');
  }
  function select(id) { A.go('aktien', function () { if (id) A.STATE.watch = id; else delete A.STATE.watch; }); }
  A.wlSelect = select;
  A.acts.wlGo = function (b) { select(b.dataset.wl); };

  /* Menü am Titel der Aktienliste */
  A.acts.wlPick = function (b) {
    var cur = A.wlActive(), items = [{ label: 'Alle Aktien', detail: A.plural(A.ROWS.length, 'Aktie', 'Aktien'), on: !cur, act: function () { select(''); } }, '-'];
    A.wlData().lists.forEach(function (l) { items.push({ label: l.name, detail: l.id === W.OWNED && !l.tickers.length ? 'Aktien, die du besitzt' : A.plural(l.tickers.length, 'Aktie', 'Aktien'), on: !!cur && cur.id === l.id, act: function () { select(l.id); } }); });
    items.push('-');
    if (cur) items.push({ label: 'Liste bearbeiten', icon: 'bearbeiten', on: undefined, act: function () { A.acts.wlEdit(); } });
    items.push({ label: 'Neue Liste', icon: 'plus', act: function () { A.acts.wlNew(); } });
    UI.menu(b, items);
  };

  /* ── Kurze Eingabe: ein Bogen mit einem Textfeld ── o = { title, label, value, holder, ok, done(text) → Fehlertext oder nichts } */
  A.askText = function (o) {
    var s = UI.sheet({ k: 'eingabe', cls: 'small', title: o.title, left: 'Abbrechen', right: { label: o.ok || 'Sichern' },
      html: '<form class="group"><label class="item"><span class="sr">' + esc(o.label) + '</span><input type="text" name="t" maxlength="' + W.MAX_NAME + '" placeholder="' + esc(o.holder || '') + '" autocomplete="off" enterkeyhint="done"></label></form><p class="gf bad" role="alert"></p>', onRight: go });
    var f = s.el.querySelector('form');
    f.t.value = o.value || '';
    f.addEventListener('submit', function (ev) { ev.preventDefault(); go(); });
    f.t.focus(); f.t.select();
    function go() { var err = o.done(f.t.value); if (err) { s.el.querySelector('.bad').textContent = err; f.t.focus(); } else s.close(o.after); }
  };
  A.acts.wlNew = function (b, ev, then) {
    var made = null;
    A.askText({ title: 'Neue Liste', label: 'Name der Liste', holder: 'Name, z. B. Dividendenwerte', ok: 'Anlegen',
      done: function (name) { var res = update(function (d) { return W.createList(d, name); }); if (res.error) return res.error; made = W.find(res.data, res.id); A.listsChanged(); },
      after: function () { if (typeof then === 'function') then(made); else select(made.id); } });
  };

  /* ── Aktien suchen und auswählen ── o = { title, isOn(r), pick(r), many(tickers), single } */
  A.pickStock = function (o) {
    var s = UI.sheet({ k: 'aktiensuche', cls: 'tall', title: o.title, left: o.single ? 'Abbrechen' : null, right: o.single ? null : 'Fertig',
      html: '<label class="search flat">' + icon('suche') + '<input type="search" placeholder="Name oder Kürzel" aria-label="Name oder Kürzel" autocomplete="off" spellcheck="false" enterkeyhint="search"></label><div data-res></div>' });
    var inp = s.el.querySelector('input'), box = s.el.querySelector('[data-res]'), list = [];
    function draw() {
      var q = inp.value.trim(), several = !o.single && /[,;\s]/.test(q) ? W.parseTickers(q).tickers.map(A.resolve).filter(Boolean) : [];
      list = A.lookup(q, 30);
      box.innerHTML = several.length > 1 ? '<div class="group"><button type="button" class="item blue" data-many>' + icon('plus') + '<span class="im">' + several.length + ' Aktien hinzufügen<small>' + esc(several.join(', ')) + '</small></span></button></div>'
        : !q ? '<p class="gf">' + esc(o.single ? 'Such nach dem Namen oder dem Kürzel, etwa SAP oder NVDA.' : 'Such nach dem Namen oder dem Kürzel. Mehrere Kürzel trennst du mit Komma, etwa NVDA, AMD.') + '</p>'
          : !list.length ? A.empty('suche', 'Nicht gefunden', 'Der Screener enthält Aktien aus dem S&P 500 und zwei Vanguard-Fonds, aber keine Indizes und ETFs.')
            : '<div class="group">' + list.map(function (r) {
              var on = o.isOn && o.isOn(r);
              return A.row(r, { act: 'data-pick="' + esc(r.ticker) + '"', spark: false, value: o.single ? '<span class="num">' + A.price(r) + '</span>' : '<span class="add' + (on ? ' on' : '') + '" aria-label="' + (on ? 'Steht in der Liste' : 'Hinzufügen') + '">' + icon(on ? 'haken' : 'plus') + '</span>' });
            }).join('') + '</div>';
      box.dataset.many = several.join(',');
    }
    inp.addEventListener('input', draw);
    inp.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); var first = box.querySelector('[data-many], [data-pick]'); if (first) first.click(); } });
    box.addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-pick], [data-many]');
      if (!b) return;
      ev.stopPropagation();
      if (b.dataset.many !== undefined) { o.many(box.dataset.many.split(',')); inp.value = ''; draw(); inp.focus(); return; }
      var r = A.BY[W.normTicker(b.dataset.pick)];
      if (o.single) { s.close(function () { o.pick(r); }); return; }
      o.pick(r);
      draw();
    });
    draw();
    inp.focus();
    return s;
  };
  function add(id, tickers) {
    var res = update(function (d) { return W.addTickers(d, id, tickers); }), l = W.find(res.data, id);
    if (res.error) UI.toast(res.error, { bad: true });
    else if (res.full.length) UI.toast('Die Liste ist voll. Nicht aufgenommen: ' + res.full.join(', '), { bad: true });
    else if (res.added.length) UI.toast(res.added.length === 1 ? res.added[0] + ' steht jetzt in „' + l.name + '“' : res.added.length + ' Aktien hinzugefügt');
    A.listsChanged();
  }
  function addTo(id) {
    A.pickStock({ title: 'Aktien hinzufügen',
      isOn: function (r) { var l = W.find(A.wlData(), id); return !!l && l.tickers.indexOf(W.normTicker(r.ticker)) >= 0; },
      pick: function (r) { toggle(id, r.ticker); }, many: function (t) { add(id, t); } });
  }
  A.acts.wlAdd = function () { var l = A.wlActive(); if (l) addTo(l.id); };
  function toggle(id, ticker) {
    var res = update(function (d) { return W.toggleTicker(d, id, ticker); }), l = W.find(res.data, id);
    if (res.error) UI.toast(res.error, { bad: true }); else UI.toast(res.on ? ticker + ' steht jetzt in „' + l.name + '“' : ticker + ' aus „' + l.name + '“ entfernt', { icon: res.on ? 'haken' : 'minus' });
    A.listsChanged();
  }

  /* ── Liste bearbeiten ── */
  var EDIT = null;
  A.acts.wlEdit = function () {
    var cur = A.wlActive();
    if (!cur) return;
    var id = cur.id, own = id === W.OWNED;
    var s = UI.sheet({ k: 'liste', cls: 'tall', title: 'Liste bearbeiten', right: 'Fertig', onClose: function () { EDIT = null; },
      html: (own ? '<p class="gf lead">Hier stehen die Aktien, die du besitzt. Käufe und Verkäufe im Trading Journal halten die Liste aktuell, du kannst sie auch von Hand ändern.</p>' : '<p class="gl">Name</p><div class="group"><label class="item"><span class="sr">Name der Liste</span><input type="text" data-name maxlength="' + W.MAX_NAME + '" autocomplete="off" enterkeyhint="done"></label></div>') + '<p class="gf bad" role="alert"></p><p class="gl">Aktien</p><div class="group" data-tickers></div>' +
        (own ? '' : '<div class="group"><button type="button" class="item red mid" data-del><span class="im">Liste löschen</span></button></div>') });
    var name = s.el.querySelector('[data-name]'), box = s.el.querySelector('[data-tickers]');
    if (name) {
      name.value = cur.name;
      name.addEventListener('change', function () { var res = update(function (d) { return W.renameList(d, id, name.value); }); s.el.querySelector('.bad').textContent = res.error || ''; if (!res.error) A.listsChanged(); });
      name.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') name.blur(); });
    }
    function draw() {
      var l = W.find(A.wlData(), id);
      if (!l) { s.close(); return; }
      box.innerHTML = '<button type="button" class="item blue" data-add>' + icon('plus') + '<span class="im">Aktien hinzufügen</span></button>' + l.tickers.map(function (t) {
        var r = A.BY[t];
        return '<div class="item"><button type="button" class="minus" data-rm="' + esc(t) + '" aria-label="' + esc(t) + ' entfernen">' + icon('minus') + '</button><span class="im">' + esc(t) + '<small>' + (r ? esc(r.name) : 'Nicht in den aktuellen Daten, bleibt aber in der Liste') + '</small></span></div>';
      }).join('');
    }
    EDIT = { draw: draw };
    s.body.addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-rm], [data-add], [data-del]');
      if (!b) return;
      if (b.dataset.rm) { update(function (d) { return W.removeTicker(d, id, b.dataset.rm); }); A.listsChanged(); }
      else if (b.dataset.add !== undefined) addTo(id);
      else {
        var l = W.find(A.wlData(), id);
        UI.ask({ title: '„' + l.name + '“ löschen?', text: l.tickers.length ? 'Die Liste mit ' + A.plural(l.tickers.length, 'Aktie', 'Aktien') + ' verschwindet auf allen Geräten.' : '', ok: 'Löschen', danger: true }).then(function (yes) {
          if (!yes) return;
          s.close(function () { update(function (d) { return W.deleteList(d, id); }); delete A.STATE.watch; A.save(); A.listsChanged(); UI.toast('„' + l.name + '“ gelöscht', { icon: 'loeschen' }); });
        });
      }
    });
    draw();
  };

  /* ── Eine Aktie in Listen aufnehmen: Menü mit einem Haken je Liste ── */
  A.stockLists = function (b, ticker) {
    var k = W.normTicker(ticker);
    UI.menu(b, A.wlData().lists.map(function (l) { return { label: l.name, on: l.tickers.indexOf(k) >= 0, act: function () { toggle(l.id, ticker); } }; })
      .concat(['-', { label: 'Neue Liste', icon: 'plus', act: function () { A.acts.wlNew(null, null, function (l) { add(l.id, [ticker]); }); } }]), { right: true, title: ticker + ' in Listen' });
  };
  A.inLists = function (ticker) { return W.listsOf(A.wlData(), ticker).length; };

  /* ── Als Datei sichern und laden ── */
  A.acts.wlExport = function () {
    var d = A.wlData();
    if (!d.lists.some(function (l) { return l.id !== W.OWNED || l.tickers.length; })) { UI.toast('Es gibt noch keine Liste zum Sichern.', { bad: true }); return; }
    UI.save('watchlists.json', W.exportJson(d), 'application/json');
    UI.toast('Gesichert als watchlists.json');
  };
  A.acts.wlImport = function () {
    var inp = UI.node('<input type="file" accept="application/json,.json" hidden>');
    doc.body.appendChild(inp);
    inp.addEventListener('change', function () {
      var file = inp.files[0];
      inp.remove();
      if (!file) return;
      if (file.size > 1000000) { UI.toast('Die Datei ist zu groß für eine Sicherung der Listen.', { bad: true }); return; }
      file.text().then(function (text) {
        var res = update(function (d) { return W.importMerge(d, text); }), parts = [];
        if (res.error) { UI.toast(res.error, { bad: true }); return; }
        if (res.made) parts.push(A.plural(res.made, 'neue Liste', 'neue Listen'));
        if (res.merged) parts.push(A.plural(res.merged, 'Liste ergänzt', 'Listen ergänzt'));
        if (res.skipped) parts.push(A.plural(res.skipped, 'Liste übersprungen (Obergrenze)', 'Listen übersprungen (Obergrenze)'));
        A.wlAlign();
        A.listsChanged();
        UI.toast(parts.length ? 'Geladen: ' + parts.join(', ') + ', ' + A.plural(res.tickers, 'Aktie', 'Aktien') : 'In der Datei steht nichts Neues.');
      }, function () { UI.toast('Die Datei ließ sich nicht lesen.', { bad: true }); });
    });
    inp.click();
  };
})(window);
