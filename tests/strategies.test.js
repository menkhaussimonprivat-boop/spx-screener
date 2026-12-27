/* Textbausteine der Seiten Geprüfte Regeln und Backtest. Aufruf: node --test tests/ */
const test = require('node:test');
const assert = require('node:assert');
const X = require('../docs/strategies.js');

const NB = '\u00a0';
const setup = { key: 'lt_any50', name: 'Regel A', kind: 'lang', kind_label: 'Langfristig', hold: '12 Monate', rule: 'Kauf, sobald …', verdict: 'hinweis', verdict_label: 'Hinweis',
  from: '2006', to: '2026', n_trades: 144, avg: 37.4, excess: 17.9, win: 69, p10: -26.5, t: 3.4, alpha: 12.3, alpha_t: 1.8, beta: 1.28, breakeven: 13 };
const item = { ticker: 'AB<C', name: 'Firma & <Co>', sector: 'Tech', price: 1271.94, dist200: -52.1, quality: 9, q_n: 10, fpe1: 11.8, upside: 14, days_ago: 4, date: '2026-11-20', since: 0.6,
  new: false, setups: [{ key: 'lt_any50', date: '2026-11-20', days_ago: 4, dist: -52.1, what: '200-Wochen-Schnitt' }] };
const cand = { v: 1, date: '2026-11-27', window: 10, market: { dd_avg: -17.2, panic: false }, setups: [setup], items: [item, Object.assign({}, item, { ticker: 'NEU', new: true, days_ago: 0 })],
  near: [{ ticker: 'NAH', name: 'Nahe AG', key: 'lt_any50', gap: 0.5, dist: -49.5, what: '50-Wochen-Schnitt', trigger: -50, quality: 4, q_n: 10 }], n_new: 1, n_active: 2 };

test('Zahlen in deutscher Schreibweise', () => {
  assert.strictEqual(X.de(5123.456, 2), '5.123,46');
  assert.strictEqual(X.de(-0.04, 1), '0,0');                    // keine »−0,0«
  assert.strictEqual(X.signed(17.94, 1), '+17,9');
  assert.strictEqual(X.signed(-4.04, 1), '−4,0');
  assert.strictEqual(X.pct(-52.3), '52' + NB + '%');
  assert.strictEqual(X.pct(13.9, 0, true), '+14' + NB + '%');
  assert.strictEqual(X.de(null), '–');
  assert.strictEqual(X.deDate('2026-11-27'), '27.11.2026');
  assert.strictEqual(X.deDate('2026-11-27', true), '27.11.');
  assert.strictEqual(X.list(['a', 'b', 'c']), 'a, b und c');
  assert.strictEqual(X.daysText(0), 'heute');
  assert.strictEqual(X.daysText(1), 'seit 1 Handelstag');
});

test('Marktlage in einem Wort', () => {
  assert.strictEqual(X.marketWord({ dd_avg: -5, panic: false }), 'ruhig');
  assert.strictEqual(X.marketWord({ dd_avg: -17, panic: false }), 'angespannt');
  assert.strictEqual(X.marketWord({ dd_avg: -25, panic: true }), 'Panik');
  assert.strictEqual(X.marketWord(null), '–');
});

test('Satz zur Regel nennt Vorteil, Marktrisiko und Verluste', () => {
  const s = X.ruleSentence(setup);
  assert.match(s, /144 Käufe von 2006 bis 2026/);
  assert.match(s, /18 Prozentpunkte mehr/);
  assert.match(s, /1,3-mal so stark/);
  assert.match(s, /bleiben 12 Punkte, statistisch nicht gesichert/);
  assert.match(s, /31\u00a0% der Käufe endeten im Minus/);
  assert.match(X.ruleSentence(Object.assign({}, setup, { alpha_t: 2.6 })), /auch das ist statistisch auffällig/);
  assert.strictEqual(X.ruleSentence({}), '');
  const flat = X.ruleSentence(Object.assign({}, setup, { excess: 0.3, alpha: 0.3, beta: 1.0 }));
  assert.match(flat, /etwa so viel wie die Durchschnittsaktie/);
  assert.doesNotMatch(flat, /Marktrisiko/);
  assert.match(X.ruleSentence(Object.assign({}, setup, { excess: -2.3 })), /2 Prozentpunkte weniger als/);
  assert.match(X.survivorSentence(13), /13\u00a0% aller Fälle ein Totalverlust/);
  assert.strictEqual(X.survivorSentence(null), '');
});

