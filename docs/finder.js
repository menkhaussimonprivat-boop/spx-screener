/* Bereich „Kandidaten“: eigene Suchen, Vorlagen (mitgelieferte und aus einer Datei) und was heute neu dazukam.
   Die geprüften Regeln aus dem Backtest sieht nur, wer sie als Vorlage geladen hat (tested).
   Am Handy erst die Übersicht, dann eine Seite je Suche; am Rechner beides nebeneinander. Gerechnet wird in searches.js, gespeichert in savedfilters.js. */
(function (root) {
  'use strict';
  var A = root.ScreenerApp, L = root.ScreenerLogic, F = root.ScreenerSavedFilters, W = root.ScreenerWatchlists, Q = root.ScreenerSearches, S = root.ScreenerStrategies, I = root.ScreenerInfo, UI = root.ScreenerUI, esc = UI.esc, icon = UI.icon, doc = root.document;
  var NEW = 'neu';                                                  /* Sammelliste „Neu heute“ über alle Suchen */
  var CAND, OPEN = '', SORT = Object.create(null), CACHE = Object.create(null);     /* CAND: undefined = lädt noch, null = gibt es nicht */

  /* ── Suchen ── */
  function own() { return A.FS.get().filters.map(function (f) { return { id: f.id, name: f.name, state: f.state, filter: F.decode(f.state) }; }); }
  function find(id) { return own().filter(function (s) { return s.id === id; })[0] || null; }
  /* Ist es genau die Suche, mit der der Lauf seine Kandidaten bestimmt? Dann gibt es dazu mehr zu zeigen: Ergebnisse des Backtests und was kurz davor steht. */
  function tested(s) { return !!CAND && s.state === (CAND.state || (CAND.state = F.encode(Q.standardFilter(CAND)))); }
  function needsHits(f) { return f.rules.length > 0; }
  function result(s) {
    var key = (A.hitsReady ? 1 : 0) + s.state;
    return CACHE[key] || (CACHE[key] = Q.evaluate(A.ROWS, s.filter));
  }
  /* Symbol und Farbe ergeben sich aus dem, wonach gesucht wird: So braucht niemand eines auszuwählen. */
  function look(f) {
    var r = f.ranges;
    if (f.rules.length || f.signals.length || f.onlyNew) return ['blitz', 'indigo'];
    if (L.netSet(f.net)) return ['web', 'teal'];
    if (r.div_yield || r.pay_yield || r.div_streak || r.div_cagr5) return ['coins', 'green'];
    if (f.growth && f.minUpside === null || r.eps_fc || r.rev_fc) return ['trend', 'purple'];
    if (f.maxRsiW !== null || r.hi52_dist || f.below200 !== null || f.below50 !== null || f.below100 !== null) return ['down', 'orange'];
    if (f.minUpside !== null || f.maxPe !== null || f.maxPeg !== null) return ['tag', 'blue'];
    return ['stern', 'gray'];
  }
  function tile(t) { return '<span class="tile ' + t[1] + '">' + icon(t[0]) + '</span>'; }

  /* Alles, was heute neu ist: aus jeder eigenen Suche, jede Aktie nur einmal, mit den Namen der Suchen. */
  function fresh() {
    var by = Object.create(null), out = [];
    function add(row, name) { var x = by[row.ticker]; if (!x) out.push(x = by[row.ticker] = { row: row, from: [] }); x.from.push(name); }
    own().forEach(function (s) { result(s).items.forEach(function (i) { if (i.isNew) add(i.row, s.name); }); });
    return out.sort(function (a, b) { return b.from.length - a.from.length || (b.row.quality || 0) - (a.row.quality || 0) || (b.row.mcap_usd || 0) - (a.row.mcap_usd || 0); });
  }

  /* ── Übersicht ── */
  function entry(id, t, name, text, n, neu) {
    return '<button type="button" class="item sitem2" data-act="sOpen" data-id="' + esc(id) + '"' + (!UI.phone.matches && current() === id ? ' aria-current="true"' : '') + '>' + tile(t) + '<span class="im">' + esc(name) + '<small class="two">' + esc(text) + '</small></span>' +
      '<span class="scount">' + (neu ? '<span class="badge" title="new since the last trading day">' + A.int(neu) + '<span class="sr"> new</span></span>' : '') + '<b>' + n + '</b></span>' + icon('weiter', 'chev') + '</button>';
  }
  function listHtml() {
    var h = '<div class="group">', news = fresh();
    h += entry(NEW, ['kandidaten', 'red'], 'New today', 'Fresh hits from all searches', '', news.length);
    own().forEach(function (s) {
      var wait = needsHits(s.filter) && !A.hitsReady, r = wait ? null : result(s);
      h += entry(s.id, tested(s) ? ['schild', 'gray'] : look(s.filter), s.name, Q.summary(s.filter, A.NAMES), wait ? '…' : A.int(r.items.length), wait ? 0 : r.nNew);
    });
    return h + '<button type="button" class="item blue" data-act="sNew">' + icon('plus') + '<span class="im">New search</span></button><button type="button" class="item blue" data-act="sLoad">' + icon('laden') + '<span class="im">Load template file</span></button></div>';
  }
  function templatesHtml() {
    var have = own().map(function (s) { return s.state; });
    return '<h2 class="gh">Templates</h2><div class="rail-x">' + Q.TEMPLATES.map(function (t) {
      var done = have.indexOf(F.encode(t.filter)) >= 0;
      return '<article class="tpl">' + tile([t.icon, t.color]) + '<b>' + esc(t.name) + '</b><p>' + esc(t.text) + '</p><button type="button" class="btn" data-act="sTemplate" data-k="' + t.key + '"' + (done ? ' disabled' : '') + '>' + (done ? 'Added' : 'Add') + '</button></article>';
    }).join('') + '</div><p class="gf">You can change every template afterwards. Only you can see your own searches. To pass one on, choose “Save as template file” in its menu.</p>';
  }
  function marketHtml() {
    var m = CAND && CAND.market;
    if (!m || typeof m.dd_avg !== 'number') return '';
    return '<div class="group"><button type="button" class="item" data-view="makro">' + tile(['makro', 'gray']) + '<span class="im">Market</span><span class="iv">' + esc(S.marketWord(m)) + '</span>' + icon('weiter', 'chev') + '</button></div><p class="gf">The average stock' + (m.basis === 'sp500' ? ' in the S&amp;P 500' : '') + ' is ' + L.fmtPct(Math.abs(m.dd_avg), 0) + ' below its 52-week high. Up to 12% the market counts as calm here, from 20% as panic.</p>';
  }
  function newRow(x) { return A.row(x.row, { more: '<span class="why">' + esc(x.from.join(', ')) + '</span>' + (A.sigNames ? A.sigNames(x.row, 2) : '') }); }
  function overview() {
    var h = listHtml();
    if (UI.phone.matches) {
      var news = fresh();
      if (news.length) h += '<h2 class="gh">New today' + (news.length > 5 ? '<button type="button" class="textbtn" data-act="sOpen" data-id="' + NEW + '">Show all ' + news.length + '</button>' : '') + '</h2><div class="group">' + news.slice(0, 5).map(newRow).join('') + '</div>';
      h += marketHtml().replace('<div class="group">', '<div class="group mt">');
    } else h += marketHtml();
    return h + templatesHtml();
  }

  /* ── Trefferseite einer Suche ── */
  function why(i) {
    var seen = Object.create(null), parts = [];
    i.hits.forEach(function (h) { if (!seen[h.key]) { seen[h.key] = 1; parts.push(esc(A.NAMES.rule(h.key)) + ' <em>' + esc(S.whenText(h.ago, h.date, h.since)) + '</em>'); } });
    i.signals.forEach(function (s) { parts.push(esc(A.NAMES.signal(s))); });
    return parts.length ? '<span class="why">' + (i.isNew ? '<span class="new">New</span>' : '') + parts.slice(0, 3).join('<br>') + (parts.length > 3 ? '<br><em>and ' + (parts.length - 3) + ' more</em>' : '') + '</span>' : '';
  }
  var USUAL = ['quality', 'upside', 'fpe_sel', 'div_yield'];
  function factsHtml(row, f) {
    var list = Q.facts(row, f, 5), have = list.map(function (x) { return x[0]; });
    USUAL.forEach(function (k) { if (list.length < 3 && have.indexOf(L.METRIC[k].name) < 0) list.push([L.METRIC[k].name, Q.metricText(row, k, f)]); });
    return '<span class="facts">' + list.map(function (x) { return '<span><em>' + esc(x[0]) + '</em> ' + esc(x[1]) + '</span>'; }).join('') + '</span>';
  }
  function hitRow(f) {
    return function (i) {
      return A.row(i.row, { more: why(i) + factsHtml(i.row, f), value: i.score === null ? '' : '<span class="num">' + A.price(i.row) + '</span><span class="pill soft">' + Math.round(i.score) + '% similar</span>' });
    };
  }
  /* Bei manchen Kennzahlen ist der kleinste Wert der beste: Dort beginnt die Sortierung unten. */
  var LOW = /^(rsi_|pe_|fpe|peg|ev_ebit|p_fcf|nd_ebit|debt_eq|payout|hi52_dist|sma)/;
  function sortKeys(f) {
    var keys = L.rangesOf(f).map(function (r) { return r.key; }).concat(['quality', 'upside', 'mcap_usd', 'chg_1d', 'chg_1y', 'rsi_w']);
    return keys.filter(function (k, i) { return keys.indexOf(k) === i && L.METRIC[k]; });
  }
  function sortLabel(how) { return !how || how === 'standard' ? 'New first' : L.METRIC[how.split(':')[0]].name; }
  A.acts.sSort = function (b) {
    var s = find(current()), now = SORT[s.id] || 'standard';
    UI.menu(b, [{ label: 'New first', on: now === 'standard', act: function () { SORT[s.id] = 'standard'; draw(); } }, '-'].concat(sortKeys(s.filter).map(function (k) {
      return { label: L.METRIC[k].name, on: now.split(':')[0] === k, act: function () { SORT[s.id] = k + (LOW.test(k) ? ':asc' : ':desc'); draw(); } };
    })), { right: true, title: 'Sort by' });
  };

  function ownPage(el, s) {
    var f = s.filter, wait = needsHits(f) && !A.hitsReady;
    var chips = '<div class="tokens">' + Q.conditions(f, A.NAMES).map(function (c) { return '<button type="button" class="chip soft" data-act="sEdit" data-page="' + esc(A.condPage(c.id)) + '">' + esc(c.text) + '</button>'; }).join('') +
      '<button type="button" class="chip soft blue only-phone" data-act="sEdit">' + icon('bearbeiten') + 'Edit</button></div>';
    if (wait) { el.innerHTML = chips + A.wait(); return; }
    var r = result(s), items = Q.sortItems(r.items, SORT[s.id] || 'standard', f), h = chips, split = (SORT[s.id] || 'standard') === 'standard' && r.dated && r.nNew > 0 && r.nNew < items.length;
    if (needsHits(f) && !A.INDEX.list.length) h += '<div class="hint">' + icon('info') + '<div>The rule triggers arrive with the next daily run. Until then this search finds nothing.</div></div>';
    if (!items.length) { el.innerHTML = h + '<div class="group">' + A.empty('kandidaten', 'No stock matches today', 'Loosen a condition or wait: the search runs again after every trading day.', '<button type="button" class="btn" data-act="sEdit">Edit search</button>') + '</div>'; return; }
    h += '<div class="tally"><span><b>' + A.int(items.length) + '</b> results' + (r.nNew ? ', ' + A.int(r.nNew) + ' new' : '') + '</span><button type="button" class="textbtn" data-act="sSort" aria-haspopup="menu" aria-expanded="false"><span>' + esc(sortLabel(SORT[s.id])) + '</span>' + icon('sortieren') + '</button></div>';
    if (split) h += '<h2 class="gh">New</h2><div class="group" data-a></div><h2 class="gh">Still active</h2>';
    el.innerHTML = h + '<div class="group" data-b></div>';
    if (split) A.chunks(el.querySelector('[data-a]'), items.filter(function (i) { return i.isNew; }), hitRow(f));
    A.chunks(el.querySelector('[data-b]'), split ? items.filter(function (i) { return !i.isNew; }) : items, hitRow(f));
  }
  function newPage(el) {
    var news = fresh();
    if (!own().length) {
      el.innerHTML = '<div class="group">' + A.empty('kandidaten', 'No searches yet', 'Set your own conditions, pick a template or load a template file. The search then runs after every trading day.',
        '<button type="button" class="btn primary" data-act="sNew">New search</button> <button type="button" class="btn" data-act="sLoad">Load template file</button>') + '</div>';
      return;
    }
    if (!A.hitsReady && own().some(function (s) { return needsHits(s.filter); })) { el.innerHTML = A.wait(); return; }
    el.innerHTML = news.length ? '<div class="group"></div><p class="gf">A stock is new if its trigger fell on the last trading day of its exchange. Searches that only check metrics have no trigger and don’t appear here.</p>'
      : '<div class="group">' + A.empty('kandidaten', 'Nothing new today', 'As soon as a rule or signal from your searches triggers, the stock appears here.') + '</div>';
    if (news.length) A.chunks(el.firstChild, news, newRow);
  }
  function testedPage(el) {
    el.innerHTML = S.candidatesHtml(CAND, A.META.data_date, function (it, more) { var r = A.BY[W.normTicker(it.ticker)]; return r ? A.row(r, { more: more }) : null; }, !A.shown('backtest'));
  }
  function nameOf(id) { var s = id === NEW ? null : find(id); return id === NEW ? 'New today' : s ? s.name : ''; }
  function fill(el, id) {
    var s = find(id);
    if (id === NEW) newPage(el); else if (s && tested(s)) testedPage(el); else if (s) ownPage(el, s);
  }

  /* ── Seite ── */
  function valid(id) { return id === NEW || !!find(id); }
  /* Am Rechner ist immer eine Suche gewählt: zuerst das Neue von heute, sonst die erste eigene. */
  function current() {
    if (UI.phone.matches) return OPEN;
    if (A.STATE.search && valid(A.STATE.search)) return A.STATE.search;
    return fresh().length || !own().length ? NEW : own()[0].id;
  }
  function draw() {
    if (A.area() !== 'kandidaten') return;
    var out = A.$('out'), left = out.querySelector('[data-list]'), right = out.querySelector('[data-hits]');
    if (left) left.innerHTML = overview();
    if (right) {
      right.innerHTML = (UI.phone.matches ? '' : '<div class="mhead"><h2>' + esc(nameOf(current())) + '</h2><div class="mact">' + actions(current()) + '</div></div>') + '<div data-page></div>';
      fill(right.lastChild, current());
    }
  }
  function actions(id) {
    if (!find(id)) return '';
    return (UI.phone.matches ? '' : '<button type="button" class="btn" data-act="sEdit">Edit</button>') + '<button type="button" class="round" data-act="sMore" aria-label="More" aria-haspopup="menu" aria-expanded="false">' + icon('mehr') + '</button>';
  }
  A.pages.kandidaten = {
    key: function () { return 'kandidaten' + (UI.phone.matches ? '-handy' + (OPEN ? '-' + OPEN : '') : '-rechner'); },
    build: function (out) {
      out.innerHTML = UI.phone.matches ? '<div ' + (OPEN ? 'data-hits' : 'data-list') + '></div>' : '<div class="master"><div data-list></div><div class="mhits" data-hits></div></div>';
      if (CAND === undefined) A.load('kandidaten').then(function (d) { CAND = d; draw(); if (A.area() === 'kandidaten') A.header(A.pages.kandidaten.head()); });
    },
    update: draw,
    seqName: function () { return UI.phone.matches && !OPEN ? 'New today' : nameOf(current()); },
    head: function () {
      var stand = 'Prices as of ' + A.date(A.META.data_date);
      if (UI.phone.matches && OPEN) return { title: nameOf(OPEN), left: '<button type="button" class="round" data-act="sBack" aria-label="Back to candidates">' + icon('zurueck') + '</button>', right: actions(OPEN) };
      return { title: 'Candidates', sub: stand, right: '<button type="button" class="round' + (UI.phone.matches ? '' : ' wide') + '" data-act="sNew"' + (UI.phone.matches ? ' aria-label="New search"' : '') + '>' + icon('plus') + (UI.phone.matches ? '' : 'New search') + '</button>' };
    }
  };
  /* Eine Suche öffnen: am Handy als eigene Seite, die sich mit der Zurück-Geste schließt. */
  A.layerSearch = function (id) {
    if (!UI.phone.matches || !valid(id)) return null;
    var y = A.scroller().scrollTop;
    OPEN = A.STATE.search = id;
    A.render();
    A.scroller().scrollTop = 0;
    return { k: 'suche', id: id, close: function () { OPEN = ''; delete A.STATE.search; A.render(); A.scroller().scrollTop = y; } };
  };
  A.openSearch = function (id) {
    if (!UI.phone.matches) { A.STATE.search = id; A.save(true); draw(); A.toTop(); return; }
    var layer = A.layerSearch(id);
    if (layer) { UI.push(layer); A.syncUrl(); }
  };
  A.acts.sOpen = function (b) { A.openSearch(b.dataset.id); };
  A.acts.sBack = function () { UI.pop(); };

  /* Suchen, Auslöser oder Konto haben sich geändert. */
  A.searchesChanged = function () {
    CACHE = Object.create(null);
    if (!A.META || A.area() !== 'kandidaten') return;
    if (OPEN && !valid(OPEN)) { UI.pop(); return; }
    var y = A.scroller().scrollTop;
    A.render();
    A.scroller().scrollTop = y;
  };
  function update(fn) { var res = A.FS.update(fn); if (!res.error && A.KONTO) A.KONTO.touch(); if (!res.error && !res.saved) UI.toast('This browser doesn’t save anything. The search is gone when you close the page.', { bad: true }); return res; }
  function names() { var n = Object.create(null); A.FS.get().filters.forEach(function (f) { n[f.name.toLowerCase()] = 1; }); return n; }

  /* ── Editor ── o = { id (leer = neu), name, filter, page } */
  function edit(o) {
    var name = o.name, first = o.was || (o.id ? o.name + '\n' + F.encode(o.filter) : ''), ed;
    function dirty() { return name + '\n' + F.encode(ed.form.get()) !== first && (o.id || L.activeCount(ed.form.get())); }
    function save() {
      var f = ed.form.get(), res;
      if (!o.id && F.findByName(A.FS.get(), name)) { bad('The name “' + W.cleanName(name) + '” is already taken.'); return; }
      res = update(function (d) { return o.id ? F.change(d, o.id, name, f) : F.save(d, name, f); });
      if (res.error) { bad(res.error === 'No filter is set.' ? 'Set at least one condition.' : res.error); return; }
      ed.sheet.close(function () {
        A.searchesChanged();
        if (!o.id) show(res.id);
        UI.toast('“' + F.find(res.data, res.id).name + '” saved');
      });
    }
    function bad(text) { var p = ed.sheet.el.querySelector('[data-bad]'); if (p) p.textContent = text; UI.toast(text, { bad: true }); }
    ed = A.filterSheet({ title: o.id ? 'Edit search' : 'New search', left: 'Cancel', right: 'Save', page: o.page,
      form: { filter: o.filter, rows: function () { return A.ROWS; },
        head: function () { return '<div class="group"><label class="item"><span class="im sm">Name</span><input type="text" data-sname maxlength="' + W.MAX_NAME + '" value="' + esc(name) + '" placeholder="Name of the search" autocomplete="off" enterkeyhint="done"></label></div><p class="gf bad" data-bad role="alert"></p>'; } },
      foot: function (f) {
        if (!L.activeCount(f)) return '<p class="live">Set at least one condition.</p>';
        if (needsHits(f) && !A.hitsReady) return '<p class="live">Loading triggers</p>';
        var r = Q.evaluate(A.ROWS, f);
        return '<p class="live"><b>' + A.int(r.items.length) + '</b> ' + (r.items.length === 1 ? 'stock matches' : 'stocks match') + ' today' + (r.nNew ? ', ' + A.int(r.nNew) + ' of which new' : '') + '</p>';
      },
      onRight: save,
      onLost: function () { if (dirty()) UI.toast('This search is not saved yet.', { icon: 'info', act: 'Keep editing', run: function () { edit({ id: o.id, name: name, filter: ed.form.get(), was: first }); } }); },
      onDismiss: function () {
        if (!dirty()) { ed.sheet.close(); return; }
        UI.ask({ title: 'Discard changes?', text: o.id ? 'The search stays as it was.' : 'This search is not saved yet.', ok: 'Discard', cancel: 'Keep editing', danger: true }).then(function (yes) { if (yes) ed.sheet.close(); });
      }
    });
    if (!o.id && !first) first = name + '\n' + F.encode(o.filter);
    ed.sheet.body.addEventListener('input', function (ev) { if (ev.target.dataset.sname !== undefined) { name = ev.target.value; var p = ed.sheet.el.querySelector('[data-bad]'); if (p) p.textContent = ''; } });
    ed.sheet.body.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' && ev.target.dataset.sname !== undefined) ev.target.blur(); });
  }
  /* Zeigt eine Suche, egal von welcher Seite aus sie angelegt wurde. */
  function show(id) {
    if (A.area() === 'kandidaten' && !UI.depth()) A.openSearch(id);
    else A.go('kandidaten', function () { if (UI.phone.matches) setTimeout(function () { A.openSearch(id); }, 0); else A.STATE.search = id; });
  }
  A.acts.sNew = function () { edit({ name: W.uniqueName('My search', names()), filter: Q.filter() }); };
  A.acts.sEdit = function (b) { var s = find(current()); if (s) edit({ id: s.id, name: s.name, filter: s.filter, page: b && b.dataset ? b.dataset.page : '' }); };
  /* Aus der Aktienliste oder dem Spinnennetz: dieselben Bedingungen als Suche */
  A.newSearch = function (filter, name) { UI.popAll(function () { edit({ name: W.uniqueName(name || 'My search', names()), filter: filter }); }); };
  A.acts.sNewFromFilter = function () {
    if (!L.activeCount(A.STATE.filter)) { UI.toast('Set a filter first.', { bad: true }); return; }
    A.newSearch(A.STATE.filter);
  };
  A.acts.sTemplate = function (b) {
    var t = Q.TEMPLATES.filter(function (x) { return x.key === b.dataset.k; })[0], res;
    if (!t) return;
    res = update(function (d) { return F.save(d, W.uniqueName(t.name, names()), t.filter); });
    if (res.error) { UI.toast(res.error, { bad: true }); return; }
    A.searchesChanged();
    A.openSearch(res.id);
    UI.toast('“' + t.name + '” added');
  };
  /* ── Vorlagen als Datei ── Laden legt je Vorlage eine eigene Suche an. Was es mit denselben Bedingungen schon gibt, kommt nicht doppelt. */
  A.acts.sLoad = function () {
    var inp = UI.node('<input type="file" accept="application/json,.json" multiple hidden>');
    doc.body.appendChild(inp);
    inp.addEventListener('change', function () {
      var files = Array.prototype.slice.call(inp.files);
      inp.remove();
      if (!files.length) return;
      if (files.some(function (f) { return f.size > 1000000; })) { UI.toast('The file is too large for a template.', { bad: true }); return; }
      Promise.all(files.map(function (f) { return f.text(); })).then(function (texts) {
        var list = [], bad = '';
        texts.forEach(function (t) { var r = Q.fromFile(t); list = list.concat(r.items); bad = bad || r.error; });
        if (!list.length) { UI.toast(bad, { bad: true }); return; }
        take(list);
      }, function () { UI.toast('The file could not be read.', { bad: true }); });
    });
    inp.click();
  };
  function take(list) {
    var made = [], known = null, res = update(function (d) {
      var data = d, error = '';
      made = []; known = null;
      list.forEach(function (t) {
        var twin = data.filters.filter(function (f) { return f.state === t.state; })[0], n = Object.create(null), r;
        if (twin) { known = known || twin; return; }
        data.filters.forEach(function (f) { n[f.name.toLowerCase()] = 1; });
        r = F.save(data, W.uniqueName(t.name, n), t.filter);
        if (r.error) { error = r.error; return; }
        data = r.data; made.push(F.find(data, r.id));
      });
      return made.length ? { data: data } : { data: d, error: error || 'schon da' };
    });
    if (!made.length) {
      if (known) { A.openSearch(known.id); UI.toast('You already have this search: “' + known.name + '”', { icon: 'info' }); } else UI.toast(res.error, { bad: true });
      return;
    }
    A.searchesChanged();
    if (made.length === 1) A.openSearch(made[0].id);
    UI.toast(made.length === 1 ? '“' + made[0].name + '” added' : made.length + ' searches added');
  }
  A.acts.sMore = function (b) {
    var s = find(current());
    if (!s) return;
    UI.menu(b, [{ label: 'Edit', icon: 'bearbeiten', act: function () { A.acts.sEdit(); } }, { label: 'Duplicate', icon: 'doppelt', act: function () { edit({ name: W.uniqueName(s.name, names()), filter: s.filter }); } },
      { label: 'Save as template file', icon: 'sichern', act: function () { UI.save((W.cleanName(s.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'search') + '-template.json', Q.toFile([s]), 'application/json'); } },
      { label: 'Show in “Stocks”', icon: 'aktien', act: function () { A.go('aktien', function () { A.STATE.filter = Q.filter(s.filter); delete A.STATE.watch; }); } }, '-',
      { label: 'Delete search', icon: 'loeschen', danger: true, act: function () {
        UI.ask({ title: '“' + s.name + '”?', text: 'The search disappears on all devices. Stocks and lists stay unchanged.', ok: 'Delete', danger: true }).then(function (yes) {
          if (!yes) return;
          function gone() { update(function (d) { return F.remove(d, s.id); }); if (A.STATE.search === s.id) delete A.STATE.search; A.save(true); A.searchesChanged(); UI.toast('“' + s.name + '” deleted', { icon: 'loeschen' }); }
          if (OPEN) UI.pop(gone); else gone();
        });
      } }], { right: true });
  };
})(window);
