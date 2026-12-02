// Tests für die Filter- und Sortierlogik des Dashboards. Aufruf: node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../docs/logic.js');

const rows = [
  { ticker: 'AAA', name: 'Alpha Corp', sector: 'Energy', price: 50, fv: 75, fv_pe: 60, fv_dcf: null, quality: 9, q_n: 10, fv_n: 4,
    fpe1: 12, fpe3: 9, rsi_w: 28, sma200w_dist: -55, sma50w_dist: -30, sma100d_dist: -12, signals: ['rsi_w_os', 'u_sma200w'], new_sig: ['rsi_w_os'], n_sig: 2 },
  { ticker: 'BBB', name: 'Beta Inc', sector: 'Utilities', price: 100, fv: 90, fv_pe: 120, quality: 4, q_n: 8, fv_n: 2,
    fpe1: 30, fpe3: 22, rsi_w: 61, sma200w_dist: 20, sma50w_dist: 5, sma100d_dist: 2, signals: ['vh_up_d'], new_sig: [], n_sig: 1 },
  { ticker: 'CCC', name: 'Gamma AG', sector: 'Energy', price: 20, fv: null, quality: null, q_n: 0, fv_n: 0,
    fpe1: null, rsi_w: null, sma200w_dist: null, signals: [], new_sig: [], n_sig: 0 },
];
const F = (over) => Object.assign(JSON.parse(JSON.stringify(L.DEFAULT_FILTER)), over || {});
const pick = (f) => rows.filter((r) => L.matches(r, f)).map((r) => r.ticker);

test('ohne Filter bleiben alle Aktien', () => assert.deepEqual(pick(F()), ['AAA', 'BBB', 'CCC']));

test('Suche nach Ticker und Name, ohne Groß-/Kleinschreibung', () => {
  assert.deepEqual(pick(F({ q: 'bet' })), ['BBB']);
  assert.deepEqual(pick(F({ q: ' aaa ' })), ['AAA']);
});

test('Signale: eines oder alle', () => {
  assert.deepEqual(pick(F({ signals: ['rsi_w_os', 'vh_up_d'] })), ['AAA', 'BBB']);
  assert.deepEqual(pick(F({ signals: ['rsi_w_os', 'vh_up_d'], sigMode: 'all' })), []);
  assert.deepEqual(pick(F({ signals: ['rsi_w_os', 'u_sma200w'], sigMode: 'all' })), ['AAA']);
  assert.deepEqual(pick(F({ onlyNew: true })), ['AAA']);
  assert.deepEqual(pick(F({ minSig: 1 })), ['AAA', 'BBB']);
});

test('Unterbewertung richtet sich nach der gewählten Methode', () => {
  assert.equal(L.upsideFor(rows[0], 'fv'), 50);
  assert.equal(L.upsideFor(rows[0], 'fv_dcf'), null);
  assert.deepEqual(pick(F({ minUpside: 15 })), ['AAA']);
  assert.deepEqual(pick(F({ minUpside: 15, fvMethod: 'fv_pe' })), ['AAA', 'BBB']);
  assert.deepEqual(pick(F({ minUpside: -20 })), ['AAA', 'BBB']);          // fehlender Fair Value fällt immer heraus
});

test('Qualität, KGV und Technik: fehlende Werte erfüllen keinen Filter', () => {
  assert.deepEqual(pick(F({ minQuality: 5 })), ['AAA']);
  assert.deepEqual(pick(F({ maxPe: 25 })), ['AAA']);
  assert.deepEqual(pick(F({ maxPe: 25, peYear: 3 })), ['AAA', 'BBB']);
  assert.deepEqual(pick(F({ maxRsiW: 30 })), ['AAA']);
  assert.deepEqual(pick(F({ below200: 50 })), ['AAA']);
  assert.deepEqual(pick(F({ below200: 60 })), []);
  assert.deepEqual(pick(F({ below50: 25, below100: 10 })), ['AAA']);
  assert.deepEqual(pick(F({ completeOnly: true })), ['AAA']);
  assert.deepEqual(pick(F({ sector: 'Energy' })), ['AAA', 'CCC']);
});

