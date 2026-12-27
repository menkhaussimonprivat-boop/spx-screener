/* Zeichnungen, Skripte, Float und Layout des Online-Charts: Prüfen und Abgleichen zweier Geräte. */
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../docs/chartdata.js');

const line = (id, y = 1) => ({ id, type: 'trend', y });
const doc = (...drawings) => ({ version: 1, drawings });
const data = (o) => C.sanitize(o);
const ids = (d, k = 'SAP.DE') => (d.zeichnungen[k] ? d.zeichnungen[k].drawings.map((x) => x.id) : []);

test('unbrauchbare Einträge fallen weg, gleicher Inhalt ergibt denselben Text', () => {
  const d = data({ zeichnungen: { 'SAP.DE': doc(line('a')), LEER: doc(), '../x': doc(line('a')), _IDX_GDAXI: doc(line('b')) }, skripte: { 'Größe & Co (2)': 'x', '../weg': 'x', b: 1 },
    float: { A: 5, B: -1, C: 1.5 }, layout: { breit: '{}', andere: '{}' } });
  assert.deepEqual([Object.keys(d.zeichnungen), Object.keys(d.skripte), d.float, d.layout], [['SAP.DE', '_IDX_GDAXI'], ['Größe & Co (2)'], { A: 5 }, { breit: '{}' }]);
  assert.equal(JSON.stringify(data({ float: { B: 1, A: 2 } })), JSON.stringify(data({ float: { A: 2, B: 1 } })));
  const böse = data(JSON.parse('{"skripte":{"__proto__":"x"},"float":{"__proto__":5}}'));
  assert.deepEqual([Object.keys(böse.skripte), Object.keys(böse.float)], [[], []]);
});

test('erstes Anmelden vereinigt beide Seiten, auch bei zufällig gleicher Kennung', () => {
  const l = data({ zeichnungen: { 'SAP.DE': { ...doc(line('d1', 1), line('d2')), groups: [{ id: 'g', name: 'G', ids: ['d1', 'd2'] }] }, AAPL: doc(line('x')) }, skripte: { A: 'hier', B: 'gleich' }, layout: { breit: 'hier' } });
  const r = data({ zeichnungen: { 'SAP.DE': doc(line('d1', 9)) }, skripte: { A: 'dort', B: 'gleich' }, layout: { breit: 'dort' } });
  const m = C.merge(null, l, r);
  assert.deepEqual(ids(m), ['d1', 'd1-2', 'd2']);
  assert.equal(m.zeichnungen['SAP.DE'].drawings[0].y, 9);
  assert.deepEqual(m.zeichnungen['SAP.DE'].groups[0].ids, ['d1-2', 'd2']);
  assert.deepEqual(ids(m, 'AAPL'), ['x']);
  assert.deepEqual(m.skripte, { A: 'dort', 'A (2)': 'hier', B: 'gleich' });
  assert.equal(m.layout.breit, 'dort');
});

test('danach wirkt Löschen und Ändern von beiden Geräten, Strich für Strich', () => {
  const b = data({ zeichnungen: { 'SAP.DE': doc(line('a'), line('b'), line('c')), AAPL: doc(line('x')) }, skripte: { A: '1' }, float: { A: 1 } });
  const l = data({ zeichnungen: { 'SAP.DE': doc(line('b', 5), line('c'), line('neu')) }, skripte: { A: '2' }, float: { A: 2 } });
  const r = data({ zeichnungen: { 'SAP.DE': doc(line('a'), line('b')), AAPL: doc(line('x')) }, skripte: { A: '1' }, float: { A: 1 } });
  const m = C.merge(b, l, r);
  assert.deepEqual(ids(m), ['b', 'neu']);
  assert.equal(m.zeichnungen['SAP.DE'].drawings[0].y, 5);
  assert.deepEqual([ids(m, 'AAPL'), m.skripte, m.float], [[], { A: '2' }, { A: 2 }]);
});

test('hier gelöscht, dort inzwischen geändert: bleibt; beide unverändert: nichts zu schreiben', () => {
  const b = data({ skripte: { A: '1' }, zeichnungen: { X: doc(line('a')) } });
  const m = C.merge(b, C.empty(), data({ skripte: { A: '2' }, zeichnungen: { X: doc(line('a')) } }));
  assert.deepEqual([m.skripte, ids(m, 'X')], [{ A: '2' }, []]);
  assert.equal(JSON.stringify(C.merge(b, b, b)), JSON.stringify(b));
});
