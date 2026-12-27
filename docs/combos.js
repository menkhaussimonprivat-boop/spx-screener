/* Reiter »Kombinationen«: Was bringt ein Signal allein, was bringt eine Kombination, und nach welcher Haltedauer?
   Reine Textbausteine (in tests/combos.test.js geprüft), kein Zeichnen. Die Zahlen kommen fertig gerechnet aus
   data/combos.json (screener/combos.py). Alle Aussagen werden aus diesen Zahlen gebaut, damit die Seite nach dem
   nächsten Lauf nicht etwas behauptet, das die neuen Zahlen nicht mehr tragen. */
(function (root, factory) {
  var node = typeof module === 'object' && module.exports;
  var api = factory(node ? require('./strategies.js') : root.ScreenerStrategies, node ? require('./info.js') : root.ScreenerInfo);
  if (node) module.exports = api;
  else root.ScreenerCombos = api;
})(typeof self !== 'undefined' ? self : this, function (S, I) {
  'use strict';
  var esc = S.esc, de = S.de, signed = S.signed, pct = S.pct, list = S.list;
  function lab(html, key) { return I ? I.label(html, key) : html; }

  var KEY = ['6 months', '12 months'];                              /* die Haltedauer des Nutzers: sechs Monate und länger */
  var LONG = ['6 months', '12 months', '24 months'];
  var SHORT = ['1 week', '2 weeks', '1 month', '2 months', '3 months'];
  var T_BOLD = 3;                                                   /* fett ab diesem t-Wert, wie T_MIN in screener/combos.py: bei über tausend Zeilen reicht 2 nicht */
  var MIN_N = 40;
  var TOP = 10;                                                     /* so viele Kombinationen je Haltedauer in der Bestenliste */
  var SMA_KEY = /^l_sma(\d+)(d|w)_(\d+)$/;

  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function num(x) { return de(x, 0); }
  function tag(code, label) { return '<span class="tag v-' + esc(code) + '">' + esc(label) + '</span>'; }
  function single(rows, key) { return rows.filter(function (r) { return r.size === 1 && !r.ladder && r.keys[0] === key; })[0] || null; }

  /* Ein Feld der Tabelle: Punkte über der Durchschnittsaktie, fett bei auffälligem t-Wert. */
  function cell(x) {
    if (!x || !isNum(x.excess)) return '<td class="dim">–</td>';
    var strong = isNum(x.t) && Math.abs(x.t) >= T_BOLD;
    return '<td class="num' + (strong ? ' strong' : '') + '" title="' + esc('t-value ' + de(x.t, 1) + ', z-score ' + de(x.z, 1) + ', ' + de(x.win, 0) + '% positive') + '">' + signed(x.excess, 1) + '</td>';
  }

  function signalTable(rows, hs) {
    var h = '<div class="tablewrap"><table class="study"><thead><tr><th class="name plain">Signal</th><th class="plain">' + lab('Cases', 'cb_cases') + '</th>' +
      hs.map(function (x) { return '<th class="plain">' + esc(x) + '</th>'; }).join('') + '</tr></thead><tbody>';
    rows.forEach(function (r) {
      h += '<tr><td class="name">' + esc(r.label) + '</td><td class="num">' + de(r.n, 0) + '</td>' + hs.map(function (x) { return cell((r.h || {})[x]); }).join('') + '</tr>';
    });
    return h + '</tbody></table></div>';
  }

  /* Abstand zum Durchschnitt, gestaffelt: Zeilen sind die sechs Durchschnitte, Spalten die Schwellen. */
  function ladderTable(rows, hz) {
    var avgs = [], depths = [], at = {};
    rows.forEach(function (r) {
      var m = r.ladder && r.size === 1 ? SMA_KEY.exec(r.keys[0]) : null;
      if (!m) return;
      var name = 'SMA ' + m[1] + (m[2] === 'd' ? ' days' : ' weeks'), d = parseInt(m[3], 10);
      if (avgs.indexOf(name) < 0) avgs.push(name);
      if (depths.indexOf(d) < 0) depths.push(d);
      at[name + '|' + d] = (r.h || {})[hz];
    });
    if (!avgs.length) return '';
    depths.sort(function (a, b) { return a - b; });
    var h = '<div class="tablewrap"><table class="study"><thead><tr><th class="name plain">Price is below the …</th>' + depths.map(function (d) { return '<th class="plain">from ' + d + '%</th>'; }).join('') + '</tr></thead><tbody>';
    avgs.forEach(function (a) {
      h += '<tr><td class="name">' + esc(a) + '</td>' + depths.map(function (d) {
        var x = at[a + '|' + d];
        return x && isNum(x.excess) ? '<td class="num' + (isNum(x.t) && Math.abs(x.t) >= T_BOLD ? ' strong' : '') + '">' + signed(x.excess, 1) + ' <span class="dim">(' + de(x.n, 0) + ')</span></td>' : '<td class="dim">–</td>';
      }).join('') + '</tr>';
    });
    return h + '</tbody></table></div>';
  }

  /* Was ein Signal gegenüber den Zufallstagen derselben Aktien leistet, und ob es mehr bringt als sein bester Baustein. */
  function verdictOf(r, hz) {
    if (r.robust && r.robust[hz]) return r.adds && r.adds[hz] ? ['gestuetzt', 'Adds value'] : r.sma ? ['hinweis', 'Distance carries it'] : ['hinweis', 'no added value'];
    return ['kein_vorteil', 'not confirmed'];
  }

  /* Die besten Kombinationen nach z. Kombinationen mit denselben Fällen und Zahlen zählen einmal, die kürzere zuerst (die Datei enthält sie
     teils doppelt, weil jede Kombination mit Mehrwert immer drin ist). */
  function topCombos(rows, hz) {
    var seen = {}, out = [];
    rows.filter(function (r) { return r.size >= 2 && r.h && r.h[hz] && r.h[hz].n >= MIN_N && isNum(r.h[hz].z); })
      .sort(function (a, b) { return b.h[hz].z - a.h[hz].z || a.size - b.size; })
      .forEach(function (r) {
        var x = r.h[hz], sig = x.n + '|' + x.excess + '|' + x.t;
        if (seen[sig]) return;
        seen[sig] = 1;
        out.push(r);
      });
    return out.slice(0, TOP);
  }

  function comboTable(rows, hz) {
    var best = topCombos(rows, hz);
    if (!best.length) return '';
    var h = '<div class="tablewrap"><table class="study"><thead><tr><th class="name plain">Combination</th><th class="plain">' + lab('Cases', 'cb_cases') + '</th><th class="plain">' + lab('Points', 'cb_points') +
      '</th><th class="plain">' + lab('Timing', 'cb_timing') + '</th><th class="plain">t-value</th><th class="plain">' + lab('Verdict', 'cb_verdict') + '</th></tr></thead><tbody>';
    best.forEach(function (r) {
      var x = r.h[hz], v = verdictOf(r, hz);
      var k = r.same && r.same[hz];
      h += '<tr><td class="name">' + esc(r.label) + (k ? ' <span class="dim">(' + (k === 1 ? 'one more combination hits' : k + ' more combinations hit') + ' the same cases)</span>' : '') + '</td><td class="num">' + de(x.n, 0) + '</td><td class="num">' + signed(x.excess, 1) + '</td><td class="num">' + signed(x.timing, 1) +
        '</td><td class="num">' + de(x.t, 1) + '</td><td>' + tag(v[0], v[1]) + '</td></tr>';
    });
    return h + '</tbody></table></div>';
  }

  /* Der beste Baustein einer Kombination für sich allein. */
  function bestPart(rows, r, hz) {
    var best = null;
    r.keys.forEach(function (k) {
      var s = single(rows, k), e = s && s.h && s.h[hz] ? s.h[hz].excess : null;
      if (isNum(e) && (!best || e > best.excess)) best = { excess: e, label: s.label };
    });
    return best;
  }

  /* Kombinationen mit Mehrwert, mit denselben Fällen und Zahlen zusammengefasst (etwa Hole »entsteht« und Hole im blauen Band). */
  function addsGroups(rows, hz) {
    var groups = [], by = {};
    rows.filter(function (r) { return r.size >= 2 && r.robust && r.robust[hz] && r.adds && r.adds[hz] && r.h && r.h[hz]; }).forEach(function (r) {
      var sig = r.h[hz].n + '|' + r.h[hz].excess;
      if (by[sig]) by[sig].also.push(r);
      else groups.push(by[sig] = { row: r, also: [] });
    });
    return groups;
  }

  function addsHtml(rows, hz) {
    var groups = addsGroups(rows, hz);
    if (!groups.length) {
      return '<p>After ' + esc(hz) + ' no combination beats its best single component once the entry is compared with the other days of the same sell-off.</p>';
    }
    return groups.map(function (g) {
      var r = g.row, x = r.h[hz], a = bestPart(rows, r, hz), ep = r.episode && r.episode[hz], t = '<div class="rule"><p class="rule-name"><b>' + esc(r.label) + '</b> ' + tag('gestuetzt', 'Adds value') + ' after ' + esc(hz) + '</p><p class="dim">' +
        de(x.n, 0) + ' cases: ' + signed(x.excess, 1) + ' points' + (a ? ', the best component alone ' + signed(a.excess, 1) + ' points (' + esc(a.label) + ')' : '') + '.';
      if (ep && isNum(ep.lift)) t += ' Against the other days of the same sell-off that leaves ' + signed(ep.lift, 1) + ' points (t-value ' + de(ep.t, 1) + ', ' + de(ep.n, 0) + ' phases)' + (isNum(ep.t) && ep.t < 3 ? ': an indication, not proof' : '') + '.';
      if (g.also.length) t += ' The same cases also result from: ' + esc(g.also.map(function (o) { return o.label; }).join('; ')) + '.';
      return t + '</p></div>';
    }).join('');
  }

  /* Ergebnis in Kürze: je Haltedauer eine Zeile, jede Zahl aus der Zusammenfassung des Laufs. */
  function briefLine(hz, s, rows) {
    if (!s) return '';
    var t = '<li><b>' + esc(hz) + ':</b> ';
    if (isNum(s.tested) && isNum(s.real_hits)) {
      t += num(s.real_hits) + ' of ' + num(s.tested) + ' rows are clearly above what the same stocks returned on random days';
      if (isNum(s.null_hits)) t += ' (chance alone would give on average ' + de(s.null_hits, 1) + ')';
      t += '. ';
    }
    t += 'Passing all checks at once: ' + num(s.robust) + ', of which ' + num(s.robust_combos) + ' combinations. ';
    if (s.robust_combos > 0) {
      var without = s.robust_combos_without_sma || 0;
      t += without === 0 ? 'All of these combinations include the distance to an average. ' : without === s.robust_combos ? 'None of them includes the distance to an average. ' : num(without) + ' of them work without the distance to an average. ';
    }
    var adds = addsGroups(rows, hz).map(function (g) { return g.row.label + (g.also.length ? ' (likewise with ' + g.also.map(function (o) { return o.label.split(' + ').pop(); }).join(', ') + ')' : ''); });
    t += adds.length ? 'Better than the best single component: ' + esc(adds.join('; ')) + '.' : 'None does better than its best single component.';
    return t + '</li>';
  }

  /* Gesicherte Vorteile ohne den Abstand zu einem Durchschnitt, lang- wie kurzfristig. */
  function plainLine(rows) {
    var plain = rows.filter(function (r) { return r.size === 1 && !r.sma; });
    var longRun = plain.filter(function (r) { return KEY.some(function (hz) { return r.robust && r.robust[hz]; }); }).map(function (r) { return r.label; });
    var short = [];
    plain.filter(function (r) { return !r.ladder; }).forEach(function (r) {
      SHORT.forEach(function (hz) {
        var x = (r.h || {})[hz];
        if (x && isNum(x.t) && x.t >= T_BOLD && x.excess > 0) short.push(r.label + ' (' + hz + ' ' + signed(x.excess, 1) + ')');
      });
    });
    var t = '<li><b>Without the distance to an average:</b> ';
    t += longRun.length ? 'After six or twelve months these pass all checks: ' + esc(list(longRun)) + '. ' : 'After six or twelve months no single signal passes all checks. ';
    t += short.length ? 'Short term (one week to three months) these stand out: ' + esc(list(short.slice(0, 6))) + (short.length > 6 ? ' and ' + (short.length - 6) + ' more' : '') + '.' : 'Short term (one week to three months) none shows a notable edge either.';
    return t + '</li>';
  }

  /* Wie viel vom Vorsprung der Abstands-Signale kommt aus Krisenerholungen? */
  function calmTable(rows) {
    var pick = rows.filter(function (r) { return r.size === 1 && r.sma && (!r.ladder || /_50$/.test(r.keys[0])) && KEY.some(function (hz) { return r.h && r.h[hz] && r.h[hz].calm; }); });
    if (!pick.length) return '';
    var h = '<div class="tablewrap"><table class="study"><thead><tr><th class="name plain" rowspan="2">Signal</th>' + KEY.map(function (hz) { return '<th class="plain" colspan="3">After ' + esc(hz) + '</th>'; }).join('') + '</tr><tr>' +
      KEY.map(function () { return '<th class="plain">Cases</th><th class="plain">of these outside crisis years</th><th class="plain">Points there</th>'; }).join('') + '</tr></thead><tbody>';
    pick.forEach(function (r) {
      h += '<tr><td class="name">' + esc(r.label) + '</td>' + KEY.map(function (hz) {
        var x = (r.h || {})[hz], c = x && x.calm;
        return c ? '<td class="num">' + de(x.n, 0) + '</td><td class="num">' + de(c.n, 0) + '</td><td class="num">' + signed(c.excess, 1) + '</td>' : '<td class="dim">–</td><td class="dim">–</td><td class="dim">–</td>';
      }).join('') + '</tr>';
    });
    return h + '</tbody></table></div>';
  }

  function crisisSentence(rows) {
    var r = single(rows, 'sma_d50'), x = r && r.h && r.h['12 months'], c = x && x.calm;
    if (!c || !isNum(x.n) || !isNum(c.n) || x.n <= 0) return '';
    return 'For prices 50% below one of the three daily averages, ' + de(x.n - c.n, 0) + ' of ' + de(x.n, 0) + ' cases (after twelve months) fall into the crisis years 2008/09 and 2020. Without them that leaves ' +
      de(c.n, 0) + ' cases with ' + signed(c.excess, 1) + ' points.';
  }

  function limits(r, rows) {
    var m = r.meta || {}, a = single(rows, 'sma_d50'), be = a && a.h && a.h['6 months'] ? a.h['6 months'].breakeven : null, be12 = a && a.h && a.h['12 months'] ? a.h['12 months'].breakeven : null;
    return [
      ['Current index members only.', 'Companies that left the index or failed are missing. That flatters every rule that buys fallen stocks, and more so the longer the holding period.' +
        (isNum(be) && isNum(be12) ? ' For prices 50% below a daily average, the edge would be gone if ' + pct(be) + ' (after 6 months) or ' + pct(be12) + ' (after 12 months) of the cases had been a total loss.' : '')],
      ['A few crises carry the result.', 'Large distances occur almost only in 2008/09 and 2020. “Positive in every period” therefore really means: in two recoveries. See the table of crisis years.'],
      ['Many attempts.', 'The study tested ' + num(m.n_rows) + ' rows. With that many tests, chance alone produces some hits, so the random test applies and only a t-value of ' + T_BOLD + ' or more counts as notable. Many rows are also variations of the same pattern, not independent findings.'],
      ['Terms.', '“Volume hole” means the hole signals (forming, S1). The indicator’s gray “volume gap” is not rebuilt in the screener and therefore untested. “Red bars below half” means that less than half of the volume lies clearly below the price; this is true on about half of all days and is hardly a filter. Downtrend and uptrend: price below the falling or above the rising 200-day average. The distance component in combinations means: any of the three averages (50, 100 or 200).'],
      ['Fundamentals only since 2013.', 'Fair value and quality score therefore cover a shorter period. Analyst estimates are not available for the past.'],
      ['No costs, no taxes.', 'All figures are returns before trading costs. Purchases are made at the open on the day after the signal.'],
      ['The past.', 'No result here tells you what will happen next. Not investment advice.']
    ];
  }

  function html(r) {
    if (!r || !r.rows || !r.rows.length) return '<div class="empty"><p>The combination study is missing.</p><p>It is created in the repository under “Actions” by the “Backtest” workflow.</p></div>';
    var m = r.meta || {}, rows = r.rows, y0 = String(m.start || m.from || '').slice(0, 4), y1 = String(m.to || '').slice(0, 4), sum = r.summary || {};
    var h = '<div class="page"><h2>Signal combinations</h2>';
    h += '<p class="lead">What does a signal achieve on its own, what does a combination achieve, and after which holding period? The study tested ' + num(m.n_atoms) + ' components, on their own, in pairs and in threes (' + num(m.n_rows) + ' rows), on ' + num(m.n_tickers) +
      ' stocks of today’s S&amp;P 500 from ' + esc(y0) + ' to ' + esc(y1) + '. The benchmark is the average stock over the same days. All figures are ' + lab('Points', 'cb_points') + ' above it, before costs. Purchases are made at the open on the day after the signal. Holding periods of six months and longer come first, short periods are an extra.</p>';

    h += '<h3>Results in brief</h3><ul class="findings">' + KEY.map(function (hz) { return briefLine(hz, sum[hz], rows); }).join('') + plainLine(rows) + '</ul>';
    h += '<p class="note">' + lab('Random test', 'cb_null') + ': the same triggers with returns shifted in time. A signal only counts if it is clearly above what the same stocks returned on random days.</p>';

    var singles = rows.filter(function (r) { return r.size === 1 && !r.ladder; });
    h += '<h3>The individual signals</h3><p class="note">Excess return over the average stock in percentage points, each signal bought on its own and held for a fixed time. Bold: t-value from ' + T_BOLD + '.</p>';
    h += '<h4>After six months and longer</h4>' + signalTable(singles, LONG.filter(function (x) { return m.horizons && x in m.horizons; }));
    h += '<h4>Short term</h4>' + signalTable(singles, SHORT.filter(function (x) { return m.horizons && x in m.horizons; }));

    var ladders = KEY.map(function (hz) { var t = ladderTable(rows, hz); return t ? '<h4>After ' + esc(hz) + '</h4>' + t : ''; }).join('');
    if (ladders) h += '<h3>How far below the average?</h3><p class="note">Excess return in percentage points, number of cases in brackets. The first day on which the price is this far below the average counts. A large part of this is higher market risk and survivorship bias.</p>' + ladders;
    var other = rows.filter(function (r) { return r.ladder && r.size === 1 && !r.sma; });
    if (other.length) h += '<h3>Other thresholds</h3><p class="note">Fair value, quality score and red bars with stricter and looser limits.</p>' + signalTable(other, LONG.filter(function (x) { return m.horizons && x in m.horizons; }));

    h += '<h3>Combinations</h3><p class="note">The ten best per holding period, ranked by ' + lab('Timing', 'cb_timing') + ' (z-score of the random test). ' + lab('Verdict', 'cb_verdict') + ': “Adds value” means each component does better with the others than without them. “Distance carries it” means the edge comes from the distance to the average and the other components change nothing.</p>';
    KEY.forEach(function (hz) {
      var t = comboTable(rows, hz);
      if (t) h += '<h4>After ' + esc(hz) + '</h4>' + t;
    });

    h += '<h3>Does a combination really do better?</h3>' + KEY.map(function (hz) { return '<h4>After ' + esc(hz) + '</h4>' + addsHtml(rows, hz); }).join('');
    h += '<p class="note">Many components only appear weeks after the drop. The combination then buys later and closer to the low. That is why each combination is compared with the other days of the same sell-off, not just with other stocks.</p>';

    var calm = calmTable(rows);
    if (calm) h += '<h3>How much comes from crisis recoveries?</h3><p class="note">' + esc(crisisSentence(rows)) + ' For the distance signals the table shows all cases, the cases outside 2008/09 and 2020, and their excess return.</p>' + calm;

    h += '<h3>Limits of this study</h3><ul class="limits">' + limits(r, rows).map(function (l) { return '<li><b>' + esc(l[0]) + '</b> ' + esc(l[1]) + '</li>'; }).join('') + '</ul>';
    return h + '<p class="note">Calculated on: ' + esc(m.generated_at || '–') + '. The best rows are also in the summary of the “Backtest” workflow on GitHub; all ' + num(m.n_rows) + ' can be calculated locally with the command in the README.</p></div>';
  }

  return { html: html, cell: cell, signalTable: signalTable, ladderTable: ladderTable, comboTable: comboTable, topCombos: topCombos, verdictOf: verdictOf, bestPart: bestPart,
    addsGroups: addsGroups, addsHtml: addsHtml, briefLine: briefLine, plainLine: plainLine, calmTable: calmTable, crisisSentence: crisisSentence, limits: limits };
});
