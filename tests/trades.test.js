/* Trading Journal: Eingabe, Auswertung, Abgleich und Verbindung zur Liste „Owned“. */
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../docs/trades.js');
const W = require('../docs/watchlists.js');

const NOW = new Date('2026-12-27T12:00:00Z');
const form = (o) => ({ seite: 'kauf', symbol: 'sap.de', menge: '10', preis: '187,50', waehrung: 'eur', datum: '2026-12-22', ...o });
const vals = (o) => { const p = T.parse(form(o), NOW); assert.equal(p.error, undefined); return p.values; };
const build = (...list) => list.reduce((d, o) => T.add(d, vals(o), NOW).data, T.empty());
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} statt ${b}`);

test('Eingabe: Zahlen in englischer und deutscher Schreibweise, Kürzel wie bei Yahoo, Fehler nennen das Feld', () => {
  assert.deepEqual([vals().symbol, vals().preis, vals().waehrung, vals().gebuehr], ['SAP.DE', 187.5, 'EUR', '']);
  assert.equal(vals({ symbol: 'brk.b' }).symbol, 'BRK-B');
  assert.equal(vals({ waehrung: 'GBp' }).waehrung, 'GBp');
  assert.equal(vals({ preis: '1.234,50' }).preis, 1234.5);
  assert.deepEqual([vals({ preis: '1,234.50' }).preis, vals({ preis: '1.234' }).preis, vals({ preis: '187.5' }).preis], [1234.5, 1.234, 187.5]);   // nur „1,234“ ist zweideutig
  for (const [o, field] of [[{ menge: '' }, 'menge'], [{ menge: '0' }, 'menge'], [{ preis: '1,234' }, 'preis'], [{ preis: '-3' }, 'preis'], [{ datum: '2026-12-28' }, 'datum'],
    [{ datum: '2026-02-30' }, 'datum'], [{ symbol: '<b>' }, 'symbol'], [{ seite: '' }, 'seite'], [{ waehrung: 'Euro' }, 'waehrung'], [{ zeit: '25:00' }, 'zeit']]) assert.equal(T.parse(form(o), NOW).field, field);
  assert.equal(T.parse(form({ datum: '2026-12-28' }), new Date('2026-12-27T23:30:00Z')).error, undefined);   // in Berlin ist schon der 28.
});

test('Auswertung: Durchschnittskosten mit Gebühren, Teilverkauf, Verkauf ohne Kauf', () => {
  const d = build({ menge: '10', preis: '100', gebuehr: '10' }, { menge: '10', preis: '120' }, { seite: 'verkauf', menge: '5', preis: '130', gebuehr: '5', datum: '2026-12-23' });
  const e = T.evaluate(d.trades), p = e.positions[0];
  near(p.schnitt, 110.5); near(p.menge, 15); near(e.trades[2].ergebnis, 5 * (130 - 1 - 110.5)); near(p.realisiert, 92.5);
  const s = T.evaluate(build({ seite: 'verkauf', menge: '3' }).trades);
  assert.deepEqual([s.trades[0].ergebnis, s.trades[0].ohneKauf, s.positions[0].menge], [null, 3, 0]);
  const r = T.evaluate(build({ menge: '0,1' }, { menge: '0,2' }, { seite: 'verkauf', menge: '0,3' }).trades);
  assert.equal(r.positions[0].menge, 0);                                      // kein Rest aus Rundung
});

test('Reihenfolge: nach Zeit, ohne Uhrzeit nach Eingabe', () => {
  const d = build({ zeit: '15:00', menge: '1' }, { menge: '2' }, { zeit: '09:00', menge: '3' });
  assert.deepEqual(T.evaluate(d.trades).trades.map((t) => t.menge), [3, 1, 2]);
});

test('Abgleich: Neues von beiden Geräten bleibt, Gelöschtes verschwindet, Änderungen an verschiedenen Feldern gehen zusammen', () => {
  const base = build({ menge: '1' }, { menge: '2' }, { menge: '3' }), [a, b, c] = base.trades.map((t) => t.kennung);
  const here = T.add(T.edit(T.remove(base, b).data, a, { preis: 99 }).data, vals({ menge: '4' }), NOW).data;
  const there = T.add(T.edit(T.remove(base, c).data, a, { hypothese: 'x' }).data, vals({ menge: '5' }), NOW).data;
  const m = T.merge(base, here, there);
  assert.deepEqual(m.trades.map((t) => t.menge).sort(), [1, 4, 5]);
  assert.deepEqual([T.find(m, a).preis, T.find(m, a).hypothese], [99, 'x']);
  assert.equal(new Set(m.trades.map((t) => t.id)).size, 3);                   // beide Geräte hatten Nr. 4 vergeben
  assert.deepEqual(T.merge(m, m, m), m);
});

test('Abgleich: hier gelöscht, dort geändert bleibt; erster Abgleich löscht nichts', () => {
  const base = build({ menge: '1' }), k = base.trades[0].kennung;
  assert.equal(T.merge(base, T.empty(), T.edit(base, k, { preis: 5 }).data).trades.length, 1);
  assert.equal(T.merge(base, T.empty(), base).trades.length, 0);
  assert.equal(T.merge(null, base, build({ menge: '2' })).trades.length, 2);
  assert.equal(T.merge(null, base, base).trades.length, 1);
});

test('Prüfung lässt nur rechenbare Trades durch und behält unbekannte Felder', () => {
  const t = { ...build({}).trades[0], art: 'gutschrift', preis: 0 };
  assert.equal(T.clean(t).art, 'gutschrift');
  for (const o of [{ menge: '10' }, { menge: NaN }, { datum: 'gestern' }, { symbol: '<img>' }, { kennung: '"' }, { id: 1.5 }, { seite: 'x' }, { gebuehr: -1 }]) assert.equal(T.clean({ ...t, ...o }), null);
  assert.deepEqual(T.sanitize('x'), T.empty());
  assert.equal(T.sanitize({ trades: [t, t] }).trades.length, 1);
});

test('Owned folgt nur dem Wechsel im Depot', () => {
  const owned = (d) => W.find(W.withOwned(d), 'owned').tickers;
  const none = T.empty().trades, buy = build({ symbol: 'BRK.B' }, { symbol: 'SAP' });
  let l = W.addTickers(W.withOwned(W.empty()), 'owned', ['SAP.DE', 'AMD']).data;
  l = T.applyOwned(l, none, buy.trades).data;
  assert.deepEqual(owned(l), ['SAP.DE', 'AMD', 'BRK-B']);                     // SAP steht schon mit der anderen Notierung drin
  l = W.removeTicker(l, 'owned', 'BRK-B').data;
  assert.deepEqual(owned(T.applyOwned(l, buy.trades, T.add(buy, vals({ symbol: 'BRK.B' }), NOW).data.trades).data), ['SAP.DE', 'AMD']);   // von Hand entfernt bleibt entfernt
  const sold = T.add(buy, vals({ symbol: 'SAP', seite: 'verkauf' }), NOW).data;
  assert.deepEqual(owned(T.applyOwned(l, buy.trades, sold.trades).data), ['AMD']);
  assert.deepEqual(owned(T.applyOwned(W.empty(), none, build({ symbol: 'DE000ABC1234' }).trades).data), []);   // Papier ohne Kürzel
});

test('alte Sicherungen des Charting-Tools bekommen dieselbe Kennung wie dort und kommen nicht doppelt an', () => {
  const alt = { id: 3, erfasst: '2026-12-01T10:00:00+01:00', seite: 'kauf', symbol: 'SAP.DE', menge: 1, preis: 100, waehrung: 'EUR', datum: '2026-12-01' };
  const d = T.sanitize({ trades: T.withKeys([alt]) });
  assert.equal(d.trades[0].kennung, 'a3-20261201100000');
  assert.equal(T.merge(null, d, T.sanitize({ trades: T.withKeys([alt]) })).trades.length, 1);
  assert.equal(alt.kennung, undefined);
});

test('Zweitnotierungen aus den Daten des Laufs gehören zur selben Aktie, eine Aktie nie zu zweien', () => {
  T.addTwins([['BRK-B', 'BRYN.DE'], ['SAP.DE', 'SAPX'], ['SAP.DE', 'SAP'], ['ZZZ', 'SAP']]);
  T.addTwins([['BRK-B', 'BRYN.DE']]);
  assert.deepEqual(T.family('BRYN.DE'), ['BRK-B', 'BRYN.DE']);
  assert.deepEqual(T.family('SAPX'), ['SAP.DE', 'SAP', 'SAPX']);
  assert.deepEqual(T.family('ZZZ'), ['ZZZ']);
});
