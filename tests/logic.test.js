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

test('Kennzahlen mit Grenzen: ältere Felder bleiben, wo sie sind, der Rest steht in ranges', () => {
  const f = F();
  L.setRange(f, 'quality', 7, null);
  L.setRange(f, 'peg', 0.5, 1);
  L.setRange(f, 'sma200w_dist', null, -30);
  L.setRange(f, 'div_yield', 3, null);
  L.setRange(f, 'mcap_usd', 0.5, 20);
  assert.deepEqual([f.minQuality, f.minPeg, f.maxPeg, f.below200, f.ranges], [7, 0.5, 1, 30, { div_yield: [3, null], mcap_usd: [0.5, 20] }]);
  assert.deepEqual(L.rangeOf(f, 'sma200w_dist'), [null, -30]);
  assert.deepEqual(L.rangesOf(f).map((r) => r.key), ['quality', 'peg', 'div_yield', 'sma200w_dist', 'mcap_usd']);
  assert.equal(L.activeCount(f), 6);
  // Grenzen, die das alte Feld nicht kennt: höchstens 10 % über dem Schnitt, Qualität höchstens 9
  L.setRange(f, 'sma200w_dist', -5, 10);
  L.setRange(f, 'quality', 7, 9);
  assert.deepEqual([f.below200, f.ranges.sma200w_dist, f.minQuality, f.ranges.quality], [null, [-5, 10], 7, [null, 9]]);
  assert.deepEqual([L.rangeOf(f, 'sma200w_dist'), L.rangeOf(f, 'quality')], [[-5, 10], [7, 9]]);
  L.setRange(f, 'sma200w_dist', null, 0);
  assert.deepEqual(L.rangeOf(f, 'sma200w_dist'), [null, 0]);
  L.METRICS.forEach((m) => L.setRange(f, m.key, null, null));
  assert.deepEqual(f, F());                                                 // alles wieder offen: kein Rest
});

test('jede Kennzahl: Grenzen setzen, speichern und wiederherstellen', () => {
  L.METRICS.forEach((m) => {
    [[-3, null], [null, 4], [-2.5, 40]].forEach(([lo, hi]) => {
      const f = L.setRange(F(), m.key, lo, hi);
      const back = L.decodeState(L.encodeState({ filter: f })).filter;
      assert.deepEqual(back, f, m.key);
      assert.deepEqual(L.rangeOf(back, m.key), [lo, hi], m.key);
    });
    assert.ok(m.name && m.group && (m.start[0] !== null || m.start[1] !== null), m.key);
  });
  assert.deepEqual(Object.keys(L.decodeState('werte=boese:1:2,div_yield::,roe:x:5,__proto__:1:2').filter.ranges), ['roe']);
});

test('Grenzen filtern: fehlende Werte und Verluste erfüllen keine Grenze', () => {
  const data = [{ ticker: 'A', pe_ttm: 12, div_yield: 4, mcap_usd: 3e9, fc_up: 1 }, { ticker: 'B', pe_ttm: -5, div_yield: 2, mcap_usd: 2e8, fc_up: 0 }, { ticker: 'C', fc_up: null }];
  const got = (f) => data.filter((r) => L.matches(r, f)).map((r) => r.ticker);
  assert.deepEqual(got(L.setRange(F(), 'pe_ttm', null, 15)), ['A']);        // ein negatives KGV ist kein günstiges
  assert.deepEqual(got(L.setRange(F(), 'div_yield', 1, null)), ['A', 'B']);
  assert.deepEqual(got(L.setRange(F(), 'mcap_usd', 1, null)), ['A']);       // Grenze in Mrd. $, Daten in $
  assert.deepEqual(got(L.setRange(F(), 'mcap_usd', null, 1)), ['B']);
  assert.deepEqual(got(F({ growth: true })), ['A']);
});