test('Kandidatenseite: Gruppen, maskierte Namen, Hinweis bei altem Stand', () => {
  const h = X.candidatesHtml(cand, '2026-11-27');
  assert.ok(h.indexOf('data-info="cand_new"') > 0 && h.indexOf('data-info="cand_new"') < h.indexOf('data-info="cand_active"') && h.indexOf('data-info="cand_active"') < h.indexOf('data-info="cand_near"'));
  assert.ok(h.indexOf('data-t="NEU"') < h.indexOf('data-t="AB&lt;C"'));                 // Neues steht vor dem, was schon länger dabei ist
  assert.ok(h.includes('data-t="AB&lt;C"') && h.includes('Firma &amp; &lt;Co&gt;') && !h.includes('<Co>'));
  assert.ok(h.includes('seit 4 Handelstagen, seither +1'));
  assert.ok(h.includes('49,5' + NB + '% unter dem 50-Wochen-Schnitt, Auslöser bei 50' + NB + '%'));
  assert.ok(h.includes('data-view="backtest"'));
  assert.ok(!h.includes('Die Kandidaten stammen vom'));
  assert.ok(X.candidatesHtml(cand, '2026-11-30').includes('Die Kandidaten stammen vom 27.11.2026'));
  assert.ok(X.candidatesHtml(null).includes('Noch keine Kandidaten'));
  assert.ok(X.candidatesHtml(Object.assign({}, cand, { mail: 'gesendet an 1 Empfänger' })).includes('E-Mail zu diesem Lauf: gesendet an 1 Empfänger.'));
  assert.ok(!X.candidatesHtml(Object.assign({}, cand, { mail: 'nicht eingerichtet (Secrets SMTP_USER und SMTP_PASSWORD fehlen)' })).includes('E-Mail'));   // geht nur den Betreiber etwas an
  assert.ok(!h.includes('usätzlich aufgenommen'));
  const none = X.candidatesHtml({ date: '2026-11-27', window: 10, setups: [setup], items: [], near: [] });
  assert.ok(none.includes('Heute löst keine Regel aus'));
});

const strat = (key, code, extra) => Object.assign({ key, name: 'Regel ' + key, kind: 'lang', rule: 'Regeltext', start: '2006-01-03', end: '2026-11-27', n_trades: 100, exposure: 34, hold: '12 Monate',
  group: 'Durchschnitte', stats: { cagr: 10.9, maxdd: -55 }, verdict: { code, label: code, feeds: code === 'hinweis' }, curve: [1, 0.6, 2, 8.7],
  trades: { excess: 17.9, t: 3.4, alpha: 12.3, alpha_t: 1.8, beta: 1.28, win: 69, avg: 37.4, days: 239, p10: -26, worst: -96, beat: 58, periods: [{ name: '2006–2012', n: 43, excess: 6.4 }] } }, extra || {});
const report = { meta: { n_strategies: 2, n_tickers: 499, start: '2006-01-03', to: '2026-11-27', max_pos: 20, cost_pct: 0.15, horizons: ['1 Monat', '12 Monate'] },
  bench: { '2006-01-03': { t: [13151, 14000, 17000, 20000], ew: [1, 0.5, 4, 14.1], spy: [1, 0.55, 3, 8.4], ew_stats: { cagr: 13.5, maxdd: -52 } } },
  strategies: [strat('a', 'hinweis', { stress: { delay: [{ days: 5, excess: 24.1 }], breakeven_loss_share: 13 } }), strat('b', 'schadet'), strat('c', 'kein_vorteil', { kind: 'kontrolle' })],
  signals: [{ code: 'vh_s1_d', label: 'S1 <Tag>', n: 20390, h: { '1 Monat': { excess: 0.04, t: 0.6, win: 58 }, '12 Monate': { excess: -3.2, t: -2.5, win: 68 } } }],
  levels: [{ avg: '200-Wochen-Schnitt', pct: 50, n: 288, h: { '12 Monate': { excess: 26.6, t: 2.6, n: 280 } } }] };

