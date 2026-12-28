/* Bereich „Aktien“: alle Aktien oder eine Watchlist, in fünf Ansichten. Am Handy eine Liste, am Rechner eine Tabelle mit Filterleiste daneben.
   Filtern und Sortieren übernimmt logic.js, das Filterformular filterform.js. */
(function (root) {
  'use strict';
  var A = root.ScreenerApp, L = root.ScreenerLogic, I = root.ScreenerInfo, Q = root.ScreenerSearches, UI = root.ScreenerUI, FF = root.ScreenerFilterForm, esc = UI.esc, icon = UI.icon, $ = A.$;
  function info(key) { return I ? I.btn(key) : ''; }

  var FAM = { 'VH system': 'fam-vh', 'RSI': 'fam-rsi', 'Averages': 'fam-sma', 'Volume': 'fam-vol' };
  A.FAM = FAM;
  /* Welche Spalte zu welcher Signalfamilie gehört: farbiger Punkt an der Überschrift. */
  var COLFAM = { rsi_d: 'rsi', rsi_w: 'rsi', sma100d_dist: 'sma', sma50w_dist: 'sma', sma200w_dist: 'sma',
    candle_w: 'vh', candle_d: 'vh', candle_m: 'vh', band_w: 'vh', hole_w: 'vh', ladder_w: 'vh', ladder_d: 'vh', whales_w: 'vh', poc_dist_w: 'vh' };
  /* Zahl in dieser Spalte, die selbst ein Signal auslöst: Sie wird in der Familienfarbe hinterlegt. */
  var TRIGGER = { rsi_w: 'rsi_w_os', sma200w_dist: 'u_sma200w', sma50w_dist: 'u_sma50w', sma100d_dist: 'u_sma100d', ladder_w: 'vh_step_w', ladder_d: 'vh_step_d' };

  /* Spalten: Bezeichnung, kurze Form für die Liste am Handy, Darstellung. Die Erklärung je Spalte steht in info.js. */
  var COL = {
    price: { label: 'Price', short: 'Price', kind: 'price' },
    spark: { label: '1 year', kind: 'spark', nosort: 1 },
    chg_1d: { label: 'Day', short: 'Day', kind: 'pct', tone: 1, signed: 1 },
    chg_1m: { label: '1 month', short: '1 M', kind: 'pct', tone: 1, signed: 1 },
    chg_1y: { label: '1 year', short: '1 Y', kind: 'pct', tone: 1, signed: 1 },
    strip: { label: 'Signals', kind: 'strip', nosort: 1, left: 1 },
    n_sig: { label: 'Count', short: 'Signals', kind: 'int' },
    new_n: { label: 'New', short: 'New', kind: 'int' },
    rsi_d: { label: 'RSI day', short: 'RSI day', kind: 'num', digits: 0 },
    rsi_w: { label: 'RSI week', short: 'RSI week', kind: 'num', digits: 0 },
    sma100d_dist: { label: 'to SMA 100 D', short: 'SMA 100 D', kind: 'pct', signed: 1, digits: 0 },
    sma50w_dist: { label: 'to SMA 50 W', short: 'SMA 50 W', kind: 'pct', signed: 1, digits: 0 },
    sma200w_dist: { label: 'to SMA 200 W', short: 'SMA 200 W', kind: 'pct', signed: 1, digits: 0 },
    hi52_dist: { label: 'to 52-w high', short: '52-w high', kind: 'pct', signed: 1, digits: 0 },
    quality: { label: 'Quality', short: 'Quality', kind: 'quality' },
    qbar: { label: 'Criteria 1–10', kind: 'qbar', nosort: 1, left: 1 },
    fv_sel: { label: 'Fair value', short: 'Fair value', kind: 'fv', sort: 'upside' },
    upside: { label: 'to fair value', short: 'Fair value', kind: 'pct', tone: 10, signed: 1, digits: 0 },
    pe_ttm: { label: 'Trailing P/E', short: 'P/E', kind: 'num' },
    fpe1: { label: 'P/E +1', short: 'P/E +1', kind: 'num' },
    fpe2: { label: 'P/E +2', short: 'P/E +2', kind: 'num' },
    fpe3: { label: 'P/E +3', short: 'P/E +3', kind: 'num', est: 1 },
    fpe4: { label: 'P/E +4', short: 'P/E +4', kind: 'num', est: 1 },
    fpe5: { label: 'P/E +5', short: 'P/E +5', kind: 'num', est: 1 },
    peg: { label: 'PEG', short: 'PEG', kind: 'num', digits: 2 },
    ev_ebit: { label: 'EV/EBIT', short: 'EV/EBIT', kind: 'num' },
    rev_cagr: { label: 'Revenue 10 y', short: 'Revenue', kind: 'pct', signed: 1 },
    ebit_cagr: { label: 'EBIT 10 y', short: 'EBIT', kind: 'pct', signed: 1 },
    nd_ebit: { label: 'Debt/EBIT', short: 'Debt/EBIT', kind: 'num' },
    roe: { label: 'ROE', short: 'ROE', kind: 'pct', digits: 0 },
    roce: { label: 'ROCE', short: 'ROCE', kind: 'pct', digits: 0 },
    roic: { label: 'ROIC', short: 'ROIC', kind: 'pct', digits: 0 },
    exp_ret: { label: 'Expected return', short: 'Return', kind: 'pct' },
    rule40: { label: 'Rule of 40', short: 'Rule of 40', kind: 'num', goal: 40 },
    magic12: { label: 'Magic Number 12', short: 'Magic 12', kind: 'num', goal: 12 },
    candle_w: { label: 'Candle W', short: 'Week', kind: 'candle', left: 1 },
    candle_d: { label: 'Candle D', short: 'Day', kind: 'candle', left: 1 },
    candle_m: { label: 'Candle M', short: 'Month', kind: 'candle', left: 1 },
    band_w: { label: 'Band W', short: 'Band', kind: 'candle', left: 1 },
    hole_w: { label: 'Hole W', kind: 'hole', left: 1 },
    ladder_w: { label: 'Ladder W', short: 'Ladder week', kind: 'ladder', tf: 'w' },
    ladder_d: { label: 'Ladder D', short: 'Ladder day', kind: 'ladder', tf: 'd' },
    whales_w: { label: 'Whales W', short: 'Whales', kind: 'pct', digits: 0 },
    poc_dist_w: { label: 'to POC W', short: 'to POC', kind: 'pct', signed: 1, digits: 0 }
  };
  var VIEWS = {
    signale: { label: 'Signals', sort: ['n_sig', 'desc'], cols: ['price', 'chg_1d', 'spark', 'strip', 'n_sig', 'new_n', 'rsi_w', 'sma200w_dist', 'ladder_w', 'quality', 'upside'], mobile: ['quality', 'upside', 'fpe1'] },
    bewertung: { label: 'Valuation', sort: ['upside', 'desc'], cols: ['price', 'fv_sel', 'upside', 'peg', 'pe_ttm', 'fpe1', 'fpe2', 'fpe3', 'fpe4', 'fpe5', 'ev_ebit', 'quality'], mobile: ['upside', 'fpe1', 'peg', 'quality'] },
    qualitaet: { label: 'Quality', sort: ['quality', 'desc'], cols: ['quality', 'qbar', 'rev_cagr', 'ebit_cagr', 'nd_ebit', 'roe', 'roce', 'roic', 'exp_ret', 'rule40', 'magic12', 'upside'], mobile: ['quality', 'roce', 'exp_ret', 'upside'] },
    vh: { label: 'VH system', short: 'VH', sort: ['ladder_w', 'desc'], cols: ['price', 'candle_w', 'candle_d', 'candle_m', 'band_w', 'hole_w', 'ladder_w', 'ladder_d', 'whales_w', 'poc_dist_w'], mobile: ['candle_w', 'candle_d', 'candle_m', 'ladder_w', 'whales_w'] },
    technik: { label: 'Technicals', sort: ['rsi_w', 'asc'], cols: ['price', 'chg_1d', 'chg_1m', 'chg_1y', 'spark', 'rsi_d', 'rsi_w', 'sma100d_dist', 'sma50w_dist', 'sma200w_dist', 'hi52_dist'], mobile: ['rsi_w', 'sma200w_dist', 'hi52_dist'] }
  };
  function tone(v, limit) { return v === null ? '' : v >= limit ? ' pos' : v <= -limit ? ' neg' : ''; }
  function view() { return VIEWS[A.STATE.view] || VIEWS.signale; }

  /* ── Zellen ── */
  function strip(row) {
    var on = row.signals || [], nw = row.new_sig || [], html = '', prev = null, names = [];
    A.META.signals.forEach(function (s) {
      var cls = FAM[s.group] || '', active = on.indexOf(s.code) >= 0;
      if (active) names.push(s.label);
      html += '<i class="' + cls + (active ? ' on' : '') + (nw.indexOf(s.code) >= 0 ? ' new' : '') + (prev !== null && prev.group !== s.group ? ' gap' : '') + '" title="' + esc(s.label) + '"></i>';
      prev = s;
    });
    return '<span class="strip" role="img" aria-label="' + esc(names.length ? names.length + ' signals: ' + names.join(', ') : 'no signal') + '">' + html + '</span>';
  }
  function qbar(row) {
    var html = '';
    for (var i = 1; i <= 10; i++) {
      var v = row['q' + i];
      html += '<i class="' + (v === 1 ? 'y' : v === 0 ? 'n' : 'na') + '" title="' + esc(root.ScreenerStock.CRITERIA[i - 1][0]) + '"></i>';
    }
    return '<span class="qbar" role="img" aria-label="' + esc(row.quality === null || row.quality === undefined ? 'not available' : row.quality + ' of 10 criteria met') + '">' + html + '</span>';
  }
  function cell(row, key, compact) {
    var html = plain(row, key, compact), sig = TRIGGER[key];
    var stopped = COL[key].kind === 'ladder' && row['ladder_state_' + COL[key].tf] === 'stopped';   /* „stopped“ ist keine auslösende Zahl */
    return sig && !stopped && (row.signals || []).indexOf(sig) >= 0 ? '<span class="hit hit-' + COLFAM[key] + '">' + html + '</span>' : html;
  }
  function plain(row, key, compact) {
    var c = COL[key], f = A.STATE.filter, v;
    switch (c.kind) {
      case 'price': return '<span class="num">' + L.fmtPrice(row.price) + '</span>';
      case 'spark': return A.spark(row, 72, 24) || '<span class="dim">–</span>';
      case 'pct':
        v = L.value(row, key, f);
        return '<span class="num' + (c.tone ? tone(v, c.tone) : '') + '">' + L.fmtPct(v, c.digits, c.signed) + '</span>';
      case 'num':
        v = row[key];
        return '<span class="num' + (c.est ? ' dim' : '') + (c.goal && typeof v === 'number' && v >= c.goal ? ' pos' : '') + '">' + L.fmt(v, c.digits === undefined ? 1 : c.digits) + '</span>';
      case 'int':
        v = L.value(row, key, f);
        return '<span class="num' + (v ? '' : ' dim') + '">' + (v === null ? '–' : v) + '</span>';
      case 'strip': return strip(row);
      case 'quality':
        v = row.quality;
        if (v === null || v === undefined) return '<span class="dim">–</span>';
        /* Dieselben Schwellen wie bei „Stärken und Risiken“ auf der Aktienseite. */
        return '<span class="num"><b' + (v >= 7 ? ' class="pos"' : v <= 3 && row.q_n >= 8 ? ' class="neg"' : '') + '>' + v + '</b><span class="dim">/10</span></span>';
      case 'qbar': return qbar(row);
      case 'fv': return '<span class="num">' + L.fmtPrice(row[f.fvMethod]) + '</span>';
      case 'candle':
        v = row[key];
        return v ? '<span class="sq ' + esc(v.replace(' ', '')) + '"></span>' + (compact ? '<span class="sr">' + esc(v) + '</span>' : esc(v)) : '<span class="dim">–</span>';
      case 'hole':
        if (!row.hole_w || row.hole_w === 'none') return '<span class="dim">–</span>';
        return esc(row.hole_w) + (row.hole_bot_w !== null && row.hole_w !== 'expired'
          ? ' <span class="num dim">' + L.fmtPrice(row.hole_bot_w) + '–' + L.fmtPrice(row.hole_top_w) + '</span>' : '');
      case 'ladder':
        v = row[key];
        if (row['ladder_state_' + c.tf] === 'stopped') return '<span class="dim">stopped</span>';
        return v === null || v === undefined ? '<span class="dim">–</span>' : '<span class="num">' + v + '%</span>';
    }
    return '';
  }

  /* ── Auswahl und Reihenfolge ── */
  function currentSort() { return A.STATE.sortKey ? [A.STATE.sortKey, A.STATE.sortDir] : view().sort; }
  function sorted(rows) { var s = currentSort(); return L.sortRows(rows, s[0], s[1], A.STATE.filter); }
  function filtered() { return sorted(A.poolRows().filter(function (r) { return L.matches(r, A.STATE.filter); })); }
  /* Gesucht wird zuerst in der gewählten Auswahl. Was der Suchtext sonst noch trifft, steht darunter: Sonst sähe es aus, als gäbe es die Aktie nicht. */
  function others(rows) {
    var f = A.STATE.filter;
    if (!f.q || f.q.trim().length < 2 || (!A.wlActive() && L.activeCount(f) === 1)) return [];
    var have = Object.create(null);
    rows.forEach(function (r) { have[r.ticker] = 1; });
    return A.lookup(f.q, 12).filter(function (r) { return !have[r.ticker]; });
  }

  /* ── Liste am Handy ── Rechts steht die Kennzahl, nach der gerade sortiert ist. */
  function sortPill(r, key) {
    var c = COL[key], v;
    if (!c || c.kind === 'price' || key === 'chg_1d') return A.pill(r.chg_1d);
    v = L.value(r, key, A.STATE.filter);
    if (c.tone) return v === null ? '<span class="pill soft">–</span>' : A.pill(v, c.digits);
    if (key === 'n_sig') return '<span class="pill soft">' + (v === 1 ? '1 signal' : (v || 0) + ' signals') + '</span>';
    if (key === 'new_n') return '<span class="pill soft">' + v + ' new</span>';
    return '<span class="pill soft">' + (c.kind === 'candle' ? plain(r, key) : key === 'quality' && v !== null ? v + '/10' : plain(r, key).replace(/<[^>]+>/g, '')) + '</span>';
  }
  /* more = false: ohne „+3“, weil die Zahl der Signale schon daneben steht */
  function sigNames(r, max, more) {
    var on = r.signals || [], nw = r.new_sig || [], list = A.META.signals.filter(function (s) { return on.indexOf(s.code) >= 0; });
    list.sort(function (a, b) { return (nw.indexOf(b.code) >= 0) - (nw.indexOf(a.code) >= 0); });
    if (!list.length) return '';
    return '<span class="sigs">' + list.slice(0, max).map(function (s) { return '<span class="' + (FAM[s.group] || '') + '"><i></i>' + esc(s.label) + (nw.indexOf(s.code) >= 0 ? '<b class="new">new</b>' : '') + '</span>'; }).join('') +
      (list.length > max && more !== false ? '<span class="dim">+' + (list.length - max) + '</span>' : '') + '</span>';
  }
  A.sigNames = sigNames;
  function listRow(r) {
    if (r.kind === 'etf') return A.row(r, { more: '<span class="facts">' + [['1 month', 'chg_1m'], ['1 year', 'chg_1y'], ['52-week high', 'hi52_dist']].map(function (f) { return '<span><em>' + f[0] + '</em> ' + L.fmtPct(r[f[1]], 0, true) + '</span>'; }).join('') + '</span>' });
    var s = currentSort()[0], V = view(), more = A.STATE.view === 'signale' ? sigNames(r, 2, s !== 'n_sig') : '';
    if (!more) more = '<span class="facts">' + V.mobile.filter(function (k) { return k !== s && (COL[k].sort || k) !== s; }).slice(0, 4).map(function (k) { return '<span><em>' + esc(COL[k].short || COL[k].label) + '</em> ' + cell(r, k, true) + '</span>'; }).join('') + '</span>';
    return A.row(r, { value: '<span class="num">' + A.price(r) + '</span>' + sortPill(r, s), more: more });
  }

  /* ── Tabelle am Rechner ── */
  function sortAttr(key, s) { return s[0] === key ? ' aria-sort="' + (s[1] === 'asc' ? 'ascending' : 'descending') + '"' : ''; }
  function headHtml(V, s) {
    var h = '<thead><tr><th class="name left" scope="col"' + sortAttr('ticker', s) + '><button type="button" data-sort="ticker">Stock</button></th>';
    V.cols.forEach(function (k) {
      var c = COL[k], sk = c.sort || k, cls = (c.left ? 'left' : '') + (COLFAM[k] ? ' col-' + COLFAM[k] : '');
      h += c.nosort ? '<th scope="col" class="plain ' + cls + '"><span class="thw"><span>' + esc(c.label) + '</span>' + info(k) + '</span></th>'
        : '<th scope="col" class="' + cls + '"' + sortAttr(sk, s) + '><span class="thw"><button type="button" data-sort="' + sk + '">' + esc(c.label) + '</button>' + info(k) + '</span></th>';
    });
    return h + '</tr></thead>';
  }
  function tableRow(r) {
    var s = currentSort();
    return '<tr data-t="' + esc(r.ticker) + '"><td class="name"><button type="button" class="tkb">' + A.finger(r, 34) + '<span><b>' + esc(r.ticker) + A.cc(r) + '</b><small>' + esc(r.name) + '</small></span></button></td>' + view().cols.map(function (k) {
      return '<td class="' + (COL[k].left ? 'left' : '') + (!COL[k].nosort && (COL[k].sort || k) === s[0] ? ' sorted' : '') + '">' + cell(r, k) + '</td>';
    }).join('') + '</tr>';
  }

  /* ── Zeichnen ── */
  var ROWS = [], stop = null;

  function emptyHtml(wl, pool) {
    if (!A.ROWS.length) return A.empty('aktien', 'No results yet', 'Start the first run in the GitHub repository under “Actions”, workflow “Screener”, “Run workflow”.');
    if (wl && !pool.length) return wl.tickers.length ? A.empty('liste', 'No data for this list', 'No stock from “' + wl.name + '” is in the current data. The tickers stay in the list.')
      : A.empty('liste', '“' + wl.name + '” is empty', wl.id === 'owned' ? 'This is where the stocks you own are listed. A buy in the trading journal puts them here automatically.' : 'Add stocks you want to keep an eye on.', '<button type="button" class="btn primary" data-act="wlAdd">' + icon('plus') + 'Add stocks</button> <button type="button" class="btn" data-act="wlTickers">Import tickers</button>');
    return A.empty('suche', 'No results', A.STATE.filter.q ? 'No stock in this selection matches “' + A.STATE.filter.q + '”.' : 'No stock meets all selected conditions.', '<button type="button" class="btn" data-act="fReset">Reset filters</button>');
  }
  function draw() {
    var wl = A.wlActive(), pool = A.poolRows(), out = $('list'), phone = UI.phone.matches, V = view(), s = currentSort(), extra;
    ROWS = filtered();
    if (stop) stop();
    stop = null;
    extra = others(ROWS);
    if (!ROWS.length) out.innerHTML = extra.length ? '' : '<div class="group">' + emptyHtml(wl, pool) + '</div>';
    else if (phone) { out.innerHTML = '<div class="group"></div>'; stop = A.chunks(out.firstChild, ROWS, listRow, 40); }
    else {
      out.innerHTML = '<div class="tablewrap"><table class="grid">' + headHtml(V, s) + '<tbody></tbody></table></div>';
      stop = A.chunks(out.querySelector('tbody'), ROWS, tableRow, { step: 60, root: out.firstChild, after: out.querySelector('table') });
    }
    if (extra.length) out.insertAdjacentHTML('beforeend', '<h2 class="gh">Results in all stocks</h2><div class="group">' + extra.map(function (r) { return A.row(r); }).join('') + '</div>');
  }

  /* ── Marken der gesetzten Bedingungen ── */
  function tokensHtml() {
    var f = A.STATE.filter, list = Q.conditions(f, A.NAMES).filter(function (c) { return !(c.id === 'q' && UI.phone.matches); });
    return list.map(function (c) { return '<span class="token"><button type="button" data-act="fPage" data-c="' + esc(c.id) + '">' + esc(c.text) + '</button><button type="button" data-act="fDrop" data-c="' + esc(c.id) + '" aria-label="Remove: ' + esc(c.text) + '">' + icon('kreuz') + '</button></span>'; }).join('') +
      (list.length > 1 ? '<button type="button" class="textbtn" data-act="fReset">Clear all</button>' : '');
  }
  /* Zu welcher Seite des Formulars eine Bedingung gehört */
  function pageOf(id) { return id.indexOf('regel:') === 0 ? 'regeln' : id.indexOf('sig:') === 0 || id === 'neu' || id === 'minSig' ? 'signale' : id.indexOf('wert:') === 0 ? id : id === 'netz' ? 'netz' : ''; }
  A.condPage = pageOf;

  function changed() { A.save(); A.render(); }
  A.filterChanged = changed;
  function setFilter(f) { A.STATE.filter = f; changed(); if (INSP) INSP.set(f); var q = $('q'); if (q && doc.activeElement !== q) q.value = f.q; }
  var doc = root.document;
  A.acts.fDrop = function (b) { setFilter(Q.without(A.STATE.filter, b.dataset.c)); };
  A.acts.fReset = function () { setFilter(Q.filter()); };
  A.acts.fPage = function (b) { var c = b.dataset.c; if (c === 'q') { var i = UI.phone.matches ? $('q') : $('find'); i.value = A.STATE.filter.q; i.focus(); return; } openFilter(pageOf(c)); };
  A.acts.filter = function () { if (docked() && INSP) { closeInsp(); return; } openFilter(''); };

  /* ── Filter: am breiten Bildschirm eine Leiste neben der Tabelle, sonst ein Bogen ── */
  var INSP = null, wide = root.matchMedia('(min-width: 1120px)');
  function docked() { return wide.matches; }
  function formOptions(extra) {
    return Object.assign({ filter: A.STATE.filter, rows: A.poolRows, signals: A.META.signals, index: A.INDEX,
      foot: function () { return '<div class="group"><button type="button" class="item blue mid" data-act="sNewFromFilter"><span class="im">Save as my own search</span></button></div><p class="gf">Your own searches are under “Candidates” and show every day what is new.</p>'; } }, extra);
  }
  function openInsp(page) {
    var el = $('insp');
    if (!INSP) {
      el.hidden = false;
      el.innerHTML = '<div class="insp-head"><span class="sl"></span><h2>Filter</h2><button type="button" class="round" data-act="filter" aria-label="Close filter panel">' + icon('kreuz') + '</button></div><div class="insp-body"></div>';
      var body = el.querySelector('.insp-body');
      INSP = FF.create(formOptions({ el: body,
        change: function (f, done) { A.STATE.filter = f; if (done) changed(); else later(); },
        open: function (p, title) { inspTitle(title, true); }, title: inspTitle
      }));
      A.write('screener-filterleiste', '1');
    }
    if (page && page.length) { while (INSP.depth() > 1) INSP.back(true); INSP.goto(page); }
    A.header(A.pages.aktien.head());
  }
  function inspTitle(t, sub) {
    var el = $('insp');
    if (!el || !el.firstChild) return;
    el.querySelector('h2').textContent = t || 'Filter';
    el.querySelector('.sl').innerHTML = sub ? '<button type="button" class="round" data-act="inspBack" aria-label="Back">' + icon('zurueck') + '</button>' : '';
  }
  A.acts.inspBack = function () { INSP.back(); };
  function closeInsp() { INSP = null; var el = $('insp'); if (el) { el.hidden = true; el.innerHTML = ''; } A.write('screener-filterleiste', ''); A.header(A.pages.aktien.head()); }
  var lateT = 0;
  function later() { clearTimeout(lateT); lateT = setTimeout(changed, 140); }       /* beim Ziehen am Regler nicht bei jedem Schritt alle Aktien neu ordnen */

  /* Bogen mit dem Filterformular. Auch Spinnennetz und Suchen benutzen ihn. o = { title, form, left, right, foot(filter), page, onRight, onDismiss, onClose, cls } */
  A.filterSheet = function (o) {
    var form, sheet = UI.sheet({ k: 'filter', cls: 'tall ' + (o.cls || ''), title: o.title, left: o.left, right: o.right, foot: '<div data-foot></div>', onRight: o.onRight, onDismiss: o.onDismiss, onClose: o.onClose, onLost: o.onLost,
      onLeft: function (api) { if (form && form.depth() > 1) UI.pop(); else api.ask(); } });
    function foot() { var el = sheet.el.querySelector('[data-foot]'); el.innerHTML = o.foot(form ? form.get() : o.form.filter); }
    function title(t, sub) { sheet.title(t || o.title); sheet.buttons(sub ? { label: 'Back', icon: 'zurueck' } : o.left, o.right); }
    var opt = Object.assign({ signals: A.META.signals, index: A.INDEX }, o.form), change = opt.change, t = 0;
    form = FF.create(Object.assign(opt, { el: sheet.body, title: title,
      change: function (f, done) { if (change) change(f, done); clearTimeout(t); t = setTimeout(foot, done ? 0 : 90); },
      open: function (p, tt, back) { title(tt, true); UI.push({ k: 'seite', id: p, close: back }); } }));
    foot();
    if (o.page) form.goto(o.page);
    return { form: form, sheet: sheet, foot: foot };
  };
  function openFilter(page) {
    if (docked()) { openInsp(page); return; }
    var s = A.filterSheet({ title: 'Filter', left: true, page: page, form: formOptions({ change: function (f) { A.STATE.filter = f; later(); } }),
      foot: function (f) { var n = A.poolRows().filter(function (r) { return L.matches(r, f); }).length; return '<button type="button" class="btn primary big" data-act="fDone">' + (n ? 'Show ' + A.plural(n, 'stock', 'stocks') : 'No results') + '</button>'; } });
    A.acts.fDone = function () { s.sheet.close(); };
  }

  /* ── Sortieren ── */
  function sortKeys() { var seen = {}; return ['ticker'].concat(view().cols.filter(function (k) { return !COL[k].nosort; }).map(function (k) { return COL[k].sort || k; })).filter(function (k) { if (seen[k]) return false; seen[k] = 1; return true; }); }
  /* In der Tabelle genügt eine kurze Überschrift. Auf dem Sortierknopf und im Menü fehlt der Zusammenhang, dort steht der volle Name. */
  var FULL = { ticker: 'Ticker', candle_w: 'Candle color week', candle_d: 'Candle color day', candle_m: 'Candle color month', band_w: 'Band week', hole_w: 'Hole week', ladder_w: 'Buy ladder week', ladder_d: 'Buy ladder day', poc_dist_w: 'Distance to POC' };
  function sortName(k) { return FULL[k] || (/^fpe\d$/.test(k) ? 'Forward P/E, year +' + k.charAt(3) : I.has(k) ? I.title(k) : COL[k] ? COL[k].label : k); }
  function setSort(key, way) { A.STATE.sortKey = key; A.STATE.sortDir = way; changed(); }
  A.acts.sort = function (b) {
    var s = currentSort();
    UI.menu(b, sortKeys().map(function (k) { return { label: sortName(k), on: k === s[0], act: function () { setSort(k, k === s[0] ? s[1] : k === 'ticker' ? 'asc' : k === 'rsi_w' || k === 'rsi_d' ? 'asc' : 'desc'); } }; })
      .concat(['-', { label: 'Highest first', on: s[1] === 'desc', act: function () { setSort(s[0], 'desc'); } }, { label: 'Lowest first', on: s[1] === 'asc', act: function () { setSort(s[0], 'asc'); } }]), { right: true, title: 'Sort by' });
  };

  /* ── Erklärungen zu den Werten dieser Ansicht ── */
  A.acts.explain = function () {
    var keys = ['price', 'chg_1d', 'spark'].concat(view().cols).filter(function (k, i, all) { return all.indexOf(k) === i && I.has(k); });
    UI.sheet({ title: 'What the values mean', right: 'Done', cls: 'tall', html: '<div class="group">' + keys.map(function (k) { return '<div class="item expl"><span class="im"><b>' + esc(I.title(k)) + '</b><small>' + esc(I.text(k)) + '</small></span></div>'; }).join('') + '</div>' });
  };
  A.acts.csv = function () {
    var rows = filtered();
    if (!rows.length) return;
    var cols = Object.keys(rows[0]).filter(function (k) { return k !== 'sig_age' && k !== 'hits' && k !== 'spark'; });
    UI.save('screener-selection-' + (A.META.data_date || '') + '.csv', '\ufeff' + L.toCsv(rows, cols), 'text/csv;charset=utf-8');
    UI.toast(A.plural(rows.length, 'stock', 'stocks') + ' saved as CSV');
  };
  /* Aktien aus den Fonds, für die dieser Lauf keine Kurse bekam */
  function missing() { UI.ask({ title: 'Stocks without prices', text: 'There was no price data for these stocks in the last run: ' + A.META.missing.join(', ') + '. They return as soon as Yahoo Finance supplies prices again.', only: true }); }
  A.acts.stocksMore = function (b) {
    var files = [{ label: 'Selection as CSV', detail: A.plural(ROWS.length, 'stock', 'stocks'), icon: 'laden', act: A.acts.csv }, { label: 'All data as CSV', detail: 'Every stock with all metrics', icon: 'laden', act: function () { root.location.href = 'data/latest.csv'; } }];
    if (UI.phone.matches) { UI.menu(b, files); return; }
    UI.menu(b, [{ label: 'Save as my own search', icon: 'merken', act: function () { A.acts.sNewFromFilter(); } }, { label: 'What the values mean', icon: 'info', act: A.acts.explain }]
      .concat((A.META.missing || []).length ? [{ label: A.META.missing.length + ' stocks without prices', icon: 'achtung', act: missing }] : []).concat(['-'], files), { right: true });
  };

  /* ── Seite ── */
  A.pages.aktien = {
    key: function () { return 'aktien' + (UI.phone.matches ? '-handy' : '-tabelle'); },
    build: function (out) {
      var views = UI.seg('view', Object.keys(VIEWS).filter(A.shown).map(function (k) { return [k, UI.phone.matches && VIEWS[k].short || VIEWS[k].label]; }), A.STATE.view, 'View');
      INSP = null;
      if (UI.phone.matches) {
        out.innerHTML = '<nav class="lstrip" id="lstrip" aria-label="Lists"></nav><div class="tools"><label class="search">' + icon('suche') + '<input id="q" type="search" placeholder="Name or ticker" aria-label="Name or ticker" autocomplete="off" spellcheck="false" enterkeyhint="search"><button type="button" class="clear" data-act="qClear" aria-label="Clear search"><i>' + icon('kreuz') + '</i></button></label>' +
          '<div class="auto">' + views + '</div><div class="tokens" id="tokens"></div><div class="tally"><span id="count" role="status"></span><button type="button" class="textbtn" data-act="sort" id="sortBtn" aria-haspopup="menu" aria-expanded="false"></button></div></div><div id="list"></div>';
        $('q').value = A.STATE.filter.q;
        $('q').addEventListener('input', function () { A.STATE.filter.q = this.value; later(); });
        $('q').addEventListener('keydown', function (ev) { if (ev.key === 'Enter') this.blur(); });
        UI.swipe($('list'), 'input', A.wlStep);
      } else {
        out.innerHTML = '<div class="tools views"><div class="auto">' + views + '</div><div class="tokens" id="tokens"></div></div><div class="split"><div id="list" class="tablecard"></div><aside class="insp" id="insp" aria-label="Filter" hidden></aside></div>';
        if (docked() && A.read('screener-filterleiste')) setTimeout(function () { if (A.area() === 'aktien' && $('insp')) openInsp(''); }, 0);
      }
      A.leave = function () { INSP = null; if (stop) stop(); stop = null; };
    },
    update: function () {
      var phone = UI.phone.matches, seg = doc.querySelector('[data-seg=view]'), s = currentSort();
      UI.segSet(seg, A.STATE.view);
      $('tokens').innerHTML = tokensHtml();
      $('tokens').hidden = !$('tokens').firstChild;
      draw();
      if (!phone) return;
      A.wlStrip($('lstrip'));
      $('count').innerHTML = countText();
      $('count').parentNode.hidden = !A.poolRows().length;                                    /* leere Liste: nichts zu zählen und zu sortieren */
      $('sortBtn').innerHTML = '<span>' + esc(sortName(s[0])) + '</span>' + icon('sortieren');
      $('sortBtn').setAttribute('aria-label', 'Sorted by ' + sortName(s[0]) + ', ' + (s[1] === 'asc' ? 'lowest' : 'highest') + ' first. Change');
    },
    head: function () {
      var n = L.activeCount(A.STATE.filter) - (UI.phone.matches && A.STATE.filter.q ? 1 : 0), wl = A.wlActive(), phone = UI.phone.matches;
      return { title: wl ? wl.name : 'All stocks', act: 'wlPick', sub: phone ? '' : countText(),
        right: (wl ? '<button type="button" class="round" data-act="wlAdd" aria-label="Add stocks">' + icon('plus') + '</button>' : '') + (phone ? '<button type="button" class="round" data-act="filter" aria-label="Filter' + (n ? ', ' + n + ' active' : '') + '">' + icon('filter') + (n ? '<span class="badge">' + n + '</span>' : '') + '</button>'
          : (wl ? '<button type="button" class="round" data-act="wlEdit" aria-label="Edit list">' + icon('bearbeiten') + '</button>' : '') + '<button type="button" class="round wide' + (INSP ? ' on' : '') + '" data-act="filter" aria-pressed="' + !!INSP + '">' + icon('filter') + 'Filter' + (n ? '<span class="cnt">' + n + '</span>' : '') + '</button><button type="button" class="round" data-act="stocksMore" aria-label="More" aria-haspopup="menu" aria-expanded="false">' + icon('mehr') + '</button>') };
    },
    /* Am Rechner steht alles Weitere im Menü „Mehr“: Dort zählt jede Zeile für die Tabelle. */
    foot: function () { return UI.phone.matches ? '<div class="acts"><button type="button" class="btn" data-act="explain">What the values mean</button><button type="button" class="btn" data-act="stocksMore" aria-haspopup="menu" aria-expanded="false">Save as a file</button></div>' : ''; }
  };
  function countText() { var n = ROWS.length, all = A.poolRows().length; return n === all ? '<b>' + A.int(all) + '</b> stocks' : '<b>' + A.int(n) + '</b> of ' + A.int(all) + ' stocks'; }
  A.acts.qClear = function () { $('q').value = ''; A.STATE.filter.q = ''; changed(); $('q').focus(); };

  doc.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-seg=view] > button'), s;
    if (b) { if (b.dataset.v !== A.STATE.view) { A.STATE.view = b.dataset.v; A.STATE.sortKey = null; A.setState(A.STATE); changed(); } return; }
    if ((b = ev.target.closest && ev.target.closest('[data-sort]'))) {
      s = currentSort();
      setSort(b.dataset.sort, s[0] === b.dataset.sort ? (s[1] === 'desc' ? 'asc' : 'desc') : b.dataset.sort === 'ticker' ? 'asc' : 'desc');
    }
  });
  wide.addEventListener('change', function () { if (A.META && A.area() === 'aktien' && !UI.phone.matches) A.rebuild(); });
})(window);