test('Sortierung: fehlende Werte stehen in beiden Richtungen am Ende', () => {
  const f = F();
  assert.deepEqual(L.sortRows(rows, 'upside', 'desc', f).map((r) => r.ticker), ['AAA', 'BBB', 'CCC']);
  assert.deepEqual(L.sortRows(rows, 'upside', 'asc', f).map((r) => r.ticker), ['BBB', 'AAA', 'CCC']);
  assert.deepEqual(L.sortRows(rows, 'ticker', 'desc', f).map((r) => r.ticker), ['CCC', 'BBB', 'AAA']);
  assert.deepEqual(L.sortRows(rows, 'new_n', 'desc', f).map((r) => r.ticker)[0], 'AAA');
  assert.equal(rows[0].ticker, 'AAA');                                      // Eingabe bleibt unverändert
});

test('Zustand in der Adresszeile: hin und zurück', () => {
  const s = { filter: F({ q: 'a b&c', signals: ['vh_s1_w', 'capit_d'], sigMode: 'all', minUpside: 20, below200: 50, peYear: 3, maxPe: 18.5, onlyNew: true, fvMethod: 'fv_ebit', sector: 'Health Care' }), view: 'bewertung', sortKey: 'upside', sortDir: 'asc' };
  assert.deepEqual(L.decodeState('#' + L.encodeState(s)), s);
  const empty = L.decodeState('');
  assert.deepEqual(empty.filter, L.DEFAULT_FILTER);
  assert.equal(L.encodeState(empty), '');
  assert.equal(L.decodeState('#fvm=boese&jahr=9&minSig=abc&q=%E0%A4%A').filter.fvMethod, 'fv');   // Unsinn wird ignoriert
  assert.equal(L.activeCount(s.filter), 7);
  assert.equal(L.activeCount(F()), 0);
});

test('Zahlenformat und Altersangaben', () => {
  assert.equal(L.fmt(1234.56, 1), '1.234,6'.replace('.', L.fmt(1000, 0).charAt(1)));   // Tausendertrenner je nach Umgebung
  assert.equal(L.fmt(null), '–');
  assert.equal(L.fmtPct(12.34, 1, true), '+12,3 %');
  assert.equal(L.fmtPct(-3, 0, true).replace('−', '-'), '-3 %');
  assert.equal(L.fmtPrice(12.5), '12,50');
  assert.match(L.fmtBig(3.2e12), /3,20 Bio\./);
  assert.equal(L.ageText(0, false), 'am letzten Handelstag');
  assert.equal(L.ageText(1, true), 'in der Vorwoche');
  assert.equal(L.ageText(3, false), 'vor 3 Handelstagen');
});

test('CSV-Export maskiert Trennzeichen und Listen', () => {
  const csv = L.toCsv([{ a: 'x,y', b: ['s1', 's2'], c: null, d: 1.5 }], ['a', 'b', 'c', 'd']);
  assert.equal(csv, 'a,b,c,d\n"x,y","s1;s2",,1.5');
});

// ── Weltweite Aktienliste ──
const world = [
  { ticker: 'AAPL', name: 'Apple', idx: 'SW', ctry: 'US', cur: 'USD', signals: [] },
  { ticker: 'AOS', name: 'A. O. Smith', idx: 'S', signals: [] },                            // ältere Zeile ohne Land: gilt als USA
  { ticker: '7203.T', name: 'Toyota', idx: 'W', ctry: 'JP', cur: 'JPY', signals: [] },
  { ticker: 'SHEL.L', name: 'Shell', idx: 'W', ctry: 'GB', cur: 'GBp', cur_m: 'GBP', signals: [] },
  { ticker: 'SAP.DE', name: 'SAP', idx: 'W', ctry: 'DE', cur: 'EUR', signals: [] },
];
const pickW = (f) => world.filter((r) => L.matches(r, f)).map((r) => r.ticker);