test('Zeile einer Aktie: gezeichnet wird sie von der Seite, ohne Daten der Aktienliste als einfache Zeile', () => {
  const seen = [];
  const h = X.candidatesHtml(cand, '2026-11-27', (it, more) => { seen.push(it.ticker); return it.ticker === 'NEU' ? '<i>gezeichnet ' + more + '</i>' : null; });
  assert.deepStrictEqual(seen, ['NEU', 'AB<C', 'NAH']);
  assert.ok(h.includes('<i>gezeichnet <span class="why"><span class="new">Neu</span>Regel A <span class="tag v-hinweis">Hinweis</span>'));
  assert.ok(h.includes('class="srow bare" data-t="AB&lt;C"') && !h.includes('data-t="NEU"'));
});

test('kein Knopf zum Backtest, solange dessen Seite ausgeblendet ist', () => {
  assert.ok(X.candidatesHtml(cand, '2026-11-27').includes('data-view="backtest"'));
  assert.ok(!X.candidatesHtml(cand, '2026-11-27', null, true).includes('data-view='));
});

test('Zusätzlich aufgenommene Regel: Kandidaten trotz Urteil, ehrlich beschriftet', () => {
  const div = Object.assign({}, setup, { key: 'lt_div_w', name: 'RSI-Divergenz (Woche)', hold: '6 Monate', verdict: 'kein_vorteil', verdict_label: 'Kein Vorteil',
    chosen: true, excess: 0.3, alpha: 0.3, beta: 1.0, avg: 7.6, breakeven: null });
  const it = { ticker: 'DIV', name: 'Divergenz AG', price: 50, dist200: 12.4, rsi_w: 41.6, quality: 7, q_n: 10, days_ago: 0, date: '2026-11-27', since: 0, new: true,
    setups: [{ key: 'lt_div_w', date: '2026-11-27', days_ago: 0, dist: null, what: '' }] };
  const h = X.candidatesHtml({ date: '2026-11-27', window: 10, market: null, setups: [setup, div], items: [it, item], near: [] }, '2026-11-27');
  assert.ok(h.includes('eine von 2 Regeln ausgelöst hat'));
  assert.ok(h.includes('Regeln mit <span class="tag v-hinweis">Hinweis</span> lagen im Backtest vor der Durchschnittsaktie. Die übrigen sind zusätzlich aufgenommen'));
  assert.ok(h.includes('<em>Wochen-RSI</em> 42') && h.includes('<em>200-Wochen-Schnitt</em> +12'));
  assert.ok(h.includes('RSI-Divergenz (Woche) <em>am 27.11.</em>'));                       // ohne Zeichen: kein Vorteil im Test
  assert.ok(h.includes('<span class="tag v-kein_vorteil">Kein Vorteil</span>'));            // bei der Regel selbst steht das Urteil
  assert.ok(h.includes('Zusätzlich aufgenommen, unabhängig vom Urteil des Backtests.'));
  assert.strictEqual(h.split('<em>Wochen-RSI</em>').length, 2);              // nur bei der Regel ohne Abstand zu einem Durchschnitt
  const b = X.backtestHtml(report, ['b', 'a']);
  assert.ok(b.includes('Kandidaten liefern: Regel a. Zusätzlich aufgenommen, unabhängig vom Urteil: Regel b.'));
  assert.ok(b.includes('Sie liefert trotzdem Kandidaten: zusätzlich aufgenommen, unabhängig vom Urteil.'));
  assert.ok(!X.backtestHtml(report).includes('usätzlich aufgenommen'));
});

test('Backtestseite: Regeln nach Ergebnis geordnet, lange Aufzählungen als Zahl', () => {
  const many = 'cdefghi'.split('').map((k, i) => strat(k, 'kein_vorteil', { trades: { excess: i - 3 } }));
  const h = X.backtestHtml(Object.assign({}, report, { strategies: [strat('b', 'schadet', { trades: { excess: -9 } }), strat('a', 'hinweis')].concat(many) }));
  assert.ok(h.includes('7 Regeln. Vom Durchschnitt nicht zu unterscheiden.') && h.includes('Schlechter</span> Regel b.'));
  assert.deepStrictEqual([...h.matchAll(/data-key="(\w)"/g)].map((m) => m[1]).join(''), 'aihgfedcb');
});

