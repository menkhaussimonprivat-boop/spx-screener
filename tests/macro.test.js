/* Textbausteine des Reiters »Makro« mit festen Daten. Aufruf: node --test tests/macro.test.js */
const test = require('node:test');
const assert = require('node:assert');
const M = require('../docs/macro.js');

const chart = { title: 'Verlauf', sub: 'Monatswerte', unit: '%', digits: 0, log: true, t: [0, 30], series: [{ name: 'X', y: [100, 120] }], refs: [{ y: 110, label: 'Median' }, { y: 0, label: 'zero' }] };
const DATA = {
  v: 1,
  groups: [['bewertung', 'Valuation'], ['zinsen', 'Zinsen und Kredit']],
  indicators: [
    { key: 'buffett', group: 'bewertung', name: 'Buffett indicator', value: 251.7, unit: '%', digits: 0, date: '2026-12-02', freq: 'd', estimated: true, pctl: 100, median: 72, since: 1947,
      stale: false, note: null, facts: ['Letzter amtlicher Stand, Q2 2026: 255 %.'], charts: [chart], sources: [{ name: 'FRED GDP', url: 'https://fred.stlouisfed.org/series/GDP' }] },
    { key: 'curve', group: 'zinsen', name: 'Yield curve', value: -0.3, unit: 'pts', digits: 2, signed: true, date: '2026-12-02', freq: 'd', pctl: 8, word: 'invertiert: kurze Zinsen über den langen',
      stale: true, note: 'Abruf in diesem Lauf fehlgeschlagen <x>.', facts: [], charts: [], sources: [] },
    { key: 'real', group: 'zinsen', name: 'Realzins', value: null, stale: false, note: 'Noch no data.', sources: [] },
    { key: 'sectors', group: 'zinsen', name: 'Sektoren', value: 1, unit: '%', digits: 1, date: '2026-12-02', freq: 'd', pctl: null, stale: false, facts: [], charts: [], small: [chart],
      table: { cols: ['Sector', 'ETF', '1 month'], rows: [['Energie', 'XLE', -7.92], ['Technologie', 'XLK', 4.1]], note: 'Gegen den S&P 500.' }, sources: [] }
  ]
};

test('Zahlen mit Einheit und Vorzeichen, Stand je nach Takt der Quelle', () => {
  assert.strictEqual(M.fmt(251.7, '%', 0), '252%');
  assert.strictEqual(M.fmt(-0.3, 'pts', 2, true), '−0.30 pts');
  assert.strictEqual(M.fmt(5.89, '%', 1, true), '+5.9%');
  assert.strictEqual(M.fmt(-0.001, 'pts', 2, true), '0.00 pts');
  assert.strictEqual(M.fmt(null, '%', 0), '–');
  assert.strictEqual(M.dateText('2026-10-01', 'm'), 'Oct 2026');
  assert.strictEqual(M.dateText('2026-06-30', 'q'), 'Q2 2026');
  assert.strictEqual(M.dateText('2026-12-02', 'd'), '2 Dec 2026');
});

test('Einordnung: Schwelle vor Perzentil, ohne Historie ein Hinweis', () => {
  assert.strictEqual(M.word(DATA.indicators[0]), 'top fifth');
  assert.ok(M.word(DATA.indicators[1]).startsWith('invertiert'));
  assert.strictEqual(M.word(DATA.indicators[2]), 'no data');
  assert.strictEqual(M.word(DATA.indicators[3]), 'history still too short');
});

test('Seite: Übersicht aller Indikatoren, Details, veraltet-Hinweis und Info-Knöpfe', () => {
  const h = M.html(DATA);
  DATA.indicators.forEach((it) => {
    assert.ok(h.includes(`data-jump="mk-${it.key}"`) && h.includes(`id="mk-${it.key}"`), it.key);
  });
  assert.ok(h.indexOf('class="mkover"') < h.indexOf('class="mkdetail"'));
  assert.ok(h.includes('data-info="mk_buffett"') && h.includes('data-info="mk_curve"') && h.includes('data-info="mk_pctl"'));
  assert.ok(h.includes('Outdated: Yield curve.') && h.includes('>outdated</span>') && h.includes('estimated'));
  assert.ok(h.includes('&lt;x&gt;') && !h.includes('<x>'));                           // Texte aus der Datei werden maskiert
  assert.ok(h.includes('data-chart="buffett:charts:0"') && h.includes('data-chart="sectors:small:0"'));
  assert.ok(h.includes('class="num neg">−7.9%') && h.includes('class="num pos">+4.1%'));
  assert.ok(!/data-t="|data-view="/.test(h));                                        // sonst öffnete ein Klick eine Aktie oder Ansicht
});

test('ohne Daten steht ein Satz statt einer leeren Seite', () => {
  assert.ok(M.html(null).includes('No macro data yet'));
  assert.ok(M.html({ indicators: [] }).includes('No macro data yet'));
});

test('Diagramm: logarithmisch wie vorgegeben, Median beschriftet, kleine Diagramme ohne Tabelle', () => {
  const big = M.chartConfig(chart, false), small = M.chartConfig(chart, true);
  assert.strictEqual(big.log, true);
  assert.deepStrictEqual(big.refs.map((r) => r.label), ['Median 110%', '']);
  assert.strictEqual(big.series[0].end, true);
  assert.strictEqual(small.table, false);
  assert.strictEqual(big.vfmt(120), '120%');
  assert.strictEqual(big.ymin, undefined);
  assert.strictEqual(M.chartConfig(Object.assign({ bounds: [0, 100] }, chart), false).ymax, 100);
});
