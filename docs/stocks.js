/* Bereich „Aktien“: alle Aktien oder eine Watchlist, in fünf Ansichten. Am Handy eine Liste, am Rechner eine Tabelle mit Filterleiste daneben.
   Filtern und Sortieren übernimmt logic.js, das Filterformular filterform.js. */
(function (root) {
  'use strict';
  var A = root.ScreenerApp, L = root.ScreenerLogic, I = root.ScreenerInfo, Q = root.ScreenerSearches, UI = root.ScreenerUI, FF = root.ScreenerFilterForm, esc = UI.esc, icon = UI.icon, $ = A.$;
  function info(key) { return I ? I.btn(key) : ''; }

  var FAM = { 'VH-System': 'fam-vh', 'RSI': 'fam-rsi', 'Durchschnitte': 'fam-sma', 'Volumen': 'fam-vol' };
  A.FAM = FAM;
  /* Welche Spalte zu welcher Signalfamilie gehört: farbiger Punkt an der Überschrift. */
  var COLFAM = { rsi_d: 'rsi', rsi_w: 'rsi', sma100d_dist: 'sma', sma50w_dist: 'sma', sma200w_dist: 'sma',
    candle_w: 'vh', candle_d: 'vh', candle_m: 'vh', band_w: 'vh', hole_w: 'vh', ladder_w: 'vh', ladder_d: 'vh', whales_w: 'vh', poc_dist_w: 'vh' };
  /* Zahl in dieser Spalte, die selbst ein Signal auslöst: Sie wird in der Familienfarbe hinterlegt. */
  var TRIGGER = { rsi_w: 'rsi_w_os', sma200w_dist: 'u_sma200w', sma50w_dist: 'u_sma50w', sma100d_dist: 'u_sma100d', ladder_w: 'vh_step_w', ladder_d: 'vh_step_d' };

  /* Spalten: Bezeichnung, kurze Form für die Liste am Handy, Darstellung. Die Erklärung je Spalte steht in info.js. */
  var COL = {
    price: { label: 'Kurs', short: 'Kurs', kind: 'price' },
    spark: { label: '1 Jahr', kind: 'spark', nosort: 1 },
    chg_1d: { label: 'Tag', short: 'Tag', kind: 'pct', tone: 1, signed: 1 },
    chg_1m: { label: '1 Monat', short: '1 M', kind: 'pct', tone: 1, signed: 1 },
    chg_1y: { label: '1 Jahr', short: '1 J', kind: 'pct', tone: 1, signed: 1 },
    strip: { label: 'Signale', kind: 'strip', nosort: 1, left: 1 },
    n_sig: { label: 'Anzahl', short: 'Signale', kind: 'int' },
    new_n: { label: 'Neu', short: 'Neu', kind: 'int' },
    rsi_d: { label: 'RSI Tag', short: 'RSI Tag', kind: 'num', digits: 0 },
    rsi_w: { label: 'RSI Woche', short: 'RSI Woche', kind: 'num', digits: 0 },
    sma100d_dist: { label: 'zu SMA 100 T', short: 'SMA 100 T', kind: 'pct', signed: 1, digits: 0 },
    sma50w_dist: { label: 'zu SMA 50 W', short: 'SMA 50 W', kind: 'pct', signed: 1, digits: 0 },
    sma200w_dist: { label: 'zu SMA 200 W', short: 'SMA 200 W', kind: 'pct', signed: 1, digits: 0 },
    hi52_dist: { label: 'zum 52-W-Hoch', short: '52-W-Hoch', kind: 'pct', signed: 1, digits: 0 },
    quality: { label: 'Qualität', short: 'Qualität', kind: 'quality' },
    qbar: { label: 'Kriterien 1–10', kind: 'qbar', nosort: 1, left: 1 },
    fv_sel: { label: 'Fair Value', short: 'Fair Value', kind: 'fv', sort: 'upside' },
    upside: { label: 'zum Fair Value', short: 'Fair Value', kind: 'pct', tone: 10, signed: 1, digits: 0 },
    pe_ttm: { label: 'KGV aktuell', short: 'KGV', kind: 'num' },
    fpe1: { label: 'KGV +1', short: 'KGV +1', kind: 'num' },
    fpe2: { label: 'KGV +2', short: 'KGV +2', kind: 'num' },
    fpe3: { label: 'KGV +3', short: 'KGV +3', kind: 'num', est: 1 },
    fpe4: { label: 'KGV +4', short: 'KGV +4', kind: 'num', est: 1 },
    fpe5: { label: 'KGV +5', short: 'KGV +5', kind: 'num', est: 1 },
    peg: { label: 'PEG', short: 'PEG', kind: 'num', digits: 2 },
    ev_ebit: { label: 'EV/EBIT', short: 'EV/EBIT', kind: 'num' },
    rev_cagr: { label: 'Umsatz 10 J', short: 'Umsatz', kind: 'pct', signed: 1 },
    ebit_cagr: { label: 'EBIT 10 J', short: 'EBIT', kind: 'pct', signed: 1 },
    nd_ebit: { label: 'Schulden/EBIT', short: 'Schulden/EBIT', kind: 'num' },
    roe: { label: 'EK-Rendite', short: 'EK-Rendite', kind: 'pct', digits: 0 },
    roce: { label: 'ROCE', short: 'ROCE', kind: 'pct', digits: 0 },
    roic: { label: 'ROIC', short: 'ROIC', kind: 'pct', digits: 0 },
    exp_ret: { label: 'Renditeerwartung', short: 'Rendite', kind: 'pct' },
    rule40: { label: 'Rule of 40', short: 'Rule of 40', kind: 'num', goal: 40 },
    magic12: { label: 'Magic Number 12', short: 'Magic 12', kind: 'num', goal: 12 },
    candle_w: { label: 'Kerze W', short: 'Woche', kind: 'candle', left: 1 },
    candle_d: { label: 'Kerze T', short: 'Tag', kind: 'candle', left: 1 },
    candle_m: { label: 'Kerze M', short: 'Monat', kind: 'candle', left: 1 },
    band_w: { label: 'Band W', short: 'Band', kind: 'candle', left: 1 },
    hole_w: { label: 'Hole W', kind: 'hole', left: 1 },
    ladder_w: { label: 'Leiter W', short: 'Leiter Woche', kind: 'ladder', tf: 'w' },
    ladder_d: { label: 'Leiter T', short: 'Leiter Tag', kind: 'ladder', tf: 'd' },
    whales_w: { label: 'Whales W', short: 'Whales', kind: 'pct', digits: 0 },
    poc_dist_w: { label: 'zum POC W', short: 'zum POC', kind: 'pct', signed: 1, digits: 0 }
  };
  var VIEWS = {
    signale: { label: 'Signale', sort: ['n_sig', 'desc'], cols: ['price', 'chg_1d', 'spark', 'strip', 'n_sig', 'new_n', 'rsi_w', 'sma200w_dist', 'ladder_w', 'quality', 'upside'], mobile: ['quality', 'upside', 'fpe1'] },
    bewertung: { label: 'Bewertung', sort: ['upside', 'desc'], cols: ['price', 'fv_sel', 'upside', 'peg', 'pe_ttm', 'fpe1', 'fpe2', 'fpe3', 'fpe4', 'fpe5', 'ev_ebit', 'quality'], mobile: ['upside', 'fpe1', 'peg', 'quality'] },
    qualitaet: { label: 'Qualität', sort: ['quality', 'desc'], cols: ['quality', 'qbar', 'rev_cagr', 'ebit_cagr', 'nd_ebit', 'roe', 'roce', 'roic', 'exp_ret', 'rule40', 'magic12', 'upside'], mobile: ['quality', 'roce', 'exp_ret', 'upside'] },
    vh: { label: 'VH-System', short: 'VH', sort: ['ladder_w', 'desc'], cols: ['price', 'candle_w', 'candle_d', 'candle_m', 'band_w', 'hole_w', 'ladder_w', 'ladder_d', 'whales_w', 'poc_dist_w'], mobile: ['candle_w', 'candle_d', 'candle_m', 'ladder_w', 'whales_w'] },
    technik: { label: 'Technik', sort: ['rsi_w', 'asc'], cols: ['price', 'chg_1d', 'chg_1m', 'chg_1y', 'spark', 'rsi_d', 'rsi_w', 'sma100d_dist', 'sma50w_dist', 'sma200w_dist', 'hi52_dist'], mobile: ['rsi_w', 'sma200w_dist', 'hi52_dist'] }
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
    return '<span class="strip" role="img" aria-label="' + esc(names.length ? names.length + ' Signale: ' + names.join(', ') : 'kein Signal') + '">' + html + '</span>';
  }
  function qbar(row) {
    var html = '';
    for (var i = 1; i <= 10; i++) {
      var v = row['q' + i];
      html += '<i class="' + (v === 1 ? 'y' : v === 0 ? 'n' : 'na') + '" title="' + esc(root.ScreenerStock.CRITERIA[i - 1][0]) + '"></i>';
    }
    return '<span class="qbar" role="img" aria-label="' + esc(row.quality === null || row.quality === undefined ? 'nicht berechenbar' : row.quality + ' von 10 Kriterien erfüllt') + '">' + html + '</span>';
  }
  function cell(row, key, compact) {
    var html = plain(row, key, compact), sig = TRIGGER[key];
    var stopped = COL[key].kind === 'ladder' && row['ladder_state_' + COL[key].tf] === 'gestoppt';   /* „gestoppt“ ist keine auslösende Zahl */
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
        return v ? '<span class="sq ' + esc(v) + '"></span>' + (compact ? '<span class="sr">' + esc(v) + '</span>' : esc(v)) : '<span class="dim">–</span>';
      case 'hole':
        if (!row.hole_w || row.hole_w === 'kein') return '<span class="dim">–</span>';
        return esc(row.hole_w) + (row.hole_bot_w !== null && row.hole_w !== 'abgelaufen'
          ? ' <span class="num dim">' + L.fmtPrice(row.hole_bot_w) + '–' + L.fmtPrice(row.hole_top_w) + '</span>' : '');
      case 'ladder':
        v = row[key];
        if (row['ladder_state_' + c.tf] === 'gestoppt') return '<span class="dim">gestoppt</span>';
        return v === null || v === undefined ? '<span class="dim">–</span>' : '<span class="num">' + v + '\u00a0%</span>';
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
    if (key === 'n_sig') return '<span class="pill soft">' + (v === 1 ? '1 Signal' : (v || 0) + ' Signale') + '</span>';
    if (key === 'new_n') return '<span class="pill soft">' + v + ' neu</span>';
    return '<span class="pill soft">' + (c.kind === 'candle' ? plain(r, key) : key === 'quality' && v !== null ? v + '/10' : plain(r, key).replace(/<[^>]+>/g, '')) + '</span>';
  }
  /* more = false: ohne „+3“, weil die Zahl der Signale schon daneben steht */
  function sigNames(r, max, more) {
    var on = r.signals || [], nw = r.new_sig || [], list = A.META.signals.filter(function (s) { return on.indexOf(s.code) >= 0; });
    list.sort(function (a, b) { return (nw.indexOf(b.code) >= 0) - (nw.indexOf(a.code) >= 0); });
    if (!list.length) return '';
    return '<span class="sigs">' + list.slice(0, max).map(function (s) { return '<span class="' + (FAM[s.group] || '') + '"><i></i>' + esc(s.label) + (nw.indexOf(s.code) >= 0 ? '<b class="new">neu</b>' : '') + '</span>'; }).join('') +
      (list.length > max && more !== false ? '<span class="dim">+' + (list.length - max) + '</span>' : '') + '</span>';
  }
  A.sigNames = sigNames;
  function listRow(r) {
    var s = currentSort()[0], V = view(), more = A.STATE.view === 'signale' ? sigNames(r, 2, s !== 'n_sig') : '';
    if (!more) more = '<span class="facts">' + V.mobile.filter(function (k) { return k !== s && (COL[k].sort || k) !== s; }).slice(0, 4).map(function (k) { return '<span><em>' + esc(COL[k].short || COL[k].label) + '</em> ' + cell(r, k, true) + '</span>'; }).join('') + '</span>';
    return A.row(r, { value: '<span class="num">' + A.price(r) + '</span>' + sortPill(r, s), more: more });
  }

  /* ── Tabelle am Rechner ── */
  function sortAttr(key, s) { return s[0] === key ? ' aria-sort="' + (s[1] === 'asc' ? 'ascending' : 'descending') + '"' : ''; }
  function headHtml(V, s) {
    var h = '<thead><tr><th class="name left" scope="col"' + sortAttr('ticker', s) + '><button type="button" data-sort="ticker">Aktie</button></th>';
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
    if (!A.ROWS.length) return A.empty('aktien', 'Noch keine Ergebnisse', 'Starte den ersten Lauf im GitHub-Repository unter „Actions“, Workflow „Screener“, „Run workflow“.');
    if (wl && !pool.length) return wl.tickers.length ? A.empty('liste', 'Keine Daten zu dieser Liste', 'Keine Aktie aus „' + wl.name + '“ steht in den aktuellen Daten. Die Ticker bleiben in der Liste.')
      : A.empty('liste', '„' + wl.name + '“ ist leer', wl.id === 'owned' ? 'Hier stehen die Aktien, die du besitzt. Ein Kauf im Trading Journal setzt sie von selbst hierher.' : 'Füge Aktien hinzu, die du im Blick behalten willst.', '<button type="button" class="btn primary" data-act="wlAdd">' + icon('plus') + 'Aktien hinzufügen</button>');
    return A.empty('suche', 'Keine Treffer', A.STATE.filter.q ? 'Keine Aktie in dieser Auswahl passt zu „' + A.STATE.filter.q + '“.' : 'Keine Aktie erfüllt alle gewählten Bedingungen.', '<button type="button" class="btn" data-act="fReset">Filter zurücksetzen</button>');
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
    if (extra.length) out.insertAdjacentHTML('beforeend', '<h2 class="gh">Treffer in allen Aktien</h2><div class="group">' + extra.map(function (r) { return A.row(r); }).join('') + '</div>');
  }

  /* ── Marken der gesetzten Bedingungen ── */
  function tokensHtml() {
    var f = A.STATE.filter, list = Q.conditions(f, A.NAMES).filter(function (c) { return !(c.id === 'q' && UI.phone.matches); });
    return list.map(function (c) { return '<span class="token"><button type="button" data-act="fPage" data-c="' + esc(c.id) + '">' + esc(c.text) + '</button><button type="button" data-act="fDrop" data-c="' + esc(c.id) + '" aria-label="Entfernen: ' + esc(c.text) + '">' + icon('kreuz') + '</button></span>'; }).join('') +
      (list.length > 1 ? '<button type="button" class="textbtn" data-act="fReset">Alle entfernen</button>' : '');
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
      foot: function () { return '<div class="group"><button type="button" class="item blue mid" data-act="sNewFromFilter"><span class="im">Als eigene Suche sichern</span></button></div><p class="gf">Eigene Suchen stehen unter „Kandidaten“ und zeigen jeden Tag, was neu dazukommt.</p>'; } }, extra);
  }
  function openInsp(page) {
    var el = $('insp');
    if (!INSP) {
      el.hidden = false;
      el.innerHTML = '<div class="insp-head"><span class="sl"></span><h2>Filter</h2><button type="button" class="round" data-act="filter" aria-label="Filterleiste schließen">' + icon('kreuz') + '</button></div><div class="insp-body"></div>';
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
    el.querySelector('.sl').innerHTML = sub ? '<button type="button" class="round" data-act="inspBack" aria-label="Zurück">' + icon('zurueck') + '</button>' : '';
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
    function title(t, sub) { sheet.title(t || o.title); sheet.buttons(sub ? { label: 'Zurück', icon: 'zurueck' } : o.left, o.right); }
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
      foot: function (f) { var n = A.poolRows().filter(function (r) { return L.matches(r, f); }).length; return '<button type="button" class="btn primary big" data-act="fDone">' + (n ? A.plural(n, 'Aktie', 'Aktien') + ' zeigen' : 'Keine Treffer') + '</button>'; } });
    A.acts.fDone = function () { s.sheet.close(); };
  }

  /* ── Sortieren ── */
  function sortKeys() { var seen = {}; return ['ticker'].concat(view().cols.filter(function (k) { return !COL[k].nosort; }).map(function (k) { return COL[k].sort || k; })).filter(function (k) { if (seen[k]) return false; seen[k] = 1; return true; }); }
  /* In der Tabelle genügt eine kurze Überschrift. Auf dem Sortierknopf und im Menü fehlt der Zusammenhang, dort steht der volle Name. */
  var FULL = { ticker: 'Kürzel', candle_w: 'Kerzenfarbe Woche', candle_d: 'Kerzenfarbe Tag', candle_m: 'Kerzenfarbe Monat', band_w: 'Band Woche', hole_w: 'Hole Woche', ladder_w: 'Kauf-Leiter Woche', ladder_d: 'Kauf-Leiter Tag', poc_dist_w: 'Abstand zum POC' };
  function sortName(k) { return FULL[k] || (/^fpe\d$/.test(k) ? 'Erwartetes KGV, Jahr +' + k.charAt(3) : I.has(k) ? I.title(k) : COL[k] ? COL[k].label : k); }
  function setSort(key, way) { A.STATE.sortKey = key; A.STATE.sortDir = way; changed(); }
  A.acts.sort = function (b) {
    var s = currentSort();
    UI.menu(b, sortKeys().map(function (k) { return { label: sortName(k), on: k === s[0], act: function () { setSort(k, k === s[0] ? s[1] : k === 'ticker' ? 'asc' : k === 'rsi_w' || k === 'rsi_d' ? 'asc' : 'desc'); } }; })
      .concat(['-', { label: 'Höchste zuerst', on: s[1] === 'desc', act: function () { setSort(s[0], 'desc'); } }, { label: 'Niedrigste zuerst', on: s[1] === 'asc', act: function () { setSort(s[0], 'asc'); } }]), { right: true, title: 'Sortieren nach' });
  };

  /* ── Erklärungen zu den Werten dieser Ansicht ── */
  A.acts.explain = function () {
    var keys = ['price', 'chg_1d', 'spark'].concat(view().cols).filter(function (k, i, all) { return all.indexOf(k) === i && I.has(k); });
    UI.sheet({ title: 'Was die Werte bedeuten', right: 'Fertig', cls: 'tall', html: '<div class="group">' + keys.map(function (k) { return '<div class="item expl"><span class="im"><b>' + esc(I.title(k)) + '</b><small>' + esc(I.text(k)) + '</small></span></div>'; }).join('') + '</div>' });
  };
  A.acts.csv = function () {
    var rows = filtered();
    if (!rows.length) return;
    var cols = Object.keys(rows[0]).filter(function (k) { return k !== 'sig_age' && k !== 'hits' && k !== 'spark'; });
    UI.save('screener-auswahl-' + (A.META.data_date || '') + '.csv', '\ufeff' + L.toCsv(rows, cols), 'text/csv;charset=utf-8');
    UI.toast(A.plural(rows.length, 'Aktie', 'Aktien') + ' als CSV gesichert');
  };
  /* Aktien aus den Fonds, für die dieser Lauf keine Kurse bekam */
  function missing() { UI.ask({ title: 'Aktien ohne Kurse', text: 'Für diese Aktien gab es im letzten Lauf keine Kursdaten: ' + A.META.missing.join(', ') + '. Sie kommen zurück, sobald Yahoo Finance wieder Kurse liefert.', only: true }); }
  A.acts.stocksMore = function (b) {
    var files = [{ label: 'Auswahl als CSV', detail: A.plural(ROWS.length, 'Aktie', 'Aktien'), icon: 'laden', act: A.acts.csv }, { label: 'Alle Daten als CSV', detail: 'Jede Aktie mit allen Kennzahlen', icon: 'laden', act: function () { root.location.href = 'data/latest.csv'; } }];
    if (UI.phone.matches) { UI.menu(b, files); return; }
    UI.menu(b, [{ label: 'Als eigene Suche sichern', icon: 'merken', act: function () { A.acts.sNewFromFilter(); } }, { label: 'Was die Werte bedeuten', icon: 'info', act: A.acts.explain }]
      .concat((A.META.missing || []).length ? [{ label: A.META.missing.length + ' Aktien ohne Kurse', icon: 'achtung', act: missing }] : []).concat(['-'], files), { right: true });
  };

  /* ── Seite ── */
  A.pages.aktien = {
    key: function () { return 'aktien' + (UI.phone.matches ? '-handy' : '-tabelle'); },
    build: function (out) {
      var views = UI.seg('view', Object.keys(VIEWS).filter(A.shown).map(function (k) { return [k, UI.phone.matches && VIEWS[k].short || VIEWS[k].label]; }), A.STATE.view, 'Ansicht');
      INSP = null;
      if (UI.phone.matches) {
        out.innerHTML = '<div class="tools"><label class="search">' + icon('suche') + '<input id="q" type="search" placeholder="Name oder Kürzel" aria-label="Name oder Kürzel" autocomplete="off" spellcheck="false" enterkeyhint="search"><button type="button" class="clear" data-act="qClear" aria-label="Suche leeren"><i>' + icon('kreuz') + '</i></button></label>' +
          '<div class="auto">' + views + '</div><div class="tokens" id="tokens"></div><div class="tally"><span id="count" role="status"></span><button type="button" class="textbtn" data-act="sort" id="sortBtn" aria-haspopup="menu" aria-expanded="false"></button></div></div><div id="list"></div>';
        $('q').value = A.STATE.filter.q;
        $('q').addEventListener('input', function () { A.STATE.filter.q = this.value; later(); });
        $('q').addEventListener('keydown', function (ev) { if (ev.key === 'Enter') this.blur(); });
      } else {
        out.innerHTML = '<div class="tools views">' + views + '<div class="tokens" id="tokens"></div></div><div class="split"><div id="list" class="tablecard"></div><aside class="insp" id="insp" aria-label="Filter" hidden></aside></div>';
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
      $('count').innerHTML = countText();
      $('count').parentNode.hidden = !A.poolRows().length;                                    /* leere Liste: nichts zu zählen und zu sortieren */
      $('sortBtn').innerHTML = '<span>' + esc(sortName(s[0])) + '</span>' + icon('sortieren');
      $('sortBtn').setAttribute('aria-label', 'Sortiert nach ' + sortName(s[0]) + ', ' + (s[1] === 'asc' ? 'niedrigste' : 'höchste') + ' zuerst. Ändern');
    },
    head: function () {
      var n = L.activeCount(A.STATE.filter) - (UI.phone.matches && A.STATE.filter.q ? 1 : 0), wl = A.wlActive(), phone = UI.phone.matches;
      return { title: wl ? wl.name : 'Alle Aktien', act: 'wlPick', sub: phone ? '' : countText(),
        right: (wl ? '<button type="button" class="round" data-act="wlAdd" aria-label="Aktien hinzufügen">' + icon('plus') + '</button>' : '') + (phone ? '<button type="button" class="round" data-act="filter" aria-label="Filter' + (n ? ', ' + n + ' gesetzt' : '') + '">' + icon('filter') + (n ? '<span class="badge">' + n + '</span>' : '') + '</button>'
          : (wl ? '<button type="button" class="round" data-act="wlEdit" aria-label="Liste bearbeiten">' + icon('bearbeiten') + '</button>' : '') + '<button type="button" class="round wide' + (INSP ? ' on' : '') + '" data-act="filter" aria-pressed="' + !!INSP + '">' + icon('filter') + 'Filter' + (n ? '<span class="cnt">' + n + '</span>' : '') + '</button><button type="button" class="round" data-act="stocksMore" aria-label="Mehr" aria-haspopup="menu" aria-expanded="false">' + icon('mehr') + '</button>') };
    },
    /* Am Rechner steht alles Weitere im Menü „Mehr“: Dort zählt jede Zeile für die Tabelle. */
    foot: function () { return UI.phone.matches ? '<div class="acts"><button type="button" class="btn" data-act="explain">Was die Werte bedeuten</button><button type="button" class="btn" data-act="stocksMore" aria-haspopup="menu" aria-expanded="false">Als Datei sichern</button></div>' : ''; }
  };
  function countText() { var n = ROWS.length, all = A.poolRows().length; return n === all ? '<b>' + A.int(all) + '</b> Aktien' : '<b>' + A.int(n) + '</b> von ' + A.int(all) + ' Aktien'; }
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
