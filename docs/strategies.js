/* Kandidaten und Backtest: zwei Seiten des Dashboards.
   Oben reine Textbausteine (in tests/strategies.test.js geprüft), unten das Zeichnen der Kurven im Browser. */
(function (root, factory) {
  var node = typeof module === 'object' && module.exports;
  var api = factory(node ? require('./info.js') : root.ScreenerInfo);
  if (node) module.exports = api;
  else root.ScreenerStrategies = api;
})(typeof self !== 'undefined' ? self : this, function (I) {
  'use strict';
  function lab(html, key) { return I ? I.label(html, key) : html; }       /* Bezeichnung mit Info-Knopf */

  var KIND = { swing: 'Swing', lang: 'Langfristig', kontrolle: 'Kontrolle' };
  var KIND_HEAD = { swing: 'Swing: Wochen bis drei Monate', lang: 'Langfristig: sechs Monate und länger', kontrolle: 'Kontrolle des Rechenkerns' };
  var VERDICT_TEXT = {
    gestuetzt: 'Besser als die Durchschnittsaktie in jedem Zeitabschnitt und statistisch auffällig, auch nach Abzug des Marktrisikos.',
    hinweis: 'Besser als die Durchschnittsaktie in jedem Zeitabschnitt. Nach Abzug des Marktrisikos bleibt ein Vorteil, er ist aber statistisch nicht gesichert.',
    marktrisiko: 'Liegt vor der Durchschnittsaktie, aber nur, weil diese Aktien stärker mit dem Markt schwingen. Rechnet man das heraus, bleibt nichts übrig.',
    kein_vorteil: 'Vom Durchschnitt nicht zu unterscheiden.',
    schadet: 'Messbar schlechter als die Durchschnittsaktie.',
    zu_wenig: 'Zu wenige Käufe für ein Urteil.'
  };
  var VERDICT_ORDER = [['gestuetzt', 'Gestützt'], ['hinweis', 'Hinweis'], ['marktrisiko', 'Nur Marktrisiko'], ['kein_vorteil', 'Kein Vorteil'], ['schadet', 'Schlechter'], ['zu_wenig', 'Zu wenige Fälle']];
  var LIMITS = [
    ['Nur heutige Indexmitglieder.', 'Firmen, die ausgeschieden oder untergegangen sind, fehlen. Das schönt vor allem Regeln, die abgestürzte Aktien kaufen: Die Pleiten nach dem Absturz sieht der Test nicht.'],
    ['Mehr Risiko statt mehr Können.', 'Tief gefallene Aktien schwanken stärker als der Markt, und die meisten Käufe fielen in Ausverkäufe, nach denen sich der Markt erholte. Ein großer Teil des Abstands ist deshalb der Lohn für mehr Risiko. Was nach Abzug bleibt, steht bei jeder Regel dabei.'],
    ['Viele Versuche.', 'In diesem Backtest wurden rund 150 Varianten angesehen, in der Kombinationsstudie weitere über tausend. Bei so vielen Versuchen wirken einzelne auch durch Zufall gut. Ein t-Wert um 2 ist deshalb ein Hinweis und kein Beweis.'],
    ['Wenige Krisen tragen das Ergebnis.', 'Tiefe Abschläge entstehen fast nur in Ausverkäufen wie 2008, 2020 und 2022. Die Zahl unabhängiger Erfahrungen ist viel kleiner als die Zahl der Käufe.'],
    ['Die VH-Signale sind ein Nachbau.', 'Der Original-Indikator ist nicht öffentlich. Das Ergebnis gilt für die Nachbildung in diesem Screener.'],
    ['Elliott-Wellen sind Auslegungssache.', 'Geprüft wurde die mechanische Zählung des Indikators mit seinen Standardwerten, Woche für Woche mit dem Stand, den er damals anzeigte: bestätigte Wendepunkte plus das vorläufige Ende. Wer von Hand zählt, kommt zu anderen Wellen. Darüber sagt der Test nichts.'],
    ['Bilanzdaten erst ab 2013.', 'Regeln mit Qualität oder Fair Value laufen deshalb kürzer. Analystenschätzungen gibt es nicht rückwirkend, das KGV der nächsten Jahre fehlt im Test.'],
    ['Vergangenheit.', 'Kein Ergebnis hier sagt, was künftig geschieht. Keine Anlageberatung.']
  ];

  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function esc(s) { return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function de(x, d) {
    if (!isNum(x)) return '–';
    var s = Math.abs(x).toFixed(d === undefined ? 1 : d).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return (x < 0 && Number(s.replace(/[.,]/g, '')) !== 0 ? '−' : '') + s;
  }
  function signed(x, d) { return !isNum(x) ? '–' : (x > 0 ? '+' : '') + de(x, d); }
  function pct(x, d, sign) { return !isNum(x) ? '–' : (sign ? signed(x, d === undefined ? 0 : d) : de(Math.abs(x), d === undefined ? 0 : d)) + '\u00a0%'; }
  function deDate(iso, short) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')); return m ? m[3] + '.' + m[2] + '.' + (short ? '' : m[1]) : '–'; }
  function daysText(n) { return n === 0 ? 'heute' : n === 1 ? 'seit 1 Handelstag' : 'seit ' + n + ' Handelstagen'; }
  function marketWord(m) { return !m || !isNum(m.dd_avg) ? '–' : m.panic ? 'Panik' : m.dd_avg > -12 ? 'ruhig' : 'angespannt'; }
  function tag(code, label) { return '<span class="tag v-' + esc(code) + '">' + esc(label) + '</span>'; }
  function list(names) { return names.length < 2 ? names.join('') : names.slice(0, -1).join(', ') + ' und ' + names[names.length - 1]; }

  /* Ein Satz je Regel: Was hat der Backtest ergeben? */
  function ruleSentence(s) {
    if (!s || !s.n_trades || !isNum(s.avg)) return '';
    var x = isNum(s.excess) ? s.excess : 0;
    var versus = Math.abs(x) < 0.5 ? 'etwa so viel wie die Durchschnittsaktie im selben Zeitraum'
      : 'das sind ' + de(Math.abs(x), Math.abs(x) >= 2 ? 0 : 1) + ' Prozentpunkte ' + (x > 0 ? 'mehr' : 'weniger') + ' als die Durchschnittsaktie im selben Zeitraum';
    var t = s.n_trades + ' Käufe von ' + s.from + ' bis ' + s.to + ', gehalten ' + s.hold + ': im Schnitt ' + pct(s.avg, 0, true) + ', ' + versus + '.';
    if (x >= 0.5 && isNum(s.alpha) && isNum(s.beta)) {
      t += ' Ein Teil davon ist höheres Marktrisiko: Diese Aktien schwingen etwa ' + de(s.beta, 1) + '-mal so stark wie der Markt. Rechnet man das heraus, bleiben ' + de(s.alpha, 0) +
        ' Punkte, ' + (isNum(s.alpha_t) && s.alpha_t >= 2 ? 'auch das ist statistisch auffällig.' : 'statistisch nicht gesichert.');
    }
    if (isNum(s.win) && isNum(s.p10)) t += ' ' + pct(100 - s.win) + ' der Käufe endeten im Minus, jeder zehnte verlor mehr als ' + pct(s.p10) + '.';
    return t;
  }
  function survivorSentence(share) {
    return isNum(share) ? 'Der Vorteil wäre aufgebraucht, wenn ' + pct(share) + ' aller Fälle ein Totalverlust gewesen wären, den der Test nicht sehen kann.' : '';
  }

  /* ── Kandidaten ── */
  var CUR_SYM = { USD: '$', EUR: '€', GBP: '£', GBp: 'p', GBX: 'p', JPY: '¥' };
  function curSym(it) { var c = it.cur || (!it.ctry || it.ctry === 'US' ? 'USD' : ''); return CUR_SYM[c] || c; }
  function ccTag(it) { return it.ctry && it.ctry !== 'US' ? '<span class="cc">' + esc(it.ctry) + '</span>' : ''; }
  /* Was bei einer Aktie zugleich zutrifft: je Regel ein Eintrag, bei Regeln über mehrere Durchschnitte jeder, der unter der Schwelle liegt. */
  /* Was bei einem Mehrfach-Treffer zugleich zutrifft: jede ausgelöste Regel, und jede weitere, deren Bedingung heute gilt. */
  function hitList(it, setups) {
    var out = [];
    function nameOf(key) { return setups[key] ? setups[key].name : key; }
    (it.setups || []).forEach(function (s) {
      var hits = (s.hits || []).filter(function (h) { return isNum(h[1]); });
      /* Regel über mehrere Durchschnitte, und der Kurs liegt unter mehr als einem: jeden nennen. Sonst genügt der Name der Regel. */
      if (hits.length >= 2) hits.forEach(function (h) { out.push(pct(h[1], 0) + ' unter dem ' + h[0]); });
      else out.push(nameOf(s.key));
    });
    (it.also || []).forEach(function (a) { out.push(nameOf(a.key) + ' (weiter erfüllt)'); });
    return out;
  }
  function qualityNote(c) {
    if (!c || !c.min_quality) return '';
    var b = c.below_quality || {}, n = b.n || 0, none = b.no_score || 0, rest = n - none, parts = [];
    var t = 'Gelistet sind nur Aktien mit mindestens ' + c.min_quality + ' Punkten im Qualitätsscore.';
    if (rest) parts.push(rest + ' mit weniger Punkten');
    if (none) parts.push(none + ' ohne Score, weil Bilanzdaten fehlen');
    if (!n) return t;
    var lead = ' ' + n.toLocaleString('de-AT') + (n === 1 ? ' weitere erfüllt eine Regel' : ' weitere erfüllen eine Regel');
    /* Nur ein Grund: gleich im Satz nennen. Die Klammer mit der Aufteilung braucht es erst bei zwei Gründen. */
    if (!none) return t + lead + (n === 1 ? ', hat aber weniger Punkte und bleibt' : ', haben aber weniger Punkte und bleiben') + ' deshalb draußen.';
    if (!rest) return t + lead + (n === 1 ? ', hat aber keinen Score, weil Bilanzdaten fehlen, und bleibt' : ', haben aber keinen Score, weil Bilanzdaten fehlen, und bleiben') + ' deshalb draußen.';
    return t + lead + (n === 1 ? ' und bleibt' : ' und bleiben') + ' deshalb draußen (' + list(parts) + ').';
  }
  /* Mindest-Börsenwert: derselbe Satz wie in der E-Mail (notify.mcap_text). */
  function mcapNote(c) {
    if (!c || !c.min_mcap_musd) return '';
    var b = c.below_mcap || {}, n = b.n || 0, unknown = b.unknown || 0, t = 'Der Börsenwert muss mindestens ' + de(c.min_mcap_musd, 0) + ' Mio. US-Dollar betragen.';
    if (!n) return t;
    t += ' ' + n + (n === 1 ? ' weitere Aktie scheitert' : ' weitere Aktien scheitern') + ' nur daran';
    if (unknown) t += unknown === n ? ', weil ihr Börsenwert unbekannt ist' : ', ' + unknown + ' davon, weil der Börsenwert unbekannt ist';
    return t + '.';
  }
  /* Wachstum laut Prognose: derselbe Satz wie in der E-Mail (notify.growth_text). */
  function growthNote(c) {
    if (!c || !c.forecast_growth) return '';
    var b = c.below_growth || {}, n = b.n || 0, unknown = b.unknown || 0;
    var t = 'Umsatz und Gewinn je Aktie müssen laut Prognose in jedem der nächsten drei Geschäftsjahre wachsen (zwei Jahre Analystenschätzung, das dritte fortgeschrieben).';
    if (!n) return t;
    t += ' ' + n + (n === 1 ? ' weitere Aktie scheitert' : ' weitere Aktien scheitern') + ' nur daran';
    if (unknown) t += unknown === n ? ', weil Schätzungen fehlen' : ', ' + unknown + ' davon, weil Schätzungen fehlen';
    return t + '.';
  }
  function candRow(it, setups) {
    var names = (it.setups || []).map(function (s) { return setups[s.key] ? setups[s.key].name : s.key; });
    var multi = isNum(it.n_hits) && it.n_hits >= 2;
    var best = (it.setups || []).map(function (s) { return setups[s.key]; }).filter(Boolean).sort(function (a, b) { return (a.verdict === 'gestuetzt' ? 0 : 1) - (b.verdict === 'gestuetzt' ? 0 : 1); })[0];
    var first = (it.setups || [])[0] || {};
    var when = it['new'] ? 'Auslöser am ' + deDate(it.date, true) : daysText(it.days_ago) + (isNum(it.since) ? ', seither ' + pct(it.since, 0, true) : '');
    var h = '<button class="row' + (multi ? ' multi' : '') + '" type="button" data-t="' + esc(it.ticker) + '"><span class="l1"><span class="tk">' + esc(it.ticker) + ccTag(it) + '</span><span class="co">' + esc(it.name) + '</span>' +
      (multi ? '<span class="tag v-multi">' + it.n_hits + ' Treffer</span>' : '') + (it['new'] ? '<span class="tag v-neu">neu</span>' : '') + '</span>';
    h += '<span class="why">' + esc(list(names)) + ' · ' + esc(when) + '</span>';
    if (multi) h += '<span class="hits"><b>Zugleich:</b> ' + esc(list(hitList(it, setups))) + '</span>';
    h += '<span class="l2">';
    function kvp(k, v) { if (v) h += '<span><span>' + k + '</span>' + v + '</span>'; }
    kvp('Kurs', isNum(it.price) ? de(it.price, 2) + '\u00a0' + curSym(it) : '');
    kvp(esc(first.what || '200-Wochen-Schnitt'), isNum(first.dist) ? pct(first.dist, 0, true) : isNum(it.dist200) ? pct(it.dist200, 0, true) : '');
    /* Regeln ohne Abstand zu einem Durchschnitt (etwa die RSI-Divergenz): den Wochen-RSI dazuschreiben */
    if ((it.setups || []).some(function (s) { return !isNum(s.dist); })) kvp('Wochen-RSI', isNum(it.rsi_w) ? de(it.rsi_w, 0) : '');
    kvp('Qualität', it.quality !== null && it.quality !== undefined && it.q_n ? it.quality + '/' + it.q_n : '');
    kvp('KGV +1', isNum(it.fpe1) && it.fpe1 > 0 ? de(it.fpe1, 1) : '');
    kvp('zum Fair Value', isNum(it.upside) ? pct(it.upside, 0, true) : '');
    h += '</span>';
    if (best) h += '<span class="kind">' + esc(best.kind_label) + ' · im Test ' + esc(best.hold) + ' gehalten · ' + tag(best.verdict, best.verdict_label) + (best.chosen ? ' · eigene Regel' : '') + '</span>';
    return h + '</button>';
  }

  function candidatesHtml(c, dataDate) {
    if (!c) return '<div class="empty"><p>Für diesen Stand liegen noch keine Kandidaten vor.</p><p>Sie entstehen mit dem nächsten vollen Lauf.</p></div>';
    var setups = {};
    (c.setups || []).forEach(function (s) { setups[s.key] = s; });
    var items = c.items || [], neu = items.filter(function (i) { return i['new']; }), act = items.filter(function (i) { return !i['new']; }), near = c.near || [];
    var h = '<div class="page"><h2>Kandidaten vom ' + esc(deDate(c.date)) + '</h2>';
    var own = (c.setups || []).some(function (s) { return s.chosen; });
    h += '<p class="lead">Aktien, die eine Regel erfüllen, die im Backtest standgehalten hat' + (own ? ' oder die du selbst gewählt hast' : '') + '. Nach dem Auslöser bleibt eine Aktie ' + esc(c.window) +
      ' Handelstage auf der Liste. Jeden Abend nach dem Lauf geht dieselbe Liste per E-Mail raus.</p>';
    var nMulti = items.filter(function (i) { return isNum(i.n_hits) && i.n_hits >= 2; }).length;
    h += '<dl class="kpis"><div><dt>' + lab('Neu', 'cand_new') + '</dt><dd>' + neu.length + '</dd></div><div><dt>' + lab('Weiter aktiv', 'cand_active') + '</dt><dd>' + act.length + '</dd></div>' +
      '<div><dt>' + lab('Mehrfach-Treffer', 'multi') + '</dt><dd>' + nMulti + '</dd><small>mehrere Gründe zugleich</small></div>' +
      '<div><dt>' + lab('Nah am Auslöser', 'cand_near') + '</dt><dd>' + near.length +
      '</dd></div><div><dt>' + lab('Marktlage', 'market') + '</dt><dd>' + esc(marketWord(c.market)) + '</dd>' + (c.market && isNum(c.market.dd_avg) ? '<small>Durchschnittsaktie ' + (c.market.basis === 'sp500' ? 'im S&amp;P 500 ' : '') + pct(c.market.dd_avg) + ' unter 1-Jahres-Hoch</small>' : '') + '</div></dl>';
    if (c.note) h += '<p class="callout">' + esc(c.note) + '</p>';
    var qn = qualityNote(c);
    if (qn) h += '<p class="callout">' + lab(esc(qn), 'cand_quality') + '</p>';
    var mn = mcapNote(c);
    if (mn) h += '<p class="callout">' + lab(esc(mn), 'cand_mcap') + '</p>';
    var gn = growthNote(c);
    if (gn) h += '<p class="callout">' + lab(esc(gn), 'cand_growth') + '</p>';
    var bt = c.backtest || {};
    if (isNum(c.n_stocks) && isNum(bt.n_tickers) && c.n_stocks > bt.n_tickers * 1.5) {
      h += '<p class="callout">Gesucht wird in ' + c.n_stocks.toLocaleString('de-AT') + ' Aktien weltweit, geprüft wurden die Regeln an ' + bt.n_tickers.toLocaleString('de-AT') + ' Aktien des S&amp;P 500. ' +
        'Ob sie an anderen Börsen genauso wirken, hat der Backtest nicht untersucht. Regeln mit Qualitätskriterien greifen nur bei Firmen mit zehn Jahren Bilanzhistorie, also bei US-Aktien.</p>';
    }
    if (dataDate && c.date && c.date !== dataDate) h += '<p class="callout">Die Kandidaten stammen vom ' + esc(deDate(c.date)) + ', die Kurse im Screener vom ' + esc(deDate(dataDate)) + '. Der nächste volle Lauf gleicht das aus.</p>';
    function group(title, arr) {
      if (!arr.length) return '';
      return '<h3>' + title + '</h3><div class="rows cand">' + arr.map(function (it) { return candRow(it, setups); }).join('') + '</div>';
    }
    h += group('Neu', neu) + group('Weiter aktiv', act);
    if (!items.length && !c.note) h += '<div class="empty"><p>Heute erfüllt keine Aktie eine der gestützten Regeln. Das ist der Normalfall: Tiefe Abschläge sind selten.</p></div>';
    if (near.length) {
      h += '<h3>Nah am Auslöser</h3><div class="rows cand">' + near.map(function (n) {
        return '<button class="row" type="button" data-t="' + esc(n.ticker) + '"><span class="l1"><span class="tk">' + esc(n.ticker) + ccTag(n) + '</span><span class="co">' + esc(n.name) + '</span></span>' +
          '<span class="why">' + pct(n.dist, 1) + ' unter dem ' + esc(n.what) + ', Auslöser bei ' + pct(n.trigger) + '</span><span class="kind">' +
          (setups[n.key] ? 'Regel: ' + esc(setups[n.key].name) : '') + (n.quality !== null && n.quality !== undefined && n.q_n ? ' · Qualität ' + n.quality + '/' + n.q_n : '') + '</span></button>';
      }).join('') + '</div>';
    }
    if ((c.setups || []).length) {
      h += '<h3>Die Regeln dahinter</h3>';
      c.setups.forEach(function (s) {
        h += '<div class="rule"><p class="rule-name"><b>' + esc(s.name) + '</b> ' + tag(s.verdict, s.verdict_label) + '</p><p>' + esc(s.rule) + '</p><p class="dim">' +
          esc(ruleSentence(s)) + ' ' + esc(survivorSentence(s.breakeven)) + (s.chosen ? ' Eigene Regel: Sie liefert Kandidaten, weil du es so eingestellt hast, unabhängig vom Urteil des Backtests.' : '') + '</p></div>';
      });
      h += '<p><button class="btn" type="button" data-view="backtest">Backtest ansehen</button></p>';
    }
    return h + '<p class="note">' + (c.mail ? 'E-Mail zu diesem Lauf: ' + esc(c.mail) + '. ' : '') +
      'Automatische Auswertung öffentlicher Daten. Der Backtest kennt nur Firmen, die heute im Index sind, der gemessene Vorteil ist deshalb zu hoch. Keine Anlageberatung.</p></div>';
  }

  /* ── Backtest ── */
  function verdictGroups(strategies) {
    var out = { gestuetzt: [], hinweis: [], marktrisiko: [], kein_vorteil: [], schadet: [], zu_wenig: [] };
    (strategies || []).forEach(function (s) { if (s.kind !== 'kontrolle' && out[s.verdict.code]) out[s.verdict.code].push(s.name); });
    return out;
  }

  function strategyHtml(s, bench, chosen) {
    var t = s.trades || {}, st = s.stats || {}, b = bench || {}, ew = b.ew_stats || {};
    var h = '<details class="st" data-key="' + esc(s.key) + '"><summary><span class="st-name">' + esc(s.name) + '</span>' + tag(s.verdict.code, s.verdict.label) +
      '<span class="st-num"><b class="num">' + signed(t.excess, 1) + '</b><small>Punkte je Kauf</small></span></summary><div class="st-body">';
    h += '<p>' + esc(s.rule) + '</p><p class="dim">' + esc(VERDICT_TEXT[s.verdict.code] || '') + (s.verdict.feeds ? ' Diese Regel liefert Kandidaten.' : '') +
      (chosen && !s.verdict.feeds ? ' Sie liefert trotzdem Kandidaten: als eigene Regel, unabhängig vom Urteil.' : '') +
      (s.note ? ' ' + esc(s.note) : '') + '</p>';
    h += '<dl class="kpis">' +
      '<div><dt>' + lab('Vorteil je Kauf', 'bt_excess') + '</dt><dd>' + signed(t.excess, 1) + ' Punkte</dd><small>t-Wert ' + de(t.t, 1) + ', besser als der Durchschnitt in ' + pct(t.beat) + ' der Fälle</small></div>' +
      (isNum(t.alpha) ? '<div><dt>' + lab('Nach Abzug des Marktrisikos', 'bt_alpha') + '</dt><dd>' + signed(t.alpha, 1) + ' Punkte</dd><small>t-Wert ' + de(t.alpha_t, 1) + ', schwingt ' + de(t.beta, 1) + '-mal so stark wie der Markt</small></div>' : '') +
      '<div><dt>' + lab('Käufe', 'bt_trades') + '</dt><dd>' + de(s.n_trades, 0) + '</dd><small>' + pct(t.win) + ' mit Gewinn, im Schnitt ' + de(t.days, 0) + ' Tage gehalten</small></div>' +
      '<div><dt>' + lab('Rendite je Kauf', 'bt_avg') + '</dt><dd>' + pct(t.avg, 1, true) + '</dd><small>schlechtestes Zehntel ' + pct(t.p10, 0, true) + ', schlechtester Kauf ' + pct(t.worst, 0, true) + '</small></div>' +
      '<div><dt>' + lab('Depot pro Jahr', 'bt_cagr') + '</dt><dd>' + pct(st.cagr, 1, true) + '</dd><small>Durchschnittsaktie ' + pct(ew.cagr, 1, true) + ', investiert ' + pct(s.exposure) + ' der Zeit</small></div>' +
      '<div><dt>' + lab('Größter Rückgang', 'bt_maxdd') + '</dt><dd>' + pct(st.maxdd, 0, true) + '</dd><small>Durchschnittsaktie ' + pct(ew.maxdd, 0, true) + '</small></div></dl>';
    if (isNum(t.excess) && t.excess > 0 && isNum(st.cagr) && isNum(ew.cagr) && st.cagr < ew.cagr && s.exposure < 70) {
      h += '<p class="dim">Als eigenes Depot bleibt die Regel hinter der Durchschnittsaktie: Sie war nur ' + pct(s.exposure) + ' der Zeit investiert, der Rest lag unverzinst. Sie taugt als Quelle für einzelne Käufe, nicht als ganze Anlagestrategie.</p>';
    }
    var per = (t.periods || []).filter(function (p) { return p.n > 0; });
    if (per.length) {
      h += '<table class="mini"><thead><tr><th class="left">Zeitabschnitt</th><th>Käufe</th><th>Vorteil je Kauf</th></tr></thead><tbody>' + per.map(function (p) {
        return '<tr><td class="left">' + esc(p.name) + '</td><td class="num">' + p.n + '</td><td class="num">' + (isNum(p.excess) ? signed(p.excess, 1) : 'zu wenige') + '</td></tr>';
      }).join('') + '</tbody></table>';
    }
    if (s.stress) {
      var late = (s.stress.delay || []).map(function (d) { return 'nach ' + d.days + ' Tagen ' + signed(d.excess, 1); });
      h += '<p class="dim">' + (late.length ? 'Späterer Einstieg: ' + late.join(', ') + ' Punkte. ' : '') + esc(survivorSentence(s.stress.breakeven_loss_share)) + '</p>';
    }
    h += '<figure class="fig"><figcaption><b>Wertentwicklung seit ' + esc(String(s.start).slice(0, 4)) + '</b><span>Aus 1 wurde ' + de(last(s.curve), 1) + ' mit dieser Regel, ' + de(last(b.ew), 1) +
      ' mit der Durchschnittsaktie und ' + de(last(b.spy), 1) + ' mit dem SPY. Logarithmische Skala.</span></figcaption><div data-curve="' + esc(s.key) + '"></div></figure>';
    return h + '</div></details>';
  }
  function last(a) { return a && a.length ? a[a.length - 1] : null; }

  function studyCell(x) {
    if (!x) return '<td class="dim">–</td>';
    var strong = isNum(x.t) && Math.abs(x.t) >= 2;
    return '<td class="num' + (strong ? ' strong' : '') + '" title="t-Wert ' + de(x.t, 1) + ', ' + de(x.win, 0) + ' % im Plus">' + signed(x.excess, 1) + '</td>';
  }

  function backtestHtml(r, chosenKeys) {
    if (!r) return '<div class="empty"><p>Der Backtest-Bericht fehlt.</p><p>Er entsteht im Repository unter „Actions“ mit dem Workflow „Backtest“.</p></div>';
    var m = r.meta || {}, S = r.strategies || [], g = verdictGroups(S), H = m.horizons || [];
    var y0 = String(m.start || m.from || '').slice(0, 4), y1 = String(m.to || '').slice(0, 4);
    var feeds = S.filter(function (s) { return s.verdict.feeds; });
    var h = '<div class="page"><h2>Backtest der Strategien</h2>';
    h += '<p class="lead">' + m.n_strategies + ' Regeln aus diesem Screener, geprüft an ' + m.n_tickers + ' Aktien des heutigen S&amp;P 500 von ' + y0 + ' bis ' + y1 +
      '. Maßstab ist die Durchschnittsaktie im selben Zeitraum.</p>';
    h += '<h3>Ergebnis in Kürze</h3><ul class="findings">';
    VERDICT_ORDER.forEach(function (v) {
      if (g[v[0]].length) h += '<li>' + tag(v[0], v[1]) + ' ' + esc(list(g[v[0]])) + '.</li>';
    });
    var ownKeys = chosenKeys || [], own = S.filter(function (s) { return ownKeys.indexOf(s.key) >= 0 && !s.verdict.feeds; });
    h += '</ul><p>' + (feeds.length ? 'Kandidaten liefern: ' + esc(list(feeds.map(function (s) { return s.name; }))) + '.' : 'Keine Regel hat bestanden.') +
      (own.length ? ' Dazu als eigene Regel, unabhängig vom Urteil: ' + esc(list(own.map(function (s) { return s.name; }))) + '.' : '') + '</p>';
    if (feeds.some(function (s) { return s.group === 'Durchschnitte'; })) {
      h += '<p class="callout">Regeln, die tief gefallene Aktien kaufen, sind genau die, bei denen der Test am stärksten schönt: Er kennt nur Firmen, die bis heute im Index sind. ' +
        'Wer nach einem Absturz pleiteging, fehlt. Der wahre Vorteil ist kleiner als der gemessene.</p>';
    }

    h += '<h3>Alle Regeln im Depot-Test</h3><p class="note">Depot mit höchstens ' + m.max_pos + ' gleich großen Positionen. Ein Signal gilt zum Schlusskurs, gekauft wird zur Eröffnung des nächsten Handelstags. ' +
      'Renditen mit Dividenden, ' + de(m.cost_pct, 2) + ' % Kosten je Kauf und Verkauf. „Punkte je Kauf“ ist die Rendite eines Kaufs minus die Rendite der Durchschnittsaktie über dieselben Tage. ' +
      'Der t-Wert misst den Abstand vom Zufall, ab etwa 2 gilt ein Ergebnis als auffällig.</p>';
    ['lang', 'swing', 'kontrolle'].forEach(function (kind) {
      var part = S.filter(function (s) { return s.kind === kind; });
      if (!part.length) return;
      h += '<h4>' + KIND_HEAD[kind] + '</h4><div class="stlist">' + part.map(function (s) { return strategyHtml(s, (r.bench || {})[s.start], ownKeys.indexOf(s.key) >= 0); }).join('') + '</div>';
    });

    if ((r.levels || []).length && H.length) {
      var hz = H[H.length - 1], avgs = [], pcts = [];
      r.levels.forEach(function (l) { if (avgs.indexOf(l.avg) < 0) avgs.push(l.avg); if (pcts.indexOf(l.pct) < 0) pcts.push(l.pct); });
      h += '<h3>Je tiefer der Abschlag, desto größer der Abstand</h3><p class="note">Mehrrendite gegenüber der Durchschnittsaktie nach ' + esc(hz.replace(/Monate$/, 'Monaten')) + ' in Prozentpunkten, in Klammern die Zahl der Fälle. Spalten: Abstand des Kurses zu seinem Durchschnitt über 200 Wochen, 50 Wochen und 100 Tage. ' +
        'Gezählt wird der erste Tag, an dem der Kurs so weit unter seinem Durchschnitt liegt. Ein großer Teil dieses Abstands ist höheres Marktrisiko und der Überlebenden-Effekt, siehe Grenzen.</p><div class="tablewrap"><table class="study"><thead><tr><th class="name plain">Abschlag</th>' +
        avgs.map(function (a) { return '<th class="plain">' + esc(a.replace('-Schnitt', '').replace('-', ' ')) + '</th>'; }).join('') + '</tr></thead><tbody>';
      pcts.forEach(function (p) {
        h += '<tr><td class="name">ab ' + p + '\u00a0%</td>' + avgs.map(function (a) {
          var l = r.levels.filter(function (x) { return x.avg === a && x.pct === p; })[0], x = l && l.h ? l.h[hz] : null;
          return x ? '<td class="num' + (isNum(x.t) && Math.abs(x.t) >= 2 ? ' strong' : '') + '">' + signed(x.excess, 1) + ' <span class="dim">(' + x.n + ')</span></td>' : '<td class="dim">–</td>';
        }).join('') + '</tr>';
      });
      h += '</tbody></table></div>';
    }

    if ((r.signals || []).length) {
      h += '<h3>Was nach den ' + r.signals.length + ' Signalen geschah</h3><p class="note">Mehrrendite gegenüber der Durchschnittsaktie in Prozentpunkten, jedes Signal für sich gekauft und fest gehalten. ' +
        'Fett: statistisch auffällig (t-Wert ab 2). Bei über 100 Feldern sind einige fette Werte allein durch Zufall zu erwarten.</p><div class="tablewrap"><table class="study"><thead><tr><th class="name plain">Signal</th><th class="plain">Fälle</th>' +
        H.map(function (x) { return '<th class="plain">' + esc(x) + '</th>'; }).join('') + '</tr></thead><tbody>';
      r.signals.forEach(function (s) {
        h += '<tr><td class="name">' + esc(s.label) + '</td><td class="num">' + de(s.n, 0) + '</td>' + H.map(function (x) { return studyCell((s.h || {})[x]); }).join('') + '</tr>';
      });
      h += '</tbody></table></div>';
    }

    if ((r.vh_modes || []).length) {
      var cols = r.vh_modes[0].strategies;
      h += '<h3>Gegenprobe: andere Hole-Erkennung</h3><p class="note">Der Indikator kennt drei Arten, ein Hole zu erkennen. Punkte je Kauf für die VH-Regeln mit jeder der drei.</p>' +
        '<div class="tablewrap"><table class="study"><thead><tr><th class="name plain">Erkennung</th>' + cols.map(function (c) { return '<th class="plain">' + esc(c.name) + '</th>'; }).join('') + '</tr></thead><tbody>';
      r.vh_modes.forEach(function (row) {
        h += '<tr><td class="name">' + esc(row.mode) + (row.used ? ' (eingestellt)' : '') + '</td>' + row.strategies.map(function (c) {
          return '<td class="num' + (isNum(c.t) && Math.abs(c.t) >= 2 ? ' strong' : '') + '">' + signed(c.excess, 1) + '</td>';
        }).join('') + '</tr>';
      });
      h += '</tbody></table></div>';
    }

    h += '<h3>Grenzen dieses Tests</h3><ul class="limits">' + LIMITS.map(function (l) { return '<li><b>' + l[0] + '</b> ' + l[1] + '</li>'; }).join('') + '</ul>';
    return h + '<p class="note">Stand der Rechnung: ' + esc(m.generated_at || '–') + '.</p></div>';
  }

  /* ── Zeichnen ── */
  function curveConfig(s, bench) {
    var x = bench.t.map(function (d) { return d * 864e5; });
    function lg(a) { return a.map(function (v) { return isNum(v) && v > 0 ? Math.log(v) / Math.LN10 : null; }); }
    var all = s.curve.concat(bench.ew, bench.spy).filter(function (v) { return isNum(v) && v > 0; });
    var lo = Math.min.apply(null, all), hi = Math.max.apply(null, all);
    var steps = [0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200];
    var i0 = 0, i1 = steps.length - 1;
    while (i0 < steps.length - 2 && steps[i0 + 1] <= lo) i0++;
    while (i1 > i0 + 1 && steps[i1 - 1] >= hi) i1--;
    var ticks = steps.slice(i0, i1 + 1);
    return {
      title: 'Wertentwicklung: ' + s.name, h: 250, x: x, minPoints: 2,
      ymin: Math.log(ticks[0]) / Math.LN10, ymax: Math.log(ticks[ticks.length - 1]) / Math.LN10,
      yticks: ticks.map(function (v) { return Math.log(v) / Math.LN10; }),
      yfmt: function (v) { var raw = Math.pow(10, v); return de(raw, raw < 1 ? 1 : 0); },
      vfmt: function (v) { return de(Math.pow(10, v), 2); },
      series: [
        { name: 'Diese Regel', type: 'line', y: lg(s.curve), color: 'var(--s1)', end: true },
        { name: 'Durchschnittsaktie', type: 'line', y: lg(bench.ew), color: 'var(--ctx)', ctx: 1 },
        { name: 'SPY', type: 'line', y: lg(bench.spy), color: 'var(--ctx2)', ctx: 2 }
      ]
    };
  }

  /* Kurven erst zeichnen, wenn eine Regel aufgeklappt wird: Erst dann hat das Diagramm eine Breite. */
  function mountBacktest(rootEl, r, C) {
    if (!r || !C) return;
    var byKey = {};
    (r.strategies || []).forEach(function (s) { byKey[s.key] = s; });
    Array.prototype.forEach.call(rootEl.querySelectorAll('details.st'), function (d) {
      d.addEventListener('toggle', function () {
        var slot = d.querySelector('[data-curve]'), s = byKey[d.dataset.key];
        if (!d.open || !slot || slot.dataset.done || !s) return;
        slot.dataset.done = '1';
        var bench = (r.bench || {})[s.start];
        if (bench) C.xy(slot, curveConfig(s, bench));
      });
    });
  }

  return {
    de: de, signed: signed, pct: pct, deDate: deDate, daysText: daysText, marketWord: marketWord, list: list, ruleSentence: ruleSentence,
    esc: esc, survivorSentence: survivorSentence, hitList: hitList, qualityNote: qualityNote, mcapNote: mcapNote, growthNote: growthNote, candidatesHtml: candidatesHtml, backtestHtml: backtestHtml, verdictGroups: verdictGroups,
    curveConfig: curveConfig, mountBacktest: mountBacktest
  };
});
