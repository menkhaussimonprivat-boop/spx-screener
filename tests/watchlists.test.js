/* Tests der Watchlists (Anlegen, Aktien, Speicher, Sichern). Aufruf: node --test tests/watchlists.test.js */
const test = require('node:test');
const assert = require('node:assert/strict');
const W = require('../docs/watchlists.js');
const L = require('../docs/logic.js');

/* Ersatz für localStorage; mit fail = 'set' oder 'get' verhält er sich wie ein gesperrter oder voller Speicher. */
function fakeStorage(init, fail) {
  const m = new Map(Object.entries(init || {}));
  return {
    m,
    getItem: (k) => { if (fail === 'get') throw new Error('gesperrt'); return m.has(k) ? m.get(k) : null; },
    setItem: (k, v) => { if (fail) throw new Error('voll'); m.set(k, String(v)); },
  };
}
const names = (d) => d.lists.map((l) => l.name);

test('Ticker: Großbuchstaben, Punkt und Bindestrich bleiben, Unsinn fällt weg', () => {
  assert.equal(W.normTicker(' nvda '), 'NVDA');
  assert.equal(W.normTicker('brk.b'), 'BRK.B');
  assert.equal(W.normTicker('7203.t'), '7203.T');
  assert.equal(W.normTicker('M&M.NS'), 'M&M.NS');
  ['', '   ', '<b>', 'A B', '.X', '"A"', null, undefined, 'A'.repeat(33)].forEach((x) => assert.equal(W.normTicker(x), '', String(x)));
});

test('jeder Ticker der echten Aktienliste ist gültig, und keine zwei unterscheiden sich nur in der Schreibweise', () => {
  const fs = require('node:fs'), path = require('node:path');
  const first = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').split('\n').slice(1).map((l) => l.split(',')[0]).filter(Boolean);
  const all = [...first('data/universe/ftse_all_world.csv'), ...first('data/sp500_snapshot.csv')];
  assert.ok(all.length > 3000, 'nur ' + all.length + ' Ticker gelesen');
  assert.deepEqual(all.filter((t) => W.normTicker(t) !== t.toUpperCase()), []);
  const seen = new Map();
  all.forEach((t) => { const k = W.normTicker(t); assert.ok(!seen.has(k) || seen.get(k) === t, k + ' doppelt'); seen.set(k, t); });
  ['BRK.B', 'BF-B', '2330.TW', '0700.HK', '7203.T'].forEach((t) => assert.equal(W.normTicker(t), t));
});

test('Eingabe mit mehreren Tickern: getrennt durch Leerzeichen, Komma, Semikolon, Zeilen; ohne Doppelte', () => {
  const p = W.parseTickers('nvda, AMD;tsm\nnvda  <x> 7203.T');
  assert.deepEqual(p.tickers, ['NVDA', 'AMD', 'TSM', '7203.T']);
  assert.deepEqual(p.invalid, ['<x>']);
  assert.deepEqual(W.parseTickers('').tickers, []);
});

test('Liste anlegen, umbenennen, löschen: Namen sind eindeutig, die Eingabe bleibt unverändert', () => {
  const d0 = W.empty();
  const a = W.createList(d0, '  Tech   Werte ');
  assert.equal(d0.lists.length, 0);
  assert.deepEqual(names(a.data), ['Tech Werte']);
  assert.match(a.id, /^[a-z0-9]+$/);
  assert.ok(W.createList(a.data, 'tech werte').error);                      // gleicher Name, egal wie geschrieben
  assert.ok(W.createList(a.data, '   ').error);
  const b = W.createList(a.data, 'Dividenden');
  assert.deepEqual(names(b.data), ['Tech Werte', 'Dividenden']);
  assert.notEqual(a.id, b.id);
  assert.ok(W.renameList(b.data, b.id, 'TECH WERTE').error);                 // gehört schon der anderen Liste
  assert.deepEqual(names(W.renameList(b.data, b.id, 'Dividenden').data), ['Tech Werte', 'Dividenden']);   // der eigene Name ist kein Konflikt
  assert.deepEqual(names(W.renameList(b.data, b.id, 'Ertrag').data), ['Tech Werte', 'Ertrag']);
  assert.ok(W.renameList(b.data, 'gibtsnicht', 'X').error);
  assert.deepEqual(names(W.deleteList(b.data, a.id).data), ['Dividenden']);
  assert.ok(W.deleteList(b.data, 'gibtsnicht').error);
  assert.equal(W.createList(W.empty(), 'x'.repeat(100)).data.lists[0].name.length, W.MAX_NAME);
});

