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

  var KEY = ['6 Monate', '12 Monate'];                              /* die Haltedauer des Nutzers: sechs Monate und länger */
  var LONG = ['6 Monate', '12 Monate', '24 Monate'];
  var SHORT = ['1 Woche', '2 Wochen', '1 Monat', '2 Monate', '3 Monate'];
  var T_BOLD = 3;                                                   /* fett ab diesem t-Wert, wie T_MIN in screener/combos.py: bei über tausend Zeilen reicht 2 nicht */
  var MIN_N = 40;
  var TOP = 10;                                                     /* so viele Kombinationen je Haltedauer in der Bestenliste */
  var SMA_KEY = /^l_sma(\d+)(d|w)_(\d+)$/;

  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function num(x) { return de(x, 0); }
  function after(h) { return h.replace(/Monate$/, 'Monaten'); }       /* »nach 6 Monaten« */
  function tag(code, label) { return '<span class="tag v-' + esc(code) + '">' + esc(label) + '</span>'; }
  function single(rows, key) { return rows.filter(function (r) { return r.size === 1 && !r.ladder && r.keys[0] === key; })[0] || null; }

  /* Ein Feld der Tabelle: Punkte über der Durchschnittsaktie, fett bei auffälligem t-Wert. */
  function cell(x) {
    if (!x || !isNum(x.excess)) return '<td class="dim">–</td>';
    var strong = isNum(x.t) && Math.abs(x.t) >= T_BOLD;
    return '<td class="num' + (strong ? ' strong' : '') + '" title="' + esc('t-Wert ' + de(x.t, 1) + ', z-Wert ' + de(x.z, 1) + ', ' + de(x.win, 0) + ' % im Plus') + '">' + signed(x.excess, 1) + '</td>';
  }

  function signalTable(rows, hs) {
    var h = '<div class="tablewrap"><table class="study"><thead><tr><th class="name plain">Signal</th><th class="plain">' + lab('Fälle', 'cb_cases') + '</th>' +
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
      var name = 'SMA ' + m[1] + (m[2] === 'd' ? ' Tage' : ' Wochen'), d = parseInt(m[3], 10);
      if (avgs.indexOf(name) < 0) avgs.push(name);
      if (depths.indexOf(d) < 0) depths.push(d);
      at[name + '|' + d] = (r.h || {})[hz];
    });
    if (!avgs.length) return '';
    depths.sort(function (a, b) { return a - b; });
    var h = '<div class="tablewrap"><table class="study"><thead><tr><th class="name plain">Kurs liegt unter dem …</th>' + depths.map(function (d) { return '<th class="plain">ab ' + d + ' %</th>'; }).join('') + '</tr></thead><tbody>';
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
    if (r.robust && r.robust[hz]) return r.adds && r.adds[hz] ? ['gestuetzt', 'Mehrwert'] : r.sma ? ['hinweis', 'Abstand trägt'] : ['hinweis', 'ohne Mehrwert'];
    return ['kein_vorteil', 'nicht gesichert'];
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
    var h = '<div class="tablewrap"><table class="study"><thead><tr><th class="name plain">Kombination</th><th class="plain">' + lab('Fälle', 'cb_cases') + '</th><th class="plain">' + lab('Punkte', 'cb_points') +
      '</th><th class="plain">' + lab('Zeitpunkt', 'cb_timing') + '</th><th class="plain">t-Wert</th><th class="plain">' + lab('Urteil', 'cb_verdict') + '</th></tr></thead><tbody>';
    best.forEach(function (r) {
      var x = r.h[hz], v = verdictOf(r, hz);
      var k = r.same && r.same[hz];
      h += '<tr><td class="name">' + esc(r.label) + (k ? ' <span class="dim">(' + (k === 1 ? 'eine weitere Kombination trifft' : k + ' weitere Kombinationen treffen') + ' dieselben Fälle)</span>' : '') + '</td><td class="num">' + de(x.n, 0) + '</td><td class="num">' + signed(x.excess, 1) + '</td><td class="num">' + signed(x.timing, 1) +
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
      return '<p>Nach ' + esc(after(hz)) + ' bringt keine Kombination mehr als ihr bester Baustein allein, wenn man den Einstieg mit den übrigen Tagen derselben Absturzphase vergleicht.</p>';
    }
    return groups.map(function (g) {
      var r = g.row, x = r.h[hz], a = bestPart(rows, r, hz), ep = r.episode && r.episode[hz], t = '<div class="rule"><p class="rule-name"><b>' + esc(r.label) + '</b> ' + tag('gestuetzt', 'Mehrwert') + ' nach ' + esc(after(hz)) + '</p><p class="dim">' +
        de(x.n, 0) + ' Fälle: ' + signed(x.excess, 1) + ' Punkte' + (a ? ', der beste Baustein allein ' + signed(a.excess, 1) + ' Punkte (' + esc(a.label) + ')' : '') + '.';
      if (ep && isNum(ep.lift)) t += ' Gegen die übrigen Tage derselben Absturzphase bleiben ' + signed(ep.lift, 1) + ' Punkte (t-Wert ' + de(ep.t, 1) + ', ' + de(ep.n, 0) + ' Phasen)' + (isNum(ep.t) && ep.t < 3 ? ': ein Hinweis, kein Beweis' : '') + '.';
      if (g.also.length) t += ' Dieselben Fälle ergeben sich mit: ' + esc(g.also.map(function (o) { return o.label; }).join('; ')) + '.';
      return t + '</p></div>';
    }).join('');
  }

  /* Ergebnis in Kürze: je Haltedauer eine Zeile, jede Zahl aus der Zusammenfassung des Laufs. */
  function briefLine(hz, s, rows) {
    if (!s) return '';
    var t = '<li><b>' + esc(hz) + ':</b> ';
    if (isNum(s.tested) && isNum(s.real_hits)) {
      t += num(s.real_hits) + ' von ' + num(s.tested) + ' Zeilen liegen klar über dem, was dieselben Aktien an Zufallstagen brachten';
      if (isNum(s.null_hits)) t += ' (der Zufall allein ergäbe im Schnitt ' + de(s.null_hits, 1) + ')';
      t += '. ';
    }
    t += 'Alle Prüfungen zugleich bestehen ' + num(s.robust) + ', davon ' + num(s.robust_combos) + ' Kombinationen. ';
    if (s.robust_combos > 0) {
      var without = s.robust_combos_without_sma || 0;
      t += without === 0 ? 'Alle diese Kombinationen enthalten den Abstand zu einem Durchschnitt. ' : without === s.robust_combos ? 'Keine davon enthält den Abstand zu einem Durchschnitt. ' : num(without) + ' davon kommen ohne den Abstand zu einem Durchschnitt aus. ';
    }
    var adds = addsGroups(rows, hz).map(function (g) { return g.row.label + (g.also.length ? ' (ebenso mit ' + g.also.map(function (o) { return o.label.split(' + ').pop(); }).join(', ') + ')' : ''); });
    t += adds.length ? 'Mehr als der beste Baustein allein bringt: ' + esc(adds.join('; ')) + '.' : 'Mehr als ihr bester Baustein allein bringt keine.';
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
    var t = '<li><b>Ohne den Abstand zu einem Durchschnitt:</b> ';
    t += longRun.length ? 'Nach sechs oder zwölf Monaten besteht ' + esc(list(longRun)) + '. ' : 'Nach sechs oder zwölf Monaten besteht kein Einzelsignal alle Prüfungen. ';
    t += short.length ? 'Kurzfristig (eine Woche bis drei Monate) fällt auf: ' + esc(list(short.slice(0, 6))) + (short.length > 6 ? ' und ' + (short.length - 6) + ' weitere' : '') + '.' : 'Auch kurzfristig (eine Woche bis drei Monate) zeigt keines einen auffälligen Vorsprung.';
    return t + '</li>';
  }

  /* Wie viel vom Vorsprung der Abstands-Signale kommt aus Krisenerholungen? */
  function calmTable(rows) {
    var pick = rows.filter(function (r) { return r.size === 1 && r.sma && (!r.ladder || /_50$/.test(r.keys[0])) && KEY.some(function (hz) { return r.h && r.h[hz] && r.h[hz].calm; }); });
    if (!pick.length) return '';
    var h = '<div class="tablewrap"><table class="study"><thead><tr><th class="name plain" rowspan="2">Signal</th>' + KEY.map(function (hz) { return '<th class="plain" colspan="3">nach ' + esc(after(hz)) + '</th>'; }).join('') + '</tr><tr>' +
      KEY.map(function () { return '<th class="plain">Fälle</th><th class="plain">davon ohne Krisenjahre</th><th class="plain">Punkte dort</th>'; }).join('') + '</tr></thead><tbody>';
    pick.forEach(function (r) {
      h += '<tr><td class="name">' + esc(r.label) + '</td>' + KEY.map(function (hz) {
        var x = (r.h || {})[hz], c = x && x.calm;
        return c ? '<td class="num">' + de(x.n, 0) + '</td><td class="num">' + de(c.n, 0) + '</td><td class="num">' + signed(c.excess, 1) + '</td>' : '<td class="dim">–</td><td class="dim">–</td><td class="dim">–</td>';
      }).join('') + '</tr>';
    });
    return h + '</tbody></table></div>';
  }

  function crisisSentence(rows) {
    var r = single(rows, 'sma_d50'), x = r && r.h && r.h['12 Monate'], c = x && x.calm;
    if (!c || !isNum(x.n) || !isNum(c.n) || x.n <= 0) return '';
    return 'Beim Abstand von 50 % unter einem der drei Tages-Durchschnitte liegen ' + de(x.n - c.n, 0) + ' von ' + de(x.n, 0) + ' Fällen (nach zwölf Monaten) in den Krisenjahren 2008/09 und 2020. Ohne sie bleiben ' +
      de(c.n, 0) + ' Fälle mit ' + signed(c.excess, 1) + ' Punkten.';
  }

  function limits(r, rows) {
    var m = r.meta || {}, a = single(rows, 'sma_d50'), be = a && a.h && a.h['6 Monate'] ? a.h['6 Monate'].breakeven : null, be12 = a && a.h && a.h['12 Monate'] ? a.h['12 Monate'].breakeven : null;
    return [
      ['Nur heutige Indexmitglieder.', 'Firmen, die ausgeschieden oder untergegangen sind, fehlen. Das schönt jede Regel, die gefallene Aktien kauft, und je länger die Haltedauer, desto mehr.' +
        (isNum(be) && isNum(be12) ? ' Beim Abstand von 50 % unter einem Tages-Durchschnitt wäre der Vorsprung weg, wenn ' + pct(be) + ' (nach 6 Monaten) beziehungsweise ' + pct(be12) + ' (nach 12 Monaten) der Fälle ein Totalverlust gewesen wären.' : '')],
      ['Wenige Krisen tragen das Ergebnis.', 'Tiefe Abstände entstehen fast nur 2008/09 und 2020. „In jedem Zeitabschnitt positiv“ heißt deshalb praktisch: in zwei Erholungen. Siehe die Tabelle der Krisenjahre.'],
      ['Viele Versuche.', 'Geprüft wurden ' + num(m.n_rows) + ' Zeilen. Bei so vielen Tests liefert der Zufall allein einzelne Treffer, deshalb gilt die Zufallsprobe und erst ein t-Wert ab ' + T_BOLD + ' als auffällig. Außerdem sind viele Zeilen Varianten desselben Musters, keine unabhängigen Funde.'],
      ['Begriffe.', '„Volume Hole“ sind die Hole-Signale (entsteht, S1). Die graue „Volumenlücke“ des Indikators ist im Screener nicht nachgebaut und deshalb ungetestet. „Rote Balken unter der Hälfte“ heißt: Weniger als die Hälfte des Volumens liegt klar unter dem Kurs; das trifft an gut der Hälfte aller Tage zu und ist kaum ein Filter. Abwärts- und Aufwärtstrend: Kurs unter dem fallenden beziehungsweise über dem steigenden 200-Tage-Schnitt. Der Abstands-Baustein in Kombinationen heißt: einer der drei Durchschnitte (50, 100 oder 200).'],
      ['Bilanzdaten erst ab 2013.', 'Fair Value und Qualitätsscore laufen deshalb kürzer. Analystenschätzungen gibt es nicht rückwirkend.'],
      ['Ohne Kosten, ohne Steuern.', 'Alle Zahlen sind Renditen vor Handelskosten. Gekauft wird zur Eröffnung des Tages nach dem Signal.'],
      ['Vergangenheit.', 'Kein Ergebnis hier sagt, was künftig geschieht. Keine Anlageberatung.']
    ];
  }

  function html(r) {
    if (!r || !r.rows || !r.rows.length) return '<div class="empty"><p>Die Kombinationsstudie fehlt.</p><p>Sie entsteht im Repository unter „Actions“ mit dem Workflow „Backtest“.</p></div>';
    var m = r.meta || {}, rows = r.rows, y0 = String(m.start || m.from || '').slice(0, 4), y1 = String(m.to || '').slice(0, 4), sum = r.summary || {};
    var h = '<div class="page"><h2>Kombinationen von Signalen</h2>';
    h += '<p class="lead">Was bringt ein Signal allein, was bringt eine Kombination, und nach welcher Haltedauer? Geprüft wurden ' + num(m.n_atoms) + ' Bausteine, einzeln, als Paar und als Dreier (' + num(m.n_rows) + ' Zeilen), an ' + num(m.n_tickers) +
      ' Aktien des heutigen S&amp;P 500 von ' + esc(y0) + ' bis ' + esc(y1) + '. Maßstab ist die Durchschnittsaktie über dieselben Tage. Alle Zahlen sind ' + lab('Punkte', 'cb_points') + ' darüber, vor Kosten. Gekauft wird zur Eröffnung des Tages nach dem Signal. Die Haltedauer von sechs Monaten und länger steht vorn, kurze Zeiträume kommen als Zusatz.</p>';

    h += '<h3>Ergebnis in Kürze</h3><ul class="findings">' + KEY.map(function (hz) { return briefLine(hz, sum[hz], rows); }).join('') + plainLine(rows) + '</ul>';
    h += '<p class="note">' + lab('Zufallsprobe', 'cb_null') + ': dieselben Auslöser mit zeitlich verschobenen Renditen. Ein Signal zählt nur, wenn es klar über dem liegt, was dieselben Aktien an Zufallstagen brachten.</p>';

    var singles = rows.filter(function (r) { return r.size === 1 && !r.ladder; });
    h += '<h3>Die einzelnen Signale</h3><p class="note">Mehrrendite gegenüber der Durchschnittsaktie in Prozentpunkten, jedes Signal für sich gekauft und fest gehalten. Fett: t-Wert ab ' + T_BOLD + '.</p>';
    h += '<h4>Nach sechs Monaten und länger</h4>' + signalTable(singles, LONG.filter(function (x) { return m.horizons && x in m.horizons; }));
    h += '<h4>Kurzfristig</h4>' + signalTable(singles, SHORT.filter(function (x) { return m.horizons && x in m.horizons; }));

    var ladders = KEY.map(function (hz) { var t = ladderTable(rows, hz); return t ? '<h4>Nach ' + esc(after(hz)) + '</h4>' + t : ''; }).join('');
    if (ladders) h += '<h3>Wie tief unter dem Durchschnitt?</h3><p class="note">Mehrrendite in Prozentpunkten, in Klammern die Zahl der Fälle. Gezählt wird der erste Tag, an dem der Kurs so weit unter dem jeweiligen Durchschnitt liegt. Ein großer Teil davon ist höheres Marktrisiko und der Überlebenden-Effekt.</p>' + ladders;
    var other = rows.filter(function (r) { return r.ladder && r.size === 1 && !r.sma; });
    if (other.length) h += '<h3>Andere Schwellen</h3><p class="note">Fair Value, Qualitätsscore und rote Balken mit strengeren und lockereren Grenzen.</p>' + signalTable(other, LONG.filter(function (x) { return m.horizons && x in m.horizons; }));

    h += '<h3>Kombinationen</h3><p class="note">Die zehn besten je Haltedauer, gereiht nach ' + lab('Zeitpunkt', 'cb_timing') + ' (z-Wert der Zufallsprobe). ' + lab('Urteil', 'cb_verdict') + ': „Mehrwert“ heißt, jeder Baustein bringt mit den anderen mehr als ohne sie. „Abstand trägt“ heißt, der Vorsprung stammt vom Abstand zum Durchschnitt, die anderen Bausteine ändern nichts.</p>';
    KEY.forEach(function (hz) {
      var t = comboTable(rows, hz);
      if (t) h += '<h4>Nach ' + esc(after(hz)) + '</h4>' + t;
    });

    h += '<h3>Bringt eine Kombination wirklich mehr?</h3>' + KEY.map(function (hz) { return '<h4>Nach ' + esc(after(hz)) + '</h4>' + addsHtml(rows, hz); }).join('');
    h += '<p class="note">Viele Bausteine melden sich erst Wochen nach dem Absturz. Die Kombination steigt dann später und damit näher am Tief ein. Deshalb wird jede Kombination mit den übrigen Tagen derselben Absturzphase verglichen, nicht nur mit anderen Aktien.</p>';

    var calm = calmTable(rows);
    if (calm) h += '<h3>Wie viel kommt aus Krisenerholungen?</h3><p class="note">' + esc(crisisSentence(rows)) + ' Die Tabelle zeigt für die Abstands-Signale die Fälle insgesamt, die Fälle außerhalb von 2008/09 und 2020 und deren Mehrrendite.</p>' + calm;

    h += '<h3>Grenzen dieser Studie</h3><ul class="limits">' + limits(r, rows).map(function (l) { return '<li><b>' + esc(l[0]) + '</b> ' + esc(l[1]) + '</li>'; }).join('') + '</ul>';
    return h + '<p class="note">Stand der Rechnung: ' + esc(m.generated_at || '–') + '. Die besten Zeilen stehen auch in der Zusammenfassung des Workflows „Backtest“ auf GitHub, alle ' + num(m.n_rows) + ' rechnet der Befehl aus der README lokal aus.</p></div>';
  }

  return { html: html, cell: cell, signalTable: signalTable, ladderTable: ladderTable, comboTable: comboTable, topCombos: topCombos, verdictOf: verdictOf, bestPart: bestPart,
    addsGroups: addsGroups, addsHtml: addsHtml, briefLine: briefLine, plainLine: plainLine, calmTable: calmTable, crisisSentence: crisisSentence, limits: limits };
});