test('Backtestseite: Urteile, Erklärungen, Tabellen', () => {
  assert.deepStrictEqual(X.verdictGroups(report.strategies), { gestuetzt: [], hinweis: ['Regel a'], marktrisiko: [], kein_vorteil: [], schadet: ['Regel b'], zu_wenig: [] });
  const h = X.backtestHtml(report);
  assert.ok(h.includes('2 Regeln aus diesem Screener, geprüft an 499 Aktien des heutigen S&amp;P 500 von 2006 bis 2026'));
  assert.ok(h.includes('Kandidaten liefern: Regel a.'));
  assert.ok(h.includes('Nach Abzug des Marktrisikos') && h.includes('+12,3 Punkte'));
  assert.ok(h.includes('Als eigenes Depot bleibt die Regel hinter der Durchschnittsaktie'));
  assert.ok(h.includes('Späterer Einstieg: nach 5 Tagen +24,1 Punkte.'));
  assert.ok(h.includes('S1 &lt;Tag&gt;') && h.includes('<td class="num strong" title="t-Wert −2,5, 68 % im Plus">−3,2</td>'));
  assert.ok(h.includes('ab 50' + NB + '%') && h.includes('+26,6') && h.includes('nach 12 Monaten in Prozentpunkten') && h.includes('>200 Wochen<'));
  assert.ok(h.includes('Grenzen dieses Tests') && h.includes('Nur heutige Indexmitglieder.'));
  assert.ok(X.backtestHtml(null).includes('Der Backtest-Bericht fehlt'));
});

test('Kurve: logarithmische Achse schließt alle Werte ein', () => {
  const c = X.curveConfig(report.strategies[0], report.bench['2006-01-03']);
  const lo = Math.pow(10, c.ymin), hi = Math.pow(10, c.ymax);
  assert.ok(lo <= 0.5 + 1e-9 && hi >= 14.1, lo + ' … ' + hi);
  assert.strictEqual(c.yticks[0], c.ymin);
  assert.strictEqual(c.yticks[c.yticks.length - 1], c.ymax);
  assert.strictEqual(c.x[0], 13151 * 864e5);
  assert.strictEqual(c.series.length, 3);
  assert.ok(Math.abs(Math.pow(10, c.series[0].y[3]) - 8.7) < 1e-9);
  assert.strictEqual(c.yfmt(Math.log10(0.5)), '0,5');
  assert.strictEqual(c.yfmt(1), '10');
});

test('Aktien der weltweiten Liste: Hinweis auf den Geltungsbereich des Backtests, Land und Währung je Aktie', () => {
  const c = { date: '2026-12-01', window: 10, n_stocks: 3489, backtest: { n_tickers: 499 }, market: { dd_avg: -8, panic: false }, near: [],
    setups: [{ key: 'lt_any50', name: '50 % unter einem Durchschnitt', kind_label: 'Langfristig', hold: '12 Monate', verdict: 'hinweis', verdict_label: 'Hinweis', rule: '…', n_trades: 144 }],
    items: [{ ticker: 'SHEL.L', name: 'Shell PLC', ctry: 'GB', cur: 'GBp', price: 2710.5, 'new': true, date: '2026-12-01', days_ago: 0,
      setups: [{ key: 'lt_any50', date: '2026-12-01', days_ago: 0, dist: -51, what: '100-Tage-Schnitt' }] },
    { ticker: 'AAPL', name: 'Apple Inc.', price: 180, 'new': false, date: '2026-11-27', days_ago: 2, since: 3, setups: [{ key: 'lt_any50', date: '2026-11-27', days_ago: 2, dist: -50.5, what: '100-Tage-Schnitt' }] }] };
  const html = X.candidatesHtml(c, '2026-12-01');
  assert.ok(html.includes('Aktien weltweit') && html.includes('499 Aktien des S&amp;P 500'));
  assert.ok(html.includes('<span class="cc">GB</span>') && html.includes('2.710,50 p'));
  assert.ok(html.includes('180,00 $') && !html.includes('<span class="cc">US</span>'));   // US-Aktie ohne Landeskürzel, in Dollar
  const small = X.candidatesHtml(Object.assign({}, c, { n_stocks: 501 }), '2026-12-01');
  assert.ok(!small.includes('Aktien weltweit'));                                                // nur S&P 500: kein Hinweis nötig
});

