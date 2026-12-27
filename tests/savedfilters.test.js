/* Tests der gespeicherten Filter. Aufruf: node --test tests/savedfilters.test.js */
const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('../docs/savedfilters.js');
const L = require('../docs/logic.js');

const filter = (x) => Object.assign(JSON.parse(JSON.stringify(L.DEFAULT_FILTER)), x);
const none = F.sanitize(null);

test('speichern und wiederherstellen: nur die Filter, ohne Ansicht und Watchlist', () => {
  const f = filter({ minQuality: 7, signals: ['rsi_w_os'], sigMode: 'all', land: 'DE' });
  const r = F.save(none, '  Gute   Firmen ', f);
  assert.equal(r.data.filters[0].name, 'Gute Firmen');
  assert.deepEqual(F.decode(r.data.filters[0].state), f);
  assert.doesNotMatch(r.data.filters[0].state, /ansicht|wl=|sort/);
  assert.deepEqual(none.filters, []);                                         // die Eingabe bleibt unberührt
});

test('gleicher Name ersetzt, ohne Rücksicht auf Groß- und Kleinschreibung', () => {
  const a = F.save(none, 'Test', filter({ minQuality: 5 }));
  const b = F.save(a.data, 'TEST', filter({ minQuality: 9 }));
  assert.equal(b.data.filters.length, 1);
  assert.equal(b.id, a.id);
  assert.equal(F.decode(b.data.filters[0].state).minQuality, 9);
});

test('ohne Namen, ohne Filter und über der Obergrenze gibt es eine Meldung', () => {
  assert.ok(F.save(none, ' ', filter({ minQuality: 5 })).error);
  assert.ok(F.save(none, 'Leer', filter({})).error);
  let d = none;
  for (let i = 0; i < F.MAX_FILTERS; i++) d = F.save(d, 'F' + i, filter({ minQuality: 1 })).data;
  assert.ok(F.save(d, 'Noch einer', filter({ minQuality: 1 })).error);
  assert.equal(F.save(d, 'F3', filter({ minQuality: 2 })).error, undefined);  // ersetzen geht weiterhin
});

test('beschädigter Inhalt fällt weg, nichts wirft', () => {
  [null, 5, 'x', [], { filters: 3 }, { filters: [null, {}, { name: 'A' }, { name: '', state: 'q=x' }] }].forEach((x) => assert.deepEqual(F.sanitize(x).filters, []));
  const d = F.sanitize({ filters: [{ id: '__proto__', name: 'A', state: 'q=x&boese=<script>' }, { id: 'a', name: 'a', state: 'q=y' }] });
  assert.deepEqual(d.filters.map((f) => f.name), ['A', 'a (2)']);
  assert.equal(d.filters[0].state, 'q=x');
});

test('eine Suche ändern: Name und Filter, ohne eine andere zu überschreiben', () => {
  const a = F.save(none, 'Eins', filter({ minQuality: 5 })), b = F.save(a.data, 'Zwei', filter({ minQuality: 6 }));
  const c = F.change(b.data, a.id, ' Eins neu ', filter({ rules: ['lt_any50'], growth: true }));
  assert.deepEqual(c.data.filters.map((f) => f.name), ['Eins neu', 'Zwei']);
  assert.deepEqual(F.decode(F.find(c.data, a.id).state), filter({ rules: ['lt_any50'], growth: true }));
  assert.match(F.change(b.data, a.id, 'zwei', filter({ minQuality: 5 })).error, /gibt es schon/);
  assert.ok(F.change(b.data, a.id, '', filter({ minQuality: 5 })).error);
  assert.ok(F.change(b.data, a.id, 'Eins', filter({})).error);
  assert.equal(F.change(b.data, a.id, 'EINS', filter({ minQuality: 5 })).error, undefined);          // nur die Schreibweise geändert
  const gone = F.change(b.data, 'weg', 'Drei', filter({ minQuality: 5 }));                             // auf einem anderen Gerät gelöscht
  assert.deepEqual(gone.data.filters.map((f) => f.name), ['Eins', 'Zwei', 'Drei']);
});

test('Bedingungen, die eine ältere Fassung verloren hat, lassen sich ergänzen', () => {
  const full = F.encode(filter({ minQuality: 5, rules: ['r1'], net: [50, null, null, null, null, null] })), old = F.encode(filter({ minQuality: 7 }));
  assert.equal(F.extended(full), true);
  assert.equal(F.extended(old), false);
  assert.deepEqual(F.decode(F.restore(old, full)), filter({ minQuality: 7, rules: ['r1'], net: [50, null, null, null, null, null] }));
  assert.deepEqual(F.decode(F.restore('', full)), filter({ rules: ['r1'], net: [50, null, null, null, null, null] }));
  assert.equal(F.restore(full, old), full);
  assert.equal(F.restore(old, old), old);
});
