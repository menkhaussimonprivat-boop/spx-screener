/* Wertentwicklung der Einzelaktien gegen Indizes (docs/performance.js). Aufruf: node --test tests/performance.test.js */
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../docs/trades.js');
const D = require('../docs/diary.js');
const V = require('../docs/performance.js');

const row = (ticker, cur, ctry, more) => ({ ticker, name: ticker + ' Inc', price: 1, cur, ctry, ...more });
const ROWS = [row('AAA', 'USD', 'US'), row('SAP.DE', 'EUR', 'DE'), row('BP.L', 'GBp', 'GB'), row('BABA', 'USD', 'CN'), row('ETF1', 'EUR', null, { kind: 'etf' })];
const ctx = { rowOf: (s) => ROWS.find((r) => r.ticker === s) || null };
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} statt ${b}`);
const day = V.dayOf;
/* [Seite, Kürzel, Menge, Preis, Tag, Währung, Gebühr, Name] */
const plan = (list) => V.plan(list.reduce((d, [seite, symbol, menge, preis, datum, waehrung = 'EUR', gebuehr = '', name = '']) =>
  T.add(d, { ...T.parse({ seite, symbol, menge: String(menge), preis: String(preis), waehrung, datum, gebuehr: String(gebuehr) }).values, name }).data, T.empty()).trades, ctx);
/* Kursreihe aus { Tag: Kurs } */
const line = (o, dv = [], sp = []) => ({ days: Object.keys(o).map(day), c: Object.values(o), dv: dv.map(([d, x]) => [day(d), x]), sp: sp.map(([d, x]) => [day(d), x]) });
const last = (a) => a[a.length - 1];
const NONE = { bars: {}, fx: {}, index: {} };

test('was als Einzelaktie zählt: ETFs, Krypto und Hebelpapiere nicht, verschwundene Aktien schon', () => {
  const k = (s, n, r) => V.kindOf(s, n, r);
  assert.deepEqual([k('AAA', '', ROWS[0]), k('ETF1', '', ROWS[4]), k('BTC-EUR', 'Bitcoin'), k('^GSPC', ''), k('GC=F', 'Gold')], ['stock', 'etf', 'crypto', 'other', 'other']);
  assert.deepEqual([k('IE00B4L5Y983', 'iShares Core MSCI World'), k('DE000ABC1234', 'Tesla Long 210 Open End Turbo'), k('US5949181045', 'Longfor Group')], ['etf', 'lever', 'stock']);
  assert.equal(k('LONG.F', 'Long Term Corp'), 'stock');                                 // „Long“ im Namen genügt nur bei Papieren ohne Kürzel
  const p = plan([['kauf', 'AAA', 1, 100, '2026-01-05', 'USD'], ['kauf', 'SAP.DE', 1, 500, '2026-01-06'], ['kauf', 'ETF1', 5, 100, '2026-01-06'], ['kauf', 'ETF1', 5, 100, '2026-01-07'], ['kauf', 'BTC-EUR', 1, 9, '2026-01-07']]);
  assert.deepEqual(p.stocks.map((x) => x.key), ['AAA', 'SAP.DE']);
  assert.deepEqual([p.left, p.cur, p.curs], [{ etf: 1, crypto: 1, lever: 0, other: 0 }, 'EUR', ['EUR']]);
});

test('Dateien des Laufs: Abstände werden wieder zu Tagen und Kursen, Lücken behalten den letzten Kurs', () => {
  const s = V.series({ k: 2, d: [20000, 1, 3], c: [1050, -25, 10], dv: [[20001, 0.5]] });
  assert.deepEqual([s.days, s.c, s.dv, s.sp], [[20000, 20001, 20004], [10.5, 10.25, 10.35], [[20001, 0.5]], []]);
  assert.deepEqual(V.fill([19999, 20000, 20002, 20004, 20009], s), [null, 10.5, 10.25, 10.35, 10.35]);
  assert.equal(V.series(null), null);
  assert.equal(V.series({ k: 2, d: [], c: [] }), null);
});

test('zeitgewichtet: spätere Käufe und Verkäufe ändern die Rendite nicht, nur die Kurse', () => {
  const bars = { 'SAP.DE': line({ '2026-01-05': 100, '2026-01-06': 110, '2026-01-07': 110, '2026-01-08': 121 }) };
  const one = V.run(plan([['kauf', 'SAP.DE', 1, 100, '2026-01-05']]), { ...NONE, bars });
  const more = V.run(plan([['kauf', 'SAP.DE', 1, 100, '2026-01-05'], ['kauf', 'SAP.DE', 50, 110, '2026-01-07'], ['verkauf', 'SAP.DE', 20, 121, '2026-01-08']]), { ...NONE, bars });
  near(last(one.level), 1.21); near(last(more.level), 1.21);                         // ein Kauf zählt vom Beginn seines Tages an mit
  assert.equal(V.isoOf(one.days[0]), '2026-01-04');                                     // Vorabend des ersten Kaufs
  near(V.gain(one, 0, null), 21);
  near(V.gain(more, 0, null), 21 + 50 * 11);                                        // Verkauftes und Gehaltenes zusammen
  near(V.paidIn(more, 0), 100 + 50 * 110);
});

test('Gebühren mindern die Rendite, Dividenden zählen auf den Bestand vom Vorabend', () => {
  const bars = { 'SAP.DE': line({ '2026-01-05': 100, '2026-01-06': 98, '2026-01-07': 98 }, [['2026-01-06', 2], ['2026-01-05', 9]]) };
  const r = V.run(plan([['kauf', 'SAP.DE', 10, 100, '2026-01-05', 'EUR', 5]]), { ...NONE, bars });
  near(last(r.level), 1000 / 1005);                                                     // Abschlag und Dividende heben sich auf; die Ausschüttung vom Kauftag gehört dem Verkäufer
  near(V.gain(r, 0, null), -5);
});

test('ein von Hand eingetragener Kauf vor einem Split wird umgerechnet', () => {
  assert.equal(V.splitFactor(1000, 100, 10, [[20, 10]]), 10);
  assert.equal(V.splitFactor(101, 100, 10, [[20, 10]]), 1);                             // schon bereinigt eingetragen
  assert.equal(V.splitFactor(1000, 100, 30, [[20, 10]]), null);                         // Kauf nach dem Split und trotzdem das Zehnfache: Kurse passen nicht
  const bars = { 'SAP.DE': line({ '2026-01-05': 100, '2026-01-06': 100, '2026-01-07': 120 }, [], [['2026-01-06', 10]]) };
  const r = V.run(plan([['kauf', 'SAP.DE', 1, 1000, '2026-01-05'], ['verkauf', 'SAP.DE', 5, 120, '2026-01-07']]), { ...NONE, bars });
  near(last(r.level), 1.2); near(V.gain(r, 0, null), 200); near(last(r.held), 600);
});

test('Fremdwährung: Kurs und Wechselkurs zählen beide, britische Aktien in Pence', () => {
  const fx = { EUR: line({ '2026-01-01': 0.8, '2026-01-06': 1 }), GBP: line({ '2026-01-01': 0.8, '2026-01-06': 0.8 }) };
  const r = V.run(plan([['kauf', 'AAA', 1, 100, '2026-01-05', 'USD'], ['kauf', 'SAP.DE', 1, 90, '2026-01-05']]), { ...NONE, fx, bars: { AAA: line({ '2026-01-05': 100, '2026-01-06': 100 }), 'SAP.DE': line({ '2026-01-05': 90 }) } });
  assert.equal(r.cur, 'USD');
  near(last(r.level), (100 + 90) / (100 + 90 / 0.8));                                   // 90 € waren 112,50 $ und sind jetzt 90 $
  const uk = V.run(plan([['kauf', 'BP.L', 100, 400, '2026-01-05', 'GBp'], ['verkauf', 'BP.L', 100, 440, '2026-01-06', 'GBp']]), { ...NONE, fx, bars: { 'BP.L': line({ '2026-01-05': 400, '2026-01-06': 440 }) } });
  assert.deepEqual([uk.cur, uk.carried], ['GBP', []]);
  near(last(uk.level), 1.1); near(V.gain(uk, 0, null), 40);
});

test('ohne brauchbare Kurse zählt die Aktie zu den eigenen Preisen und wird genannt', () => {
  const trades = [['kauf', 'AT0000A00001', 10, 5, '2026-01-05', 'EUR', '', 'Gone & Co'], ['verkauf', 'AT0000A00001', 10, 4, '2026-01-07']];
  const r = V.run(plan(trades), NONE);
  assert.deepEqual(r.carried, ['Gone & Co']);
  near(last(r.level), 0.8); near(V.gain(r, 0, null), -10);
  assert.match(V.noteHtml(r), /No price history for Gone &amp; Co/);
  const wrong = V.run(plan([['kauf', 'SAP.DE', 1, 100, '2026-01-05']]), { ...NONE, bars: { 'SAP.DE': line({ '2026-01-05': 1000, '2026-01-06': 1200 }) } });
  assert.equal(wrong.carried.length, 1); near(last(wrong.level), 1);
});

test('Verkauf ohne passenden Kauf erfindet kein Geld, Tage ohne Aktien lassen die Linie stehen', () => {
  const bars = { 'SAP.DE': line({ '2026-01-05': 100, '2026-01-06': 100, '2026-01-07': 50, '2026-01-08': 60 }) };
  const r = V.run(plan([['kauf', 'SAP.DE', 1, 100, '2026-01-05'], ['verkauf', 'SAP.DE', 3, 100, '2026-01-06'], ['kauf', 'SAP.DE', 1, 50, '2026-01-07']]), { ...NONE, bars });
  assert.deepEqual(r.level.map((x) => +x.toFixed(6)), [1, 1, 1, 1, 1.2]);
  near(V.gain(r, 0, null), 10);
  assert.equal(V.run(V.plan([], ctx), NONE), null);
});

test('Index: Dividenden drin, dieselben Beträge an denselben Tagen und beim Verkauf derselbe Anteil heraus', () => {
  const world = line({ '2026-01-02': 50, '2026-01-05': 50, '2026-01-06': 55, '2026-01-07': 60, '2026-01-08': 66 }, [['2026-01-08', 6]]);
  const bars = { 'SAP.DE': line({ '2026-01-05': 100, '2026-01-06': 100, '2026-01-07': 100, '2026-01-08': 100 }) };
  const r = V.run(plan([['kauf', 'SAP.DE', 2, 100, '2026-01-05'], ['verkauf', 'SAP.DE', 1, 100, '2026-01-07']]), { ...NONE, bars, index: { world } });
  near(last(r.index.world), 72 / 50);
  near(V.gain(r, 0, r.index.world), 2 * 60 + 2 * 72 - 200);                             // 4 Anteile gekauft, zur Hälfte zu 60 verkauft, der Rest steht mit Dividende bei 72
  const rows = V.compare(r, 0, ['world', 'sp500']);
  assert.deepEqual(rows.map((x) => x.name), ['Your stocks', 'MSCI World']);              // für den S&P 500 liegen hier keine Kurse vor
  near(rows[1].total, 0.44); near(rows[0].total, 0);
  assert.match(V.verdictHtml(rows, 'EUR'), /44 points behind the MSCI World/);
  assert.match(V.tableHtml(rows, 'EUR'), /\+44\.0%/);
  assert.ok(!V.tableHtml(rows, 'EUR').includes('Per year'));                            // erst ab gut einem Jahr
  assert.match(V.verdictHtml(rows.slice(0, 1), 'EUR'), /Choose an index/);
});

test('Zeiträume: Beginn ist der Schlusskurs davor, was da schon lag, zählt wie ein Kauf an diesem Tag', () => {
  const o = {}; for (let d = day('2023-06-01'), i = 0; d <= day('2026-03-31'); d++, i++) o[V.isoOf(d)] = 100 + i * 0.1;
  const s = line(o), r = V.run(plan([['kauf', 'SAP.DE', 1, 100, '2023-06-01']]), { ...NONE, bars: { 'SAP.DE': s }, index: { world: line({ '2023-05-01': 10 }) } });
  assert.deepEqual(V.spans(r).map((x) => x[0]), ['ytd', '1', 'all']);
  assert.equal(V.isoOf(r.days[V.startOf(r, 'ytd')]), '2025-12-31');
  assert.equal(V.isoOf(r.days[V.startOf(r, '1')]), '2025-03-31');
  const from = V.startOf(r, 'ytd'), end = 100 + (day('2026-03-31') - day('2023-06-01')) * 0.1, start = 100 + (day('2025-12-31') - day('2023-06-01')) * 0.1;
  near(V.stats(r.level, r.days, from).total, end / start - 1); near(V.gain(r, from, null), end - start); near(V.gain(r, from, r.index.world), 0); near(V.paidIn(r, from), start);
  assert.equal(V.stats(r.level, r.days, from).year, null);
  assert.ok(V.stats(r.level, r.days, 0).year > 0.2);
  assert.deepEqual(V.years(r, ['world']).map((y) => [y.year, y.part]), [[2026, 'last'], [2025, ''], [2024, ''], [2023, 'first']]);
  near(V.years(r, []).reduce((p, y) => p * (1 + y.v[0]), 1), last(r.level));
  const p = V.points(r, 0, ['world']), m = V.points(r, 0, ['world'], true);
  assert.equal(p.x[0], r.days[0]); assert.equal(last(p.x), last(r.days)); assert.ok(p.x.length < r.days.length / 4);
  near(last(p.own), (last(r.level) - 1) * 100); near(last(m.own), V.gain(r, 0, null), 1e-6);
  assert.deepEqual(V.stats([1, 1.5, 0.9, 1.2], [0, 1, 2, 3], 0).fall, 0.9 / 1.5 - 1);
});

test('jeder Index steht als ETF in der Ergänzungsliste des Laufs, sonst fehlten seine Kurse', () => {
  const list = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'data', 'universe', 'extra.csv'), 'utf8');
  V.INDICES.forEach((x) => assert.match(list, new RegExp(`^${x.symbol.replace('.', '\\.')},.*,etf,.*,EUR,$`, 'm'), x.name));
  assert.equal(new Set(V.INDICES.map((x) => x.color)).size, V.INDICES.length);
});
