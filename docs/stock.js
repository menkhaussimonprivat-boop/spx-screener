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
    ['s1', 'Hole im fallenden blauen Band (S1)', VH, 0], ['step', 'Leiter-Stufe S2–S4', VH, 0], ['up', 'Schluss über dem Hole', VH, 0],
    ['sweep', 'Sweep unter Tief', VH, 0], ['stop', 'Stop: Schluss unter dem Hole', CTX, 0],
    ['div', 'RSI-Divergenz', RSI, 1], ['capit', 'Kapitulations-Volumen', VOL, 2]
  ];
  var SECTIONS = [['s-top', 'Überblick'], ['s-kurs', 'Kurs'], ['s-bew', 'Bewertung'], ['s-wachstum', 'Wachstum'], ['s-rent', 'Rentabilität'],
    ['s-bilanz', 'Bilanz'], ['s-aus', 'Ausschüttung'], ['s-peers', 'Vergleich'], ['s-qual', 'Qualität']];
  var REC = { strong_buy: 'klar kaufen', buy: 'kaufen', hold: 'halten', underperform: 'untergewichten', sell: 'verkaufen', strong_sell: 'klar verkaufen' };
  /* Kennzahlen, für die der Median der Vergleichsgruppe und aller Aktien gebraucht wird */
  var MED_KEYS = ['pe_ttm', 'fpe1', 'peg', 'peg_ttm', 'ev_ebit', 'p_fcf', 'rev_cagr', 'ebit_cagr', 'rev_fc', 'eps_fc', 'roe', 'roce', 'roic', 'roa', 'm_ebit', 'm_ni', 'm_fcf',
    'nd_ebit', 'debt_eq', 'eq_ratio', 'div_yield', 'pay_yield', 'payout', 'chg_1m', 'chg_1y', 'hi52_dist'];
  var CRITERIA = [
    ['Umsatzwachstum über 5 % pro Jahr (10 Jahre)', 'rev_cagr', 'pct'],
    ['Umsatzwachstum laut Schätzungen über 5 % pro Jahr', 'rev_fc', 'pct'],
    ['EBIT-Wachstum über 5 % pro Jahr (10 Jahre)', 'ebit_cagr', 'pct'],
    ['Gewinnwachstum laut Schätzungen über 5 % pro Jahr', 'eps_fc', 'pct'],
    ['Nettoschulden unter dem Vierfachen des EBIT', 'nd_ebit', 'x'],
    ['Kein Jahr mit operativem Verlust', 'ebit_pos', 'txt'],
    ['EBIT nie um mehr als die Hälfte eingebrochen', 'ebit_maxdd', 'pct'],
    ['Eigenkapitalrendite über 15 %', 'roe', 'pct'],
    ['Kapitalrendite (ROCE) über 15 %', 'roce', 'pct'],
    ['Renditeerwartung über 10 % pro Jahr', 'exp_ret', 'pct']
  ];

  function isNum(v) { return C.isNum(v); }
  function year(iso) { return String(iso || '').slice(0, 4); }
  function days(iso) { return Math.round(Date.parse(iso + 'T00:00:00Z') / 864e5); }
  function info(key) { return I ? I.btn(key) : ''; }
  function vsPeer(text) { return '<span class="vsp">' + text + '</span>'; }          /* Wert der Branche neben dem der Aktie */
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
    if (isNum(peer)) { var t = (cmp.G.basis || 'Branche') + ' ' + fmtFn(peer); part(t, vsPeer(t)); }
    if (isNum(all)) dim('alle ' + fmtFn(all));
    return { name: name, label: lab(name, key), marks: { now: now, past: past, peer: peer, all: all },
      text: '<b class="num">' + (isNum(now) ? fmtFn(now) : '–') + '</b>' + shown.join(' '),
      aria: name + ': ' + (isNum(now) ? fmtFn(now) : 'nicht berechenbar') + (parts.length ? ', ' + parts.join(', ') : '') };
  }
  function trackLabels(cmp, pastWord) {
    return { now: 'Heute', past: pastWord, peer: (cmp.G.basis || 'Branche') + ' (Median)', all: 'Alle Aktien (Median)' };
  }

  /* ── Gerüst ── */
  function nav() {
    var h = '<nav class="snav" aria-label="Abschnitte der Aktienseite">';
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
    h += '<section id="s-top"><h3>Überblick</h3><div class="sc">' + kpis([
      ['Börsenwert', L.fmtBig(r.mcap) + ' ' + ctx.BG, '', 'mcap'],
      ['KGV aktuell', x1(r.pe_ttm), isNum(PM.pe_ttm) ? vsPeer(G.basis + ' ' + x1(PM.pe_ttm)) : '', 'pe_ttm'],
      ['Erwartetes KGV', x1(r.fpe1), 'Jahr +1' + (isNum(PM.fpe1) ? ', ' + vsPeer(G.basis + ' ' + x1(PM.fpe1)) : ''), 'fpe'],
      ['Fair Value', isNum(r.fv) ? L.fmtPrice(r.fv) + ' ' + ctx.PS : '–', isNum(r.upside) ? 'Kurs ' + pct(Math.abs(r.upside), 0) + (r.upside >= 0 ? ' darunter' : ' darüber') : '', 'fv'],
      ['Qualität', isNum(r.quality) ? r.quality + ' von 10' : '–', isNum(r.q_n) && r.q_n < 10 ? r.q_n + ' Kriterien berechenbar' : '', 'quality'],
      ['Dividendenrendite', pct(r.div_yield, 1), isNum(r.bb_yield) && r.bb_yield > 0 ? 'dazu Rückkäufe ' + pct(r.bb_yield, 1) : '', 'div_yield']
    ]);
    h += '<div class="ovgrid"><figure class="fig"><figcaption><b>' + lab('Profil', 'radar') + '</b><span>Rang unter den ' + n.toLocaleString('de-DE') + ' Aktien dieses Laufs, außen ist besser' +
      (G.basis ? '. Vergleich: ' + esc(G.basis) + ' ' + esc(G.name) : '') + '</span></figcaption><div data-chart="radar"></div>' + (f.similar || '') + '</figure>' +
      '<div>' + profile(r, ctx) + '<div class="legend tlegend"><span><i class="key rect" style="background:var(--self)"></i>' + esc(r.ticker) + '</span>' +
      (G.basis ? '<span><i class="mk peer"></i>' + esc(G.basis) + ' (Median)</span>' : '') + '<span><i class="key mid"></i>Mitte: mittlerer Wert aller Aktien</span></div></div></div>';
    h += takeawaysHtml(r, ctx);
    h += '<h4>' + lab('Aktive Signale', 'signals') + '</h4>' + f.signals + (f.rules || '') + '</div></section>';

    /* ── Kurs ── */
    h += '<section id="s-kurs"><h3>Kurs</h3><div class="sc"><p class="note" data-nodata hidden>Die Zeitreihen zu dieser Aktie liegen noch nicht vor. Sie entstehen mit dem nächsten Lauf. Alle Kennzahlen weiter unten sind davon unabhängig.</p><div class="cgrid wide">';
    h += fig('pxw', '10 Jahre, Wochenschluss', '', '<div data-chart="rsiw"></div><div data-chart="volw"></div>' +
      '<p class="note">Marken am unteren Rand: violett VH-System, grau Stop, türkis RSI-Divergenz, rot Kapitulations-Volumen. Der Streifen darunter zeigt die Farbe des Bands. Die Fläche rechts ist die aktuelle Hole-Zone.</p>', 'price');
    h += fig('pxd', '12 Monate, Tagesschluss', '', '', 'price');
    h += '</div><div id="dTrades">' + (f.trades || '') + '</div><h4>Kursentwicklung im Vergleich</h4>' + (C.tracks([
      trow('1 Monat', 'chg_1m', r.chg_1m, null, cmp, p1s, ''),
      trow('1 Jahr', 'chg_1y', r.chg_1y, null, cmp, p1s, ''),
      trow('Abstand zum 52-Wochen-Hoch', 'hi52_dist', r.hi52_dist, null, cmp, function (v) { return pct(v, 0, true); }, '')
    ], { labels: trackLabels(cmp, '') }) || '') + '<p class="note">Jede Aktie in der Währung ihrer Börse, ohne Dividenden.</p></div></section>';

    /* ── Bewertung ── */
    h += '<section id="s-bew"><h3>Bewertung</h3><div class="sc">';
    if (r.fv_n) {
      var marks = [];
      L.FV_METHODS.slice(1).forEach(function (m) { if (isNum(r[m[0]])) marks.push({ v: r[m[0]], label: m[1] + ': ' + L.fmtPrice(r[m[0]]), small: 1 }); });
      var fvs = marks.map(function (m) { return m.v; });
      marks.push({ v: r.fv, label: 'Fair Value ' + L.fmtPrice(r.fv), cls: 'fv' });
      marks.push({ v: r.price, label: 'Kurs ' + L.fmtPrice(r.price), cls: 'price', up: 1 });
      h += '<h4>' + lab('Kurs und Fair Value', 'fv') + '</h4>' + C.range({ title: 'Kurs im Vergleich zu den Fair-Value-Methoden', marks: marks, span: [Math.min.apply(null, fvs), Math.max.apply(null, fvs)] });
      var rows = '';
      L.FV_METHODS.forEach(function (m) {
        if (m[0] !== 'fv' && !isNum(r[m[0]])) return;
        var up = L.upsideFor(r, m[0]);
        rows += '<div class="k">' + lab(esc(m[1]), m[0]) + '</div><div class="num">' + (m[0] === 'fv' ? '<b>' + L.fmtPrice(r.fv) + '</b>' : L.fmtPrice(r[m[0]])) + '</div><div class="num' + (isNum(up) ? (up >= 10 ? ' pos' : up <= -10 ? ' neg' : '') : '') + '">' + pct(up, 0, true) + '</div>';
      });
      h += '<div class="kv"><div class="h">Methode</div><div class="h">Wert je Aktie</div><div class="h">' + lab('Kurs dazu', 'upside') + '</div>' + rows + '</div>' +
        '<p class="note">Positiver Abstand heißt: Der Kurs liegt unter dem errechneten Wert. Die Multiplikator-Methoden nehmen an, dass die Aktie wieder so bewertet wird wie im Median der letzten Jahre.</p>';
    } else h += '<p class="note">Für diese Aktie lässt sich kein Fair Value berechnen. Es fehlen Bilanzdaten oder die Aktienzahl früherer Jahre, die Kennzahlen sind negativ, oder das KGV aktuell liegt unter 1. Den Grund nennen meist die „Hinweise zu den Daten“ unter „Unternehmen und Daten“.</p>';
    h += '<div class="figwide">' + fig('fvline', 'Kurs und Gewinn-Fair-Value', '', '', 'fv_line') + '</div>';

    h += '<h4>Bewertung im Vergleich</h4>' + (C.tracks([
      trow('KGV aktuell', 'pe_ttm', r.pe_ttm, r.pe_med, cmp, x1, 'eigener Median'),
      trow('Erwartetes KGV, Jahr +1', 'fpe', r.fpe1, null, cmp, x1, '', { med: 'fpe1' }),
      trow('PEG, Jahr +1', 'peg', r.peg, null, cmp, x2, ''),
      trow('PEG, KGV aktuell', 'peg_ttm', r.peg_ttm, null, cmp, x2, ''),
      trow('EV/EBIT', 'ev_ebit', r.ev_ebit, r.ev_ebit_med, cmp, x1, 'eigener Median'),
      trow('Kurs / Free Cashflow', 'p_fcf', r.p_fcf, r.p_fcf_med, cmp, x1, 'eigener Median')
    ], { labels: trackLabels(cmp, 'Eigener Median der letzten Jahre') }) || '<p class="note">Keine Bewertungskennzahl berechenbar.</p>');
    /* Ohne Wert fehlt oben die Zeile: Dann sagt dieser Satz, warum, und trägt den Info-Knopf. */
    var pegNotes = (r.notes || []).filter(function (x) { return x.indexOf('PEG') >= 0; }).map(function (x) { return x.replace(/^PEG: /, ''); });
    h += '<p class="note">' + lab('PEG', 'peg') + (isNum(r.peg) || isNum(r.peg_ttm)
      ? ' gerechnet mit ' + L.fmtPct(r.peg_g) + ' Gewinnwachstum pro Jahr (' + esc(r.eps_g_src) + '), ohne die Grenzen der Hochrechnung.'
      : ' für diese Aktie nicht berechenbar.') + (pegNotes.length ? ' Hinweis: ' + esc(pegNotes.join('. ')) + '.' : '') + '</p>';
    h += '<div class="cgrid two" data-peerfig hidden>' + fig('peerpe', 'Erwartetes KGV: die größten der Vergleichsgruppe', '', '', 'fpe') +
      fig('pedist', 'Erwartetes KGV: Verteilung in der Vergleichsgruppe', '', '', 'pe_dist') + '</div>';

    h += '<h4>Bewertung im Zeitverlauf</h4><div class="cgrid four">' + fig('m_pe', 'KGV', '') + fig('m_ev_ebit', 'EV/EBIT', '') + fig('m_p_ocf', 'Kurs / operativer Cashflow', '') + fig('m_p_fcf', 'Kurs / Free Cashflow', '') + '</div>';
    h += '<p class="note" data-needs>Grau: Stand am Ende jedes Geschäftsjahres. Kräftig: heute. Blass: mit Schätzungen der Analysten, noch blasser mit hochgerechneten Werten. Gestrichelt: der Wert, mit dem der Fair Value rechnet. Das ist der Median, bei Ausreißern begrenzt („angesetzt“). Balken mit Kerbe sind höher als das Bild.</p>';
    h += '<h4>' + lab('Erwartetes KGV', 'fpe') + '</h4>';
    if (isNum(r.fpe1) || isNum(r.fpe2)) {
      h += '<div class="fpe">';
      for (var k = 1; k <= 5; k++) h += '<div class="' + (k > 2 ? 'est' : '') + '"><small>Jahr +' + k + '</small><b class="num">' + x1(r['fpe' + k]) + '</b><small>Gewinn je Aktie ' + L.fmt(r['eps' + k], 2) + '</small></div>';
      h += '</div><p class="note">Jahr +1 und +2: Konsens der Analysten laut Yahoo. Jahr +3 bis +5: hochgerechnet' + (isNum(r.eps_g) ? ' mit ' + L.fmtPct(r.eps_g) + ' Wachstum pro Jahr (' + esc(r.eps_g_src) + ')' : ', sobald eine Wachstumsschätzung vorliegt') + '.</p>';
    } else h += '<p class="note">Yahoo liefert für diese Aktie keine Gewinnschätzungen.</p>';
    h += '<h4>' + lab('Kursziele der Analysten', 'tgt') + '</h4>';
    if (isNum(r.tgt_mean)) {
      h += C.range({ title: 'Kursziele der Analysten im Vergleich zum Kurs', span: [r.tgt_low, r.tgt_high], marks: [
        { v: r.tgt_low, label: 'tiefstes Ziel ' + L.fmtPrice(r.tgt_low), small: 1 }, { v: r.tgt_high, label: 'höchstes Ziel ' + L.fmtPrice(r.tgt_high), small: 1 },
        { v: r.tgt_mean, label: 'Kursziel im Mittel ' + L.fmtPrice(r.tgt_mean), cls: 'fv' }, { v: r.price, label: 'Kurs ' + L.fmtPrice(r.price), cls: 'price', up: 1 }] });
      h += kpis([
        ['Kursziel im Mittel', L.fmtPrice(r.tgt_mean), pct(r.tgt_upside, 0, true) + ' zum Kurs', 'tgt'],
        ['Spanne', L.fmtPrice(r.tgt_low) + ' bis ' + L.fmtPrice(r.tgt_high)],
        ['Analysten', isNum(r.tgt_n) ? String(r.tgt_n) : '–'],
        ['Empfehlung', esc(REC[r.rec_key] || r.rec_key || '–'), isNum(r.rec_mean) ? 'Mittel ' + L.fmt(r.rec_mean) + ' auf der Skala 1 (kaufen) bis 5 (verkaufen)' : '', 'rec']
      ]);
      h += '<div class="figwide" data-tgtfig hidden>' + fig('tgtline', 'Kurs und Kursziele', 'Zwölf Monate zurück und zwölf Monate voraus, in ' + ctx.PW + '. Gepunktet: Weg vom heutigen Kurs zu den Zielen.', '', 'tgt') + '</div>';
    } else h += '<p class="note">Für diese Aktie liegen keine Kursziele vor.</p>';
    h += '</div></section>';

    /* ── Wachstum ── */
    h += '<section id="s-wachstum"><h3>Wachstum: bisher und erwartet</h3><div class="sc">' + C.tracks([
      trow('Umsatz bisher, pro Jahr', 'rev_cagr', r.rev_cagr, null, cmp, p1s, ''),
      trow('EBIT bisher, pro Jahr', 'ebit_cagr', r.ebit_cagr, null, cmp, p1s, ''),
      trow('Umsatz erwartet, pro Jahr', 'rev_fc', r.rev_fc, null, cmp, p1s, ''),
      trow('Gewinn je Aktie erwartet, pro Jahr', 'eps_fc', r.eps_fc, null, cmp, p1s, '')
    ], { labels: trackLabels(cmp, '') });
    h += '<div class="cgrid">' + fig('g_rev', 'Umsatz', '') + fig('g_ebit', 'EBIT', '') + fig('g_ni', 'Gewinn', '') +
      fig('g_fcf', 'Free Cashflow', '') + fig('g_eps', 'Gewinn je Aktie', '') + '</div>' +
      '<p class="note" data-needs>Kräftige Balken sind gemeldete Jahreswerte. Blass: Schätzung der Analysten für Jahr +1 und +2. Noch blasser: Hochrechnung des Screeners, die Rechenweise steht beim Info-Symbol jeder Grafik.</p>' +
      '<div data-est></div></div></section>';

    /* ── Rentabilität ── */
    h += '<section id="s-rent"><h3>Rentabilität</h3><div class="sc">' + kpis([
      ['Eigenkapitalrendite', pct(r.roe, 0), '', 'roe'], ['ROCE', pct(r.roce, 0), '', 'roce'], ['ROIC', pct(r.roic, 0), '', 'roic'],
      ['EBIT-Marge', pct(r.m_ebit, 0), '', 'm_ebit'], ['Cashflow-Rendite', pct(r.fcf_yield), '', 'fcf_yield'], ['Renditeerwartung', pct(r.exp_ret), 'Cashflow-Rendite plus Wachstum', 'exp_ret']
    ]) + '<h4>Heute, vor drei Jahren und im Vergleich</h4><div data-tracks="rent"></div>' +
      '<h4>' + lab('Kapitalrenditen im Zeitverlauf', 'ret_fc') + '</h4><div class="cgrid four">' + fig('r_roe', 'Eigenkapital&shy;rendite', '', '', 'roe') + fig('r_roce', 'ROCE', '', '', 'roce') +
      fig('r_roic', 'ROIC', '', '', 'roic') + fig('r_roa', 'Gesamtkapital&shy;rendite', '', '', 'roa') + '</div>' +
      '<p class="note" data-needs>Grau: jedes Geschäftsjahr. Kräftig: das letzte. <span data-retnote></span>Gestrichelt in Magenta: Median der Vergleichsgruppe heute' + (G.basis ? ' (' + esc(G.basis) + ' ' + esc(G.name) + ')' : '') +
      '. Balken mit Kerbe reichen über das Bild hinaus.</p>' +
      '<div class="figwide">' + fig('margins', 'Margen im Zeitverlauf', 'in Prozent vom Umsatz', '', 'm_ebit') + '</div></div></section>';

    /* ── Bilanz ── */
    h += '<section id="s-bilanz"><h3>Bilanz</h3><div class="sc">' + kpis([
      ['Nettoschulden', L.fmtBig(r.net_debt) + ' ' + ctx.BG, '', 'net_debt'],
      ['Nettoschulden / EBIT', isNum(r.nd_ebit) ? (r.nd_ebit <= 0 ? 'keine' : x1(r.nd_ebit) + '-fach') : '–', isNum(r.nd_ebit) && r.nd_ebit <= 0 ? 'mehr Liquidität als Schulden' : '', 'nd_ebit'],
      ['Eigenkapitalquote', pct(r.eq_ratio, 0), '', 'eq_ratio'], ['Verschuldungsgrad', pct(r.debt_eq, 0), 'Finanzschulden zum Eigenkapital', 'debt_eq']
    ]) + '<div data-tracks="bilanz"></div><div class="cgrid two">' + fig('balance', 'Eigenkapital, Schulden, liquide Mittel', '') +
      fig('ndebit', 'Nettoschulden im Verhältnis zum EBIT', 'Vielfaches des Jahres-EBIT', '', 'nd_ebit') + '</div></div></section>';

    /* ── Ausschüttung ── */
    h += '<section id="s-aus"><h3>Ausschüttung</h3><div class="sc">' + kpis([
      ['Dividendenrendite', pct(r.div_yield, 1), '', 'div_yield'], ['Ausschüttungsquote', pct(r.payout, 0), 'Dividende vom Gewinn', 'payout'],
      ['Dividendenwachstum', pct(r.div_cagr5, 1, true), 'pro Jahr über 5 Jahre', 'div_cagr5'],
      ['Erhöhungen in Folge', isNum(r.div_streak) ? r.div_streak + (r.div_streak === 1 ? ' Jahr' : ' Jahre') : '–', '', 'div_streak'],
      ['Rückkaufrendite', pct(r.bb_yield, 1), 'Rückkäufe vom Börsenwert', 'bb_yield'],
      ['Ausschüttungsrendite', pct(r.pay_yield, 1), 'Dividende plus Rückkäufe', 'pay_yield']
    ]) + C.tracks([
      trow('Dividendenrendite', 'div_yield', r.div_yield, null, cmp, p1, ''),
      trow('Ausschüttungsrendite', 'pay_yield', r.pay_yield, null, cmp, p1, ''),
      trow('Ausschüttungsquote', 'payout', r.payout, null, cmp, function (v) { return pct(v, 0); }, '')
    ], { labels: trackLabels(cmp, '') }) +
      '<div class="cgrid">' + fig('dps', 'Dividende je Aktie', 'in ' + L.curWord(r) + ' je Geschäftsjahr') + fig('payout', 'Ausschüttungen und Free Cashflow', '', '', 'payout_fcf') + fig('shares', 'Aktien im Umlauf', '') + '</div></div></section>';

    /* ── Vergleichsgruppe ── */
    h += '<section id="s-peers"><h3>' + lab('Vergleichsgruppe', 'peer') + '</h3><div class="sc">' + peersHtml(r, ctx) + '</div></section>';

    /* ── Qualität ── */
    h += '<section id="s-qual"><h3>Qualität: ' + lab(isNum(r.quality) ? r.quality + ' von 10 Punkten' : 'nicht berechenbar', 'quality') + '</h3><div class="sc"><ul class="crit">';
    CRITERIA.forEach(function (c, i) {
      var q = r['q' + (i + 1)], v = r[c[1]];
      var val = c[2] === 'pct' ? L.fmtPct(v) : c[2] === 'x' ? (isNum(v) ? L.fmt(v) + '-fach' : '–') : (v || '–');
      /* EBIT-Wachstum ohne Rate, aber mit Urteil: Am Anfang oder am Ende des Zeitraums stand ein Verlust. */
      if (c[1] === 'ebit_cagr' && !isNum(v) && (q === 1 || q === 0)) val = q === 1 ? 'aus Verlust' : 'Verlust';
      h += '<li class="' + (q === 1 ? 'y' : q === 0 ? 'n' : 'na') + '"><span class="m">' + (q === 1 ? '✓' : q === 0 ? '✗' : '–') + '</span><span>' + lab(esc(c[0]), c[1]) + '</span><span class="num">' + esc(val) + '</span></li>';
    });
    h += '</ul>' + (isNum(r.q_n) && r.q_n < 10 ? '<p class="note">' + (10 - r.q_n) + ' Kriterien ließen sich mangels Daten nicht berechnen. Sie zählen als nicht erfüllt.</p>' : '') + rulesOfThumb(r, L) + '</div></section>';

    h += '<section id="s-daten"><h3>Unternehmen und Daten</h3><div class="sc">' + kpis([
      ['Sektor', esc(r.sector || '–')], r.industry ? ['Branche', esc(r.industry)] : null, isNum(r.employees) ? ['Beschäftigte', L.fmt(r.employees, 0)] : null, r.country ? ['Land', esc(r.country)] : null
    ]) + f.notes + '</div></section>';
    return h;
  }

  /* Rule of 40 und Magic Number 12 mit ihren beiden Bestandteilen. Fehlt der Wert, steht der Grund dabei. */
  function rulesOfThumb(r, L) {
    function sum(v, goal, parts) { return (v >= goal ? 'erfüllt' : 'nicht erfüllt') + ' (ab ' + goal + '): ' + parts; }
    var later = 'kommt mit dem nächsten Lauf';
    var r40 = isNum(r.rule40) ? sum(r.rule40, 40, 'Umsatz ' + L.fmtPct(r.rev_g1, 1, true) + ', Free-Cashflow-Marge ' + L.fmtPct(r.m_fcf, 1))
      : r.rule40 === undefined ? later : r.sector === 'Financials' && !isNum(r.roce) ? 'bei Banken und Versicherern nicht aussagekräftig' : 'Umsatz oder Free Cashflow des letzten Jahres fehlt';
    var m12 = isNum(r.magic12) ? sum(r.magic12, 12, 'Dividendenrendite ' + L.fmtPct(r.div_yield, 1) + ', Dividendenwachstum ' + L.fmtPct(r.div_cagr5, 1, true))
      : r.magic12 === undefined ? later : isNum(r.div_yield) && r.div_yield > 0 ? 'keine Dividende vor fünf Jahren' : 'zahlt keine Dividende';
    return '<h4>Faustregeln</h4>' + kpis([['Rule of 40', L.fmt(r.rule40), r40, 'rule40'], ['Magic Number 12', L.fmt(r.magic12), m12, 'magic12']]) +
      '<p class="note">Die beiden Faustregeln zählen nicht zu den zehn Punkten.</p>';
  }

  /* Ränge als Liste: dieselben Achsen wie das Spinnennetz, dazu Qualität und Kursverlauf, mit Zahl und Einordnung. */
  function profile(r, ctx) {
    var L = ctx.L, p = function (v, d) { return L.fmtPct(v, d, true); }, G = ctx.cmp.G.rows;
    function pm(key) { var m = L.medianOf(G, key, 5); return m === null ? null : Math.round(m); }
    var roce = isNum(r.rk_roce);
    return C.meters([
      { name: 'Bewertung', label: lab('Bewertung', 'ax_val'), detail: isNum(r.upside) ? 'Fair Value ' + p(r.upside, 0) + ' zum Kurs' : '', rank: r.rk_val, peer: pm('rk_val') },
      { name: 'Wachstum erwartet', label: lab('Wachstum erwartet', 'ax_grf'), detail: isNum(r.eps_fc) ? 'Gewinn je Aktie ' + p(r.eps_fc, 1) + ' pro Jahr' : '', rank: r.rk_grf, peer: pm('rk_grf') },
      { name: 'Wachstum bisher', label: lab('Wachstum bisher', 'ax_gr'), detail: isNum(r.rev_cagr) ? 'Umsatz ' + p(r.rev_cagr, 1) + ' pro Jahr' : '', rank: r.rk_gr, peer: pm('rk_gr') },
      { name: 'Rentabilität', label: lab('Rentabilität', 'ax_prof'), detail: roce ? 'ROCE ' + L.fmtPct(r.roce, 0) : isNum(r.rk_roe) ? 'Eigenkapitalrendite ' + L.fmtPct(r.roe, 0) : '', rank: roce ? r.rk_roce : r.rk_roe, peer: pm(roce ? 'rk_roce' : 'rk_roe') },
      { name: 'Bilanz', label: lab('Bilanz', 'ax_bal'), detail: isNum(r.nd_ebit) ? (r.nd_ebit <= 0 ? 'mehr Liquidität als Schulden' : 'Nettoschulden ' + L.fmt(r.nd_ebit) + '-fach EBIT') : '', rank: r.rk_bal, peer: pm('rk_bal') },
      { name: 'Ausschüttung', label: lab('Ausschüttung', 'ax_pay'), detail: isNum(r.pay_yield) ? 'Dividende und Rückkäufe ' + L.fmtPct(r.pay_yield, 1) : '', rank: r.rk_pay, peer: pm('rk_pay') },
      { name: 'Qualität', label: lab('Qualität', 'ax_q'), detail: isNum(r.quality) ? r.quality + ' von 10 Punkten' : '', rank: r.rk_q, peer: pm('rk_q') },
      { name: 'Kursverlauf', label: lab('Kursverlauf', 'ax_mom'), detail: isNum(r.chg_1y) ? '1 Jahr ' + p(r.chg_1y, 0) : '', rank: r.rk_mom, peer: pm('rk_mom') }
    ]);
  }

  function takeawaysHtml(r, ctx) {
    var t = ctx.L.takeaways(r, ctx.cmp.PM), esc = ctx.esc;
    function list(cls, items, none) {
      return '<ul class="take ' + cls + '">' + (items.length ? items.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') : '<li class="none">' + none + '</li>') + '</ul>';
    }
    return '<h4>' + lab('Stärken und Risiken', 'takeaways') + '</h4><div class="takes"><div><h5>Stärken</h5>' + list('plus', t.plus, 'Keine nach den festen Schwellen.') +
      '</div><div><h5>Risiken</h5>' + list('minus', t.minus, 'Keine nach den festen Schwellen.') + '</div></div>';
  }

  /* Karten der größten Aktien der Vergleichsgruppe, die eigene zuerst. Antippen öffnet die Aktie. */
  function peersHtml(r, ctx) {
    var L = ctx.L, esc = ctx.esc, G = ctx.cmp.G;
    if (!G.basis) return '<p class="note">Für diese Aktie gibt es keine Vergleichsgruppe: Branche und Sektor sind unbekannt oder zu klein.</p>';
    var withData = G.rows.filter(function (x) { return x.hist_years > 0; });
    var top = L.largest(withData, 8), h = '<p class="note">' + esc(G.basis) + ' „' + esc(G.name) + '“: ' + G.rows.length.toLocaleString('de-DE') + ' weitere Aktien der Liste, davon ' + withData.length.toLocaleString('de-DE') +
      ' mit Bilanzdaten. Unten die größten nach Gewicht im ETF. Das Netz zeigt dieselben sechs Ränge wie oben, Wachstum meint den erwarteten Gewinn je Aktie pro Jahr und Fair Value den Abstand vom Kurs dorthin.</p><div class="pcards">';
    function card(x, self) {
      var capital = isNum(x.roce) || isNum(x.roic) ? [['ROCE', L.fmtPct(x.roce, 0)], ['ROIC', L.fmtPct(x.roic, 0)]] : [['EK-Rendite', L.fmtPct(x.roe, 0)]];
      var kv = [['KGV erwartet', isNum(x.fpe1) && x.fpe1 > 0 ? L.fmt(x.fpe1) : '–']].concat(capital, [
        ['Wachstum', L.fmtPct(x.eps_fc, 0, true)], ['Qualität', isNum(x.quality) ? x.quality + ' von 10' : '–'], ['Fair Value', L.fmtPct(x.upside, 0, true)]]);
      var body = '<span class="tk">' + esc(x.ticker) + (L.ctryOf(x) !== 'US' ? '<span class="cc">' + esc(L.ctryOf(x)) + '</span>' : '') + '</span><span class="co">' + esc(x.name) + '</span>' +
        C.radarMini(L.radarValues(x), 96, self ? SELF : PEER) + '<span class="pk">' + kv.map(function (p) { return '<span><span>' + p[0] + '</span><b class="num">' + p[1] + '</b></span>'; }).join('') + '</span>';
      return self ? '<div class="pcard self" aria-label="Diese Aktie">' + body + '</div>' : '<button type="button" class="pcard" data-t="' + esc(x.ticker) + '">' + body + '</button>';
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
    var series = [{ name: 'Kurs', type: 'area', y: c, color: SELF, end: true }];
    if (weekly) {
      series.push({ name: 'Durchschnitt 50 Wochen', type: 'line', y: cut(smaA), color: SMA, ctx: 2, dash: true });
      series.push({ name: 'Durchschnitt 200 Wochen', type: 'line', y: cut(smaB), color: SMA, ctx: 1 });
    } else series.push({ name: 'Durchschnitt 100 Tage', type: 'line', y: cut(smaA), color: SMA, ctx: 1 });
    var refs = [], sub = 'in ' + L.curWord(r);
    if (isNum(r.fv)) {
      if (r.fv >= lo * 0.65 && r.fv <= hi * 1.35) refs.push({ y: r.fv, label: 'Fair Value ' + L.fmtPrice(r.fv) });
      else sub += ', Fair Value ' + L.fmtPrice(r.fv) + ' liegt außerhalb des Bildes';
    }
    setSub(rootEl, id, sub);
    var zone = s.zone && s.zone.i0 < n ? { x0: s.t[Math.max(from, s.zone.i0)], y0: s.zone.bot, y1: s.zone.top } : null;
    var rsiW = weekly ? C.rsi(s.c, 14) : null, volW = weekly ? s.v.map(function (v) { return isNum(v) ? v * 1000 : null; }) : null;
    var u = weekly ? C.unit(C.maxAbs([volW])) : null, ML = 42, MR = 64;
    C.xy(slot(rootEl, id), {
      title: 'Kurs, ' + (weekly ? '10 Jahre' : '12 Monate'), h: weekly ? 250 : 230, x: t, series: series, refs: refs, zone: zone, marks: marks, pins: pins, group: id, ml: ML, mr: MR,
      tableExtra: weekly ? [{ name: 'RSI 14', y: rsiW, fmt: function (v) { return L.fmt(v, 0); } }, { name: 'Volumen', y: volW, fmt: function (v) { return C.de(v / u.div, 1) + ' ' + u.name; } }] : null,
      strip: { values: s.rib.slice(from), colors: { '0': 'var(--band-blue)', '1': 'var(--c-red)' } },
      vfmt: function (v) { return L.fmtPrice(v); }, minPoints: 2,
      tipExtra: function (i) { return byBar[i] || []; }
    });
    if (!weekly) return;
    var capit = {};
    (s.ev.capit || []).forEach(function (i) { capit[i] = 1; });
    C.xy(slot(rootEl, 'rsiw'), {
      title: 'RSI auf Wochenbasis', caption: 'RSI 14 auf Wochenbasis', h: 104, x: t, group: id, ymin: 0, ymax: 100, yticks: [0, 30, 70, 100], ml: ML, mr: MR, table: false,
      series: [{ name: 'RSI 14, Woche', type: 'line', y: rsiW, color: RSI, end: true }],
      refs: [{ y: 30, label: 'überverkauft unter 30', below: 1 }], vfmt: function (v) { return L.fmt(v, 0); }
    });
    var vol = volW;
    C.xy(slot(rootEl, 'volw'), {
      title: 'Volumen je Woche', caption: 'Volumen je Woche in ' + u.name + ' Stück', h: 92, x: t, group: id, div: u.div, ml: ML, mr: MR, table: false,
      series: [{ name: 'Volumen', type: 'bar', y: vol, color: CTX2, colors: vol.map(function (_, i) { return capit[i] ? VOL : null; }) }],
      vfmt: function (v) { return C.de(v / u.div, 1) + ' ' + u.name; },
      tipExtra: function (i) { return capit[i] ? ['Kapitulations-Volumen'] : []; }
    });
  }

  function fairValueLine(rootEl, det, r, ctx) {
    var L = ctx.L, fy = det.fy, med = fy.med && fy.med.pe, el = slot(rootEl, 'fvline');
    /* Dieselbe Grenze wie im Lauf (MIN_PE_FOR_FV): Wo es keinen Fair Value gibt, soll ihn auch kein Diagramm zeigen. */
    if (isNum(r.pe_ttm) && r.pe_ttm < 1) { el.innerHTML = '<p class="note">Ohne Fair Value: Das KGV aktuell liegt unter 1.</p>'; return; }
    if (!isNum(med)) { el.innerHTML = '<p class="note">Kein mittleres KGV berechenbar: zu wenige Jahre mit Gewinn.</p>'; return; }
    var w = det.w, t = w.t.slice(), price = w.c.slice(), fx = [], fyv = [], lastEnd = null;
    fy.end.forEach(function (e, i) { if (isNum(fy.eps[i]) && fy.eps[i] > 0 && days(e) >= w.t[0] - 370) { fx.push(days(e)); fyv.push(fy.eps[i] * med); } lastEnd = e; });
    var hist = fx.length;
    (fy.est.eps || []).forEach(function (e, k) {
      if (!isNum(e) || e <= 0 || !lastEnd) return;
      var tx = days(lastEnd) + Math.round(365.25 * (k + 1));
      fx.push(tx); fyv.push(e * med);
      if (tx > t[t.length - 1]) { t.push(tx); price.push(null); }
    });
    setSub(rootEl, 'fvline', 'Gewinn je Aktie mal mittleres KGV der letzten Jahre (' + L.fmt(med) + '). Gepunktet: mit geschätzten Gewinnen.');
    C.xy(el, {
      title: 'Kurs und Fair Value nach Gewinn', h: 250, x: t, minPoints: 2,
      series: [
        { name: 'Kurs', type: 'line', y: price, color: S1, end: true },
        { name: 'Gewinn-Fair-Value', type: 'line', x: fx, y: fyv, color: INK, estFrom: hist, end: true }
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
    C.xy(el, { title: 'Kurs und Kursziele der Analysten', h: 240, x: t.concat([t1]), minPoints: 2, mr: 64,
      series: [{ name: 'Kurs', type: 'line', y: c.concat([null]), color: S1 }, to('Kursziel im Mittel', r.tgt_mean, INK),
        to('Höchstes Ziel', r.tgt_high, CTX), to('Tiefstes Ziel', r.tgt_low, CTX)].filter(Boolean),
      vfmt: function (v) { return L.fmtPrice(v); } });
  }

  function yearsAxis(fy, extra) { return fy.end.map(year).concat(extra || []); }
  function plus(k) { return '+' + (k + 1); }
  /* Kopfzeile im Tooltip: Schätzjahre heißen dort „Jahr +3“, auf der Achse steht aus Platzgründen nur „+3“. */
  function yearHead(x) { return function (i) { var v = String(x[i]); return v.charAt(0) === '+' ? 'Jahr ' + v : v; }; }
  /* Stufe je Schätzwert: 1 = Konsens der Analysten (die ersten `analyst` Werte), 2 = Hochrechnung. */
  function levels(values, analyst) { return (values || []).map(function (_, k) { return k < analyst ? 1 : 2; }); }
  function estLegend(lv) {
    var out = [];
    if (lv.indexOf(1) >= 0) out.push({ name: 'Schätzung der Analysten', type: 'bar', color: S1, opacity: 0.5 });
    if (lv.indexOf(2) >= 0) out.push({ name: 'Hochrechnung', type: 'bar', color: S1, opacity: 0.26 });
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
    var x = yearsAxis(fy, ['heute'].concat(fwd.map(function (_, k) { return plus(k); })));
    var y = hist.concat([isNum(now) && now > 0 ? now : null]).concat(fwd);
    var n0 = hist.length;
    var sorted = hist.filter(function (v) { return isNum(v) && v > 0; }).sort(function (a, b) { return a - b; }), m = sorted.length;
    var rawMed = m ? (m % 2 ? sorted[(m - 1) / 2] : (sorted[m / 2 - 1] + sorted[m / 2]) / 2) : null;
    var limited = isNum(med) && isNum(rawMed) && Math.abs(rawMed - med) > 0.011 * med;      /* Median wurde für den Fair Value begrenzt */
    var cap = Math.max(isNum(med) ? med : 0, isNum(rawMed) ? rawMed : 0, isNum(now) ? now : 0) * 2.6 || Infinity;
    var clip = y.map(function (v) { return isNum(v) && v > cap; });
    var parts = [];
    if (isNum(now) && now > 0) parts.push('heute ' + L.fmt(now));
    if (isNum(rawMed)) parts.push('Median ' + L.fmt(rawMed));
    setSub(rootEl, 'm_' + key, parts.join(', '));
    C.xy(slot(rootEl, 'm_' + key), {
      title: 'Bewertungskennzahl im Zeitverlauf', h: 170, band: true, x: x, minPoints: 2, xanchor: n0, tipHead: yearHead(x),
      series: [{ name: 'Wert', type: 'bar', quiet: true, y: y.map(function (v, i) { return clip[i] ? cap : v; }), clip: clip, color: S1,
        colors: y.map(function (_, i) { return i < n0 ? CTX2 : null; }), est: y.map(function (_, i) { return i > n0 ? lv[i - n0 - 1] : 0; }) }],
      refs: isNum(med) ? [{ y: med, label: (limited ? 'angesetzt ' : 'Median ') + L.fmt(med), right: 1 }] : [],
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
    if (C.countValid(hist) < 2) { el.innerHTML = '<p class="note">Nicht berechenbar' + (key === 'roic' || key === 'roce' ? ': für Banken und Versicherer nicht aussagekräftig oder es fehlen Angaben.' : '.') + '</p>'; return 0; }
    est = trimEst(est);
    var all = hist.concat(est), n0 = hist.length;
    var abs = hist.filter(isNum).map(Math.abs).sort(function (a, b) { return a - b; }), mid = abs[Math.floor(abs.length / 2)];
    var cap = Math.max(10, 2.5 * Math.max(Math.abs(now || 0), Math.abs(isNum(peer) ? peer : 0), mid));
    var clip = all.map(function (v) { return isNum(v) && Math.abs(v) > cap; });
    var parts = isNum(now) ? ['heute ' + L.fmtPct(now, 1)] : ['im letzten Geschäftsjahr nicht berechenbar'];
    if (isNum(past)) parts.push('vor 3 Jahren ' + L.fmtPct(past, 1));
    if (!isNum(now) && j >= 0) parts.push('zuletzt ' + year(fy.end[j]) + ': ' + L.fmtPct(hist[j], 1));
    setSub(rootEl, id, parts.join(', '));
    var x = yearsAxis(fy, est.map(function (_, k) { return plus(k); }));
    C.xy(el, {
      title: 'Rendite je Geschäftsjahr', h: 170, band: true, x: x, minPoints: 2, zero: true, xanchor: n0 - 1, tipHead: yearHead(x),
      series: [{ name: 'Geschäftsjahr', estName: true, tableName: 'Rendite', type: 'bar', quiet: true, y: all.map(function (v, i) { return clip[i] ? (v < 0 ? -cap : cap) : v; }), clip: clip, color: S1,
        colors: all.map(function (_, i) { return (i === last && isNum(now)) || i >= n0 ? null : CTX2; }), est: all.map(function (_, i) { return i >= n0 ? 2 : 0; }) }],
      refs: isNum(peer) ? [{ y: peer, label: (cmp.G.basis || 'Branche') + ' ' + L.fmtPct(peer, 0), right: 1, cls: 'peer' }] : [],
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
    var g10 = C.growth(hist, Math.min(10, C.lastIndex(hist))), g3 = C.growth(hist, 3), parts = [perShare ? 'in ' + ctx.PW : 'in ' + u.name + ' ' + ctx.BG];
    if (isNum(g10)) parts.push(L.fmtPct(g10, 1, true) + ' pro Jahr über ' + Math.min(10, C.lastIndex(hist)) + ' Jahre');
    if (isNum(g3)) parts.push(L.fmtPct(g3, 1, true) + ' über 3 Jahre');
    setSub(rootEl, id, parts.join(', '));
    C.xy(slot(rootEl, id), {
      title: 'Jahreswerte', h: 190, band: true, x: x, div: u.div, minPoints: 2, xanchor: n0 - 1, legendExtra: estLegend(lv), tipHead: yearHead(x),
      series: [{ name: 'Gemeldet', estName: true, tableName: 'Wert', type: 'bar', y: y, color: S1, est: y.map(function (_, i) { return i >= n0 ? lv[i - n0] : 0; }) }],
      vfmt: function (v) { return perShare ? L.fmt(v, 2) + ' ' + ctx.PS : C.de(v / u.div, 1) + ' ' + u.name + ' ' + ctx.BG; }
    });
  }

  /* Was sich ohne Zeitreihen zeichnen lässt: Spinnennetz und der Vergleich mit den größten der Branche. */
  function mountStatic(rootEl, r, ctx) {
    var L = ctx.L, cmp = ctx.cmp, el = slot(rootEl, 'radar');
    if (el) {
      var series = [{ name: r.ticker, color: SELF, values: L.radarValues(r) }];
      if (cmp.G.basis) series.push({ name: cmp.G.basis + ' (Median)', color: PEER, dash: true, values: L.radarMedian(cmp.G.rows) });
      C.radar(el, { title: 'Profil von ' + r.ticker, axes: L.AXES.map(function (a) { return { name: a.name, lines: a.lines }; }), series: series,
        vfmt: function (v) { return 'Rang ' + Math.round(v); }, empty: 'Für das Profil fehlen die Daten: Bilanzen oder Schätzungen liegen noch nicht vor.' });
    }
    var pe = slot(rootEl, 'peerpe'), wrap = rootEl.querySelector('[data-peerfig]');
    if (pe && wrap && cmp.G.basis) {
      var list = L.largest(cmp.G.rows.filter(function (x) { return isNum(x.fpe1) && x.fpe1 > 0; }), 7);
      if (list.length >= 3 && isNum(r.fpe1) && r.fpe1 > 0) {
        var all = [r].concat(list), med = cmp.PM.fpe1, cap = (isNum(med) ? med : r.fpe1) * 4, y = all.map(function (x) { return x.fpe1; });
        var clip = y.map(function (v) { return v > cap; });
        wrap.hidden = false;
        peDistribution(rootEl, r, ctx);
        setSub(rootEl, 'peerpe', 'Kurs geteilt durch den erwarteten Gewinn je Aktie im Jahr +1. Die größten Aktien der Gruppe nach Gewicht im ETF.');
        C.xy(pe, { title: 'Erwartetes KGV im Vergleich', h: 200, band: true, x: all.map(function (x) { return x.ticker; }), xname: 'Aktie', minPoints: 1, xw: 46,
          xfmt: function (t) { return String(t).split('.')[0].slice(0, 6); }, tipHead: function (i) { return all[i].ticker + ' · ' + all[i].name; },
          series: [{ name: 'Erwartetes KGV', type: 'bar', y: y.map(function (v, i) { return clip[i] ? cap : v; }), clip: clip, color: PEER_SOFT, colors: all.map(function (_, i) { return i === 0 ? SELF : null; }) }],
          refs: isNum(med) ? [{ y: med, label: 'Median der Gruppe ' + L.fmt(med), right: 1, cls: 'peer' }] : [], vfmt: function (v, s, i) { return L.fmt(isNum(i) ? y[i] : v); } });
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
    if (others.length < L.PEER_MIN || !isNum(med)) { el.innerHTML = '<p class="note">Zu wenige Aktien der Gruppe mit Gewinnschätzung.</p>'; return; }
    /* Die Aktie selbst zählt in ihrer Klasse mit: Sonst bliebe der hervorgehobene Balken leer, wenn sie dort allein steht. */
    var mine = isNum(r.fpe1) && r.fpe1 > 0, B = bins(mine ? [r.fpe1].concat(others) : others, med), own = mine ? B.index(r.fpe1) : -1;
    function edge(v) { return L.fmt(v, B.width % 1 ? 1 : 0); }
    function name(i) { return i === 10 ? 'ab ' + edge(B.cap) : edge(i * B.width) + ' bis unter ' + edge((i + 1) * B.width); }
    function short(i) { return i === 10 ? 'ab ' + edge(B.cap) : edge(i * B.width) + '–' + edge((i + 1) * B.width); }
    setSub(rootEl, 'pedist', (mine ? r.ticker + ' und ' + others.length + ' weitere Aktien' : others.length + ' Aktien') + ' der Gruppe mit Gewinnschätzung. Median der anderen ' + L.fmt(med) +
      (mine ? ', ' + r.ticker + ' liegt bei ' + L.fmt(r.fpe1) : '') + '.');
    C.xy(el, { title: 'Verteilung des erwarteten KGV in der Vergleichsgruppe', h: 200, band: true, x: B.counts.map(function (_, i) { return short(i); }), xw: 46,
      xname: 'Erwartetes KGV', minPoints: 1, tipHead: function (i) { return 'KGV ' + name(i) + (i === own ? ' (hier liegt ' + r.ticker + ')' : ''); },
      series: [{ name: 'Aktien', type: 'bar', y: B.counts, color: PEER_SOFT, colors: B.counts.map(function (_, i) { return i === own ? SELF : null; }) }],
      vfmt: function (v) { return v + (v === 1 ? ' Aktie' : ' Aktien'); } });
  }

  /* Vergleichszeilen, die den Wert von vor drei Jahren aus den Jahresreihen brauchen. */
  function mountTracks(rootEl, r, fy, ctx) {
    var L = ctx.L, cmp = ctx.cmp, has = fy && fy.end && fy.end.length;
    /* Gezählt wird vom letzten Geschäftsjahr aus, auch wenn dort ein Wert fehlt: Ein älterer Wert gilt nie als „heute“. */
    function at(key, back) { if (!has || !fy[key]) return null; var i = fy.end.length - 1 - back; return i >= 0 && isNum(fy[key][i]) ? fy[key][i] : null; }
    function past(key) { return at(key, 3); }
    function now(key) { return isNum(r[key]) ? r[key] : at(key, 0); }
    function p0(v) { return L.fmtPct(v, 1); }
    var word = 'vor 3 J.', lab = trackLabels(cmp, 'Vor drei Jahren'), el = rootEl.querySelector('[data-tracks="rent"]');
    if (el) {
      el.innerHTML = C.tracks([
        trow('Eigenkapitalrendite', 'roe', now('roe'), past('roe'), cmp, p0, word),
        trow('ROCE', 'roce', now('roce'), past('roce'), cmp, p0, word),
        trow('ROIC', 'roic', now('roic'), past('roic'), cmp, p0, word),
        trow('Gesamtkapitalrendite', 'roa', now('roa'), past('roa'), cmp, p0, word),
        trow('EBIT-Marge', 'm_ebit', now('m_ebit'), past('m_ebit'), cmp, p0, word),
        trow('Nettomarge', 'm_ni', now('m_ni'), past('m_ni'), cmp, p0, word),
        trow('Free-Cashflow-Marge', 'm_fcf', now('m_fcf'), past('m_fcf'), cmp, p0, word)
      ], { labels: lab }) || '<p class="note">Keine Rendite berechenbar: Es fehlen Bilanzdaten.</p>';
    }
    var eb = rootEl.querySelector('[data-tracks="bilanz"]');
    if (eb) {
      var eqPast = null;
      if (has && fy.eq && fy.assets) { var j = fy.end.length - 1; if (j >= 3 && isNum(fy.eq[j - 3]) && fy.assets[j - 3] > 0) eqPast = fy.eq[j - 3] / fy.assets[j - 3] * 100; }
      eb.innerHTML = C.tracks([
        trow('Nettoschulden / EBIT', 'nd_ebit', r.nd_ebit, past('nd_ebit'), cmp, function (v) { return (Math.abs(v) < 0.05 ? '0,0' : L.fmt(v)) + '-fach'; }, word),
        trow('Verschuldungsgrad', 'debt_eq', isNum(r.debt_eq) ? r.debt_eq : now('de'), past('de'), cmp, function (v) { return L.fmtPct(v, 0); }, word, { med: 'debt_eq' }),
        trow('Eigenkapitalquote', 'eq_ratio', r.eq_ratio, eqPast, cmp, function (v) { return L.fmtPct(v, 0); }, word)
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
    C.xy(slot(rootEl, 'margins'), { title: 'Margen', h: 220, band: true, x: yrs, minPoints: 2, vfmt: pctFmt, zero: true, series: [
      { name: 'EBIT-Marge', type: 'line', y: fy.m_ebit, color: S1, end: true }, { name: 'Nettomarge', type: 'line', y: fy.m_ni, color: S2, end: true },
      { name: 'Free-Cashflow-Marge', type: 'line', y: fy.m_fcf, color: S3, end: true }] });
    var fwd = 0;
    ['roe', 'roce', 'roic', 'roa'].forEach(function (k) { fwd += returnChart(rootEl, 'r_' + k, fy, k, E[k], ctx); });
    var rn = rootEl.querySelector('[data-retnote]');
    if (rn) rn.textContent = fwd ? 'Blass: Hochrechnung für Jahr +1 bis +5. Das Kapital wächst um den Gewinn, der nach Dividenden und Rückkäufen im Unternehmen bleibt' +
      (isNum(E.payout) ? ' (in den letzten drei Jahren gingen ' + (E.payout >= 99.95 ? 'der ganze Gewinn oder mehr' : L.fmtPct(E.payout, 0) + ' des Gewinns') + ' an die Aktionäre)' : '') + '. ' : '';

    var ub = C.unit(C.maxAbs([fy.eq, fy.debt, fy.cash])), bfmt = function (v) { return C.de(v / ub.div, 1) + ' ' + ub.name + ' ' + ctx.BG; };
    setSub(rootEl, 'balance', 'in ' + ub.name + ' ' + ctx.BG + ', jeweils zum Ende des Geschäftsjahres');
    C.xy(slot(rootEl, 'balance'), { title: 'Bilanz', h: 220, band: true, x: yrs, div: ub.div, minPoints: 2, vfmt: bfmt, zero: true, series: [
      { name: 'Eigenkapital', type: 'line', y: fy.eq, color: S1, end: true }, { name: 'Finanzschulden', type: 'line', y: fy.debt, color: S2, end: true },
      { name: 'Liquide Mittel', type: 'line', y: fy.cash, color: S3, end: true }] });
    /* Nach vorn: die Nettoschulden der letzten Bilanz, gemessen am hochgerechneten EBIT. Dieselbe Quelle wie die Balken davor;
       die Nettoschulden von heute in der Kachel stammen von Yahoo und sind anders abgegrenzt. */
    var jn = fy.end.length - 1, ndLast = isNum(fy.debt[jn]) || isNum(fy.cash[jn]) ? (fy.debt[jn] || 0) - (fy.cash[jn] || 0) : null;
    var ndF = trimEst((E.ebit || []).map(function (v) { return isNum(ndLast) && isNum(v) && v > 0 ? ndLast / v : null; }));
    var ndY = fy.nd_ebit.concat(ndF), ndN = fy.nd_ebit.length;
    var ndX = yearsAxis(fy, ndF.map(function (_, k) { return plus(k); }));
    C.xy(slot(rootEl, 'ndebit'), { title: 'Nettoschulden im Verhältnis zum EBIT', h: 220, band: true, x: ndX, minPoints: 2, xanchor: ndN - 1, tipHead: yearHead(ndX),
      vfmt: function (v) { return L.fmt(v) + '-fach'; }, legendExtra: estLegend(levels(ndF, 0)),
      refs: [{ y: 4, label: 'Grenze im Qualitätsscore: 4', right: 1 }],
      series: [{ name: 'Je Geschäftsjahr', estName: true, tableName: 'Nettoschulden / EBIT', type: 'bar', y: ndY, color: S1, est: ndY.map(function (_, i) { return i >= ndN ? 2 : 0; }) }],
      empty: 'Nicht berechenbar: kein positives EBIT oder keine Angaben zu Schulden.' });

    var paid = C.countValid(fy.dps.filter(function (v) { return v > 0; }));
    if (paid) {
      var de = trimEst(E.dps), dlv = levels(de, 0), dy = fy.dps.concat(de), dn = fy.dps.length, dX = yearsAxis(fy, de.map(function (_, k) { return plus(k); }));
      C.xy(slot(rootEl, 'dps'), { title: 'Dividende je Aktie', h: 190, band: true, x: dX, minPoints: 1, xanchor: dn - 1, tipHead: yearHead(dX),
        legendExtra: estLegend(dlv), vfmt: function (v) { return L.fmt(v, 2) + ' ' + ctx.PS; },
        series: [{ name: 'Gezahlt', estName: true, tableName: 'Dividende je Aktie', type: 'bar', y: dy, color: S1, est: dy.map(function (_, i) { return i >= dn ? dlv[i - dn] : 0; }) }] });
    } else slot(rootEl, 'dps').innerHTML = '<p class="note">Keine Dividende in den letzten Jahren.</p>';
    /* Nach vorn: die Dividendensumme wie die Dividende je Aktie, Rückkäufe mit ihrem Anteil am Gewinn der letzten drei Jahre,
       der Free Cashflow wie unter Wachstum (alles aus screener/fundamentals.py) */
    var dF = trimEst(E.div), bF = trimEst(E.bb), pn = Math.max(dF.length, bF.length), fF = trimEst(E.fcf).slice(0, pn), yn = fy.end.length;
    function ahead(hist, est) { var a = hist.slice(); for (var k = 0; k < pn; k++) a.push(isNum(est[k]) ? est[k] : null); return a; }
    function pale(a) { return a.map(function (_, i) { return i >= yn ? 2 : 0; }); }
    var payX = yrs.slice(); for (var pk = 0; pk < pn; pk++) payX.push(plus(pk));
    var up = C.unit(C.maxAbs([fy.div, fy.bb, fy.fcf, dF, bF, fF]));
    setSub(rootEl, 'payout', 'in ' + up.name + ' ' + ctx.BG + '. Liegt die Linie über den Balken, ist die Ausschüttung aus dem Cashflow gedeckt.');
    C.xy(slot(rootEl, 'payout'), { title: 'Ausschüttungen und Free Cashflow', h: 210, band: true, x: payX, div: up.div, minPoints: 2, xanchor: yn - 1, legendExtra: pn ? estLegend([2]) : [], tipHead: yearHead(payX),
      vfmt: function (v) { return C.de(v / up.div, 1) + ' ' + up.name + ' ' + ctx.BG; }, series: [
        { name: 'Dividenden', type: 'bar', stack: 'a', y: ahead(fy.div, dF), color: S1, est: pale(ahead(fy.div, dF)) },
        { name: 'Aktienrückkäufe', type: 'bar', stack: 'a', y: ahead(fy.bb, bF), color: S2, est: pale(ahead(fy.bb, bF)) },
        { name: 'Free Cashflow', type: 'line', y: ahead(fy.fcf, fF), color: S3, estFrom: yn, estWord: ' (Hochrechnung)' }] });
    var us = C.unit(C.maxAbs([fy.sh])), sh0 = fy.sh[fy.sh.length - 6], sh1 = fy.sh[fy.sh.length - 1];
    setSub(rootEl, 'shares', 'in ' + us.name + ' Stück' + (isNum(sh0) && isNum(sh1) && sh0 > 0 ? ', ' + L.fmtPct((sh1 / sh0 - 1) * 100, 1, true) + ' in 5 Jahren' : ''));
    C.xy(slot(rootEl, 'shares'), { title: 'Aktien im Umlauf', h: 190, band: true, x: yrs, div: us.div, minPoints: 2, zero: true,
      vfmt: function (v) { return C.de(v / us.div, 2) + ' ' + us.name; }, series: [{ name: 'Aktien im Umlauf', type: 'line', y: fy.sh, color: S1, end: true }] });

    /* Schätzungen als Tabelle: die Zahlen hinter den blassen Balken der Analysten */
    var est = rootEl.querySelector('[data-est]'), lastRev = fy.rev[C.lastIndex(fy.rev)], lastEps = fy.eps[C.lastIndex(fy.eps)];
    if (est && (isNum(E.eps && E.eps[0]) || isNum(E.rev && E.rev[0]))) {
      var uu = C.unit(C.maxAbs([(E.rev || []).slice(0, 2), [lastRev]])), rows = '', prevR = lastRev, prevE = lastEps;
      for (var k = 0; k < 2; k++) {
        var evk = (E.eps || [])[k], rv = (E.rev || [])[k];
        rows += '<div class="k">Jahr +' + (k + 1) + '</div><div class="num">' + (isNum(rv) ? C.de(rv / uu.div, 1) + ' ' + uu.name + ' ' + ctx.BG + (isNum(prevR) && prevR > 0 ? ' <span class="dim">(' + L.fmtPct((rv / prevR - 1) * 100, 1, true) + ')</span>' : '') : '–') +
          '</div><div class="num">' + (isNum(evk) ? L.fmt(evk, 2) + ' ' + ctx.PS + (isNum(prevE) && prevE > 0 ? ' <span class="dim">(' + L.fmtPct((evk / prevE - 1) * 100, 1, true) + ')</span>' : '') : '–') + '</div>';
        prevR = rv; prevE = evk;
      }
      est.innerHTML = '<h4>' + lab('Schätzungen der Analysten', 'est') + '</h4><div class="kv"><div class="h"></div><div class="h">Umsatz</div><div class="h">Gewinn je Aktie</div>' + rows + '</div><p class="note">In Klammern: Veränderung zum Vorjahr. Jahr +1 ist das laufende Geschäftsjahr.</p>';
    }
  }

  /* Nur die Kursdiagramme neu zeichnen, wenn sich die eigenen Trades geändert haben. */
  function repin(rootEl, r, det, ctx) {
    ctx.PS = ctx.L.curOf(r); ctx.BG = ctx.L.curOf(r, true); ctx.PW = ctx.L.curWord(r);
    if (det.w && det.w.t.length > 2) priceCharts(rootEl, det.w, r, ctx, 'pxw', true);
    if (det.d && det.d.t.length > 2) priceCharts(rootEl, det.d, r, ctx, 'pxd', false);
  }

  root.ScreenerStock = { page: page, mount: mount, repin: repin, nav: nav, bins: bins, SECTIONS: SECTIONS, CRITERIA: CRITERIA, MED_KEYS: MED_KEYS };
})(typeof self !== 'undefined' ? self : this);
