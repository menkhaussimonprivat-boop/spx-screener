/* Beispielportfolio: vollständig, in sich stimmig und nie vermischt mit eigenen Trades oder dem Speicher. */
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../docs/trades.js');
const D = require('../docs/diary.js');
const E = require('../docs/example.js');

const known = (s) => ({ ticker: s, name: s, price: 100, cur: 'EUR', cur_m: 'EUR', mcap: 1, mcap_usd: 1 });
function journal(trades, account) {
  let writes = 0;
  const store = { get: () => ({ v: 1, trades }), update: () => { writes++; } };
  const d = D.create({ ui: {}, store, rows: () => [], rowOf: known, account: () => account, canSign: true, dateText: () => '', example: E.data });
  return { d, writes: () => writes };
}
const OUT = { signed: false, sync: '', message: '' };

test('alle Beispiel-Trades sind gültig, und verkauft wird nur, was vorher gekauft wurde', () => {
  const all = E.data(known).trades, ev = T.evaluate(all);
  assert.equal(all.length, E.count);
  assert.ok(ev.trades.every((t) => !t.ohneKauf));
  assert.ok(ev.positions.filter((p) => p.menge > 0).length >= 8);
  const results = ev.trades.map((t) => t.ergebnis).filter((v) => typeof v === 'number');
  assert.ok(results.some((v) => v > 0) && results.some((v) => v < 0));                       // Gewinn und Verlust
  assert.equal(E.data(() => null), null);                                                    // Demodaten: kein Beispiel
});

test('das Beispiel sieht nur, wer nicht angemeldet ist und nichts eingetragen hat', () => {
  const own = T.sanitize({ trades: [{ id: 1, kennung: 'x', seite: 'kauf', symbol: 'SAP.DE', menge: 1, preis: 1, waehrung: 'EUR', datum: '2026-01-02' }] }).trades;
  assert.equal(own.length, 1);
  const shown = (t, a) => journal(t, a).d.data().trades.length;
  assert.equal(shown([], OUT), E.count);
  assert.equal(shown(own, OUT), 1);
  assert.equal(shown([], { signed: true, sync: 'ok', message: '' }), 0);
  assert.equal(shown([], { ...OUT, known: true }), 0);                                       // Anmeldung lädt nicht: Trades fehlen nur gerade
});

test('das Beispiel ist als solches benannt, nicht zu bearbeiten und berührt weder Speicher noch Aktienseite', () => {
  const { d, writes } = journal([], OUT), h = d.html() + d.list().map(d.row).join('');
  assert.match(h, /Example portfolio/); assert.match(h, /made up/); assert.match(d.hint(), /Example portfolio/);
  assert.doesNotMatch(h, /trEdit|trDelete|trExport/);
  assert.equal(d.stockHtml('AAPL'), '');
  assert.deepEqual(d.pins('AAPL', [19000, 20000]), []);
  assert.equal(writes(), 0);
});
