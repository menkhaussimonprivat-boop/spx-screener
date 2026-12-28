/* Watchlists in der Oberfläche: Liste wählen, anlegen, bearbeiten, Aktien suchen und hinzufügen. Gerechnet und gespeichert wird in watchlists.js.
   Die gewählte Liste schränkt die Aktien ein, bevor die Filter greifen (poolRows). Darum folgen ihr alle Ansichten von allein. */
(function (root) {
  'use strict';
  var A = root.ScreenerApp, L = root.ScreenerLogic, W = root.ScreenerWatchlists, K = root.ScreenerTickerList, UI = root.ScreenerUI, esc = UI.esc, icon = UI.icon, $ = A.$, doc = root.document;
  var WD = null;                                                    /* zuletzt gelesener Stand für die Anzeige; geändert wird immer über update, das vorher neu liest */

  A.wlData = function () { return WD || (WD = W.withOwned(A.WS.get())); };
  A.wlActive = function () { return A.STATE.watch ? W.find(A.wlData(), A.STATE.watch) : null; };
  A.poolRows = function () { var l = A.wlActive(); return l ? l.tickers.map(A.get).filter(Boolean) : A.ROWS; };
  /* Liest vorher neu: Zwei Tabs überschreiben sich so nicht. */
  function update(fn) {
    var res = A.WS.update(function (d) { return fn(W.withOwned(d)); });
    WD = W.withOwned(res.data);
    if (!res.error && A.KONTO) A.KONTO.touch();
    if (!res.error && res.saved === false) UI.toast('This browser doesn’t save the lists. They are gone when you close the page.', { bad: true });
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
  /* Am Handy stehen alle Listen als Reiter über den Aktien: ein Tipp statt Menü auf, Liste suchen, Menü zu. */
  var AT = null;                                                    /* zuletzt gezeigte Liste: Nur bei einem Wechsel rückt ihr Reiter ins Bild */
  A.wlStrip = function (box) {
    var cur = A.STATE.watch || '', x = box.scrollLeft;
    function tab(id, name, n) { return '<button type="button" data-act="wlGo" data-wl="' + esc(id) + '"' + (id === cur ? ' aria-current="true"' : '') + '><span>' + esc(name) + '</span>' + (n ? '<em class="num">' + A.int(n) + '</em>' : '') + '</button>'; }
    box.innerHTML = tab('', 'All', A.ROWS.length) + A.wlData().lists.map(function (l) { return tab(l.id, l.name, l.tickers.length); }).join('') + '<button type="button" class="plus" data-act="wlNew" aria-label="New list">' + icon('plus') + '</button>';
    box.scrollLeft = x;
    var on = box.querySelector('[aria-current]');
    if (on && AT !== cur) box.scrollTo({ left: on.offsetLeft - (box.clientWidth - on.offsetWidth) / 2, behavior: AT === null || UI.calm() ? 'auto' : 'smooth' });
    AT = cur;
  };
  /* Zur nächsten oder vorigen Liste, in der Reihenfolge der Reiter */
  A.wlStep = function (n) {
    var ids = [''].concat(A.wlData().lists.map(function (l) { return l.id; })), i = ids.indexOf(A.STATE.watch || '') + n;
    if (i < 0 || i >= ids.length) return;
    select(ids[i]);
    A.slide($('list'), n);
  };
  /* Kurze Bewegung in Blätterrichtung, damit zu sehen ist, dass etwas Neues dasteht */
  A.slide = function (el, n) { if (el && el.animate && !UI.calm()) el.animate([{ transform: 'translateX(' + (n > 0 ? 36 : -36) + 'px)', opacity: .2 }, { transform: 'none', opacity: 1 }], { duration: 190, easing: 'cubic-bezier(.2, .7, .2, 1)' }); };

  function select(id) { A.go('aktien', function () { if (id) A.STATE.watch = id; else delete A.STATE.watch; }); }
  A.wlSelect = select;
  A.acts.wlGo = function (b) { select(b.dataset.wl); };

  /* Menü am Titel der Aktienliste */
  A.acts.wlPick = function (b) {
    var cur = A.wlActive(), items = [{ label: 'All stocks', detail: A.plural(A.ROWS.length, 'stock', 'stocks'), on: !cur, act: function () { select(''); } }, '-'];
    A.wlData().lists.forEach(function (l) { items.push({ label: l.name, detail: l.id === W.OWNED && !l.tickers.length ? 'Stocks you own' : A.plural(l.tickers.length, 'stock', 'stocks'), on: !!cur && cur.id === l.id, act: function () { select(l.id); } }); });
    items.push('-');
    if (cur) items.push({ label: 'Edit list', icon: 'bearbeiten', on: undefined, act: function () { A.acts.wlEdit(); } });
    items.push({ label: 'New list', icon: 'plus', act: function () { A.acts.wlNew(); } });
    items.push({ label: 'Import tickers', icon: 'laden', act: function () { importSheet({ into: cur ? cur.id : '' }); } });
    UI.menu(b, items);
  };

  /* ── Kurze Eingabe: ein Bogen mit einem Textfeld ── o = { title, label, value, holder, ok, done(text) → Fehlertext oder nichts, other: { label, sub, act(text) } } */
  A.askText = function (o) {
    var s = UI.sheet({ k: 'eingabe', cls: 'small', title: o.title, left: 'Cancel', right: { label: o.ok || 'Save' },
      html: '<form class="group"><label class="item"><span class="sr">' + esc(o.label) + '</span><input type="text" name="t" maxlength="' + W.MAX_NAME + '" placeholder="' + esc(o.holder || '') + '" autocomplete="off" enterkeyhint="done"></label></form><p class="gf bad" role="alert"></p>' + (o.other ? '<div class="group"><button type="button" class="item blue" data-other>' + icon('laden') + '<span class="im">' + esc(o.other.label) + '<small>' + esc(o.other.sub) + '</small></span></button></div>' : ''), onRight: go });
    var f = s.el.querySelector('form');
    f.t.value = o.value || '';
    f.addEventListener('submit', function (ev) { ev.preventDefault(); go(); });
    if (o.other) s.el.querySelector('[data-other]').addEventListener('click', function () { var t = f.t.value; s.close(function () { o.other.act(t); }); });
    f.t.focus(); f.t.select();
    function go() { var err = o.done(f.t.value); if (err) { s.el.querySelector('.bad').textContent = err; f.t.focus(); } else s.close(o.after); }
  };
  A.acts.wlNew = function (b, ev, then) {
    var made = null;
    A.askText({ title: 'New list', label: 'Name of the list', holder: 'Name, e.g. Dividend stocks', ok: 'Create',
      other: typeof then === 'function' ? null : { label: 'Import a ticker list', sub: 'Paste tickers or load a text or CSV file', act: function (name) { importSheet({ name: name }); } },
      done: function (name) { var res = update(function (d) { return W.createList(d, name); }); if (res.error) return res.error; made = W.find(res.data, res.id); A.listsChanged(); },
      after: function () { if (typeof then === 'function') then(made); else select(made.id); } });
  };

  /* ── Aktien suchen und auswählen ── o = { title, isOn(r), pick(r), many(tickers), single } */
  A.pickStock = function (o) {
    var s = UI.sheet({ k: 'aktiensuche', cls: 'tall', title: o.title, left: o.single ? 'Cancel' : null, right: o.single ? null : 'Done',
      html: '<label class="search flat">' + icon('suche') + '<input type="search" placeholder="Name or ticker" aria-label="Name or ticker" autocomplete="off" spellcheck="false" enterkeyhint="search"></label><div data-res></div>' });
    var inp = s.el.querySelector('input'), box = s.el.querySelector('[data-res]'), list = [];
    function draw() {
      var q = inp.value.trim(), several = !o.single && /[,;\s]/.test(q) ? W.parseTickers(q).tickers.map(A.resolve).filter(Boolean) : [];
      list = A.lookup(q, 30);
      box.innerHTML = several.length > 1 ? '<div class="group"><button type="button" class="item blue" data-many>' + icon('plus') + '<span class="im">' + 'Add ' + several.length + ' stocks<small>' + esc(several.join(', ')) + '</small></span></button></div>'
        : !q ? '<p class="gf">' + esc(o.single ? 'Search by name or ticker, for example SAP or NVDA.' : 'Search by name or ticker. Separate several tickers with commas, for example NVDA, AMD.') + '</p>'
          : !list.length ? A.empty('suche', 'Not found', 'The screener covers stocks from the S&P 500 and two Vanguard funds, plus popular ETFs, but no indices or crypto.')
            : '<div class="group">' + list.map(function (r) {
              var on = o.isOn && o.isOn(r);
              return A.row(r, { act: 'data-pick="' + esc(r.ticker) + '"', spark: false, value: o.single ? '<span class="num">' + A.price(r) + '</span>' : '<span class="add' + (on ? ' on' : '') + '" aria-label="' + (on ? 'In the list' : 'Add') + '">' + icon(on ? 'haken' : 'plus') + '</span>' });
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
      var r = A.get(b.dataset.pick);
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
    else if (res.full.length) UI.toast('The list is full. Not added: ' + res.full.join(', '), { bad: true });
    else if (res.added.length) UI.toast(res.added.length === 1 ? res.added[0] + ' is now in “' + l.name + '”' : res.added.length + ' stocks added');
    A.listsChanged();
  }
  function addTo(id) {
    A.pickStock({ title: 'Add stocks',
      isOn: function (r) { var l = W.find(A.wlData(), id); return !!l && l.tickers.indexOf(W.normTicker(r.ticker)) >= 0; },
      pick: function (r) { toggle(id, r.ticker); }, many: function (t) { add(id, t); } });
  }
  A.acts.wlAdd = function () { var l = A.wlActive(); if (l) addTo(l.id); };
  function toggle(id, ticker) {
    var res = update(function (d) { return W.toggleTicker(d, id, ticker); }), l = W.find(res.data, id);
    if (res.error) UI.toast(res.error, { bad: true }); else UI.toast(res.on ? ticker + ' is now in “' + l.name + '”' : ticker + ' removed from “' + l.name + '”', { icon: res.on ? 'haken' : 'minus' });
    A.listsChanged();
  }

  /* ── Liste bearbeiten ── */
  var EDIT = null;
  A.acts.wlEdit = function () {
    var cur = A.wlActive();
    if (!cur) return;
    var id = cur.id, own = id === W.OWNED;
    var s = UI.sheet({ k: 'liste', cls: 'tall', title: 'Edit list', right: 'Done', onClose: function () { EDIT = null; },
      html: (own ? '<p class="gf lead">These are the stocks you own. Buys and sells in the trading journal keep the list up to date; you can also change it by hand.</p>' : '<p class="gl">Name</p><div class="group"><label class="item"><span class="sr">Name of the list</span><input type="text" data-name maxlength="' + W.MAX_NAME + '" autocomplete="off" enterkeyhint="done"></label></div>') + '<p class="gf bad" role="alert"></p><p class="gl">Stocks</p><div class="group" data-tickers></div>' +
        (own ? '' : '<div class="group"><button type="button" class="item red mid" data-del><span class="im">Delete list</span></button></div>') });
    var name = s.el.querySelector('[data-name]'), box = s.el.querySelector('[data-tickers]');
    if (name) {
      name.value = cur.name;
      name.addEventListener('change', function () { var res = update(function (d) { return W.renameList(d, id, name.value); }); s.el.querySelector('.bad').textContent = res.error || ''; if (!res.error) A.listsChanged(); });
      name.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') name.blur(); });
    }
    function draw() {
      var l = W.find(A.wlData(), id);
      if (!l) { s.close(); return; }
      box.innerHTML = '<button type="button" class="item blue" data-add>' + icon('plus') + '<span class="im">Add stocks</span></button><button type="button" class="item blue" data-imp>' + icon('laden') + '<span class="im">Import tickers</span></button>' + l.tickers.map(function (t) {
        var r = A.get(t);
        return '<div class="item"><button type="button" class="minus" data-rm="' + esc(t) + '" aria-label="Remove ' + esc(t) + '">' + icon('minus') + '</button><span class="im">' + esc(t) + '<small>' + (r ? esc(r.name) : 'Not in the current data, but stays in the list') + '</small></span></div>';
      }).join('');
    }
    EDIT = { draw: draw };
    s.body.addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-rm], [data-add], [data-imp], [data-del]');
      if (!b) return;
      if (b.dataset.rm) { update(function (d) { return W.removeTicker(d, id, b.dataset.rm); }); A.listsChanged(); }
      else if (b.dataset.add !== undefined) addTo(id);
      else if (b.dataset.imp !== undefined) importSheet({ into: id });
      else {
        var l = W.find(A.wlData(), id);
        UI.ask({ title: 'Delete “' + l.name + '”?', text: l.tickers.length ? 'The list with ' + A.plural(l.tickers.length, 'stock', 'stocks') + ' disappears on all devices.' : '', ok: 'Delete', danger: true }).then(function (yes) {
          if (!yes) return;
          s.close(function () { update(function (d) { return W.deleteList(d, id); }); delete A.STATE.watch; A.save(); A.listsChanged(); UI.toast('“' + l.name + '” deleted', { icon: 'loeschen' }); });
        });
      }
    });
    draw();
  };

  /* ── Eine Aktie in Listen aufnehmen: Menü mit einem Haken je Liste ── */
  A.stockLists = function (b, ticker) {
    var k = W.normTicker(ticker);
    UI.menu(b, A.wlData().lists.map(function (l) { return { label: l.name, on: l.tickers.indexOf(k) >= 0, act: function () { toggle(l.id, ticker); } }; })
      .concat(['-', { label: 'New list', icon: 'plus', act: function () { A.acts.wlNew(null, null, function (l) { add(l.id, [ticker]); }); } }]), { right: true, title: ticker + ' in lists' });
  };
  A.inLists = function (ticker) { return W.listsOf(A.wlData(), ticker).length; };

  /* ── Als Datei sichern und laden ── */
  A.acts.wlExport = function () {
    var d = A.wlData();
    if (!d.lists.some(function (l) { return l.id !== W.OWNED || l.tickers.length; })) { UI.toast('There is no list to back up yet.', { bad: true }); return; }
    UI.save('watchlists.json', W.exportJson(d), 'application/json');
    UI.toast('Saved as watchlists.json');
  };
  /* Eine Sicherung (JSON) kommt sofort zu den Listen dazu, alles andere gilt als Tickerliste und wird vorher gezeigt. */
  var ACCEPT = '.txt,.csv,.tsv,.json,text/plain,text/csv,text/tab-separated-values,text/comma-separated-values,application/vnd.ms-excel,application/json';
  function chooseFiles(many, done) {
    var inp = UI.node('<input type="file" accept="' + ACCEPT + '"' + (many ? ' multiple' : '') + ' hidden>');
    doc.body.appendChild(inp);
    inp.addEventListener('change', function () {
      var files = Array.prototype.slice.call(inp.files);
      inp.remove();
      if (!files.length) return;
      Promise.all(files.map(function (f) {
        if (f.size > K.MAX) return { error: 'The file is too large for a list of tickers.' };
        return f.arrayBuffer().then(function (b) { return Object.assign(K.decode(b), { name: K.nameOf(f.name) }); });
      })).then(function (list) {
        var bad = list.filter(function (x) { return x.error; })[0], ok = list.filter(function (x) { return !x.error; });
        if (bad) UI.toast(bad.error, { bad: true });
        if (ok.length) done(ok);
      }, function () { UI.toast('The file could not be read.', { bad: true }); });
    });
    inp.click();
  }
  function isBackup(text) { return /^\uFEFF?\s*[{\[]/.test(text); }
  function merge(text) {
    var res = update(function (d) { return W.importMerge(d, text.replace(/^\uFEFF/, '')); }), parts = [];
    if (res.error) { UI.toast(res.error, { bad: true }); return; }
    if (res.made) parts.push(A.plural(res.made, 'new list', 'new lists'));
    if (res.merged) parts.push(A.plural(res.merged, 'list extended', 'lists extended'));
    if (res.skipped) parts.push(A.plural(res.skipped, 'list skipped (limit reached)', 'lists skipped (limit reached)'));
    A.wlAlign();
    A.listsChanged();
    UI.toast(parts.length ? 'Loaded: ' + parts.join(', ') + ', ' + A.plural(res.tickers, 'stock', 'stocks') : 'The file contains nothing new.');
  }
  A.acts.wlImport = function () {
    chooseFiles(true, function (files) {
      files.filter(function (f) { return isBackup(f.text); }).forEach(function (f) { merge(f.text); });
      /* Mehrere Tickerlisten nacheinander: Jede wird einzeln gezeigt und benannt. */
      (function next(rest) { if (rest.length) importSheet({ name: rest[0].name, text: rest[0].text, then: function () { next(rest.slice(1)); } }); })(files.filter(function (f) { return !isBackup(f.text); }));
    });
  };
  A.acts.wlTickers = function () { var l = A.wlActive(); importSheet({ into: l ? l.id : '' }); };

  /* ── Tickerliste einlesen ── o = { into: Kennung der Liste oder '' für eine neue, name, text, then }
     Was erkannt wurde, steht vor dem Speichern mit Namen da, was nicht, wird genannt. */
  function importSheet(o) {
    var known = A.ROWS.map(function (r) { return r.ticker; }).concat(Object.keys(A.MORE)), got = { tickers: [], missing: [] }, timer = 0, auto = '';
    var s = UI.sheet({ k: 'tickerliste', cls: 'tall', title: 'Import tickers', left: 'Cancel', right: { label: 'Import', off: true }, onRight: save,
      html: '<div class="group"><button type="button" class="item blue" data-file>' + icon('laden') + '<span class="im">Choose a file<small>Text or CSV, for example a watchlist from TradingView or Yahoo Finance</small></span></button></div>' +
        '<form class="tklist"><div class="group form"><label class="item col"><span class="im">Or paste tickers</span><textarea name="text" rows="5" placeholder="AAPL, MSFT, SAP.DE" autocapitalize="characters" autocomplete="off" spellcheck="false"></textarea></label></div>' +
        '<div class="group form"><label class="item"><span class="im">Save to</span><select name="into"><option value="">New list</option>' + A.wlData().lists.map(function (l) { return '<option value="' + esc(l.id) + '">' + esc(l.name) + '</option>'; }).join('') + '</select></label>' +
        '<label class="item" data-newname><span class="im">Name</span><input type="text" name="title" maxlength="' + W.MAX_NAME + '" placeholder="e.g. Dividend stocks" autocomplete="off" enterkeyhint="done"></label></div></form><p class="gf bad" role="alert"></p><div data-found aria-live="polite"></div>' });
    var f = s.el.querySelector('form'), box = s.el.querySelector('[data-found]'), err = s.el.querySelector('.gf.bad');
    function names() { f.querySelector('[data-newname]').hidden = !!f.into.value; }
    function draw() {
      got = K.read(f.text.value, A.resolve, known);
      var n = got.tickers.length, miss = got.missing, l = f.into.value && W.find(A.wlData(), f.into.value), fresh = l ? got.tickers.filter(function (t) { return l.tickers.indexOf(W.normTicker(t)) < 0; }).length : n;
      s.buttons('Cancel', { label: 'Import', off: !n });
      err.textContent = '';
      box.innerHTML = !f.text.value.trim() ? '' : (miss.length ? '<h2 class="gh">Not found: ' + A.int(miss.length) + '</h2><div class="group pad"><p class="tkmiss">' + esc(miss.slice(0, 60).join(', ')) + (miss.length > 60 ? ' and ' + A.int(miss.length - 60) + ' more' : '') + '</p><p class="note">These are left out. Exchanges outside the US need a suffix such as SAP.DE or a prefix such as XETR:SAP. ISIN and WKN are not recognized.</p></div>' : '') +
        (n ? '<h2 class="gh">Found: ' + A.plural(n, 'stock', 'stocks') + '</h2>' + (l && fresh < n ? '<p class="gf lead">' + (fresh ? A.int(n - fresh) + ' of them are already in “' + esc(l.name) + '”.' : 'All of them are already in “' + esc(l.name) + '”.') + '</p>' : '') +
          '<div class="group">' + got.tickers.slice(0, 100).map(function (t) { var r = A.get(t); return '<div class="item"><span class="im">' + esc(t) + '<small>' + esc((r && r.name) || '') + '</small></span></div>'; }).join('') + '</div>' + (n > 100 ? '<p class="gf">and ' + A.int(n - 100) + ' more</p>' : '') : '');
    }
    /* Der Dateiname wird zum Vorschlag für den Namen, überschreibt aber nie etwas Selbstgeschriebenes. */
    function fill(x) {
      f.text.value = x.text;
      if (!f.title.value.trim() || f.title.value === auto) f.title.value = auto = W.cleanName(x.name);
      draw();
    }
    function save() {
      clearTimeout(timer);
      draw();
      if (!got.tickers.length) return;
      var id = f.into.value, res = update(function (d) {
        var made = id ? { data: d, id: id } : W.createList(d, f.title.value);
        return made.error ? made : Object.assign(W.addTickers(made.data, made.id, got.tickers), { id: made.id });
      });
      if (res.error) { err.textContent = res.error; if (!id) f.title.focus(); return; }
      var name = W.find(res.data, res.id).name;
      s.close(function () {
        A.listsChanged();
        if (!EDIT && !o.then) select(res.id);
        UI.toast((res.added.length ? A.plural(res.added.length, 'stock', 'stocks') + ' added to “' + name + '”' : 'All of them are already in “' + name + '”') + (res.full.length ? '. The list is full, ' + A.int(res.full.length) + ' left out.' : ''), { bad: !!res.full.length });
        if (o.then) o.then();
      });
    }
    f.into.value = o.into || '';
    f.title.value = W.cleanName(o.name);
    names();
    f.text.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(draw, 200); });
    f.into.addEventListener('change', function () { names(); draw(); });
    f.addEventListener('submit', function (ev) { ev.preventDefault(); save(); });
    s.el.querySelector('[data-file]').addEventListener('click', function () {
      chooseFiles(false, function (list) { if (isBackup(list[0].text)) s.close(function () { merge(list[0].text); }); else fill(list[0]); });
    });
    if (o.text) { auto = f.title.value; fill({ text: o.text, name: o.name }); }
  }
})(window);