test('Spinnennetz als Filter: Mindestränge und ähnliche Profile', () => {
  const net = (t, val, grf, gr, roce, bal, pay) => ({ ticker: t, rk_val: val, rk_grf: grf, rk_gr: gr, rk_roce: roce, rk_roe: 90, rk_bal: bal, rk_pay: pay });
  const data = [net('A', 80, 70, 60, 90, 50, 40), net('B', 78, 72, 58, 88, 52, 41), net('C', 10, 20, 30, 40, 50, 60), net('D', 80, 70, 60, null, null, 40)];
  const got = (f) => data.filter((r) => L.matches(r, f)).map((r) => r.ticker);
  assert.deepEqual(got(F({ net: [70, null, null, null, null, null] })), ['A', 'B', 'D']);
  assert.deepEqual(got(F({ net: [70, null, null, 85, 40, null] })), ['A', 'B']);     // D: Rentabilität zählt über die Eigenkapitalrendite, aber die Bilanz fehlt
  assert.deepEqual(got(F({ net: [80, 70, 60, 90, 50, 40], netMode: 'like' })), ['A', 'B']);
  assert.deepEqual(got(F({ net: [80, 70, 60, 90, 50, 40], netMode: 'like', netCut: 99 })), ['A']);
  assert.equal(L.netScore(data[0], [80, 70, 60, 90, 50, 40]), 100);
  assert.equal(L.netScore(data[2], [0, 20, 30, 40, 50, 60]), 100 - Math.sqrt(100 / 6));
  assert.equal(L.netScore(data[3], [80, null, null, null, 50, null]), null);
  assert.equal(L.activeCount(F({ net: [null, null, null, null, null, null] })), 0);
  const s = { filter: F({ net: [70, null, 0, null, null, 100], netMode: 'like', netCut: 90 }), view: 'netz', sortKey: null, sortDir: 'desc' };
  assert.deepEqual(L.decodeState(L.encodeState(s)), s);
  assert.equal(L.decodeState('netz=,,,,,').filter.net, null);
  assert.deepEqual(L.decodeState('netz=50,x,120,-3').filter.net, [50, null, null, null, null, null]);
});

test('Regeln als Filter: Auslöser im Zeitfenster, eine oder alle', () => {
  const data = [
    { ticker: 'A', hits: [{ key: 'r1', ago: 0 }, { key: 'r2', ago: 12 }] },
    { ticker: 'B', hits: [{ key: 'r1', ago: 3 }, { key: 'r1', ago: 5 }] },
    { ticker: 'C' },                                                       // ohne Treffer oder solange hits.json noch lädt
  ];
  const got = (f) => data.filter((r) => L.matches(r, f)).map((r) => r.ticker);
  assert.deepEqual(got(F({ rules: ['r1'] })), ['A', 'B']);
  assert.deepEqual(got(F({ rules: ['r1'], days: 1 })), ['A']);
  assert.deepEqual(got(F({ rules: ['r1', 'r2'], ruleMode: 'all' })), []);   // r2 liegt 12 Handelstage zurück, das Fenster hat 10
  assert.deepEqual(got(F({ rules: ['r1', 'r2'], ruleMode: 'all', days: 20 })), ['A']);
  const s = { filter: F({ rules: ['r1', 'lt_any50'], ruleMode: 'all', days: 20, growth: true }), view: 'kandidaten', search: 'w1', sortKey: null, sortDir: 'desc' };
  assert.deepEqual(L.decodeState(L.encodeState(s)), s);
  assert.deepEqual(L.decodeState('regeln=a,b,a,BÖSE,&tage=99').filter.rules, ['a', 'b']);
  assert.equal(L.decodeState('regeln=a&tage=99').filter.days, 10);
});

test('neue Bedingungen lassen sich vom Rest der Kurzschrift trennen', () => {
  const state = L.encodeState({ filter: F({ minQuality: 6, rules: ['r1'], days: 5, net: [50, null, null, null, null, null], ranges: { roe: [10, null] }, growth: true, land: 'DE' }) });
  const parts = L.splitState(state);
  assert.equal(parts.old, 'land=DE&minQuality=6');
  assert.deepEqual(parts.ext.split('&').map((p) => p.split('=')[0]), ['regeln', 'tage', 'prognose', 'werte', 'netz']);
  assert.deepEqual(L.splitState(''), { old: '', ext: '' });
});