test('Filter nach Liste, Region und Land der Börse', () => {
  assert.deepEqual(pickW(F({ liste: 'S' })), ['AAPL', 'AOS']);
  assert.deepEqual(pickW(F({ liste: 'W' })), ['AAPL', '7203.T', 'SHEL.L', 'SAP.DE']);
  assert.deepEqual(pickW(F({ region: 'Europa' })), ['SHEL.L', 'SAP.DE']);
  assert.deepEqual(pickW(F({ region: 'Nordamerika' })), ['AAPL', 'AOS']);
  assert.deepEqual(pickW(F({ land: 'JP' })), ['7203.T']);
  assert.deepEqual(pickW(F({ liste: 'S', region: 'Europa' })), []);
  assert.equal(L.activeCount(F({ liste: 'W', land: 'JP' })), 2);
  assert.equal(L.regionOf({ ctry: 'XX' }), 'Übrige');
  assert.equal(L.countryName('AT'), 'Österreich');
});

test('Liste, Region und Land stehen in der Adresszeile', () => {
  const s = { filter: F({ liste: 'W', region: 'Asien-Pazifik', land: 'IN' }), view: 'signale', sortKey: null, sortDir: 'desc' };
  const back = L.decodeState(L.encodeState(s));
  assert.deepEqual([back.filter.liste, back.filter.region, back.filter.land], ['W', 'Asien-Pazifik', 'IN']);
  assert.equal(L.decodeState('liste=X').filter.liste, '');                                  // unbekannter Wert wird ignoriert
});

test('Ergebnisdatei als Tabelle wird zu Zeilen, die alte Form bleibt lesbar', () => {
  assert.deepEqual(L.unpack({ cols: ['ticker', 'price', 'signals'], rows: [['A', 1.5, ['x']], ['B', null, []]] }),
    [{ ticker: 'A', price: 1.5, signals: ['x'] }, { ticker: 'B', price: null, signals: [] }]);
  assert.deepEqual(L.unpack({ rows: [{ ticker: 'A' }] }), [{ ticker: 'A' }]);
  assert.deepEqual(L.unpack({}), []);
});

test('Währung: Zeichen je Aktie und für Beträge', () => {
  assert.equal(L.curOf(world[0]), '$');
  assert.equal(L.curOf(world[1]), '$');                                                     // ohne Angabe: US-Aktie in Dollar
  assert.equal(L.curOf(world[2]), '¥');
  assert.equal(L.curOf(world[3]), 'p');                                                     // Kurs in Pence …
  assert.equal(L.curOf(world[3], true), '£');                                               // … Beträge in Pfund
  assert.equal(L.curOf({ ctry: 'IN', cur: 'INR' }), 'INR');
  assert.equal(L.curOf({ ctry: 'IN' }), '');                                                // Währung noch unbekannt: nichts behaupten
});

test('Kürzel für Yahoo, TradingView und Dateinamen', () => {
  assert.equal(L.yahooSymbol('BRK.B'), 'BRK-B');
  assert.equal(L.yahooSymbol('7203.T'), '7203.T');
  assert.equal(L.yahooSymbol('NOVO-B.CO'), 'NOVO-B.CO');
  assert.equal(L.tvSymbol('AAPL'), 'AAPL');
  assert.equal(L.tvSymbol('BRK.B'), 'BRK.B');
  assert.equal(L.tvSymbol('7203.T'), 'TSE:7203');
  assert.equal(L.tvSymbol('0700.HK'), 'HKEX:700');
  assert.equal(L.tvSymbol('SAP.DE'), 'XETR:SAP');
  assert.equal(L.tvSymbol('NOVO-B.CO'), 'OMXCOP:NOVO_B');
  assert.equal(L.tvSymbol('600519.SS'), 'SSE:600519');
  assert.equal(L.fileKey('M&M.NS'), 'M_M.NS');
  assert.equal(L.fileKey('BRK.B'), 'BRK.B');
});
