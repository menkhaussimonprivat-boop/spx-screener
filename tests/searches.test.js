/* Tests der eigenen Kandidaten-Suchen. Aufruf: node --test tests/searches.test.js */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const L = require('../docs/logic.js');
const S = require('../docs/searches.js');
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
    q: 'sap', sector: 'Energy', region: 'Europa', ranges: { div_yield: [3, null], mcap_usd: [0.5, null], div_streak: [5, null] }, net: [60, null, null, 50, null, null] });
  const all = S.conditions(f, n);
  assert.deepEqual(all.map((c) => c.text), ['Regel eins', 'weg', 'Signal zwei', 'Neues Signal seit dem letzten Lauf', 'Mindestens 2 Signale', '„sap“', 'Qualitätsscore ab 7', 'PEG-Verhältnis 0,5 bis 1',
    'Dividendenrendite ab 3\u00a0%', 'Erhöhungen in Folge ab 5\u00a0Jahren', '30\u00a0% unter 200-Wochen-Schnitt', 'Börsenwert ab 0,5\u00a0Mrd. $', 'Wachstum laut Prognose',
    'Spinnennetz: Bewertung ab 60, Rentabilität ab 50', 'Vollständige Daten', 'S&P 500', 'Europa', 'Deutschland', 'Energy']);
  let rest = f;
  all.forEach((c, i) => { rest = S.without(rest, c.id); assert.equal(S.conditions(rest, n).length, all.length - i - 1, c.id); });
  assert.deepEqual(rest, S.filter({}));
  assert.equal(S.conditions(f, n).length, all.length);                                   // without ändert die Vorlage nicht
});

test('Zusammenfassung einer Suche in einem Satz', () => {
  assert.equal(S.summary(S.filter({ rules: ['r1'], days: 1 }), n), 'Regel eins am letzten Handelstag');
  assert.equal(S.summary(S.filter({ rules: ['r1', 'r2', 'r3'], minQuality: 6 }), n), 'Regel eins oder 2 weitere in den letzten 10 Handelstagen. Qualitätsscore ab 6');
  assert.equal(S.summary(S.filter({ rules: ['r1', 'r2'], ruleMode: 'all', days: 5 }), n), 'Regel eins und Regel zwei in den letzten 5 Handelstagen');
  assert.equal(S.summary(S.filter({ net: [55, 55, 55, 55, 55, 55] }), n), 'Spinnennetz: auf allen Achsen ab 55');
  assert.equal(S.summary(S.filter({ net: [55, null, 0, null, null, null], netMode: 'like' }), n), 'Profil zu 85\u00a0% wie Bewertung 55, Wachstum bisher 0');
  assert.equal(S.rangeText(S.filter({ fvMethod: 'fv_dcf' }), 'upside', 20, null), '20\u00a0% unter Fair Value (DCF)');
  assert.equal(S.rangeText(S.filter({ peYear: 2 }), 'fpe_sel', null, 15), 'Erwartetes KGV +2 bis 15');
  assert.equal(S.rangeText(S.filter({}), 'sma200w_dist', -5, 10), 'Abstand zum 200-Wochen-Schnitt -5 bis 10\u00a0%');
});

test('bei jedem Treffer stehen die Werte, nach denen gesucht wurde', () => {
  const f = S.filter({ minQuality: 5, minUpside: 20, ranges: { div_yield: [3, null], mcap_usd: [1, null] } });
  const row = { ticker: 'A', price: 10, fv: 15, quality: 8, div_yield: 3.25, mcap_usd: 2.5e9 };
  assert.deepEqual(S.facts(row, f), [['Qualitätsscore', '8/10'], ['Abstand zum Fair Value', '+50\u00a0%'], ['Dividendenrendite', '3,3\u00a0%'], ['Börsenwert', '2,5 Mrd.\u00a0$']]);
  assert.equal(S.metricText({}, 'roe', f), '–');
  L.METRICS.forEach((m) => assert.doesNotMatch(S.metricText({ [m.key]: 5, price: 10, fv: 10, fpe1: 5 }, m.key, f), /–|NaN|undefined/, m.key));
});

test('die Standard-Suche als eigener Filter: dieselben Regeln und Grenzen wie in config.yaml', () => {
  const f = S.standardFilter({ setups: [{ key: 'r1' }, { key: 'r2' }], window: 10, min_quality: 6, min_mcap_musd: 500, forecast_growth: true });
  assert.deepEqual(f, S.filter({ rules: ['r1', 'r2'], days: 10, minQuality: 6, growth: true, ranges: { mcap_usd: [0.5, null] } }));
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