test('Aktien aufnehmen: bereits vorhandene und Doppelte zählen nicht, Entfernen und Umschalten', () => {
  let d = W.createList(W.empty(), 'A');
  const id = d.id;
  d = d.data;
  const r = W.addTickers(d, id, ['nvda', 'AMD', 'NVDA', '<x>']);
  assert.deepEqual(r.added, ['NVDA', 'AMD']);
  assert.deepEqual(W.addTickers(r.data, id, ['AMD', 'TSM']).added, ['TSM']);
  assert.deepEqual(W.addTickers(r.data, id, ['AMD']).already, ['AMD']);
  assert.deepEqual(d.lists[0].tickers, []);                                  // Eingabe unverändert
  const off = W.toggleTicker(r.data, id, 'nvda');
  assert.equal(off.on, false);
  assert.deepEqual(off.data.lists[0].tickers, ['AMD']);
  const on = W.toggleTicker(off.data, id, 'NVDA');
  assert.equal(on.on, true);
  assert.deepEqual(on.data.lists[0].tickers, ['AMD', 'NVDA']);
  assert.deepEqual(W.removeTicker(on.data, id, 'amd').data.lists[0].tickers, ['NVDA']);
  assert.ok(W.toggleTicker(r.data, 'gibtsnicht', 'NVDA').error);
  assert.ok(W.toggleTicker(r.data, id, '<x>').error);
});

test('Obergrenzen: Aktien je Liste und Zahl der Listen', () => {
  let d = W.createList(W.empty(), 'Groß');
  const id = d.id;
  const many = Array.from({ length: W.MAX_TICKERS + 5 }, (_, i) => 'T' + i);
  const r = W.addTickers(d.data, id, many);
  assert.equal(r.added.length, W.MAX_TICKERS);
  assert.equal(r.full.length, 5);
  assert.ok(W.toggleTicker(r.data, id, 'NEU').error);
  let x = W.empty();
  for (let i = 0; i < W.MAX_LISTS; i++) x = W.createList(x, 'L' + i).data;
  assert.ok(W.createList(x, 'eine zu viel').error);
});

test('in welchen Listen eine Aktie steht', () => {
  let d = W.createList(W.empty(), 'A'); const a = d.id;
  d = W.createList(d.data, 'B'); const b = d.id;
  d = W.addTickers(d.data, a, ['NVDA']).data;
  d = W.addTickers(d, b, ['NVDA', 'AMD']).data;
  assert.deepEqual(W.listsOf(d, 'nvda').map((l) => l.name), ['A', 'B']);
  assert.deepEqual(W.listsOf(d, 'AMD').map((l) => l.name), ['B']);
  assert.deepEqual(W.listsOf(d, 'XYZ'), []);
  assert.deepEqual(W.listsOf(d, '<x>'), []);
});

test('sanitize: Unsinn, Doppelte und Gefährliches werden bereinigt, nichts wirft', () => {
  [null, undefined, 5, 'x', [], {}, { lists: 'x' }, { lists: [null, 3, 'a', []] }].forEach((raw) => assert.deepEqual(W.sanitize(raw), W.empty()));
  const d = W.sanitize({ lists: [
    { id: 'abc', name: ' <img src=x onerror=1> ', tickers: ['nvda', 'NVDA', '<x>', {}, null, 'amd'] },
    { id: 'abc', name: '<IMG src=x onerror=1>', tickers: 'kein array' },       // Kennung doppelt, Name gleich (ohne Rücksicht auf Schreibweise)
    { id: '../../x', name: 'Zwei' },                                           // ungültige Kennung
    { name: '' },
    { id: 'constructor', name: '__proto__', tickers: ['__proto__', 'CONSTRUCTOR'] },
  ] });
  assert.equal(d.lists.length, 4);
  assert.equal(d.lists[0].id, 'abc');
  assert.deepEqual(d.lists[0].tickers, ['NVDA', 'AMD']);
  assert.notEqual(d.lists[1].id, 'abc');
  assert.notEqual(d.lists[1].name.toLowerCase(), d.lists[0].name.toLowerCase());
  assert.match(d.lists[2].id, /^[a-z0-9]+$/);
  assert.equal(new Set(d.lists.map((l) => l.id)).size, 4);
  assert.deepEqual(d.lists[3].tickers, ['CONSTRUCTOR']);                       // „__proto__“ beginnt mit Unterstrich und ist kein Ticker
});

