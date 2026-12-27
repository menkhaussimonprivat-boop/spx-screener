/* Kurslogik des Online-Charts: Auspacken, Börsentag, Wochen und Monate, Suche. */
const test = require('node:test');
const assert = require('node:assert/strict');
const day = (s) => Date.parse(s) / 864e5;
const file = (dates, closes) => ({ k: 2, d: dates.map((x, i) => day(x) - (i ? day(dates[i - 1]) : 0)), c: closes.map((x, i) => Math.round((x - (i ? closes[i - 1] : 0)) * 100)), o: closes.map(() => -50), h: closes.map(() => 100), l: closes.map(() => 200), v: closes.map(() => 10) });

test('Auspacken: Balken beginnen zur Börseneröffnung, auch über die Zeitumstellung', async () => {
  const { unpack, windows } = await import('../chart/bars.js');
  const s = unpack(file(['2026-03-27', '2026-03-30'], [100.5, 101]), 'SAP.DE');
  assert.deepEqual(s.bars[0], [Date.parse('2026-03-27T08:00Z'), 100, 101.5, 98.5, 100.5, 10]);
  assert.equal(s.bars[1][0], Date.parse('2026-03-30T07:00Z'));
  assert.equal(unpack(file(['2026-01-05'], [1]), 'BHP.AX').bars[0][0], Date.parse('2026-01-04T23:00Z'));
  assert.equal(unpack(file(['2026-01-05'], [1]), 'BRK-B').bars[0][0], Date.parse('2026-01-05T14:30Z'));
  assert.deepEqual(windows(s, 'SAP.DE', Date.parse('2026-03-28'), Infinity), [[Date.parse('2026-03-30T07:00Z'), Date.parse('2026-03-30T15:30Z')]]);
});

test('Wochen beginnen montags, Monate am Ersten; Hoch, Tief, Schluss und Volumen stimmen', async () => {
  const { unpack, group } = await import('../chart/bars.js');
  const s = unpack(file(['2025-12-29', '2025-12-31', '2026-01-02', '2026-01-05'], [10, 14, 12, 11]), 'X');
  const w = group(s, 'W'), m = group(s, 'M');
  assert.deepEqual(w.map((b) => b.slice(1)), [[9.5, 15, 8, 12, 30], [10.5, 12, 9, 11, 10]]);
  assert.deepEqual(m.map((b) => b.slice(1)), [[9.5, 15, 8, 14, 20], [11.5, 13, 9, 11, 20]]);
  assert.equal(group(s, 'D').length, 4);
  assert.equal(s.bars[0][5], 10);                                             // die Tagesbalken bleiben unverändert
});

test('Suche: genaues Kürzel und ISIN zuerst, Umlaute egal, große Unternehmen vor kleinen', async () => {
  const { find } = await import('../chart/bars.js');
  const rows = [['SAP.DE', 'SAP SE', 'DE0007164600'], ['MUV2.DE', 'Münchener Rück', 'X'], ['SAPX', 'Sapiens', 'Y'], ['AAPL', 'Apple Inc.', 'US0378331005'], ['A', 'Agilent', 'Z']];
  const f = (q) => find(rows, q).map((r) => r[0]);
  assert.deepEqual([f('sap'), f('munch'), f('de0007164600'), f('a')[0], f('ruck'), f('zzz'), f(' ')], [['SAP.DE', 'SAPX'], ['MUV2.DE'], ['SAP.DE'], 'A', ['MUV2.DE'], [], []]);
});

test('jede Börse der Aktienliste hat Handelszeiten', async () => {
  const { exchangeOf } = await import('../chart/bars.js');
  const csv = require('node:fs').readFileSync(require('node:path').join(__dirname, '../data/universe/ftse_all_world.csv'), 'utf8').split('\n').slice(1).filter(Boolean);
  const missing = new Set(csv.map((l) => l.split(',')[0]).filter((t) => !exchangeOf(t).name).map((t) => t.split('.').pop()));
  assert.deepEqual([...missing], []);
});
