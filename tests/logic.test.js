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