test('Speicher: lesen, ändern, schreiben, beschädigter Inhalt', () => {
  const st = fakeStorage();
  const store = W.createStore(st);
  assert.deepEqual(store.get(), W.empty());
  const r = store.update((d) => W.createList(d, 'Beobachten'));
  assert.equal(r.saved, true);
  assert.ok(st.m.has(W.KEY));
  assert.deepEqual(names(W.createStore(st).get()), ['Beobachten']);           // ein neuer Besuch findet die Liste wieder
  const bad = store.update((d) => W.createList(d, 'beobachten'));
  assert.ok(bad.error);
  assert.deepEqual(names(store.get()), ['Beobachten']);
  ['{kaputt', 'null', '42', '"x"', '{"lists": 5}'].forEach((raw) => assert.deepEqual(W.createStore(fakeStorage({ [W.KEY]: raw })).get(), W.empty(), raw));
  assert.equal(store.persistent(), true);
});

test('Speicher: eine Änderung in einem anderen Tab geht nicht verloren', () => {
  const st = fakeStorage();
  const tab1 = W.createStore(st), tab2 = W.createStore(st);
  const a = tab1.update((d) => W.createList(d, 'A'));
  tab2.get();                                                                 // Tab 2 kennt Liste A
  const b = tab1.update((d) => W.addTickers(d, a.id, ['NVDA']));
  assert.deepEqual(b.added, ['NVDA']);
  tab2.update((d) => W.createList(d, 'B'));                                   // Tab 2 ändert danach, ohne Tab 1 überschrieben zu haben
  const d = tab1.get();
  assert.deepEqual(names(d), ['A', 'B']);
  assert.deepEqual(d.lists[0].tickers, ['NVDA']);
});

test('Speicher gesperrt oder voll: die Seite arbeitet weiter und meldet es', () => {
  [fakeStorage({}, 'set'), fakeStorage({}, 'get'), null].forEach((st) => {
    const store = W.createStore(st);
    /* Ob Schreiben scheitert, zeigt sich erst beim ersten Versuch: Vorher gilt der Speicher als brauchbar (außer er lässt sich nicht einmal lesen). */
    const a = store.update((d) => W.createList(d, 'A'));
    assert.equal(a.saved, false);
    assert.equal(a.error, undefined);
    const b = store.update((d) => W.addTickers(d, a.id, ['NVDA']));
    assert.deepEqual(b.added, ['NVDA']);
    assert.deepEqual(store.get().lists[0].tickers, ['NVDA']);                // der Stand im Arbeitsspeicher bleibt erhalten
    assert.equal(store.persistent(), false);
  });
});

test('Sichern und Laden: Hin und zurück, Zusammenführen ohne Verlust', () => {
  let d = W.createList(W.empty(), 'Tech'); const t = d.id;
  d = W.addTickers(d.data, t, ['NVDA', 'AMD']).data;
  d = W.createList(d, 'Dividenden').data;
  const json = W.exportJson(d);
  assert.deepEqual(JSON.parse(json).lists.map((l) => l.name), ['Tech', 'Dividenden']);
  assert.deepEqual(W.importMerge(W.empty(), json).data, d);                   // auf ein leeres Gerät: gleiche Listen, gleiche Kennungen

  let other = W.createList(W.empty(), 'tech'); const o = other.id;            // anderes Gerät: Liste „tech“ mit anderer Aktie, dazu eine eigene
  other = W.addTickers(other.data, o, ['TSM', 'AMD']).data;
  other = W.createList(other, 'Nur hier').data;
  const m = W.importMerge(other, json);
  assert.deepEqual(names(m.data), ['tech', 'Nur hier', 'Dividenden']);
  assert.deepEqual(m.data.lists[0].tickers, ['TSM', 'AMD', 'NVDA']);          // AMD nicht doppelt, nichts gelöscht
  assert.deepEqual([m.made, m.merged, m.tickers], [1, 1, 1]);
  assert.equal(other.lists[0].tickers.length, 2);                              // Eingabe unverändert
  assert.deepEqual(W.importMerge(m.data, json).data, m.data);                  // ein zweites Mal Laden ändert nichts
});

test('Laden: falsche Dateien liefern eine Meldung statt eines Fehlers', () => {
  const d = W.empty();
  ['', '   ', 'kein json', '{}', '[]', '{"lists": []}', '{"lists": [{"name": ""}]}', 'null', '42'].forEach((x) => assert.ok(W.importMerge(d, x).error, x));
  assert.ok(W.importMerge(d, 'x'.repeat(1000001)).error);
  assert.ok(W.importMerge(d, null).error);
  const evil = W.importMerge(d, JSON.stringify({ lists: [{ id: '<script>', name: '<b onmouseover=1>x</b>', tickers: ['<img>', 'ok'] }] }));
  assert.deepEqual(evil.data.lists[0].tickers, ['OK']);                        // Namen sind Text und werden im Dashboard maskiert
  assert.match(evil.data.lists[0].id, /^[a-z0-9]+$/);
});

