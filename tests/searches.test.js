/* Tests der eigenen Kandidaten-Suchen. Aufruf: node --test tests/searches.test.js */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const L = require('../docs/logic.js');
const S = require('../docs/searches.js');
const F = require('../docs/savedfilters.js');
const I = require('../docs/info.js');

const HITS = { v: 1, date: '2026-12-23', window: 30, rules: [{ key: 'r1', name: 'Regel eins' }, { key: 'r2', name: 'Regel zwei' }, { key: 'r3', name: 'Regel drei' }],
  hits: { AAA: [[0, 0, '2026-12-23', 0], [1, 4, '2026-12-17', 2.5]], BBB: [[0, 6, '2026-12-15', -3]], CCC: [[9, 0, '2026-12-23', 0]] } };
const world = () => [
  { ticker: 'AAA', name: 'Alpha', quality: 6, upside: 10, signals: ['s1'], new_sig: ['s1'], div_yield: 3.25, price: 10, fv: 11 },
  { ticker: 'BBB', name: 'Beta', quality: 9, upside: 40, signals: ['s1', 's2'], new_sig: [], div_yield: 1, price: 10, fv: 14 },
  { ticker: 'CCC', name: 'Gamma', quality: 8, upside: 5, signals: [], new_sig: [], div_yield: 6, price: 10, fv: 10.5 },
  { ticker: 'toString', name: 'Kürzel wie ein Wort von JavaScript', signals: [] },
];
const SIGNALS = [{ code: 's1', label: 'Signal eins', group: 'RSI' }, { code: 's2', label: 'Signal zwei', group: 'RSI' }];
const n = S.names(SIGNALS, S.attach([], HITS));

test('Auslöser hängen an den Aktien, Unbekanntes fällt weg', () => {
  const rows = world(), index = S.attach(rows, HITS);
  assert.deepEqual(rows[0].hits, [{ key: 'r1', ago: 0, date: '2026-12-23', since: 0 }, { key: 'r2', ago: 4, date: '2026-12-17', since: 2.5 }]);
  assert.deepEqual([rows[2].hits, rows[3].hits], [[], []]);
  assert.deepEqual([index.byKey.r2.name, index.window, index.date], ['Regel zwei', 30, '2026-12-23']);
  assert.deepEqual(S.attach(rows, null).list, []);                          // Datei fehlt (Stand von vor dem Umbau)
  assert.deepEqual(rows[0].hits, []);
});

test('Suche mit Regeln: neu ist, was am letzten Handelstag ausgelöst hat', () => {
  const rows = world();
  S.attach(rows, HITS);
  const r = S.evaluate(rows, S.filter({ rules: ['r1', 'r2'] }));
  assert.deepEqual(r.items.map((i) => [i.row.ticker, i.isNew, i.ago, i.hits.length]), [['AAA', true, 0, 2], ['BBB', false, 6, 1]]);
  assert.deepEqual([r.nNew, r.dated], [1, true]);
  assert.deepEqual(S.evaluate(rows, S.filter({ rules: ['r1'], minQuality: 7 })).items.map((i) => i.row.ticker), ['BBB']);
});

test('Suche mit Signalen und Suche nur nach Kennzahlen', () => {
  const rows = world();
  const sig = S.evaluate(rows, S.filter({ signals: ['s1', 's2'] }));
  assert.deepEqual(sig.items.map((i) => [i.row.ticker, i.isNew, i.signals]), [['AAA', true, ['s1']], ['BBB', false, ['s1', 's2']]]);
  assert.equal(sig.dated, true);
  const val = S.evaluate(rows, S.filter({ minQuality: 5 }));
  assert.deepEqual(val.items.map((i) => i.row.ticker), ['BBB', 'CCC', 'AAA']);          // ohne Auslöser zählt die Qualität
  assert.deepEqual([val.nNew, val.dated], [0, false]);
});

test('Treffer nach einer Kennzahl sortieren, fehlende Werte am Ende', () => {
  const rows = world(), f = S.filter({});
  const items = S.evaluate(rows, f).items;
  assert.deepEqual(S.sortItems(items, 'div_yield', f).map((i) => i.row.ticker), ['CCC', 'AAA', 'BBB', 'toString']);
  assert.deepEqual(S.sortItems(items, 'ticker:asc', f).map((i) => i.row.ticker), ['AAA', 'BBB', 'CCC', 'toString']);
  assert.deepEqual(items.length, 4);
});

