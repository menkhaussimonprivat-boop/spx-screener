/* Bereich „Kandidaten“: eigene Suchen, die geprüften Regeln aus dem Backtest und was heute neu dazukam.
   Am Handy erst die Übersicht, dann eine Seite je Suche; am Rechner beides nebeneinander. Gerechnet wird in searches.js, gespeichert in savedfilters.js. */
(function (root) {
  'use strict';
  var A = root.ScreenerApp, L = root.ScreenerLogic, F = root.ScreenerSavedFilters, W = root.ScreenerWatchlists, Q = root.ScreenerSearches, S = root.ScreenerStrategies, I = root.ScreenerInfo, UI = root.ScreenerUI, esc = UI.esc, icon = UI.icon, doc = root.document;
  var NEW = 'neu';                                                  /* Sammelliste „Neu heute“ über alle Suchen */
  var CAND, OPEN = '', SORT = Object.create(null), CACHE = Object.create(null);     /* CAND: undefined = lädt noch, null = gibt es nicht */

  /* ── Suchen ── */
  function own() { return A.FS.get().filters.map(function (f) { return { id: f.id, name: f.name, state: f.state, filter: F.decode(f.state) }; }); }
  function find(id) { return own().filter(function (s) { return s.id === id; })[0] || null; }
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

  /* Alles, was heute neu ist: aus jeder eigenen Suche und aus den geprüften Regeln, jede Aktie nur einmal, mit den Namen der Suchen. */
  function fresh() {
    var by = Object.create(null), out = [];
    function add(row, name) { var x = by[row.ticker]; if (!x) out.push(x = by[row.ticker] = { row: row, from: [] }); x.from.push(name); }
    own().forEach(function (s) { result(s).items.forEach(function (i) { if (i.isNew) add(i.row, s.name); }); });
    ((CAND && CAND.items) || []).forEach(function (i) { var r = i['new'] && A.BY[W.normTicker(i.ticker)]; if (r) add(r, 'Geprüfte Regeln'); });
    return out.sort(function (a, b) { return b.from.length - a.from.length || (b.row.quality || 0) - (a.row.quality || 0) || (b.row.mcap_usd || 0) - (a.row.mcap_usd || 0); });
  }

  /* ── Übersicht ── */
  function entry(id, t, name, text, n, neu) {
    return '<button type="button" class="item sitem2" data-act="sOpen" data-id="' + esc(id) + '"' + (!UI.phone.matches && current() === id ? ' aria-current="true"' : '') + '>' + tile(t) + '<span class="im">' + esc(name) + '<small class="two">' + esc(text) + '</small></span>' +
      '<span class="scount">' + (neu ? '<span class="badge" title="neu seit dem letzten Handelstag">' + A.int(neu) + '<span class="sr"> neu</span></span>' : '') + '<b>' + n + '</b></span>' + icon('weiter', 'chev') + '</button>';
  }
  function listHtml() {
    var h = '<div class="group">', news = fresh(), c = CAND;
    h += entry(NEW, ['kandidaten', 'red'], 'Neu heute', 'Frische Treffer aus allen Suchen', '', news.length);
    own().forEach(function (s) {
      var wait = needsHits(s.filter) && !A.hitsReady, r = wait ? null : result(s);
      h += entry(s.id, look(s.filter), s.name, Q.summary(s.filter, A.NAMES), wait ? '…' : A.int(r.items.length), wait ? 0 : r.nNew);
    });
    h += entry(Q.STANDARD, ['schild', 'gray'], 'Geprüfte Regeln', 'Für alle gleich, aus dem Backtest', c === undefined ? '…' : c ? A.int((c.items || []).length) : '–', c ? (c.items || []).filter(function (i) { return i['new']; }).length : 0);
    return h + '<button type="button" class="item blue" data-act="sNew">' + icon('plus') + '<span class="im">Neue Suche</span></button></div>';
  }
  function templatesHtml() {
    var have = own().map(function (s) { return s.state; });
    return '<h2 class="gh">Vorlagen</h2><div class="rail-x">' + Q.TEMPLATES.map(function (t) {
      var done = have.indexOf(F.encode(t.filter)) >= 0;
      return '<article class="tpl">' + tile([t.icon, t.color]) + '<b>' + esc(t.name) + '</b><p>' + esc(t.text) + '</p><button type="button" class="btn" data-act="sTemplate" data-k="' + t.key + '"' + (done ? ' disabled' : '') + '>' + (done ? 'Hinzugefügt' : 'Hinzufügen') + '</button></article>';
    }).join('') + '</div><p class="gf">Jede Vorlage lässt sich danach ändern. Eigene Suchen siehst nur du.</p>';
  }
  function marketHtml() {
    var m = CAND && CAND.market;
    if (!m || typeof m.dd_avg !== 'number') return '';
    return '<div class="group"><button type="button" class="item" data-view="makro">' + tile(['makro', 'gray']) + '<span class="im">Marktlage</span><span class="iv">' + esc(S.marketWord(m)) + '</span>' + icon('weiter', 'chev') + '</button></div><p class="gf">Die Durchschnittsaktie' + (m.basis === 'sp500' ? ' im S&amp;P 500' : '') + ' steht ' + L.fmtPct(Math.abs(m.dd_avg), 0) + ' unter ihrem Jahreshoch. Bis 12 % heißt der Markt hier ruhig, ab 20 % Panik.</p>';
  }
  function newRow(x) { return A.row(x.row, { more: '<span class="why">' + esc(x.from.join(', ')) + '</span>' + (A.sigNames ? A.sigNames(x.row, 2) : '') }); }
  function overview() {
    var h = listHtml();
    if (UI.phone.matches) {
      var news = fresh();
      if (news.length) h += '<h2 class="gh">Neu heute' + (news.length > 5 ? '<button type="button" class="textbtn" data-act="sOpen" data-id="' + NEW + '">Alle ' + news.length + ' zeigen</button>' : '') + '</h2><div class="group">' + news.slice(0, 5).map(newRow).join('') + '</div>';
      h += marketHtml().replace('<div class="group">', '<div class="group mt">');
    } else h += marketHtml();
    return h + templatesHtml();
  }

  /* ── Trefferseite einer Suche ── */
  function why(i) {
    var seen = Object.create(null), parts = [];
    i.hits.forEach(function (h) { if (!seen[h.key]) { seen[h.key] = 1; parts.push(esc(A.NAMES.rule(h.key)) + ' <em>' + esc(S.whenText(h.ago, h.date, h.since)) + '</em>'); } });
    i.signals.forEach(function (s) { parts.push(esc(A.NAMES.signal(s))); });
    return parts.length ? '<span class="why">' + (i.isNew ? '<span class="new">Neu</span>' : '') + parts.slice(0, 3).join('<br>') + (parts.length > 3 ? '<br><em>und ' + (parts.length - 3) + ' weitere</em>' : '') + '</span>' : '';
  }
  var USUAL = ['quality', 'upside', 'fpe_sel', 'div_yield'];
  function factsHtml(row, f) {
    var list = Q.facts(row, f, 5), have = list.map(function (x) { return x[0]; });
    USUAL.forEach(function (k) { if (list.length < 3 && have.indexOf(L.METRIC[k].name) < 0) list.push([L.METRIC[k].name, Q.metricText(row, k, f)]); });
    return '<span class="facts">' + list.map(function (x) { return '<span><em>' + esc(x[0]) + '</em> ' + esc(x[1]) + '</span>'; }).join('') + '</span>';
  }
  function hitRow(f) {
    return function (i) {
      return A.row(i.row, { more: why(i) + factsHtml(i.row, f), value: i.score === null ? '' : '<span class="num">' + A.price(i.row) + '</span><span class="pill soft">' + Math.round(i.score) + '\u00a0% ähnlich</span>' });
    };
  }
  /* Bei manchen Kennzahlen ist der kleinste Wert der beste: Dort beginnt die Sortierung unten. */
  var LOW = /^(rsi_|pe_|fpe|peg|ev_ebit|p_fcf|nd_ebit|debt_eq|payout|hi52_dist|sma)/;
  function sortKeys(f) {
    var keys = L.rangesOf(f).map(function (r) { return r.key; }).concat(['quality', 'upside', 'mcap_usd', 'chg_1d', 'chg_1y', 'rsi_w']);
    return keys.filter(function (k, i) { return keys.indexOf(k) === i && L.METRIC[k]; });
  }
  function sortLabel(how) { return !how || how === 'standard' ? 'Neues zuerst' : L.METRIC[how.split(':')[0]].name; }
  A.acts.sSort = function (b) {
    var s = find(current()), now = SORT[s.id] || 'standard';
    UI.menu(b, [{ label: 'Neues zuerst', on: now === 'standard', act: function () { SORT[s.id] = 'standard'; draw(); } }, '-'].concat(sortKeys(s.filter).map(function (k) {
      return { label: L.METRIC[k].name, on: now.split(':')[0] === k, act: function () { SORT[s.id] = k + (LOW.test(k) ? ':asc' : ':desc'); draw(); } };
    })), { right: true, title: 'Sortieren nach' });
  };

  function ownPage(el, s) {
    var f = s.filter, wait = needsHits(f) && !A.hitsReady;
    var chips = '<div class="tokens">' + Q.conditions(f, A.NAMES).map(function (c) { return '<button type="button" class="chip soft" data-act="sEdit" data-page="' + esc(A.condPage(c.id)) + '">' + esc(c.text) + '</button>'; }).join('') +
      '<button type="button" class="chip soft blue only-phone" data-act="sEdit">' + icon('bearbeiten') + 'Bearbeiten</button></div>';
    if (wait) { el.innerHTML = chips + A.wait(); return; }
    var r = result(s), items = Q.sortItems(r.items, SORT[s.id] || 'standard', f), h = chips, split = (SORT[s.id] || 'standard') === 'standard' && r.dated && r.nNew > 0 && r.nNew < items.length;
    if (needsHits(f) && !A.INDEX.list.length) h += '<div class="hint">' + icon('info') + '<div>Die Auslöser der Regeln kommen mit dem nächsten täglichen Lauf. Bis dahin findet diese Suche nichts.</div></div>';
    if (!items.length) { el.innerHTML = h + '<div class="group">' + A.empty('kandidaten', 'Heute passt keine Aktie', 'Lockere eine Bedingung oder warte ab: Die Suche läuft nach jedem Handelstag neu.', '<button type="button" class="btn" data-act="sEdit">Suche bearbeiten</button>') + '</div>'; return; }
    h += '<div class="tally"><span><b>' + A.int(items.length) + '</b> Treffer' + (r.nNew ? ', ' + A.int(r.nNew) + ' neu' : '') + '</span><button type="button" class="textbtn" data-act="sSort" aria-haspopup="menu" aria-expanded="false"><span>' + esc(sortLabel(SORT[s.id])) + '</span>' + icon('sortieren') + '</button></div>';
    if (split) h += '<h2 class="gh">Neu</h2><div class="group" data-a></div><h2 class="gh">Weiter dabei</h2>';
    el.innerHTML = h + '<div class="group" data-b></div>';
    if (split) A.chunks(el.querySelector('[data-a]'), items.filter(function (i) { return i.isNew; }), hitRow(f));
    A.chunks(el.querySelector('[data-b]'), split ? items.filter(function (i) { return !i.isNew; }) : items, hitRow(f));
  }
  function newPage(el) {
    var news = fresh();
    if (CAND === undefined || !A.hitsReady && own().some(function (s) { return needsHits(s.filter); })) { el.innerHTML = A.wait(); return; }
    el.innerHTML = news.length ? '<div class="group"></div><p class="gf">Neu ist eine Aktie, deren Auslöser am letzten Handelstag ihrer Börse lag. Suchen, die nur Kennzahlen prüfen, kennen keinen Auslöser und tauchen hier nicht auf.</p>'
      : '<div class="group">' + A.empty('kandidaten', 'Heute ist nichts dazugekommen', 'Sobald eine Regel oder ein Signal aus deinen Suchen auslöst, steht die Aktie hier.') + '</div>';
    if (news.length) A.chunks(el.firstChild, news, newRow);
  }
  function standardPage(el) {
    if (CAND === undefined) { el.innerHTML = A.wait(); return; }
    el.innerHTML = '<div class="tokens"><button type="button" class="chip soft blue" data-act="sCopyStandard">' + icon('doppelt') + 'Als eigene Suche anpassen</button></div>' +
      S.candidatesHtml(CAND, A.META.data_date, function (it, more) { var r = A.BY[W.normTicker(it.ticker)]; return r ? A.row(r, { more: more }) : null; }, !A.shown('backtest'));
  }
  function nameOf(id) { var s = id === NEW || id === Q.STANDARD ? null : find(id); return id === NEW ? 'Neu heute' : id === Q.STANDARD ? 'Geprüfte Regeln' : s ? s.name : ''; }
  function fill(el, id) {
    var s = find(id);
    if (id === NEW) newPage(el); else if (id === Q.STANDARD) standardPage(el); else if (s) ownPage(el, s);
  }

  /* ── Seite ── */
  function valid(id) { return id === NEW || id === Q.STANDARD || !!find(id); }
  /* Am Rechner ist immer eine Suche gewählt: zuerst die eigene mit den meisten neuen Treffern, sonst die geprüften Regeln. */
  function current() {
    if (UI.phone.matches) return OPEN;
    if (A.STATE.search && valid(A.STATE.search)) return A.STATE.search;
    return fresh().length ? NEW : own().length ? own()[0].id : Q.STANDARD;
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
    return (UI.phone.matches ? '' : '<button type="button" class="btn" data-act="sEdit">Bearbeiten</button>') + '<button type="button" class="round" data-act="sMore" aria-label="Mehr" aria-haspopup="menu" aria-expanded="false">' + icon('mehr') + '</button>';
  }
  A.pages.kandidaten = {
    key: function () { return 'kandidaten' + (UI.phone.matches ? '-handy' + (OPEN ? '-' + OPEN : '') : '-rechner'); },
    build: function (out) {
      out.innerHTML = UI.phone.matches ? '<div ' + (OPEN ? 'data-hits' : 'data-list') + '></div>' : '<div class="master"><div data-list></div><div class="mhits" data-hits></div></div>';
      if (CAND === undefined) A.load('kandidaten').then(function (d) { CAND = d; draw(); if (A.area() === 'kandidaten') A.header(A.pages.kandidaten.head()); });
    },
    update: draw,
    head: function () {
      var stand = 'Kurse vom ' + A.deDate(A.META.data_date);
      if (UI.phone.matches && OPEN) return { title: nameOf(OPEN), left: '<button type="button" class="round" data-act="sBack" aria-label="Zurück zu den Kandidaten">' + icon('zurueck') + '</button>', right: actions(OPEN) };
      return { title: 'Kandidaten', sub: stand, right: '<button type="button" class="round' + (UI.phone.matches ? '' : ' wide') + '" data-act="sNew"' + (UI.phone.matches ? ' aria-label="Neue Suche"' : '') + '>' + icon('plus') + (UI.phone.matches ? '' : 'Neue Suche') + '</button>' };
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
  function update(fn) { var res = A.FS.update(fn); if (!res.error && A.KONTO) A.KONTO.touch(); if (!res.error && !res.saved) UI.toast('Dieser Browser speichert nichts. Beim Schließen der Seite ist die Suche weg.', { bad: true }); return res; }
  function names() { var n = Object.create(null); A.FS.get().filters.forEach(function (f) { n[f.name.toLowerCase()] = 1; }); return n; }

  /* ── Editor ── o = { id (leer = neu), name, filter, page } */
  function edit(o) {
    var name = o.name, first = o.was || (o.id ? o.name + '\n' + F.encode(o.filter) : ''), ed;
    function dirty() { return name + '\n' + F.encode(ed.form.get()) !== first && (o.id || L.activeCount(ed.form.get())); }
    function save() {
      var f = ed.form.get(), res;
      if (!o.id && F.findByName(A.FS.get(), name)) { bad('Den Namen „' + W.cleanName(name) + '“ gibt es schon.'); return; }
      res = update(function (d) { return o.id ? F.change(d, o.id, name, f) : F.save(d, name, f); });
      if (res.error) { bad(res.error === 'Es ist kein Filter gesetzt.' ? 'Leg mindestens eine Bedingung fest.' : res.error); return; }
      ed.sheet.close(function () {
        A.searchesChanged();
        if (!o.id) show(res.id);
        UI.toast('„' + F.find(res.data, res.id).name + '“ gesichert');
      });
    }
    function bad(text) { var p = ed.sheet.el.querySelector('[data-bad]'); if (p) p.textContent = text; UI.toast(text, { bad: true }); }
    ed = A.filterSheet({ title: o.id ? 'Suche bearbeiten' : 'Neue Suche', left: 'Abbrechen', right: 'Sichern', page: o.page,
      form: { filter: o.filter, rows: function () { return A.ROWS; },
        head: function () { return '<div class="group"><label class="item"><span class="im sm">Name</span><input type="text" data-sname maxlength="' + W.MAX_NAME + '" value="' + esc(name) + '" placeholder="Name der Suche" autocomplete="off" enterkeyhint="done"></label></div><p class="gf bad" data-bad role="alert"></p>'; } },
      foot: function (f) {
        if (!L.activeCount(f)) return '<p class="live">Leg fest, was eine Aktie erfüllen soll.</p>';
        if (needsHits(f) && !A.hitsReady) return '<p class="live">Auslöser werden geladen</p>';
        var r = Q.evaluate(A.ROWS, f);
        return '<p class="live"><b>' + A.int(r.items.length) + '</b> ' + (r.items.length === 1 ? 'Aktie passt' : 'Aktien passen') + ' heute' + (r.nNew ? ', ' + A.int(r.nNew) + ' davon neu' : '') + '</p>';
      },
      onRight: save,
      onLost: function () { if (dirty()) UI.toast('Diese Suche ist noch nicht gesichert.', { icon: 'info', act: 'Weiter bearbeiten', run: function () { edit({ id: o.id, name: name, filter: ed.form.get(), was: first }); } }); },
      onDismiss: function () {
        if (!dirty()) { ed.sheet.close(); return; }
        UI.ask({ title: 'Änderungen verwerfen?', text: o.id ? 'Die Suche bleibt, wie sie war.' : 'Diese Suche ist noch nicht gesichert.', ok: 'Verwerfen', cancel: 'Weiter bearbeiten', danger: true }).then(function (yes) { if (yes) ed.sheet.close(); });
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
  A.acts.sNew = function () { edit({ name: W.uniqueName('Meine Suche', names()), filter: Q.filter() }); };
  A.acts.sEdit = function (b) { var s = find(current()); if (s) edit({ id: s.id, name: s.name, filter: s.filter, page: b && b.dataset ? b.dataset.page : '' }); };
  A.acts.sCopyStandard = function () { edit({ name: W.uniqueName('Geprüfte Regeln, angepasst', names()), filter: Q.standardFilter(CAND) }); };
  /* Aus der Aktienliste oder dem Spinnennetz: dieselben Bedingungen als Suche */
  A.newSearch = function (filter, name) { UI.popAll(function () { edit({ name: W.uniqueName(name || 'Meine Suche', names()), filter: filter }); }); };
  A.acts.sNewFromFilter = function () {
    if (!L.activeCount(A.STATE.filter)) { UI.toast('Setz zuerst einen Filter.', { bad: true }); return; }
    A.newSearch(A.STATE.filter);
  };
  A.acts.sTemplate = function (b) {
    var t = Q.TEMPLATES.filter(function (x) { return x.key === b.dataset.k; })[0], res;
    if (!t) return;
    res = update(function (d) { return F.save(d, W.uniqueName(t.name, names()), t.filter); });
    if (res.error) { UI.toast(res.error, { bad: true }); return; }
    A.searchesChanged();
    A.openSearch(res.id);
    UI.toast('„' + t.name + '“ hinzugefügt');
  };
  A.acts.sMore = function (b) {
    var s = find(current());
    if (!s) return;
    UI.menu(b, [{ label: 'Bearbeiten', icon: 'bearbeiten', act: function () { A.acts.sEdit(); } }, { label: 'Duplizieren', icon: 'doppelt', act: function () { edit({ name: W.uniqueName(s.name, names()), filter: s.filter }); } },
      { label: 'In „Aktien“ zeigen', icon: 'aktien', act: function () { A.go('aktien', function () { A.STATE.filter = Q.filter(s.filter); delete A.STATE.watch; }); } }, '-',
      { label: 'Suche löschen', icon: 'loeschen', danger: true, act: function () {
        UI.ask({ title: '„' + s.name + '“ löschen?', text: 'Die Suche verschwindet auf allen Geräten. Aktien und Listen bleiben unverändert.', ok: 'Löschen', danger: true }).then(function (yes) {
          if (!yes) return;
          function gone() { update(function (d) { return F.remove(d, s.id); }); if (A.STATE.search === s.id) delete A.STATE.search; A.save(true); A.searchesChanged(); UI.toast('„' + s.name + '“ gelöscht', { icon: 'loeschen' }); }
          if (OPEN) UI.pop(gone); else gone();
        });
      } }], { right: true });
  };
})(window);