test('Adresszeile: gewählte Watchlist hin und zurück, ohne die bisherigen Zustände zu ändern', () => {
  const base = { filter: JSON.parse(JSON.stringify(L.DEFAULT_FILTER)), view: 'signale', sortKey: null, sortDir: 'desc' };
  assert.equal(L.encodeState(base), '');
  assert.equal('watch' in L.decodeState(''), false);
  const s = Object.assign({}, base, { watch: 'w1abc', view: 'bewertung' });
  assert.equal(L.encodeState(s), 'wl=w1abc&ansicht=bewertung');
  assert.deepEqual(L.decodeState('#' + L.encodeState(s)), s);
  assert.equal('watch' in L.decodeState('wl=%3Cscript%3E'), false);            // ungültige Kennung wird ignoriert
  assert.equal(L.activeCount(base.filter), 0);                                 // die Watchlist ist kein Filter und zählt nicht
});

test('Seite: Knöpfe, Markup und Skriptreihenfolge', () => {
  const html = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'docs', 'index.html'), 'utf8');
  assert.ok(html.indexOf('src="logic.js"') < html.indexOf('src="watchlists.js"') && html.indexOf('src="watchlists.js"') < html.indexOf('<script>\n(function'));
  assert.ok(html.includes('id="wlbar"'));
  const acts = new Set([...html.matchAll(/data-act="(wl[A-Za-z]+)"/g)].map((m) => m[1]));
  assert.ok(acts.size >= 6, [...acts].join());
  acts.forEach((a) => assert.ok(html.includes("a === '" + a + "'"), 'kein Handler für ' + a));
  /* data-t öffnet im Klick-Handler eine Aktie: Das Stern-Fenster darf es nicht tragen, sonst baut jeder Klick darin die Seite neu auf. */
  assert.ok(!/pop\.dataset\.t\b/.test(html) && !/wlpop[^'"]*data-t=/.test(html));
});

/* ── Owned: gemeinsame Liste mit dem Charting-Tool ── */
test('Owned steht immer vorn, heißt immer gleich und lässt sich weder löschen noch umbenennen', () => {
  const d = W.withOwned(W.createList(W.empty(), 'Tech').data);
  assert.deepEqual(names(d), ['Owned', 'Tech']);
  assert.equal(d.lists[0].id, W.OWNED);
  assert.ok(W.deleteList(d, W.OWNED).error);
  assert.ok(W.renameList(d, W.OWNED, 'X').error);
  const s = W.sanitize({ lists: [{ id: 'a', name: 'Owned', tickers: ['AMD'] }, { id: 'owned', name: 'Depot', tickers: ['NVDA'] }] });
  assert.deepEqual(s.lists.map((l) => [l.id, l.name, l.tickers[0]]), [['owned', 'Owned', 'NVDA'], ['a', 'Owned (2)', 'AMD']]);
  assert.equal(W.withOwned(d), d);
});

test('eine selbst angelegte Liste „owned“ wird zur festen Liste, ohne Aktien zu verlieren', () => {
  const a = W.createList(W.empty(), 'owned'), b = W.addTickers(a.data, a.id, ['NVDA']).data;
  const d = W.withOwned(b);
  assert.deepEqual(d.lists, [{ id: 'owned', name: 'Owned', tickers: ['NVDA'] }]);
  assert.deepEqual(names(b), ['owned']);                                      // die Eingabe bleibt unberührt
});

test('Owned zählt nicht zur Obergrenze der eigenen Listen', () => {
  let d = W.withOwned(W.empty());
  for (let i = 0; i < W.MAX_LISTS; i++) d = W.createList(d, 'L' + i).data;
  assert.equal(d.lists.length, W.MAX_LISTS + 1);
  assert.equal(W.sanitize(d).lists.length, W.MAX_LISTS + 1);
  assert.ok(W.createList(d, 'Noch eine').error);
});

test('Kürzel aus dem Charting-Tool: Indizes und Währungen gelten, Aktienklassen werden angeglichen', () => {
  ['^GDAXI', 'EURUSD=X', 'GC=F', 'BTC-USD'].forEach((t) => assert.equal(W.normTicker(t), t));
  const d = { v: 1, lists: [{ id: 'owned', name: 'Owned', tickers: ['BRK-B', 'SAP.DE', 'BRK.B'] }] };
  const r = W.mapTickers(d, (t) => (t === 'BRK-B' ? 'BRK.B' : ''));
  assert.equal(r.changed, true);
  assert.deepEqual(r.data.lists[0].tickers, ['BRK.B', 'SAP.DE']);
  assert.equal(W.mapTickers(r.data, () => '').changed, false);
});