/* ── Qualitätsschwelle und mehrere Auslöser zugleich ── */
test('mehrere Auslöser zugleich: jeder Grund mit Zeitpunkt, mehrere Durchschnitte einzeln', () => {
  const div = { key: 'lt_div_w', name: 'RSI-Divergenz (Woche)', kind_label: 'Langfristig', hold: '6 Monate', verdict: 'kein_vorteil', verdict_label: 'Kein Vorteil', chosen: true };
  const many = Object.assign({}, item, { ticker: 'VIEL', n_hits: 3, setups: [
    { key: 'lt_any50', date: '2026-11-20', days_ago: 4, since: 0.6, dist: -58.9, what: '100-Tage-Schnitt', hits: [['100-Tage-Schnitt', -58.9], ['50-Wochen-Schnitt', -55.1]] },
    { key: 'lt_div_w', date: '2026-11-27', days_ago: 0, since: 0, dist: null, what: '', hits: [] }] });
  const one = Object.assign({}, item, { ticker: 'EINS', n_hits: 1, setups: [{ key: 'lt_any50', date: '2026-11-20', days_ago: 4, dist: -51, what: '200-Wochen-Schnitt', hits: [['200-Wochen-Schnitt', -51]] }] });
  const setups = { lt_any50: setup, lt_div_w: div }, text = (it) => X.reasons(it, setups).map((r) => r.name + ', ' + r.when);
  assert.deepStrictEqual(text(many), ['59' + NB + '% unter dem 100-Tage-Schnitt und 55' + NB + '% unter dem 50-Wochen-Schnitt, seit 4 Handelstagen, seither +1' + NB + '%', 'RSI-Divergenz (Woche), am 27.11.']);
  assert.deepStrictEqual(text(one), [setup.name + ', seit 4 Handelstagen, seither +1' + NB + '%']);         // ein Durchschnitt: der Name der Regel genügt
  /* Eine Regel hat ausgelöst, die Bedingung einer zweiten gilt seit Längerem: zwei Gründe */
  const still = Object.assign({}, item, { ticker: 'NOCH', n_hits: 2, setups: [{ key: 'lt_div_w', date: '2026-11-20', days_ago: 1, since: null, dist: null, what: '', hits: [] }],
    also: [{ key: 'lt_any50', dist: -67.4, what: '200-Wochen-Schnitt', hits: [['200-Wochen-Schnitt', -67.4]] }] });
  assert.deepStrictEqual(text(still), ['RSI-Divergenz (Woche), seit 1 Handelstag, seither +1' + NB + '%', setup.name + ', schon länger erfüllt']);
  const html = X.candidatesHtml({ date: '2026-11-27', window: 10, market: null, setups: [setup, div], items: [many, one, still], near: [] }, '2026-11-27');
  const row = html.slice(html.indexOf('data-t="VIEL"'), html.indexOf('data-t="EINS"'));
  assert.ok(row.includes('50-Wochen-Schnitt <span class="tag v-hinweis">Hinweis</span> <em>seit 4 Handelstagen') && row.includes('<br>RSI-Divergenz (Woche) <em>am 27.11.</em>'));
  /* Treffer je Regel: ausgelöst oder weiter erfüllt */
  const rules = html.slice(html.indexOf('class="stlist"'));
  assert.ok(/Regel A<.*?<b class="num">3<\/b><small>Treffer/s.test(rules) && /RSI-Divergenz \(Woche\)<.*?<b class="num">2<\/b><small>Treffer/s.test(rules));
});

