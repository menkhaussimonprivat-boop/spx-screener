/* Textbausteine der Seiten Kandidaten und Backtest. Aufruf: node --test tests/ */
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
  assert.match(X.survivorSentence(13), /13\u00a0% aller Fälle ein Totalverlust/);
  assert.strictEqual(X.survivorSentence(null), '');
});

test('Kandidatenseite: Gruppen, maskierte Namen, Hinweis bei altem Stand', () => {
  const h = X.candidatesHtml(cand, '2026-11-27');
  assert.ok(h.indexOf('<h3>Neu</h3>') < h.indexOf('<h3>Weiter aktiv</h3>'));
  assert.ok(h.includes('data-t="AB&lt;C"') && h.includes('Firma &amp; &lt;Co&gt;') && !h.includes('<Co>'));
  assert.ok(h.includes('seit 4 Handelstagen, seither +1'));
  assert.ok(h.includes('49,5' + NB + '% unter dem 50-Wochen-Schnitt, Auslöser bei 50' + NB + '%'));
  assert.ok(h.includes('data-view="backtest"'));
  assert.ok(!h.includes('Die Kandidaten stammen vom'));
  assert.ok(X.candidatesHtml(cand, '2026-11-30').includes('Die Kandidaten stammen vom 27.11.2026'));
  assert.ok(X.candidatesHtml(null).includes('noch keine Kandidaten'));
  assert.ok(X.candidatesHtml(Object.assign({}, cand, { mail: 'gesendet' })).includes('E-Mail zu diesem Lauf: gesendet.'));
  const none = X.candidatesHtml({ date: '2026-11-27', window: 10, setups: [setup], items: [], near: [] });
  assert.ok(none.includes('Heute erfüllt keine Aktie'));
});

const strat = (key, code, extra) => Object.assign({ key, name: 'Regel ' + key, kind: 'lang', rule: 'Regeltext', start: '2006-01-03', end: '2026-11-27', n_trades: 100, exposure: 34, hold: '12 Monate',
  group: 'Durchschnitte', stats: { cagr: 10.9, maxdd: -55 }, verdict: { code, label: code, feeds: code === 'hinweis' }, curve: [1, 0.6, 2, 8.7],
  trades: { excess: 17.9, t: 3.4, alpha: 12.3, alpha_t: 1.8, beta: 1.28, win: 69, avg: 37.4, days: 239, p10: -26, worst: -96, beat: 58, periods: [{ name: '2006–2012', n: 43, excess: 6.4 }] } }, extra || {});
const report = { meta: { n_strategies: 2, n_tickers: 499, start: '2006-01-03', to: '2026-11-27', max_pos: 20, cost_pct: 0.15, horizons: ['1 Monat', '12 Monate'] },
  bench: { '2006-01-03': { t: [13151, 14000, 17000, 20000], ew: [1, 0.5, 4, 14.1], spy: [1, 0.55, 3, 8.4], ew_stats: { cagr: 13.5, maxdd: -52 } } },
  strategies: [strat('a', 'hinweis', { stress: { delay: [{ days: 5, excess: 24.1 }], breakeven_loss_share: 13 } }), strat('b', 'schadet'), strat('c', 'kein_vorteil', { kind: 'kontrolle' })],
  signals: [{ code: 'vh_s1_d', label: 'S1 <Tag>', n: 20390, h: { '1 Monat': { excess: 0.04, t: 0.6, win: 58 }, '12 Monate': { excess: -3.2, t: -2.5, win: 68 } } }],
  levels: [{ avg: '200-Wochen-Schnitt', pct: 50, n: 288, h: { '12 Monate': { excess: 26.6, t: 2.6, n: 280 } } }] };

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