test('Zahlenformat und Altersangaben', () => {
  assert.equal(L.fmt(1234.56, 1), '1.234,6'.replace('.', L.fmt(1000, 0).charAt(1)));   // Tausendertrenner je nach Umgebung
  assert.equal(L.fmt(null), '–');
  assert.equal(L.fmtPct(12.34, 1, true), '+12,3\u00a0%');             // geschütztes Leerzeichen vor dem Prozentzeichen
  assert.equal(L.fmtPct(-3, 0, true).replace('−', '-'), '-3\u00a0%');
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
  { ticker: 'MSFT', name: 'Microsoft', idx: 'SWA', ctry: 'US', cur: 'USD', signals: [] },     // in allen drei Listen
  { ticker: '6501.T', name: 'Hitachi', idx: 'WA', ctry: 'JP', cur: 'JPY', signals: [] },
  { ticker: '3657.T', name: 'Nebenwert', idx: 'A', ctry: 'JP', cur: 'JPY', signals: [] },    // nur im All-Cap-Fonds
];
const pickW = (f) => world.filter((r) => L.matches(r, f)).map((r) => r.ticker);

test('Filter nach Liste, Region und Land der Börse', () => {
  assert.deepEqual(pickW(F({ liste: 'S' })), ['AAPL', 'AOS', 'MSFT']);
  assert.deepEqual(pickW(F({ liste: 'W' })), ['AAPL', '7203.T', 'SHEL.L', 'SAP.DE', 'MSFT', '6501.T']);
  assert.deepEqual(pickW(F({ liste: 'A' })), ['MSFT', '6501.T', '3657.T']);
  assert.deepEqual(pickW(F({ region: 'Europa' })), ['SHEL.L', 'SAP.DE']);
  assert.deepEqual(pickW(F({ region: 'Nordamerika' })), ['AAPL', 'AOS', 'MSFT']);
  assert.deepEqual(pickW(F({ land: 'JP' })), ['7203.T', '6501.T', '3657.T']);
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
  assert.equal(L.decodeState('liste=A').filter.liste, 'A');                                 // All-Cap-Liste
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

/* ── Vergleichsgruppe, Spinnennetz, Stärken und Risiken ── */
const peerRow = (ticker, peer, sector, over) => Object.assign({ ticker, peer, sector, hist_years: 10, w: null, mcap: 1 }, over || {});

test('Median: gerade und ungerade Anzahl, Lücken zählen nicht', () => {
  assert.strictEqual(L.median([3, 1, 2]), 2);
  assert.strictEqual(L.median([4, null, 1, undefined, 3, 2]), 2.5);
  assert.strictEqual(L.median([]), null);
  const rs = [{ a: 1 }, { a: 5 }, { a: null }, { a: 3 }];
  assert.strictEqual(L.medianOf(rs, 'a'), 3);
  assert.strictEqual(L.medianOf(rs, 'a', 4), null);                       // zu wenige Werte: kein Median
  assert.strictEqual(L.medianOf(rs, (r) => (r.a === null ? null : r.a * 2), 3), 6);
});

test('Vergleichsgruppe: Branche, bei zu wenigen Aktien der Sektor, sonst keine', () => {
  const soft = Array.from({ length: 9 }, (_, i) => peerRow('S' + i, 'Software', 'Tech'));
  const chips = Array.from({ length: 3 }, (_, i) => peerRow('C' + i, 'Chips', 'Tech'));
  const lone = peerRow('X', 'Sonstiges', 'Sonstige');
  const all = soft.concat(chips, [lone]);
  const a = L.peersOf(soft[0], all);
  assert.deepStrictEqual([a.basis, a.name, a.rows.length], ['Branche', 'Software', 8]);
  assert.ok(a.rows.indexOf(soft[0]) < 0);                                 // die Aktie selbst zählt nicht mit
  const b = L.peersOf(chips[0], all);
  assert.deepStrictEqual([b.basis, b.name, b.rows.length], ['Sektor', 'Tech', 11]);
  assert.deepStrictEqual(L.peersOf(lone, all), { basis: null, name: '', rows: [] });
  const noData = soft.map((r) => Object.assign({}, r, { hist_years: 0 }));
  assert.strictEqual(L.peersOf(noData[0], noData).basis, null);           // Aktien ohne Bilanzdaten tragen keinen Vergleich
  assert.strictEqual(L.peersOf(peerRow('Y', '', 'Tech'), all).basis, 'Sektor');
});

test('die größten der Gruppe: nach Gewicht im ETF, ohne Gewicht nach Börsenwert dahinter', () => {
  const rs = [peerRow('A', 'p', 's', { w: 0.2 }), peerRow('B', 'p', 's', { w: null, mcap: 900 }), peerRow('C', 'p', 's', { w: 1.5 }), peerRow('D', 'p', 's', { w: null, mcap: 50 })];
  assert.deepStrictEqual(L.largest(rs, 3).map((r) => r.ticker), ['C', 'A', 'B']);
  assert.deepStrictEqual(L.largest(rs.slice(1, 2).concat(rs.slice(3)), 5).map((r) => r.ticker), ['B', 'D']);
  assert.strictEqual(rs[0].ticker, 'A');                                  // die Liste selbst bleibt, wie sie war
});

test('Spinnennetz: sechs Ränge je Aktie, Rentabilität nimmt ersatzweise die Eigenkapitalrendite', () => {
  assert.deepStrictEqual(L.AXES.map((a) => a.name), ['Bewertung', 'Wachstum erwartet', 'Wachstum bisher', 'Rentabilität', 'Bilanz', 'Ausschüttung']);
  const r = { rk_val: 73, rk_grf: 68, rk_gr: 96, rk_roce: 42, rk_roe: 60, rk_bal: 56, rk_pay: 23 };
  assert.deepStrictEqual(L.radarValues(r), [73, 68, 96, 42, 56, 23]);
  assert.deepStrictEqual(L.radarValues({ rk_roe: 60 }), [null, null, null, 60, null, null]);       // Bank: kein ROCE
  const group = [10, 20, 30, 40, 50].map((v) => ({ rk_val: v, rk_grf: v + 1, rk_roe: 80 }));
  assert.deepStrictEqual(L.radarMedian(group), [30, 31, null, 80, null, null]);
  assert.deepStrictEqual(L.radarMedian(group.slice(0, 4)), [null, null, null, null, null, null]);  // unter fünf Aktien kein Median
});

test('Stärken und Risiken nach festen Schwellen', () => {
  const strong = { upside: 35, fv_n: 4, eps_fc: 17, roce: 22, roe: 30, nd_ebit: 0.6, quality: 9, q_n: 10, div_streak: 8, payout: 40, fpe1: 12, sh_chg5: -3, sector: 'Industrials' };
  const t = L.takeaways(strong, { roce: 14, fpe1: 20 });
  assert.deepStrictEqual(t.minus, []);
  assert.strictEqual(t.plus.length, 5);                                   // höchstens fünf je Seite
  assert.ok(t.plus[0].startsWith('Kurs 35') && t.plus[0].includes('unter dem Fair Value (Median aus 4 Methoden)'));
  assert.ok(t.plus[2].startsWith('ROCE 22') && t.plus[2].includes('Branche 14'));
  const weak = { upside: -40, fv_n: 3, eps_fc: -6, roce: 4, nd_ebit: 5.2, quality: 2, q_n: 10, payout: 130, fpe1: 45, sh_chg5: 12, sector: 'Industrials' };
  const u = L.takeaways(weak, { fpe1: 20 });
  assert.deepStrictEqual(u.plus, []);
  assert.strictEqual(u.minus.length, 5);
  assert.ok(u.minus[0].includes('über dem Fair Value') && u.minus[1].includes('sinken') && u.minus[2].startsWith('Niedrige Kapitalrendite') && u.minus[3].startsWith('Hohe Schulden'));
  const bank = L.takeaways({ roe: 16, roce: null, nd_ebit: 9, sector: 'Financials', upside: 50, fv_n: 1 }, { roe: 10 });
  assert.ok(bank.plus.length === 1 && /^Eigenkapitalrendite 16\s%, Branche 10\s%$/.test(bank.plus[0]));   // Banken: Schulden zählen nicht, ein Fair Value aus einer Methode auch nicht
  assert.deepStrictEqual(bank.minus, []);
  assert.deepStrictEqual(L.takeaways({}, null), { plus: [], minus: [] });
  const foreign = L.takeaways({ quality: 3, q_n: 6 }, {});
  assert.deepStrictEqual(foreign.minus, []);                              // wenige Punkte bei nur sechs berechenbaren Kriterien sind kein Risiko-Urteil
});

const pegRows = [{ ticker: 'LOW', peg: 0.8 }, { ticker: 'ONE', peg: 1 }, { ticker: 'HIGH', peg: 2.4 }, { ticker: 'NONE', peg: null }, { ticker: 'OLD' }]
  .map((r) => Object.assign({ signals: [] }, r));
const pickPeg = (over) => pegRows.filter((r) => L.matches(r, F(over))).map((r) => r.ticker);

test('PEG-Filter: Ober- und Untergrenze schließen die Grenze ein, ohne Wert fällt die Aktie heraus', () => {
  assert.deepEqual(pickPeg({}), ['LOW', 'ONE', 'HIGH', 'NONE', 'OLD']);
  assert.deepEqual(pickPeg({ maxPeg: 1 }), ['LOW', 'ONE']);
  assert.deepEqual(pickPeg({ minPeg: 1 }), ['ONE', 'HIGH']);
  assert.deepEqual(pickPeg({ minPeg: 0.9, maxPeg: 2 }), ['ONE']);
  assert.deepEqual(pickPeg({ minPeg: 0 }), ['LOW', 'ONE', 'HIGH']);          // 0 ist eine Grenze, kein „aus“
});

test('PEG: Sortierung mit fehlenden Werten am Ende, Adresszeile hin und zurück', () => {
  assert.deepEqual(L.sortRows(pegRows, 'peg', 'asc').map((r) => r.ticker), ['LOW', 'ONE', 'HIGH', 'NONE', 'OLD']);
  assert.deepEqual(L.sortRows(pegRows, 'peg', 'desc').map((r) => r.ticker), ['HIGH', 'ONE', 'LOW', 'NONE', 'OLD']);
  const s = { filter: F({ minPeg: 0.5, maxPeg: 1.25 }), view: 'bewertung', sortKey: 'peg', sortDir: 'asc' };
  assert.equal(L.encodeState(s), 'minPeg=0.5&maxPeg=1.25&ansicht=bewertung&sort=peg%3Aasc');
  assert.deepEqual(L.decodeState('#' + L.encodeState(s)), s);
  assert.equal(L.activeCount(s.filter), 2);
});

test('jeder Zahlenfilter lässt sich im Filter-Editor einstellen und wieder entfernen', () => {
  const form = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'docs', 'filterform.js'), 'utf8');
  const keys = [].concat(...L.METRICS.map((m) => { const f = F({}); L.setRange(f, m.key, 1, m.under ? -2 : 2); return Object.keys(f).filter((k) => f[k] === 1 || f[k] === 2); }));
  Object.keys(L.DEFAULT_FILTER).filter((k) => L.DEFAULT_FILTER[k] === null).forEach((k) => {
    assert.ok(keys.includes(k) || form.includes('f.' + k), 'nicht einstellbar: ' + k);
  });
  L.METRICS.forEach((m) => {
    const f = F({});
    L.setRange(f, m.key, m.start[0], m.start[1]);
    assert.deepEqual(L.rangeOf(f, m.key), m.start, m.key);
    assert.equal(L.activeCount(f), 1, m.key);
    L.setRange(f, m.key, null, null);
    assert.deepEqual(f, F({}), m.key);
  });
});

test('CSV-Export führt die PEG-Spalten mit', () => {
  assert.equal(L.toCsv([{ ticker: 'A', peg: 0.8, peg_ttm: null }], ['ticker', 'peg', 'peg_ttm']), 'ticker,peg,peg_ttm\nA,0.8,');
});


test('Filter Rule of 40 und Magic Number 12: Grenze zählt mit, ohne Wert fällt die Aktie heraus', () => {
  const rows = [{ ticker: 'A', rule40: 40, magic12: 11.9 }, { ticker: 'B', rule40: 39.9, magic12: 12 }, { ticker: 'C', rule40: null, magic12: null }, { ticker: 'D' }];
  const pick = (over) => rows.filter((r) => L.matches(r, F(over))).map((r) => r.ticker);
  assert.deepEqual(pick({}), ['A', 'B', 'C', 'D']);
  assert.deepEqual(pick({ minRule40: 40 }), ['A']);
  assert.deepEqual(pick({ minMagic12: 12 }), ['B']);
  const hash = L.encodeState({ filter: F({ minRule40: 40, minMagic12: 12 }), view: 'qualitaet', sortKey: null });
  assert.equal(hash, 'minRule40=40&minMagic12=12&ansicht=qualitaet');
  assert.equal(L.decodeState(hash).filter.minRule40, 40);
  assert.equal(L.activeCount(L.decodeState(hash).filter), 2);
});