test('Bedingungen in Worten, einzeln entfernbar', () => {
  const f = S.filter({ rules: ['r1', 'weg'], signals: ['s2'], minQuality: 7, below200: 30, minPeg: 0.5, maxPeg: 1, land: 'DE', liste: 'S', growth: true, completeOnly: true, onlyNew: true, minSig: 2,
    q: 'sap', sector: 'Energy', region: 'Europe', ranges: { div_yield: [3, null], mcap_usd: [0.5, null], div_streak: [5, null] }, net: [60, null, null, 50, null, null] });
  const all = S.conditions(f, n);
  assert.deepEqual(all.map((c) => c.text), ['Regel eins', 'weg', 'Signal zwei', 'New signal since the last run', 'At least 2 signals', '“sap”', 'Quality score from 7', 'PEG ratio 0.5 to 1',
    'Dividend yield from 3%', 'Consecutive increases from 5\u00a0years', '30% below 200-week average', 'Market cap from $0.5bn', 'Forecast growth',
    'Spider chart: Valuation from 60, Profitability from 50', 'Complete data', 'S&P 500', 'Europe', 'Germany', 'Energy']);
  let rest = f;
  all.forEach((c, i) => { rest = S.without(rest, c.id); assert.equal(S.conditions(rest, n).length, all.length - i - 1, c.id); });
  assert.deepEqual(rest, S.filter({}));
  assert.equal(S.conditions(f, n).length, all.length);                                   // without ändert die Vorlage nicht
});

test('Zusammenfassung einer Suche in einem Satz', () => {
  assert.equal(S.summary(S.filter({ rules: ['r1'], days: 1 }), n), 'Regel eins on the last trading day');
  assert.equal(S.summary(S.filter({ rules: ['r1', 'r2', 'r3'], minQuality: 6 }), n), 'Regel eins or 2 more in the last 10 trading days. Quality score from 6');
  assert.equal(S.summary(S.filter({ rules: ['r1', 'r2'], ruleMode: 'all', days: 5 }), n), 'Regel eins and Regel zwei in the last 5 trading days');
  assert.equal(S.summary(S.filter({ net: [55, 55, 55, 55, 55, 55] }), n), 'Spider chart: on all axes from 55');
  assert.equal(S.summary(S.filter({ net: [55, null, 0, null, null, null], netMode: 'like' }), n), 'Profile 85% like Valuation 55, Past growth 0');
  assert.equal(S.rangeText(S.filter({ fvMethod: 'fv_dcf' }), 'upside', 20, null), 'Fair value (DCF) at least 20% above the price');
  assert.equal(S.rangeText(S.filter({ peYear: 2 }), 'fpe_sel', null, 15), 'Forward P/E +2 up to 15');
  assert.equal(S.rangeText(S.filter({}), 'sma200w_dist', -5, 10), 'Distance to the 200-week average -5 to 10%');
});

test('bei jedem Treffer stehen die Werte, nach denen gesucht wurde', () => {
  const f = S.filter({ minQuality: 5, minUpside: 20, ranges: { div_yield: [3, null], mcap_usd: [1, null] } });
  const row = { ticker: 'A', price: 10, fv: 15, quality: 8, div_yield: 3.25, mcap_usd: 2.5e9 };
  assert.deepEqual(S.facts(row, f), [['Quality score', '8/10'], ['Distance to fair value', '+50%'], ['Dividend yield', '3.3%'], ['Market cap', '$2.5bn']]);
  assert.equal(S.metricText({}, 'roe', f), '–');
  L.METRICS.forEach((m) => assert.doesNotMatch(S.metricText({ [m.key]: 5, price: 10, fv: 10, fpe1: 5 }, m.key, f), /–|NaN|undefined/, m.key));
});

test('die geprüften Regeln als Suche: dieselben Regeln und Grenzen wie in config.yaml', () => {
  const f = S.standardFilter({ setups: [{ key: 'r1' }, { key: 'r2' }], window: 10, min_quality: 6, min_mcap_musd: 500, forecast_growth: true, min_growth: 10 });
  assert.deepEqual(f, S.filter({ rules: ['r1', 'r2'], days: 10, minQuality: 6, growth: true, ranges: { mcap_usd: [0.5, null], fc_min: [10, null] } }));
  assert.ok(S.conditions(f, n).some((c) => c.text === 'Expected growth, weakest year from 10%'));      // die Bedingung ist zu lesen und zu ändern
  assert.deepEqual(S.standardFilter(null), S.filter({}));
});