test('Qualitätsschwelle: ein Satz dazu, wie viele Aktien an ihr scheitern', () => {
  assert.strictEqual(X.qualityNote({ min_quality: null }), '');
  assert.strictEqual(X.qualityNote({ min_quality: 6, below_quality: { n: 0, no_score: 0 } }), 'Gelistet sind nur Aktien mit mindestens 6 Punkten im Qualitätsscore.');
  assert.strictEqual(X.qualityNote({ min_quality: 6, below_quality: { n: 1, no_score: 0 } }),
    'Gelistet sind nur Aktien mit mindestens 6 Punkten im Qualitätsscore. 1 weitere erfüllt eine Regel, hat aber weniger Punkte und bleibt deshalb draußen.');
  assert.ok(X.qualityNote({ min_quality: 6, below_quality: { n: 95, no_score: 0 } }).endsWith(' 95 weitere erfüllen eine Regel, haben aber weniger Punkte und bleiben deshalb draußen.'));
  assert.ok(X.qualityNote({ min_quality: 6, below_quality: { n: 4, no_score: 4 } }).endsWith(' 4 weitere erfüllen eine Regel, haben aber keinen Score, weil Bilanzdaten fehlen, und bleiben deshalb draußen.'));
  assert.ok(X.qualityNote({ min_quality: 6, below_quality: { n: 95, no_score: 3 } }).endsWith('95 weitere erfüllen eine Regel und bleiben deshalb draußen (92 mit weniger Punkten und 3 ohne Score, weil Bilanzdaten fehlen).'));
  const html = X.candidatesHtml(Object.assign({}, cand, { min_quality: 6, below_quality: { n: 2, no_score: 1 } }), '2026-11-27');
  assert.ok(html.includes('<li>Gelistet sind nur Aktien mit mindestens 6 Punkten') && html.includes('data-info="cand_quality"'));
  assert.ok(!X.candidatesHtml(cand, '2026-11-27').includes('Gelistet sind nur'));          // ohne Schwelle kein Hinweis
});

test('Geprüfte Regeln: Info-Knopf an den Überschriften', () => {
  const html = X.candidatesHtml(cand, '2026-11-27');
  ['cand_new', 'cand_active', 'cand_near'].forEach((k) => assert.ok(html.includes('data-info="' + k + '"'), k));
});

test('Wachstum laut Prognose: ein Satz dazu, wie viele Aktien nur daran scheitern', () => {
  const lead = 'Umsatz und Gewinn je Aktie müssen laut Prognose in jedem der nächsten drei Geschäftsjahre wachsen (zwei Jahre Analystenschätzung, das dritte fortgeschrieben).';
  const note = (n, unknown) => X.growthNote({ forecast_growth: true, below_growth: { n, unknown } });
  assert.strictEqual(X.growthNote({}), '');
  assert.strictEqual(note(0, 0), lead);
  assert.strictEqual(note(1, 0), lead + ' 1 weitere Aktie scheitert nur daran.');
  assert.strictEqual(note(9, 2), lead + ' 9 weitere Aktien scheitern nur daran, 2 davon, weil Schätzungen fehlen.');
  assert.strictEqual(note(3, 3), lead + ' 3 weitere Aktien scheitern nur daran, weil Schätzungen fehlen.');
  assert.ok(X.candidatesHtml(Object.assign({}, cand, { forecast_growth: true }), '2026-11-27').includes('data-info="cand_growth"'));
  assert.ok(!X.candidatesHtml(cand, '2026-11-27').includes('laut Prognose'));           // ältere Kandidatenliste ohne die Bedingung
});

test('Mindest-Börsenwert: ein Satz dazu, wie viele Aktien nur an ihm scheitern', () => {
  const lead = 'Der Börsenwert muss mindestens 500 Mio. US-Dollar betragen.';
  assert.strictEqual(X.mcapNote({}), '');
  assert.strictEqual(X.mcapNote({ min_mcap_musd: 500, below_mcap: { n: 0, unknown: 0 } }), lead);
  assert.strictEqual(X.mcapNote({ min_mcap_musd: 500, below_mcap: { n: 1, unknown: 0 } }), lead + ' 1 weitere Aktie scheitert nur daran.');
  assert.strictEqual(X.mcapNote({ min_mcap_musd: 500, below_mcap: { n: 9, unknown: 2 } }), lead + ' 9 weitere Aktien scheitern nur daran, 2 davon, weil der Börsenwert unbekannt ist.');
  assert.ok(X.candidatesHtml(Object.assign({}, cand, { min_mcap_musd: 500, below_mcap: { n: 2, unknown: 2 } }), '2026-11-27').includes('data-info="cand_mcap"'));
  assert.ok(!X.candidatesHtml(cand, '2026-11-27').includes('Der Börsenwert muss'));      // ältere Kandidatenliste ohne die Grenze
});
