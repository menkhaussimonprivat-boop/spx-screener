/* Aktienseite: Abschnitte und Diagramme zu einer einzelnen Aktie.
   page() liefert das Gerüst, mount() zeichnet die Diagramme, sobald die Zeitreihen geladen sind.
   Verglichen wird mit der Branche (Median der Vergleichsgruppe), mit allen Aktien des Laufs und mit der eigenen Vergangenheit. */
(function (root) {
  'use strict';
  var C = root.ScreenerCharts, I = root.ScreenerInfo;
  var S1 = 'var(--s1)', S2 = 'var(--s2)', S3 = 'var(--s3)', CTX = 'var(--ctx)', CTX2 = 'var(--ctx2)', INK = 'var(--ink)';   /* mehrere Reihen derselben Aktie, Hintergrund, Bezugswerte */
  /* Farben mit fester Bedeutung: Aktie, Branche (nur dafür!) und die Signalfamilien, wie in Tabelle und Filter */
  var SELF = 'var(--self)', PEER = 'var(--peer)', PEER_SOFT = 'var(--peer-soft)', VH = 'var(--vh)', RSI = 'var(--rsi)', SMA = 'var(--sma)', VOL = 'var(--vol)';
  /* Signal-Marken im Kursdiagramm: Schlüssel, Name, Farbe, Zeile über der Grundlinie */
  var EVENTS = [
    ['s1', 'Hole in the falling blue band (S1)', VH, 0], ['step', 'Ladder step S2–S4', VH, 0], ['up', 'Close above the hole', VH, 0],
    ['sweep', 'Sweep below low', VH, 0], ['stop', 'Stop: close below the hole', CTX, 0],
    ['div', 'RSI divergence', RSI, 1], ['capit', 'Capitulation volume', VOL, 2]
  ];
  var SECTIONS = [['s-top', 'Overview'], ['s-kurs', 'Price'], ['s-bew', 'Valuation'], ['s-wachstum', 'Growth'], ['s-rent', 'Profitability'],
    ['s-bilanz', 'Balance sheet'], ['s-aus', 'Payout'], ['s-peers', 'Comparison'], ['s-qual', 'Quality']];
  var REC = { strong_buy: 'strong buy', buy: 'buy', hold: 'hold', underperform: 'underperform', sell: 'sell', strong_sell: 'strong sell' };
  /* Kennzahlen, für die der Median der Vergleichsgruppe und aller Aktien gebraucht wird */
  var MED_KEYS = ['pe_ttm', 'fpe1', 'peg', 'peg_ttm', 'ev_ebit', 'p_fcf', 'rev_cagr', 'ebit_cagr', 'rev_fc', 'eps_fc', 'roe', 'roce', 'roic', 'roa', 'm_ebit', 'm_ni', 'm_fcf',
    'nd_ebit', 'debt_eq', 'eq_ratio', 'div_yield', 'pay_yield', 'payout', 'chg_1m', 'chg_1y', 'hi52_dist'];
  var CRITERIA = [
    ['Revenue growth above 5% per year (10 years)', 'rev_cagr', 'pct'],
    ['Estimated revenue growth above 5% per year', 'rev_fc', 'pct'],
    ['EBIT growth above 5% per year (10 years)', 'ebit_cagr', 'pct'],
    ['Estimated earnings growth above 5% per year', 'eps_fc', 'pct'],
    ['Net debt below four times EBIT', 'nd_ebit', 'x'],
    ['No year with an operating loss', 'ebit_pos', 'txt'],
    ['EBIT never fell by more than half', 'ebit_maxdd', 'pct'],
    ['Return on equity above 15%', 'roe', 'pct'],
    ['Return on capital (ROCE) above 15%', 'roce', 'pct'],
    ['Expected return above 10% per year', 'exp_ret', 'pct']
  ];

  function isNum(v) { return C.isNum(v); }
  function year(iso) { return String(iso || '').slice(0, 4); }
  function days(iso) { return Math.round(Date.parse(iso + 'T00:00:00Z') / 864e5); }
  function info(key) { return I ? I.btn(key) : ''; }
  function vsPeer(text) { return '<span class="vsp">' + text + '</span>'; }          /* Wert der Branche neben dem der Aktie */
  /* Woraus der DCF-Wert entsteht: Startwert und Wachstum. Gleiche Raten in den ersten drei Jahren heißen, dass keine
     Umsatzschätzung vorlag und das erwartete Gewinnwachstum zählt. */
  function dcfText(r, ctx) {
    var L = ctx.L;
    if (![r.dcf_fcf, r.dcf_g1, r.dcf_g2, r.dcf_g3].every(isNum)) return '';
    var g = [r.dcf_g1, r.dcf_g2, r.dcf_g3].map(function (v) { return L.fmtPct(v, 0, true); }), same = r.dcf_g1 === r.dcf_g2 && r.dcf_g2 === r.dcf_g3;
    return ' The DCF starts from a free cash flow of ' + L.money(L.fmtBig(r.dcf_fcf), ctx.BG) + '. It assumes growth of ' +
      (same ? g[0] + ' per year for three years, based on expected earnings' : g[0] + ' and ' + g[1] + ' in the next two fiscal years, as analysts expect for revenue, and ' + g[2] + ' in the third') +
      ', fading to 2.5% by year ten.';
  }
  function lab(html, key) { return I ? I.label(html, key) : html; }      /* Bezeichnung mit Info-Knopf, der am letzten Wort hängt */

  function fig(id, title, sub, after, key) {
    return '<figure class="fig" data-fig="' + id + '"><figcaption><b>' + lab(title, key || id) + '</b><span data-sub="' + id + '">' + (sub || '') + '</span></figcaption><div data-chart="' + id + '"></div>' + (after || '') + '</figure>';
  }
  /* Kacheln: [Bezeichnung, Wert, Zusatz, Schlüssel der Erklärung] */
  function kpis(items) {
    var h = '<dl class="kpis">';
    items.forEach(function (it) { if (it) h += '<div><dt>' + lab(it[0], it[3]) + '</dt><dd class="num">' + it[1] + '</dd>' + (it[2] ? '<small>' + it[2] + '</small>' : '') + '</div>'; });
    return h + '</dl>';
  }

  /* ── Vergleichswerte ── */
  function medians(rows, L) {
    var m = {};
    MED_KEYS.forEach(function (k) { m[k] = L.medianOf(rows, k, 5); });
    return m;
  }
  /* Einmal je Aktie: Vergleichsgruppe, ihre Mediane und die Mediane aller Aktien. */
  function compare(r, ctx) {
    var L = ctx.L, rows = ctx.rows || [];
    if (!ctx.META.__med || ctx.META.__medN !== rows.length) { ctx.META.__med = medians(rows, L); ctx.META.__medN = rows.length; }
    var G = L.peersOf(r, rows);
    return { G: G, PM: medians(G.rows, L), AM: ctx.META.__med };
  }
  /* Eine Zeile für C.tracks: heute, früher, Branche, alle Aktien. */
  function trow(name, key, now, past, cmp, fmtFn, pastWord, opt) {
    opt = opt || {};
    var peer = opt.noPeer ? null : cmp.PM[opt.med || key], all = opt.noAll ? null : cmp.AM[opt.med || key];
    var parts = [], shown = [];
    function part(text, html) { parts.push(text); shown.push(html); }
    function dim(text) { part(text, '<span class="dim">' + text + '</span>'); }
    if (isNum(past)) dim(pastWord + ' ' + fmtFn(past));
    if (isNum(peer)) { var t = (cmp.G.basis || 'Industry') + ' ' + fmtFn(peer); part(t, vsPeer(t)); }
    if (isNum(all)) dim('all ' + fmtFn(all));
    return { name: name, label: lab(name, key), marks: { now: now, past: past, peer: peer, all: all },
      text: '<b class="num">' + (isNum(now) ? fmtFn(now) : '–') + '</b>' + shown.join(' '),
      aria: name + ': ' + (isNum(now) ? fmtFn(now) : 'not available') + (parts.length ? ', ' + parts.join(', ') : '') };
  }
  function trackLabels(cmp, pastWord) {
    return { now: 'Today', past: pastWord, peer: (cmp.G.basis || 'Industry') + ' (median)', all: 'All stocks (median)' };
  }

  /* ── Gerüst ── */
  function nav() {
    var h = '<nav class="snav" aria-label="Sections of the stock page">';
    SECTIONS.forEach(function (s) { h += '<button type="button" data-go="' + s[0] + '">' + s[1] + '</button>'; });
    return h + '</nav>';
  }

  function page(r, f, ctx) {
    ctx.PS = ctx.L.curOf(r); ctx.BG = ctx.L.curOf(r, true); ctx.PW = ctx.L.curWord(r);   /* Währung je Aktie (Kurs-Einheit) und für Beträge */
    var L = ctx.L, esc = ctx.esc, n = ctx.META.n_rows || (ctx.rows || []).length || 0, h = '';
    var cmp = ctx.cmp = compare(r, ctx), PM = cmp.PM, G = cmp.G;
    function pct(v, d, signed) { return L.fmtPct(v, d, signed); }
    function x1(v) { return L.fmt(v); }
    function x2(v) { return L.fmt(v, 2); }
    function p1(v) { return L.fmtPct(v, 1); }
    function p1s(v) { return L.fmtPct(v, 1, true); }
    var groupWord = G.basis ? G.basis + ' ' + x1 : '';

    /* ── Überblick ── */
    h += '<section id="s-top"><h3>Overview</h3><div class="sc">' + kpis([
      ['Market cap', L.money(L.fmtBig(r.mcap), ctx.BG), '', 'mcap'],
      ['Trailing P/E', x1(r.pe_ttm), isNum(PM.pe_ttm) ? vsPeer(G.basis + ' ' + x1(PM.pe_ttm)) : '', 'pe_ttm'],
      ['Forward P/E', x1(r.fpe1), 'Year +1' + (isNum(PM.fpe1) ? ', ' + vsPeer(G.basis.toLowerCase() + ' ' + x1(PM.fpe1)) : ''), 'fpe'],
      ['Fair value', isNum(r.fv) ? L.money(L.fmtPrice(r.fv), ctx.PS) : '–', isNum(r.upside) ? pct(Math.abs(r.upside), 0) + (r.upside >= 0 ? ' above' : ' below') + ' the price' : '', 'fv'],
      ['Quality', isNum(r.quality) ? r.quality + ' of 10' : '–', isNum(r.q_n) && r.q_n < 10 ? r.q_n + ' criteria available' : '', 'quality'],
      ['Dividend yield', pct(r.div_yield, 1), isNum(r.bb_yield) && r.bb_yield > 0 ? 'plus buybacks ' + pct(r.bb_yield, 1) : '', 'div_yield']
    ]);
    h += '<div class="ovgrid"><figure class="fig"><figcaption><b>' + lab('Profile', 'radar') + '</b><span>Rank among the ' + n.toLocaleString('en-US') + ' stocks of this run, further out is better' +
      (G.basis ? '. Compared with: ' + esc(G.basis) + ' ' + esc(G.name) : '') + '</span></figcaption><div data-chart="radar"></div>' + (f.similar || '') + '</figure>' +
      '<div>' + profile(r, ctx) + '<div class="legend tlegend"><span><i class="key rect" style="background:var(--self)"></i>' + esc(r.ticker) + '</span>' +
      (G.basis ? '<span><i class="mk peer"></i>' + esc(G.basis) + ' (median)</span>' : '') + '<span><i class="key mid"></i>Center: middle of all stocks</span></div></div></div>';
    h += takeawaysHtml(r, ctx);
    h += '<h4>' + lab('Active signals', 'signals') + '</h4>' + f.signals + (f.rules || '') + '</div></section>';

    /* ── Kurs ── */
    h += '<section id="s-kurs"><h3>Price</h3><div class="sc"><p class="note" data-nodata hidden>The time series for this stock are not available yet. They are created with the next run. All metrics below are independent of that.</p><div class="cgrid wide">';
    h += fig('pxw', '10 years, weekly close', '', '<div data-chart="rsiw"></div><div data-chart="volw"></div>' +
      '<p class="note">Marks at the bottom: purple VH system, gray stop, teal RSI divergence, red capitulation volume. The strip below shows the color of the band. The area on the right is the current hole zone.</p>', 'price');
    h += fig('pxd', '12 months, daily close', '', '', 'price');
    h += '</div><div id="dTrades">' + (f.trades || '') + '</div><h4>Price performance compared</h4>' + (C.tracks([
      trow('1 month', 'chg_1m', r.chg_1m, null, cmp, p1s, ''),
      trow('1 year', 'chg_1y', r.chg_1y, null, cmp, p1s, ''),
      trow('Distance to the 52-week high', 'hi52_dist', r.hi52_dist, null, cmp, function (v) { return pct(v, 0, true); }, '')
    ], { labels: trackLabels(cmp, '') }) || '') + '<p class="note">Each stock in the currency of its exchange, without dividends.</p></div></section>';

    /* ── Bewertung ── */
    h += '<section id="s-bew"><h3>Valuation</h3><div class="sc">';
    if (r.fv_n) {
      var marks = [];
      L.FV_METHODS.slice(1).forEach(function (m) { if (isNum(r[m[0]])) marks.push({ v: r[m[0]], label: m[1] + ': ' + L.fmtPrice(r[m[0]]), small: 1 }); });
      var fvs = marks.map(function (m) { return m.v; });
      marks.push({ v: r.fv, label: 'Fair value ' + L.fmtPrice(r.fv), cls: 'fv' });
      marks.push({ v: r.price, label: 'Price ' + L.fmtPrice(r.price), cls: 'price', up: 1 });
      h += '<h4>' + lab('Price and fair value', 'fv') + '</h4>' + C.range({ title: 'Price compared with the fair value methods', marks: marks, span: [Math.min.apply(null, fvs), Math.max.apply(null, fvs)] });
      var rows = '';
      L.FV_METHODS.forEach(function (m) {
        if (m[0] !== 'fv' && !isNum(r[m[0]])) return;
        var up = L.upsideFor(r, m[0]);
        rows += '<div class="k">' + lab(esc(m[1]), m[0]) + '</div><div class="num">' + (m[0] === 'fv' ? '<b>' + L.fmtPrice(r.fv) + '</b>' : L.fmtPrice(r[m[0]])) + '</div><div class="num' + (isNum(up) ? (up >= 10 ? ' pos' : up <= -10 ? ' neg' : '') : '') + '">' + pct(up, 0, true) + '</div>';
      });
      h += '<div class="kv"><div class="h">Method</div><div class="h">Value per share</div><div class="h">' + lab('Price to it', 'upside') + '</div>' + rows + '</div>' +
        '<p class="note">A positive distance means the price is below the calculated value. The multiple-based methods assume that the stock will be valued like the median of the last years again.' +
        (r.fv_n === 1 ? ' Only one method works for this stock, so its fair value is less certain than one from several methods.' : '') + dcfText(r, ctx) +
        (isNum(r.dcf_r) ? ' The DCF discounts this company’s cash flows at ' + pct(r.dcf_r, 1) + ' per year (' + (isNum(r.dcf_beta) ? 'beta ' + L.fmt(r.dcf_beta, 2) + ', from its industry and its own debt' : 'no industry beta available, so the market average applies') + ').' : '') + '</p>';
    } else h += '<p class="note">No fair value can be calculated for this stock. Fundamentals or the share count of earlier years are missing, the metrics are negative, or the trailing P/E is below 1. The reason is usually given in the “Notes on the data” under “Company and data”.</p>';
    h += '<div class="figwide">' + fig('fvline', 'Price and earnings-based fair value', '', '', 'fv_line') + '</div>';

    h += '<h4>Valuation compared</h4>' + (C.tracks([
      trow('Trailing P/E', 'pe_ttm', r.pe_ttm, r.pe_med, cmp, x1, 'own median'),
      trow('Forward P/E, year +1', 'fpe', r.fpe1, null, cmp, x1, '', { med: 'fpe1' }),
      trow('PEG, year +1', 'peg', r.peg, null, cmp, x2, ''),
      trow('PEG, trailing P/E', 'peg_ttm', r.peg_ttm, null, cmp, x2, ''),
      trow('EV/EBIT', 'ev_ebit', r.ev_ebit, r.ev_ebit_med, cmp, x1, 'own median'),
      trow('Price / free cash flow', 'p_fcf', r.p_fcf, r.p_fcf_med, cmp, x1, 'own median')
    ], { labels: trackLabels(cmp, 'Own median of the last years') }) || '<p class="note">No valuation metric available.</p>');
    /* Ohne Wert fehlt oben die Zeile: Dann sagt dieser Satz, warum, und trägt den Info-Knopf. */
    var pegNotes = (r.notes || []).filter(function (x) { return x.indexOf('PEG') >= 0; }).map(function (x) { return x.replace(/^PEG: /, ''); });
    h += '<p class="note">' + lab('PEG', 'peg') + (isNum(r.peg) || isNum(r.peg_ttm)
      ? ' calculated with ' + L.fmtPct(r.peg_g) + ' earnings growth per year (' + esc(r.eps_g_src) + '), without the limits of the projection.'
      : ' not available for this stock.') + (pegNotes.length ? ' Note: ' + esc(pegNotes.join('. ')) + '.' : '') + '</p>';
    h += '<div class="cgrid two" data-peerfig hidden>' + fig('peerpe', 'Forward P/E: the largest of the peer group', '', '', 'fpe') +
      fig('pedist', 'Forward P/E: distribution in the peer group', '', '', 'pe_dist') + '</div>';

    h += '<h4>Valuation over time</h4><div class="cgrid four">' + fig('m_pe', 'P/E', '') + fig('m_ev_ebit', 'EV/EBIT', '') + fig('m_p_ocf', 'Price / operating cash flow', '') + fig('m_p_fcf', 'Price / free cash flow', '') + '</div>';
    h += '<p class="note" data-needs>Gray: at the end of each fiscal year. Strong: today. Pale: with analyst estimates, paler still with projected values. Dashed: the value used for the fair value. This is the median, limited in case of outliers (“applied”). Notched bars are taller than the chart.</p>';
    h += '<h4>' + lab('Forward P/E', 'fpe') + '</h4>';
    if (isNum(r.fpe1) || isNum(r.fpe2)) {
      h += '<div class="fpe">';
      for (var k = 1; k <= 5; k++) h += '<div class="' + (k > 2 ? 'est' : '') + '"><small>Year +' + k + '</small><b class="num">' + x1(r['fpe' + k]) + '</b><small>Earnings per share ' + L.fmt(r['eps' + k], 2) + '</small></div>';
      h += '</div><p class="note">Years +1 and +2: analyst consensus according to Yahoo. Years +3 to +5: projected' + (isNum(r.eps_g) ? ' with ' + L.fmtPct(r.eps_g) + ' growth per year (' + esc(r.eps_g_src) + ')' : ', as soon as a growth estimate is available') + '.</p>';
    } else h += '<p class="note">Yahoo has no earnings estimates for this stock.</p>';
    h += '<h4>' + lab('Analyst price targets', 'tgt') + '</h4>';
    if (isNum(r.tgt_mean)) {
      h += C.range({ title: 'Analyst price targets compared with the price', span: [r.tgt_low, r.tgt_high], marks: [
        { v: r.tgt_low, label: 'lowest target ' + L.fmtPrice(r.tgt_low), small: 1 }, { v: r.tgt_high, label: 'highest target ' + L.fmtPrice(r.tgt_high), small: 1 },
        { v: r.tgt_mean, label: 'Average price target ' + L.fmtPrice(r.tgt_mean), cls: 'fv' }, { v: r.price, label: 'Price ' + L.fmtPrice(r.price), cls: 'price', up: 1 }] });
      h += kpis([
        ['Average price target', L.fmtPrice(r.tgt_mean), pct(r.tgt_upside, 0, true) + ' to the price', 'tgt'],
        ['Range', L.fmtPrice(r.tgt_low) + ' to ' + L.fmtPrice(r.tgt_high)],
        ['Analysts', isNum(r.tgt_n) ? String(r.tgt_n) : '–'],
        ['Recommendation', esc(REC[r.rec_key] || r.rec_key || '–'), isNum(r.rec_mean) ? 'Average ' + L.fmt(r.rec_mean) + ' on a scale from 1 (buy) to 5 (sell)' : '', 'rec']
      ]);
      h += '<div class="figwide" data-tgtfig hidden>' + fig('tgtline', 'Price and price targets', 'Twelve months back and twelve months ahead, in ' + ctx.PW + '. Dotted: path from today’s price to the targets.', '', 'tgt') + '</div>';
    } else h += '<p class="note">There are no price targets for this stock.</p>';
    h += '</div></section>';

    /* ── Wachstum ── */
    h += '<section id="s-wachstum"><h3>Growth: past and expected</h3><div class="sc">' + C.tracks([
      trow('Past revenue, per year', 'rev_cagr', r.rev_cagr, null, cmp, p1s, ''),
      trow('Past EBIT, per year', 'ebit_cagr', r.ebit_cagr, null, cmp, p1s, ''),
      trow('Expected revenue, per year', 'rev_fc', r.rev_fc, null, cmp, p1s, ''),
      trow('Expected EPS, per year', 'eps_fc', r.eps_fc, null, cmp, p1s, ''),
      trow('Weakest year of the next two', 'fc_min', r.fc_min, null, cmp, p1s, '')
    ], { labels: trackLabels(cmp, '') });
    h += '<div class="cgrid">' + fig('g_rev', 'Revenue', '') + fig('g_ebit', 'EBIT', '') + fig('g_ni', 'Net income', '') +
      fig('g_fcf', 'Free cash flow', '') + fig('g_eps', 'Earnings per share', '') + '</div>' +
      '<p class="note" data-needs>Strong bars are reported annual figures. Pale: analyst estimate for years +1 and +2. Paler still: projection by the screener; the info icon of each chart explains the calculation.</p>' +
      '<div data-est></div></div></section>';

    /* ── Rentabilität ── */
    h += '<section id="s-rent"><h3>Profitability</h3><div class="sc">' + kpis([
      ['Return on equity', pct(r.roe, 0), '', 'roe'], ['ROCE', pct(r.roce, 0), '', 'roce'], ['ROIC', pct(r.roic, 0), '', 'roic'],
      ['EBIT margin', pct(r.m_ebit, 0), '', 'm_ebit'], ['Cash flow yield', pct(r.fcf_yield), '', 'fcf_yield'], ['Expected return', pct(r.exp_ret), 'Cash flow yield plus growth', 'exp_ret']
    ]) + '<h4>Today, three years ago and compared</h4><div data-tracks="rent"></div>' +
      '<h4>' + lab('Returns on capital over time', 'ret_fc') + '</h4><div class="cgrid four">' + fig('r_roe', 'Return on equity', '', '', 'roe') + fig('r_roce', 'ROCE', '', '', 'roce') +
      fig('r_roic', 'ROIC', '', '', 'roic') + fig('r_roa', 'Return on assets', '', '', 'roa') + '</div>' +
      '<p class="note" data-needs>Gray: each fiscal year. Strong: the last one. <span data-retnote></span>Dashed in magenta: today’s peer group median' + (G.basis ? ' (' + esc(G.basis) + ' ' + esc(G.name) + ')' : '') +
      '. Notched bars extend beyond the chart.</p>' +
      '<div class="figwide">' + fig('margins', 'Margins over time', 'in percent of revenue', '', 'm_ebit') + '</div></div></section>';

    /* ── Bilanz ── */
    h += '<section id="s-bilanz"><h3>Balance sheet</h3><div class="sc">' + kpis([
      ['Net debt', L.money(L.fmtBig(r.net_debt), ctx.BG), '', 'net_debt'],
      ['Net debt / EBIT', isNum(r.nd_ebit) ? (r.nd_ebit <= 0 ? 'none' : x1(r.nd_ebit) + '×') : '–', isNum(r.nd_ebit) && r.nd_ebit <= 0 ? 'more cash than debt' : '', 'nd_ebit'],
      ['Equity ratio', pct(r.eq_ratio, 0), '', 'eq_ratio'], ['Debt-to-equity ratio', pct(r.debt_eq, 0), 'Financial debt to equity', 'debt_eq']
    ]) + '<div data-tracks="bilanz"></div><div class="cgrid two">' + fig('balance', 'Equity, debt, cash', '') +
      fig('ndebit', 'Net debt relative to EBIT', 'Multiple of annual EBIT', '', 'nd_ebit') + '</div></div></section>';

    /* ── Ausschüttung ── */
    h += '<section id="s-aus"><h3>Payout</h3><div class="sc">' + kpis([
      ['Dividend yield', pct(r.div_yield, 1), '', 'div_yield'], ['Payout ratio', pct(r.payout, 0), 'Dividend from earnings', 'payout'],
      ['Dividend growth', pct(r.div_cagr5, 1, true), 'per year over 5 years', 'div_cagr5'],
      ['Consecutive increases', isNum(r.div_streak) ? r.div_streak + (r.div_streak === 1 ? ' year' : ' years') : '–', '', 'div_streak'],
      ['Buyback yield', pct(r.bb_yield, 1), 'Buybacks of market cap', 'bb_yield'],
      ['Shareholder yield', pct(r.pay_yield, 1), 'Dividend plus buybacks', 'pay_yield']
    ]) + C.tracks([
      trow('Dividend yield', 'div_yield', r.div_yield, null, cmp, p1, ''),
      trow('Shareholder yield', 'pay_yield', r.pay_yield, null, cmp, p1, ''),
      trow('Payout ratio', 'payout', r.payout, null, cmp, function (v) { return pct(v, 0); }, '')
    ], { labels: trackLabels(cmp, '') }) +
      '<div class="cgrid">' + fig('dps', 'Dividend per share', 'in ' + L.curWord(r) + ' per fiscal year') + fig('payout', 'Payouts and free cash flow', '', '', 'payout_fcf') + fig('shares', 'Shares outstanding', '') + '</div></div></section>';

    /* ── Vergleichsgruppe ── */
    h += '<section id="s-peers"><h3>' + lab('Peer group', 'peer') + '</h3><div class="sc">' + peersHtml(r, ctx) + '</div></section>';

    /* ── Qualität ── */
    h += '<section id="s-qual"><h3>Quality: ' + lab(isNum(r.quality) ? r.quality + ' of 10 points' : 'not available', 'quality') + '</h3><div class="sc"><ul class="crit">';
    CRITERIA.forEach(function (c, i) {
      var q = r['q' + (i + 1)], v = r[c[1]];
      var val = c[2] === 'pct' ? L.fmtPct(v) : c[2] === 'x' ? (isNum(v) ? L.fmt(v) + '×' : '–') : (v || '–');
      /* EBIT-Wachstum ohne Rate, aber mit Urteil: Am Anfang oder am Ende des Zeitraums stand ein Verlust. */
      if (c[1] === 'ebit_cagr' && !isNum(v) && (q === 1 || q === 0)) val = q === 1 ? 'from a loss' : 'loss';
      h += '<li class="' + (q === 1 ? 'y' : q === 0 ? 'n' : 'na') + '"><span class="m">' + (q === 1 ? '✓' : q === 0 ? '✗' : '–') + '</span><span>' + lab(esc(c[0]), c[1]) + '</span><span class="num">' + esc(val) + '</span></li>';
    });
    h += '</ul>' + (isNum(r.q_n) && r.q_n < 10 ? '<p class="note">' + (10 - r.q_n) + ' criteria could not be calculated for lack of data. They count as not met.</p>' : '') + rulesOfThumb(r, L) + '</div></section>';

    h += '<section id="s-daten"><h3>Company and data</h3><div class="sc">' + kpis([
      ['Sector', esc(r.sector || '–')], r.industry ? ['Industry', esc(r.industry)] : null, isNum(r.employees) ? ['Employees', L.fmt(r.employees, 0)] : null, r.country ? ['Country', esc(r.country)] : null
    ]) + f.notes + '</div></section>';
    return h;
  }

  /* Rule of 40 und Magic Number 12 mit ihren beiden Bestandteilen. Fehlt der Wert, steht der Grund dabei. */
  function rulesOfThumb(r, L) {
    function sum(v, goal, parts) { return (v >= goal ? 'met' : 'not met') + ' (at least ' + goal + '): ' + parts; }
    var later = 'arrives with the next run';
    var r40 = isNum(r.rule40) ? sum(r.rule40, 40, 'revenue ' + L.fmtPct(r.rev_g1, 1, true) + ', free cash flow margin ' + L.fmtPct(r.m_fcf, 1))
      : r.rule40 === undefined ? later : r.sector === 'Financials' && !isNum(r.roce) ? 'not meaningful for banks and insurers' : 'Last year’s revenue or free cash flow is missing';
    var m12 = isNum(r.magic12) ? sum(r.magic12, 12, 'dividend yield ' + L.fmtPct(r.div_yield, 1) + ', dividend growth ' + L.fmtPct(r.div_cagr5, 1, true))
      : r.magic12 === undefined ? later : isNum(r.div_yield) && r.div_yield > 0 ? 'no dividend five years ago' : 'pays no dividend';
    return '<h4>Rules of thumb</h4>' + kpis([['Rule of 40', L.fmt(r.rule40), r40, 'rule40'], ['Magic Number 12', L.fmt(r.magic12), m12, 'magic12']]) +
      '<p class="note">These two rules of thumb don’t count toward the ten points.</p>';
  }

  /* Ränge als Liste: dieselben Achsen wie das Spinnennetz, dazu Qualität und Kursverlauf, mit Zahl und Einordnung. */
  function profile(r, ctx) {
    var L = ctx.L, p = function (v, d) { return L.fmtPct(v, d, true); }, G = ctx.cmp.G.rows;
    function pm(key) { var m = L.medianOf(G, key, 5); return m === null ? null : Math.round(m); }
    var roce = isNum(r.rk_roce);
    return C.meters([
      { name: 'Valuation', label: lab('Valuation', 'ax_val'), detail: isNum(r.upside) ? 'Fair value ' + p(r.upside, 0) + ' to the price' : '', rank: r.rk_val, peer: pm('rk_val') },
      { name: 'Expected growth', label: lab('Expected growth', 'ax_grf'), detail: isNum(r.eps_fc) ? 'EPS ' + p(r.eps_fc, 1) + ' per year' : '', rank: r.rk_grf, peer: pm('rk_grf') },
      { name: 'Past growth', label: lab('Past growth', 'ax_gr'), detail: isNum(r.rev_cagr) ? 'Revenue ' + p(r.rev_cagr, 1) + ' per year' : '', rank: r.rk_gr, peer: pm('rk_gr') },
      { name: 'Profitability', label: lab('Profitability', 'ax_prof'), detail: roce ? 'ROCE ' + L.fmtPct(r.roce, 0) : isNum(r.rk_roe) ? 'Return on equity ' + L.fmtPct(r.roe, 0) : '', rank: roce ? r.rk_roce : r.rk_roe, peer: pm(roce ? 'rk_roce' : 'rk_roe') },
      { name: 'Balance sheet', label: lab('Balance sheet', 'ax_bal'), detail: isNum(r.nd_ebit) ? (r.nd_ebit <= 0 ? 'more cash than debt' : 'Net debt ' + L.fmt(r.nd_ebit) + '× EBIT') : '', rank: r.rk_bal, peer: pm('rk_bal') },
      { name: 'Payout', label: lab('Payout', 'ax_pay'), detail: isNum(r.pay_yield) ? 'Dividend and buybacks ' + L.fmtPct(r.pay_yield, 1) : '', rank: r.rk_pay, peer: pm('rk_pay') },
      { name: 'Quality', label: lab('Quality', 'ax_q'), detail: isNum(r.quality) ? r.quality + ' of 10 points' : '', rank: r.rk_q, peer: pm('rk_q') },
      { name: 'Price trend', label: lab('Price trend', 'ax_mom'), detail: isNum(r.chg_1y) ? '1 year ' + p(r.chg_1y, 0) : '', rank: r.rk_mom, peer: pm('rk_mom') }
    ]);
  }

  function takeawaysHtml(r, ctx) {
    var t = ctx.L.takeaways(r, ctx.cmp.PM), esc = ctx.esc;
    function list(cls, items, none) {
      return '<ul class="take ' + cls + '">' + (items.length ? items.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') : '<li class="none">' + none + '</li>') + '</ul>';
    }
    return '<h4>' + lab('Strengths and risks', 'takeaways') + '</h4><div class="takes"><div><h5>Strengths</h5>' + list('plus', t.plus, 'None by the fixed thresholds.') +
      '</div><div><h5>Risks</h5>' + list('minus', t.minus, 'None by the fixed thresholds.') + '</div></div>';
  }

  /* Karten der größten Aktien der Vergleichsgruppe, die eigene zuerst. Antippen öffnet die Aktie. */
  function peersHtml(r, ctx) {
    var L = ctx.L, esc = ctx.esc, G = ctx.cmp.G;
    if (!G.basis) return '<p class="note">There is no peer group for this stock: industry and sector are unknown or too small.</p>';
    var withData = G.rows.filter(function (x) { return x.hist_years > 0; });
    var top = L.largest(withData, 8), h = '<p class="note">' + esc(G.basis) + ' “' + esc(G.name) + '”: ' + G.rows.length.toLocaleString('en-US') + ' other stocks on the list, of which ' + withData.length.toLocaleString('en-US') +
      ' with fundamentals. Below are the largest by weight in the ETF. The spider chart shows the same six ranks as above; growth means expected earnings per share per year, fair value the distance from the price to it.</p><div class="pcards">';
    function card(x, self) {
      var capital = isNum(x.roce) || isNum(x.roic) ? [['ROCE', L.fmtPct(x.roce, 0)], ['ROIC', L.fmtPct(x.roic, 0)]] : [['ROE', L.fmtPct(x.roe, 0)]];
      var kv = [['Forward P/E', isNum(x.fpe1) && x.fpe1 > 0 ? L.fmt(x.fpe1) : '–']].concat(capital, [
        ['Growth', L.fmtPct(x.eps_fc, 0, true)], ['Quality', isNum(x.quality) ? x.quality + ' of 10' : '–'], ['Fair value', L.fmtPct(x.upside, 0, true)]]);
      var body = '<span class="tk">' + esc(x.ticker) + (L.ctryOf(x) !== 'US' ? '<span class="cc">' + esc(L.ctryOf(x)) + '</span>' : '') + '</span><span class="co">' + esc(x.name) + '</span>' +
        C.radarMini(L.radarValues(x), 96, self ? SELF : PEER) + '<span class="pk">' + kv.map(function (p) { return '<span><span>' + p[0] + '</span><b class="num">' + p[1] + '</b></span>'; }).join('') + '</span>';
      return self ? '<div class="pcard self" aria-label="This stock">' + body + '</div>' : '<button type="button" class="pcard" data-t="' + esc(x.ticker) + '">' + body + '</button>';
    }
    h += card(r, true) + top.map(function (x) { return card(x, false); }).join('') + '</div>';
    return h;
  }

  /* ── Diagramme ── */
  function setSub(rootEl, id, text) { var e = rootEl.querySelector('[data-sub="' + id + '"]'); if (e) e.textContent = text; }
  function slot(rootEl, id) { return rootEl.querySelector('[data-chart="' + id + '"]'); }

  function priceCharts(rootEl, s, r, ctx, id, weekly) {
    var L = ctx.L, n = s.t.length, from = weekly ? 0 : Math.max(0, n - 262);
    var smaA = C.sma(s.c, weekly ? 50 : 100), smaB = weekly ? C.sma(s.c, 200) : null;
    function cut(a) { return a.slice(from); }
    var t = cut(s.t), c = cut(s.c), lo = Math.min.apply(null, c), hi = Math.max.apply(null, c);
    var marks = [], byBar = {};
    EVENTS.forEach(function (e) {
      (s.ev[e[0]] || []).forEach(function (i) {
        if (i < from) return;
        marks.push({ i: i - from, color: e[2], row: e[3] });
        (byBar[i - from] = byBar[i - from] || []).push(e[1]);
      });
    });
    var pins = ctx.pins ? ctx.pins(t) : [];
    pins.forEach(function (p) { byBar[p.i] = (byBar[p.i] || []).concat(p.text); });
    var series = [{ name: 'Price', type: 'area', y: c, color: SELF, end: true }];
    if (weekly) {
      series.push({ name: '50-week average', type: 'line', y: cut(smaA), color: SMA, ctx: 2, dash: true });
      series.push({ name: '200-week average', type: 'line', y: cut(smaB), color: SMA, ctx: 1 });
    } else series.push({ name: '100-day average', type: 'line', y: cut(smaA), color: SMA, ctx: 1 });
    var refs = [], sub = 'in ' + L.curWord(r);
    if (isNum(r.fv)) {
      if (r.fv >= lo * 0.65 && r.fv <= hi * 1.35) refs.push({ y: r.fv, label: 'Fair value ' + L.fmtPrice(r.fv) });
      else sub += ', fair value ' + L.fmtPrice(r.fv) + ' is outside the chart';
    }
    setSub(rootEl, id, sub);
    var zone = s.zone && s.zone.i0 < n ? { x0: s.t[Math.max(from, s.zone.i0)], y0: s.zone.bot, y1: s.zone.top } : null;
    var rsiW = weekly ? C.rsi(s.c, 14) : null, volW = weekly ? s.v.map(function (v) { return isNum(v) ? v * 1000 : null; }) : null;
    var u = weekly ? C.unit(C.maxAbs([volW])) : null, ML = 42, MR = 64;
    C.xy(slot(rootEl, id), {
      title: 'Price, ' + (weekly ? '10 years' : '12 months'), h: weekly ? 250 : 230, x: t, series: series, refs: refs, zone: zone, marks: marks, pins: pins, group: id, ml: ML, mr: MR,
      tableExtra: weekly ? [{ name: 'RSI 14', y: rsiW, fmt: function (v) { return L.fmt(v, 0); } }, { name: 'Volume', y: volW, fmt: function (v) { return C.de(v / u.div, 1) + u.name; } }] : null,
      strip: { values: s.rib.slice(from), colors: { '0': 'var(--band-blue)', '1': 'var(--c-red)' } },
      vfmt: function (v) { return L.fmtPrice(v); }, minPoints: 2,
      tipExtra: function (i) { return byBar[i] || []; }
    });
    if (!weekly) return;
    var capit = {};
    (s.ev.capit || []).forEach(function (i) { capit[i] = 1; });
    C.xy(slot(rootEl, 'rsiw'), {
      title: 'Weekly RSI', caption: 'RSI 14, weekly', h: 104, x: t, group: id, ymin: 0, ymax: 100, yticks: [0, 30, 70, 100], ml: ML, mr: MR, table: false,
      series: [{ name: 'RSI 14, week', type: 'line', y: rsiW, color: RSI, end: true }],
      refs: [{ y: 30, label: 'oversold below 30', below: 1 }], vfmt: function (v) { return L.fmt(v, 0); }
    });
    var vol = volW;
    C.xy(slot(rootEl, 'volw'), {
      title: 'Volume per week', caption: 'Volume per week in ' + u.name + ' shares', h: 92, x: t, group: id, div: u.div, ml: ML, mr: MR, table: false,
      series: [{ name: 'Volume', type: 'bar', y: vol, color: CTX2, colors: vol.map(function (_, i) { return capit[i] ? VOL : null; }) }],
      vfmt: function (v) { return C.de(v / u.div, 1) + u.name; },
      tipExtra: function (i) { return capit[i] ? ['Capitulation volume'] : []; }
    });
  }

  function fairValueLine(rootEl, det, r, ctx) {
    var L = ctx.L, fy = det.fy, med = fy.med && fy.med.pe, el = slot(rootEl, 'fvline');
    /* Dieselbe Grenze wie im Lauf (MIN_PE_FOR_FV): Wo es keinen Fair value gibt, soll ihn auch kein Diagramm zeigen. */
    if (isNum(r.pe_ttm) && r.pe_ttm < 1) { el.innerHTML = '<p class="note">No fair value: the trailing P/E is below 1.</p>'; return; }
    if (!isNum(med)) { el.innerHTML = '<p class="note">No median P/E available: too few years with a profit.</p>'; return; }
    var w = det.w, t = w.t.slice(), price = w.c.slice(), fx = [], fyv = [], lastEnd = null;
    fy.end.forEach(function (e, i) { if (isNum(fy.eps[i]) && fy.eps[i] > 0 && days(e) >= w.t[0] - 370) { fx.push(days(e)); fyv.push(fy.eps[i] * med); } lastEnd = e; });
    var hist = fx.length;
    (fy.est.eps || []).forEach(function (e, k) {
      if (!isNum(e) || e <= 0 || !lastEnd) return;
      var tx = days(lastEnd) + Math.round(365.25 * (k + 1));
      fx.push(tx); fyv.push(e * med);
      if (tx > t[t.length - 1]) { t.push(tx); price.push(null); }
    });
    setSub(rootEl, 'fvline', 'Earnings per share times the median P/E of the last years (' + L.fmt(med) + '). Dotted: with estimated earnings.');
    C.xy(el, {
      title: 'Price and earnings-based fair value', h: 250, x: t, minPoints: 2,
      series: [
        { name: 'Price', type: 'line', y: price, color: S1, end: true },
        { name: 'Earnings-based fair value', type: 'line', x: fx, y: fyv, color: INK, estFrom: hist, end: true }
      ],
      vfmt: function (v) { return L.fmtPrice(v); }
    });
  }

  /* Kurs der letzten zwölf Monate und die Kursziele der Analysten in zwölf Monaten: Mittel, höchstes und tiefstes Ziel. */
  function targetChart(rootEl, det, r, ctx) {
    var L = ctx.L, el = slot(rootEl, 'tgtline'), wrap = rootEl.querySelector('[data-tgtfig]'), d = det && det.d;
    if (!el || !wrap || !d || d.t.length < 30 || !isNum(r.tgt_mean)) return;
    var n = d.t.length, from = Math.max(0, n - 262), t = d.t.slice(from), c = d.c.slice(from), t0 = t[t.length - 1], p0 = c[c.length - 1], t1 = t0 + 365;
    function to(name, v, color) { return isNum(v) ? { name: name, type: 'line', x: [t0, t1], y: [p0, v], color: color, estFrom: 0, end: true } : null; }
    wrap.hidden = false;
    C.xy(el, { title: 'Price and analyst price targets', h: 240, x: t.concat([t1]), minPoints: 2, mr: 64,
      series: [{ name: 'Price', type: 'line', y: c.concat([null]), color: S1 }, to('Average price target', r.tgt_mean, INK),
        to('Highest target', r.tgt_high, CTX), to('Lowest target', r.tgt_low, CTX)].filter(Boolean),
      vfmt: function (v) { return L.fmtPrice(v); } });
  }

  function yearsAxis(fy, extra) { return fy.end.map(year).concat(extra || []); }
  function plus(k) { return '+' + (k + 1); }
  /* Kopfzeile im Tooltip: Schätzjahre heißen dort „Jahr +3“, auf der Achse steht aus Platzgründen nur „+3“. */
  function yearHead(x) { return function (i) { var v = String(x[i]); return v.charAt(0) === '+' ? 'Year ' + v : v; }; }
  /* Stufe je Schätzwert: 1 = Konsens der Analysten (die ersten `analyst` Werte), 2 = Hochrechnung. */
  function levels(values, analyst) { return (values || []).map(function (_, k) { return k < analyst ? 1 : 2; }); }
  function estLegend(lv) {
    var out = [];
    if (lv.indexOf(1) >= 0) out.push({ name: 'Analyst estimate', type: 'bar', color: S1, opacity: 0.5 });
    if (lv.indexOf(2) >= 0) out.push({ name: 'Projection', type: 'bar', color: S1, opacity: 0.26 });
    return out;
  }
  function trimEst(values) {                  /* Schätzreihe bis zum letzten vorhandenen Wert */
    var a = (values || []).map(function (v) { return isNum(v) ? v : null; }), j = C.lastIndex(a);
    return a.slice(0, j + 1);
  }

  function multiple(rootEl, det, r, ctx, key, now, fwd, analyst) {
    var L = ctx.L, fy = det.fy, hist = fy[key], med = fy.med && fy.med[key];
    fwd = trimEst((fwd || []).map(function (v) { return isNum(v) && v > 0 ? v : null; }));
    var lv = levels(fwd, analyst || 0);
    var x = yearsAxis(fy, ['today'].concat(fwd.map(function (_, k) { return plus(k); })));
    var y = hist.concat([isNum(now) && now > 0 ? now : null]).concat(fwd);
    var n0 = hist.length;
    var sorted = hist.filter(function (v) { return isNum(v) && v > 0; }).sort(function (a, b) { return a - b; }), m = sorted.length;
    var rawMed = m ? (m % 2 ? sorted[(m - 1) / 2] : (sorted[m / 2 - 1] + sorted[m / 2]) / 2) : null;
    var limited = isNum(med) && isNum(rawMed) && Math.abs(rawMed - med) > 0.011 * med;      /* Median wurde für den Fair value begrenzt */
    var cap = Math.max(isNum(med) ? med : 0, isNum(rawMed) ? rawMed : 0, isNum(now) ? now : 0) * 2.6 || Infinity;
    var clip = y.map(function (v) { return isNum(v) && v > cap; });
    var parts = [];
    if (isNum(now) && now > 0) parts.push('today ' + L.fmt(now));
    if (isNum(rawMed)) parts.push('Median ' + L.fmt(rawMed));
    setSub(rootEl, 'm_' + key, parts.join(', '));
    C.xy(slot(rootEl, 'm_' + key), {
      title: 'Valuation metric over time', h: 170, band: true, x: x, minPoints: 2, xanchor: n0, tipHead: yearHead(x),
      series: [{ name: 'Value', type: 'bar', quiet: true, y: y.map(function (v, i) { return clip[i] ? cap : v; }), clip: clip, color: S1,
        colors: y.map(function (_, i) { return i < n0 ? CTX2 : null; }), est: y.map(function (_, i) { return i > n0 ? lv[i - n0 - 1] : 0; }) }],
      refs: isNum(med) ? [{ y: med, label: (limited ? 'applied ' : 'Median ') + L.fmt(med), right: 1 }] : [],
      vfmt: function (v, s, i) { return L.fmt(isNum(i) ? y[i] : v); }
    });
  }

  /* Eine Rendite je Geschäftsjahr als Balken, dazu der Median der Vergleichsgruppe als Linie: eigene Vergangenheit und
     Branche in einem Bild. Dahinter die Hochrechnung (est, Jahr +1 bis +5) als blasse Balken. Ausreißer (Jahre mit kaum
     Kapital oder hohem Verlust) werden gekappt, sonst verschwindet der Rest. Rückgabe: Zahl der hochgerechneten Jahre. */
  function returnChart(rootEl, id, fy, key, est, ctx) {
    var L = ctx.L, cmp = ctx.cmp, el = slot(rootEl, id), hist = (fy[key] || []).map(function (v) { return isNum(v) ? v : null; });
    if (!el) return 0;
    /* „heute“ ist nur das letzte Geschäftsjahr. Fehlt dort der Wert (etwa bei negativem Eigenkapital), gilt kein älterer als aktuell. */
    var last = hist.length - 1, j = C.lastIndex(hist), now = j === last && j >= 0 ? hist[j] : null, past = isNum(now) && last >= 3 ? hist[last - 3] : null, peer = cmp.PM[key];
    if (C.countValid(hist) < 2) { el.innerHTML = '<p class="note">Not available' + (key === 'roic' || key === 'roce' ? ': not meaningful for banks and insurers, or data is missing.' : '.') + '</p>'; return 0; }
    est = trimEst(est);
    var all = hist.concat(est), n0 = hist.length;
    var abs = hist.filter(isNum).map(Math.abs).sort(function (a, b) { return a - b; }), mid = abs[Math.floor(abs.length / 2)];
    var cap = Math.max(10, 2.5 * Math.max(Math.abs(now || 0), Math.abs(isNum(peer) ? peer : 0), mid));
    var clip = all.map(function (v) { return isNum(v) && Math.abs(v) > cap; });
    var parts = isNum(now) ? ['today ' + L.fmtPct(now, 1)] : ['not available for the last fiscal year'];
    if (isNum(past)) parts.push('3 years ago ' + L.fmtPct(past, 1));
    if (!isNum(now) && j >= 0) parts.push('last ' + year(fy.end[j]) + ': ' + L.fmtPct(hist[j], 1));
    setSub(rootEl, id, parts.join(', '));
    var x = yearsAxis(fy, est.map(function (_, k) { return plus(k); }));
    C.xy(el, {
      title: 'Return per fiscal year', h: 170, band: true, x: x, minPoints: 2, zero: true, xanchor: n0 - 1, tipHead: yearHead(x),
      series: [{ name: 'Fiscal year', estName: true, tableName: 'Return', type: 'bar', quiet: true, y: all.map(function (v, i) { return clip[i] ? (v < 0 ? -cap : cap) : v; }), clip: clip, color: S1,
        colors: all.map(function (_, i) { return (i === last && isNum(now)) || i >= n0 ? null : CTX2; }), est: all.map(function (_, i) { return i >= n0 ? 2 : 0; }) }],
      refs: isNum(peer) ? [{ y: peer, label: (cmp.G.basis || 'Industry') + ' ' + L.fmtPct(peer, 0), right: 1, cls: 'peer' }] : [],
      vfmt: function (v, s, i) { return L.fmtPct(isNum(i) ? all[i] : v, 1); }
    });
    return est.length;
  }

  /* Jahreswerte als Balken, dahinter die Schätzungen. analyst = wie viele Schätzwerte direkt von Analysten stammen. */
  function money(rootEl, id, fy, key, est, analyst, perShare, ctx) {
    var L = ctx.L, hist = fy[key];
    est = trimEst(est);
    var lv = levels(est, analyst || 0), y = hist.concat(est), n0 = hist.length;
    var x = yearsAxis(fy, est.map(function (_, k) { return plus(k); }));
    var u = perShare ? { div: 1, name: '' } : C.unit(C.maxAbs([y]));
    var g10 = C.growth(hist, Math.min(10, C.lastIndex(hist))), g3 = C.growth(hist, 3), parts = [perShare ? 'in ' + ctx.PW : 'in ' + L.moneyUnit(u.name, ctx.BG)];
    if (isNum(g10)) parts.push(L.fmtPct(g10, 1, true) + ' per year over ' + Math.min(10, C.lastIndex(hist)) + ' years');
    if (isNum(g3)) parts.push(L.fmtPct(g3, 1, true) + ' over 3 years');
    setSub(rootEl, id, parts.join(', '));
    C.xy(slot(rootEl, id), {
      title: 'Annual figures', h: 190, band: true, x: x, div: u.div, minPoints: 2, xanchor: n0 - 1, legendExtra: estLegend(lv), tipHead: yearHead(x),
      series: [{ name: 'Reported', estName: true, tableName: 'Value', type: 'bar', y: y, color: S1, est: y.map(function (_, i) { return i >= n0 ? lv[i - n0] : 0; }) }],
      vfmt: function (v) { return perShare ? L.money(L.fmt(v, 2), ctx.PS) : L.money(C.de(v / u.div, 1) + u.name, ctx.BG); }
    });
  }

  /* Was sich ohne Zeitreihen zeichnen lässt: Spinnennetz und der Vergleich mit den größten der Branche. */
  function mountStatic(rootEl, r, ctx) {
    var L = ctx.L, cmp = ctx.cmp, el = slot(rootEl, 'radar');
    if (el) {
      var series = [{ name: r.ticker, color: SELF, values: L.radarValues(r) }];
      if (cmp.G.basis) series.push({ name: cmp.G.basis + ' (median)', color: PEER, dash: true, values: L.radarMedian(cmp.G.rows) });
      C.radar(el, { title: 'Profile of ' + r.ticker, axes: L.AXES.map(function (a) { return { name: a.name, lines: a.lines }; }), series: series,
        vfmt: function (v) { return 'Rank ' + Math.round(v); }, empty: 'There is no data for the profile: fundamentals or estimates are not available yet.' });
    }
    var pe = slot(rootEl, 'peerpe'), wrap = rootEl.querySelector('[data-peerfig]');
    if (pe && wrap && cmp.G.basis) {
      var list = L.largest(cmp.G.rows.filter(function (x) { return isNum(x.fpe1) && x.fpe1 > 0; }), 7);
      if (list.length >= 3 && isNum(r.fpe1) && r.fpe1 > 0) {
        var all = [r].concat(list), med = cmp.PM.fpe1, cap = (isNum(med) ? med : r.fpe1) * 4, y = all.map(function (x) { return x.fpe1; });
        var clip = y.map(function (v) { return v > cap; });
        wrap.hidden = false;
        peDistribution(rootEl, r, ctx);
        setSub(rootEl, 'peerpe', 'Price divided by expected earnings per share in year +1. The largest stocks of the group by weight in the ETF.');
        C.xy(pe, { title: 'Forward P/E compared', h: 200, band: true, x: all.map(function (x) { return x.ticker; }), xname: 'Stock', minPoints: 1, xw: 46,
          xfmt: function (t) { return String(t).split('.')[0].slice(0, 6); }, tipHead: function (i) { return all[i].ticker + ' · ' + all[i].name; },
          series: [{ name: 'Forward P/E', type: 'bar', y: y.map(function (v, i) { return clip[i] ? cap : v; }), clip: clip, color: PEER_SOFT, colors: all.map(function (_, i) { return i === 0 ? SELF : null; }) }],
          refs: isNum(med) ? [{ y: med, label: 'Median of the group ' + L.fmt(med), right: 1, cls: 'peer' }] : [], vfmt: function (v, s, i) { return L.fmt(isNum(i) ? y[i] : v); } });
      }
    }
  }

  /* Klassen für ein Histogramm: zehn gleich breite von 0 bis zu einer runden Obergrenze beim Zweieinhalbfachen des Medians,
     dazu eine offene Klasse für alles darüber. Rückgabe: { width, counts[11], index(v) }. */
  function bins(values, median) {
    var cap = Math.max(10, Math.ceil(2.5 * median / 10) * 10), w = cap / 10, counts = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    function index(v) { return v >= cap ? 10 : Math.max(0, Math.floor(v / w)); }
    values.forEach(function (v) { counts[index(v)] += 1; });
    return { width: w, cap: cap, counts: counts, index: index };
  }
  function peDistribution(rootEl, r, ctx) {
    var L = ctx.L, cmp = ctx.cmp, el = slot(rootEl, 'pedist');
    if (!el) return;
    var others = cmp.G.rows.map(function (x) { return x.fpe1; }).filter(function (v) { return isNum(v) && v > 0; }), med = cmp.PM.fpe1;
    if (others.length < L.PEER_MIN || !isNum(med)) { el.innerHTML = '<p class="note">Too few stocks in the group with an earnings estimate.</p>'; return; }
    /* Die Aktie selbst zählt in ihrer Klasse mit: Sonst bliebe der hervorgehobene Balken leer, wenn sie dort allein steht. */
    var mine = isNum(r.fpe1) && r.fpe1 > 0, B = bins(mine ? [r.fpe1].concat(others) : others, med), own = mine ? B.index(r.fpe1) : -1;
    function edge(v) { return L.fmt(v, B.width % 1 ? 1 : 0); }
    function name(i) { return i === 10 ? 'from ' + edge(B.cap) : edge(i * B.width) + ' to below ' + edge((i + 1) * B.width); }
    function short(i) { return i === 10 ? 'from ' + edge(B.cap) : edge(i * B.width) + '–' + edge((i + 1) * B.width); }
    setSub(rootEl, 'pedist', (mine ? r.ticker + ' and ' + others.length + ' other stocks' : others.length + ' stocks') + ' in the group with an earnings estimate. The median of the others ' + L.fmt(med) +
      (mine ? ', ' + r.ticker + ' is at ' + L.fmt(r.fpe1) : '') + '.');
    C.xy(el, { title: 'Distribution of the forward P/E in the peer group', h: 200, band: true, x: B.counts.map(function (_, i) { return short(i); }), xw: 46,
      xname: 'Forward P/E', minPoints: 1, tipHead: function (i) { return 'P/E ' + name(i) + (i === own ? ' (this is where ' + r.ticker + ' is)' : ''); },
      series: [{ name: 'Stocks', type: 'bar', y: B.counts, color: PEER_SOFT, colors: B.counts.map(function (_, i) { return i === own ? SELF : null; }) }],
      vfmt: function (v) { return v + (v === 1 ? ' stock' : ' stocks'); } });
  }

  /* Vergleichszeilen, die den Wert von vor drei Jahren aus den Jahresreihen brauchen. */
  function mountTracks(rootEl, r, fy, ctx) {
    var L = ctx.L, cmp = ctx.cmp, has = fy && fy.end && fy.end.length;
    /* Gezählt wird vom letzten Geschäftsjahr aus, auch wenn dort ein Wert fehlt: Ein älterer Wert gilt nie als „heute“. */
    function at(key, back) { if (!has || !fy[key]) return null; var i = fy.end.length - 1 - back; return i >= 0 && isNum(fy[key][i]) ? fy[key][i] : null; }
    function past(key) { return at(key, 3); }
    function now(key) { return isNum(r[key]) ? r[key] : at(key, 0); }
    function p0(v) { return L.fmtPct(v, 1); }
    var word = '3 yrs ago', lab = trackLabels(cmp, 'Three years ago'), el = rootEl.querySelector('[data-tracks="rent"]');
    if (el) {
      el.innerHTML = C.tracks([
        trow('Return on equity', 'roe', now('roe'), past('roe'), cmp, p0, word),
        trow('ROCE', 'roce', now('roce'), past('roce'), cmp, p0, word),
        trow('ROIC', 'roic', now('roic'), past('roic'), cmp, p0, word),
        trow('Return on assets', 'roa', now('roa'), past('roa'), cmp, p0, word),
        trow('EBIT margin', 'm_ebit', now('m_ebit'), past('m_ebit'), cmp, p0, word),
        trow('Net margin', 'm_ni', now('m_ni'), past('m_ni'), cmp, p0, word),
        trow('Free cash flow margin', 'm_fcf', now('m_fcf'), past('m_fcf'), cmp, p0, word)
      ], { labels: lab }) || '<p class="note">No return available: fundamentals are missing.</p>';
    }
    var eb = rootEl.querySelector('[data-tracks="bilanz"]');
    if (eb) {
      var eqPast = null;
      if (has && fy.eq && fy.assets) { var j = fy.end.length - 1; if (j >= 3 && isNum(fy.eq[j - 3]) && fy.assets[j - 3] > 0) eqPast = fy.eq[j - 3] / fy.assets[j - 3] * 100; }
      eb.innerHTML = C.tracks([
        trow('Net debt / EBIT', 'nd_ebit', r.nd_ebit, past('nd_ebit'), cmp, function (v) { return (Math.abs(v) < 0.05 ? '0.0' : L.fmt(v)) + '×'; }, word),
        trow('Debt-to-equity ratio', 'debt_eq', isNum(r.debt_eq) ? r.debt_eq : now('de'), past('de'), cmp, function (v) { return L.fmtPct(v, 0); }, word, { med: 'debt_eq' }),
        trow('Equity ratio', 'eq_ratio', r.eq_ratio, eqPast, cmp, function (v) { return L.fmtPct(v, 0); }, word)
      ], { labels: lab });
    }
  }

  function mount(rootEl, r, det, ctx) {
    ctx.PS = ctx.L.curOf(r); ctx.BG = ctx.L.curOf(r, true); ctx.PW = ctx.L.curWord(r);
    if (!ctx.cmp) ctx.cmp = compare(r, ctx);
    var L = ctx.L, nodata = rootEl.querySelector('[data-nodata]');
    if (!rootEl.__nav) {
      rootEl.__nav = true;
      rootEl.addEventListener('click', function (ev) {
        var b = ev.target.closest ? ev.target.closest('[data-go]') : null, target = b && rootEl.querySelector('#' + b.dataset.go);
        if (target) target.scrollIntoView({ block: 'start', behavior: root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      });
    }
    rootEl.classList.toggle('nodata', !det);
    if (nodata) nodata.hidden = !!det;
    mountStatic(rootEl, r, ctx);
    var fy = (det && det.fy) || {}, has = !!(fy.end && fy.end.length >= 2);
    mountTracks(rootEl, r, fy, ctx);
    if (!det) return;
    rootEl.classList.toggle('nofy', !has);

    if (det.w && det.w.t.length > 2) priceCharts(rootEl, det.w, r, ctx, 'pxw', true);
    if (det.d && det.d.t.length > 2) priceCharts(rootEl, det.d, r, ctx, 'pxd', false);
    targetChart(rootEl, det, r, ctx);
    if (!has) return;

    var E = fy.est || {}, nEps = isNum(E.n_eps) ? E.n_eps : 2, nRev = isNum(E.n_rev) ? E.n_rev : 2;
    var ev = isNum(r.mcap) ? r.mcap + (isNum(r.net_debt) ? r.net_debt : 0) : null;
    function ratio(top, arr) { return (arr || []).map(function (v) { return isNum(top) && isNum(v) && v > 0 ? top / v : null; }); }

    fairValueLine(rootEl, det, r, ctx);
    multiple(rootEl, det, r, ctx, 'pe', r.pe_ttm, [r.fpe1, r.fpe2, r.fpe3, r.fpe4, r.fpe5], nEps);
    multiple(rootEl, det, r, ctx, 'ev_ebit', r.ev_ebit, ratio(ev, E.ebit), 0);
    multiple(rootEl, det, r, ctx, 'p_ocf', r.p_ocf, ratio(r.mcap, E.ocf), 0);
    multiple(rootEl, det, r, ctx, 'p_fcf', r.p_fcf, ratio(r.mcap, E.fcf), 0);

    money(rootEl, 'g_rev', fy, 'rev', E.rev, nRev, false, ctx);
    money(rootEl, 'g_ebit', fy, 'ebit', E.ebit, 0, false, ctx);
    money(rootEl, 'g_ni', fy, 'ni', E.ni, 0, false, ctx);
    money(rootEl, 'g_fcf', fy, 'fcf', E.fcf, 0, false, ctx);
    money(rootEl, 'g_eps', fy, 'eps', E.eps, nEps, true, ctx);

    var yrs = yearsAxis(fy), pctFmt = function (v) { return L.fmtPct(v, 1); };
    C.xy(slot(rootEl, 'margins'), { title: 'Margins', h: 220, band: true, x: yrs, minPoints: 2, vfmt: pctFmt, zero: true, series: [
      { name: 'EBIT margin', type: 'line', y: fy.m_ebit, color: S1, end: true }, { name: 'Net margin', type: 'line', y: fy.m_ni, color: S2, end: true },
      { name: 'Free cash flow margin', type: 'line', y: fy.m_fcf, color: S3, end: true }] });
    var fwd = 0;
    ['roe', 'roce', 'roic', 'roa'].forEach(function (k) { fwd += returnChart(rootEl, 'r_' + k, fy, k, E[k], ctx); });
    var rn = rootEl.querySelector('[data-retnote]');
    if (rn) rn.textContent = fwd ? 'Pale: projection for years +1 to +5. Capital grows by the profit that stays in the company after dividends and buybacks' +
      (isNum(E.payout) ? ' (over the last three years, ' + (E.payout >= 99.95 ? 'all of the profit or more' : L.fmtPct(E.payout, 0) + ' of the profit') + ' went to shareholders)' : '') + '. ' : '';

    var ub = C.unit(C.maxAbs([fy.eq, fy.debt, fy.cash])), bfmt = function (v) { return L.money(C.de(v / ub.div, 1) + ub.name, ctx.BG); };
    setSub(rootEl, 'balance', 'in ' + L.moneyUnit(ub.name, ctx.BG) + ', each at the end of the fiscal year');
    C.xy(slot(rootEl, 'balance'), { title: 'Balance sheet', h: 220, band: true, x: yrs, div: ub.div, minPoints: 2, vfmt: bfmt, zero: true, series: [
      { name: 'Equity', type: 'line', y: fy.eq, color: S1, end: true }, { name: 'Financial debt', type: 'line', y: fy.debt, color: S2, end: true },
      { name: 'Cash', type: 'line', y: fy.cash, color: S3, end: true }] });
    /* Nach vorn: die Nettoschulden der letzten Bilanz, gemessen am hochgerechneten EBIT. Dieselbe Quelle wie die Balken davor;
       die Nettoschulden von heute in der Kachel stammen von Yahoo und sind anders abgegrenzt. */
    var jn = fy.end.length - 1, ndLast = isNum(fy.debt[jn]) || isNum(fy.cash[jn]) ? (fy.debt[jn] || 0) - (fy.cash[jn] || 0) : null;
    var ndF = trimEst((E.ebit || []).map(function (v) { return isNum(ndLast) && isNum(v) && v > 0 ? ndLast / v : null; }));
    var ndY = fy.nd_ebit.concat(ndF), ndN = fy.nd_ebit.length;
    var ndX = yearsAxis(fy, ndF.map(function (_, k) { return plus(k); }));
    C.xy(slot(rootEl, 'ndebit'), { title: 'Net debt relative to EBIT', h: 220, band: true, x: ndX, minPoints: 2, xanchor: ndN - 1, tipHead: yearHead(ndX),
      vfmt: function (v) { return L.fmt(v) + '×'; }, legendExtra: estLegend(levels(ndF, 0)),
      refs: [{ y: 4, label: 'Limit in the quality score: 4', right: 1 }],
      series: [{ name: 'Per fiscal year', estName: true, tableName: 'Net debt / EBIT', type: 'bar', y: ndY, color: S1, est: ndY.map(function (_, i) { return i >= ndN ? 2 : 0; }) }],
      empty: 'Not available: no positive EBIT or no data on debt.' });

    var paid = C.countValid(fy.dps.filter(function (v) { return v > 0; }));
    if (paid) {
      var de = trimEst(E.dps), dlv = levels(de, 0), dy = fy.dps.concat(de), dn = fy.dps.length, dX = yearsAxis(fy, de.map(function (_, k) { return plus(k); }));
      C.xy(slot(rootEl, 'dps'), { title: 'Dividend per share', h: 190, band: true, x: dX, minPoints: 1, xanchor: dn - 1, tipHead: yearHead(dX),
        legendExtra: estLegend(dlv), vfmt: function (v) { return L.money(L.fmt(v, 2), ctx.PS); },
        series: [{ name: 'Paid', estName: true, tableName: 'Dividend per share', type: 'bar', y: dy, color: S1, est: dy.map(function (_, i) { return i >= dn ? dlv[i - dn] : 0; }) }] });
    } else slot(rootEl, 'dps').innerHTML = '<p class="note">No dividend in recent years.</p>';
    /* Nach vorn: die Dividendensumme wie die Dividende je Aktie, Rückkäufe mit ihrem Anteil am Gewinn der letzten drei Jahre,
       der Free Cashflow wie unter Wachstum (alles aus screener/fundamentals.py) */
    var dF = trimEst(E.div), bF = trimEst(E.bb), pn = Math.max(dF.length, bF.length), fF = trimEst(E.fcf).slice(0, pn), yn = fy.end.length;
    function ahead(hist, est) { var a = hist.slice(); for (var k = 0; k < pn; k++) a.push(isNum(est[k]) ? est[k] : null); return a; }
    function pale(a) { return a.map(function (_, i) { return i >= yn ? 2 : 0; }); }
    var payX = yrs.slice(); for (var pk = 0; pk < pn; pk++) payX.push(plus(pk));
    var up = C.unit(C.maxAbs([fy.div, fy.bb, fy.fcf, dF, bF, fF]));
    setSub(rootEl, 'payout', 'in ' + L.moneyUnit(up.name, ctx.BG) + '. If the line is above the bars, the payout is covered by cash flow.');
    C.xy(slot(rootEl, 'payout'), { title: 'Payouts and free cash flow', h: 210, band: true, x: payX, div: up.div, minPoints: 2, xanchor: yn - 1, legendExtra: pn ? estLegend([2]) : [], tipHead: yearHead(payX),
      vfmt: function (v) { return L.money(C.de(v / up.div, 1) + up.name, ctx.BG); }, series: [
        { name: 'Dividends', type: 'bar', stack: 'a', y: ahead(fy.div, dF), color: S1, est: pale(ahead(fy.div, dF)) },
        { name: 'Share buybacks', type: 'bar', stack: 'a', y: ahead(fy.bb, bF), color: S2, est: pale(ahead(fy.bb, bF)) },
        { name: 'Free cash flow', type: 'line', y: ahead(fy.fcf, fF), color: S3, estFrom: yn, estWord: ' (projection)' }] });
    var us = C.unit(C.maxAbs([fy.sh])), sh0 = fy.sh[fy.sh.length - 6], sh1 = fy.sh[fy.sh.length - 1];
    setSub(rootEl, 'shares', 'in ' + us.name + ' shares' + (isNum(sh0) && isNum(sh1) && sh0 > 0 ? ', ' + L.fmtPct((sh1 / sh0 - 1) * 100, 1, true) + ' in 5 years' : ''));
    C.xy(slot(rootEl, 'shares'), { title: 'Shares outstanding', h: 190, band: true, x: yrs, div: us.div, minPoints: 2, zero: true,
      vfmt: function (v) { return C.de(v / us.div, 2) + us.name; }, series: [{ name: 'Shares outstanding', type: 'line', y: fy.sh, color: S1, end: true }] });

    /* Schätzungen als Tabelle: die Zahlen hinter den blassen Balken der Analysten */
    var est = rootEl.querySelector('[data-est]'), lastRev = fy.rev[C.lastIndex(fy.rev)], lastEps = fy.eps[C.lastIndex(fy.eps)];
    if (est && (isNum(E.eps && E.eps[0]) || isNum(E.rev && E.rev[0]))) {
      var uu = C.unit(C.maxAbs([(E.rev || []).slice(0, 2), [lastRev]])), rows = '', prevR = lastRev, prevE = lastEps;
      for (var k = 0; k < 2; k++) {
        var evk = (E.eps || [])[k], rv = (E.rev || [])[k];
        rows += '<div class="k">Year +' + (k + 1) + '</div><div class="num">' + (isNum(rv) ? L.money(C.de(rv / uu.div, 1) + uu.name, ctx.BG) + (isNum(prevR) && prevR > 0 ? ' <span class="dim">(' + L.fmtPct((rv / prevR - 1) * 100, 1, true) + ')</span>' : '') : '–') +
          '</div><div class="num">' + (isNum(evk) ? L.money(L.fmt(evk, 2), ctx.PS) + (isNum(prevE) && prevE > 0 ? ' <span class="dim">(' + L.fmtPct((evk / prevE - 1) * 100, 1, true) + ')</span>' : '') : '–') + '</div>';
        prevR = rv; prevE = evk;
      }
      est.innerHTML = '<h4>' + lab('Analyst estimates', 'est') + '</h4><div class="kv"><div class="h"></div><div class="h">Revenue</div><div class="h">Earnings per share</div>' + rows + '</div><p class="note">In brackets: change from the previous year. Year +1 is the current fiscal year.</p>';
    }
  }

  /* ── Seite eines ETFs ── Gewinn, Bewertung und Bilanz gibt es dort nicht, deshalb nur Kurs, Einordnung und die eigenen Trades. */
  function fundPage(r, f, ctx) {
    var L = ctx.L;
    function p(v, d) { return L.fmtPct(v, d === undefined ? 1 : d, true); }
    return '<section id="s-kurs"><h3>Price</h3><div class="sc">' + kpis([
      ['1 week', p(r.chg_5d)], ['1 month', p(r.chg_1m)], ['1 year', p(r.chg_1y)], ['52-week high', p(r.hi52_dist, 0), 'distance of the price'], ['Invests in', ctx.esc(r.region || '–')], ['Kind', ctx.esc(r.sector || '–')]
    ]) + '<p class="note" data-nodata hidden>The time series are not available yet. They are created with the next run.</p><div class="cgrid wide">' +
      fig('pxw', '10 years, weekly close', '', '<div data-chart="rsiw"></div><div data-chart="volw"></div>', 'price') + fig('pxd', '12 months, daily close', '', '', 'price') + '</div>' +
      '<p class="note">In the currency of the exchange, without dividends. Earnings, valuation and quality exist only for stocks.</p><div id="dTrades">' + (f.trades || '') + '</div></div></section>' +
      '<section id="s-hinweise"><h3>Notes</h3><div class="sc">' + f.notes + '</div></section>';
  }
  function fundMount(rootEl, r, det, ctx) {
    var nodata = rootEl.querySelector('[data-nodata]');
    rootEl.classList.toggle('nodata', !det);
    if (nodata) nodata.hidden = !!det;
    if (det) repin(rootEl, r, det, ctx);
  }

  /* Nur die Kursdiagramme neu zeichnen, wenn sich die eigenen Trades geändert haben. */
  function repin(rootEl, r, det, ctx) {
    ctx.PS = ctx.L.curOf(r); ctx.BG = ctx.L.curOf(r, true); ctx.PW = ctx.L.curWord(r);
    if (det.w && det.w.t.length > 2) priceCharts(rootEl, det.w, r, ctx, 'pxw', true);
    if (det.d && det.d.t.length > 2) priceCharts(rootEl, det.d, r, ctx, 'pxd', false);
  }

  root.ScreenerStock = { page: page, mount: mount, fundPage: fundPage, fundMount: fundMount, repin: repin, nav: nav, bins: bins, SECTIONS: SECTIONS, CRITERIA: CRITERIA, MED_KEYS: MED_KEYS };
})(typeof self !== 'undefined' ? self : this);