test('Vorlagen sind gültige Suchen und überstehen das Speichern', () => {
  const F = require('../docs/savedfilters.js');
  S.TEMPLATES.forEach((t) => {
    assert.deepEqual(F.decode(F.encode(t.filter)), t.filter, t.key);
    assert.ok(t.name && t.text && S.summary(t.filter, n).length > 10, t.key);
  });
  assert.equal(new Set(S.TEMPLATES.map((t) => t.key)).size, S.TEMPLATES.length);
});

test('Vorlagendatei: hin und zurück unverändert, auch aus einer Sicherung der eigenen Suchen', () => {
  const rules = S.standardFilter({ setups: [{ key: 'r1' }], window: 10, min_quality: 6 }), text = S.toFile([{ name: 'Tested rules', filter: rules }, { name: 'Dividend', filter: S.TEMPLATES[1].filter }]);
  const back = S.fromFile('\uFEFF' + text);                                                // manche Programme schreiben ein Zeichen davor
  assert.deepEqual(back.items.map((x) => [x.name, x.filter]), [['Tested rules', rules], ['Dividend', S.TEMPLATES[1].filter]]);
  assert.equal(back.items[0].state, F.encode(rules));                                     // daran erkennt die Seite, dass es die Suche schon gibt
  assert.equal(S.fromFile(JSON.stringify(F.save(F.sanitize(null), 'Mine', rules).data)).items[0].name, 'Mine');
});

test('Vorlagendatei: Fremdes und Leeres wird abgelehnt, Unbekanntes fällt weg', () => {
  for (const bad of ['', 'kein JSON', '[]', 'null', '{"a":1}', '{"templates":[{"name":"x","state":"minQuality=6"}]}']) assert.match(S.fromFile(bad).error, /not a template file/, bad);
  const file = (...templates) => S.fromFile(JSON.stringify({ type: 'screener-templates', v: 1, templates }));
  assert.match(file().error, /no usable template/);
  assert.match(file(null, 'x', { name: '', state: 'minQuality=6' }, { name: 'a', state: 7 }, { name: 'b', state: 'unsinn=1' }, { name: 'c', state: 'minQuality=6&q=' + 'x'.repeat(5000) }).error, /no usable template/);
  const ok = file({ name: ' A ', state: 'minQuality=6&boese=<b>', id: 'x' });
  assert.deepEqual([ok.items.length, ok.items[0].name, ok.items[0].state, ok.error], [1, 'A', 'minQuality=6', undefined]);
});

test('Verteilung für den Schieberegler: Ausreißer drücken nicht alles in einen Balken', () => {
  const rows = Array.from({ length: 200 }, (_, i) => ({ roe: i / 10 })).concat([{ roe: 5000 }, { roe: null }, {}]);
  const h = S.histogram(rows, 'roe', S.filter({}), 20);
  assert.equal(h.bins.reduce((a, b) => a + b, 0), 201);
  assert.deepEqual([h.n, h.missing, h.lo], [201, 2, 0]);
  assert.ok(h.hi <= 21 && h.median >= 9 && h.median <= 11);
  assert.equal(S.histogram([{ roe: 1 }], 'roe', S.filter({})), null);
  const pe = S.histogram(rows.map((r, i) => ({ pe_ttm: i % 2 ? -5 : 10 + i / 50 })), 'pe_ttm', S.filter({}), 10);
  assert.ok(pe.lo >= 10);                                                                // Verluste gehören nicht in die Verteilung des KGV
});

test('jede Kennzahl, die sich eingrenzen lässt, hat eine Erklärung', () => {
  L.METRICS.forEach((m) => assert.ok(I.key(m.key), m.key + ' fehlt in info.js'));
});

test('das Fenster der Auslöser passt zum längsten Zeitfenster einer Suche', () => {
  const py = fs.readFileSync(path.join(__dirname, '..', 'screener', 'candidates.py'), 'utf8');
  const days = Number(/^HIT_WINDOW = (\d+)/m.exec(py)[1]);
  assert.equal(L.decodeState('regeln=a&tage=' + days).filter.days, days);
  assert.equal(L.decodeState('regeln=a&tage=' + (days + 1)).filter.days, L.DEFAULT_FILTER.days);
});
