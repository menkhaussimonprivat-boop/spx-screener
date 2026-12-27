/* Textbausteine des Reiters Kombinationen. Aufruf: node --test tests/ */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../docs/combos.js');
const I = require('../docs/info.js');

const HZ = ['1 week', '2 weeks', '1 month', '2 months', '3 months', '6 months', '12 months', '24 months'];
const KEY = ['6 months', '12 months'];

function hz(over) {
  return Object.assign({ n: 100, ret: 5, excess: 1, excess_median: 0, win: 55, t: 1, z: 1, timing: 0.5 }, over || {});
}
function row(keys, label, o) {
  o = o || {};
  const h = {};
  HZ.forEach((k) => { h[k] = hz(Object.assign({}, o.all, (o.h || {})[k])); });
  KEY.forEach((k) => { h[k] = Object.assign({ periods: [], calm: null, oos: null }, h[k]); });
  return { keys, label, size: keys.length, ladder: !!o.ladder, start: '2006-01-01', n: o.n || 100, sma: !!o.sma, h,
    robust: Object.assign({ '6 months': false, '12 months': false }, o.robust), adds: Object.assign({ '6 months': false, '12 months': false }, o.adds),
    episode: o.episode || {}, same: o.same || {} };
}
const meta = { generated_at: '2026-12-09 11:34 UTC', n_tickers: 499, n_atoms: 24, n_rows: 1314, start: '2006-01-01', from: '2005-01-03', to: '2026-11-27',
  horizons: Object.fromEntries(HZ.map((k, i) => [k, i + 1])) };
const sma = row(['sma_d50'], '≥ 50 % unter SMA 50, 100 oder 200 Tage', { sma: true, n: 284, robust: { '6 months': true, '12 months': true },
  h: { '6 months': { excess: 23.8, t: 4.1, calm: { n: 43, excess: 25 } }, '12 months': { n: 279, excess: 48.5, t: 5.2, calm: { n: 40, excess: 42.7 }, breakeven: 25 } } });
sma.h['6 months'].breakeven = 16;
const hole = row(['hole_w'], 'Volume Hole entsteht (Woche)', { n: 10121 });
const s1 = row(['s1_w'], 'Hole im fallenden blauen Band, S1 (Woche)', { n: 4121 });
const pair = row(['sma_d50', 'hole_w'], 'SMA + Hole (Woche)', { sma: true, robust: { '12 months': true }, adds: { '12 months': true },
  h: { '12 months': { n: 54, excess: 84.6, t: 9.7, z: 10.9, timing: 81.8 } }, episode: { '12 months': { lift: 10.8, t: 2.4, n: 37 } }, same: { '12 months': 3 } });
const pair2 = row(['sma_d50', 's1_w'], 'SMA + S1 (Woche)', { sma: true, robust: { '12 months': true }, adds: { '12 months': true },
  h: { '12 months': { n: 54, excess: 84.6, t: 9.7, z: 10.9, timing: 81.8 } }, episode: { '12 months': { lift: 10.8, t: 2.4, n: 37 } } });
const lad = (avg, d, ex, n) => row(['l_sma' + avg + '_' + d], '≥ ' + d + ' % unter SMA ' + avg, { ladder: true, sma: true, n, all: { excess: ex, t: ex / 3, n } });
const report = (over) => Object.assign({ meta, atoms: [], rows: [sma, hole, s1, pair, pair2, lad('50d', 50, 51, 114), lad('50d', 20, 3.7, 1703), lad('200w', 50, 12.5, 365)],
  summary: { '6 months': { tested: 1228, real_hits: 217, null_hits: 2.5, robust: 163, robust_singles: 8, robust_combos: 155, robust_combos_without_sma: 0, adds: [] },
    '12 months': { tested: 1219, real_hits: 245, null_hits: 4.5, robust: 190, robust_singles: 10, robust_combos: 180, robust_combos_without_sma: 0, adds: [['sma_d50', 'hole_w'], ['sma_d50', 's1_w']] } } }, over || {});

test('ohne Datei steht ein Hinweis da, wie sie entsteht', () => {
  assert.match(C.html(null), /combination study is missing/);
  assert.match(C.html({ rows: [] }), /“Backtest” workflow/);
});

test('ein Feld: fett erst ab t = 3, Strich ohne Wert, Zahlen englisch', () => {
  assert.match(C.cell({ excess: 5.04, t: 2.9, z: 1.2, win: 61 }), /<td class="num" title="t-value 2\.9, z-score 1\.2, 61% positive">\+5\.0<\/td>/);
  assert.match(C.cell({ excess: -1.26, t: -3.4, z: 0, win: 40 }), /class="num strong".*−1\.3/);
  assert.strictEqual(C.cell(null), '<td class="dim">–</td>');
  assert.strictEqual(C.cell({ excess: null }), '<td class="dim">–</td>');
});

test('Einzelsignale: Namen maskiert, Spalten wie bestellt', () => {
  const h = C.signalTable([row(['x'], 'A<B> & C', { n: 6450 })], ['6 months', '12 months']);
  assert.ok(h.includes('A&lt;B&gt; &amp; C') && !h.includes('<B>'));
  assert.ok(h.includes('6,450') && h.indexOf('6 months') < h.indexOf('12 months'));
  assert.strictEqual((h.match(/<td class="num/g) || []).length, 3);        // Fälle und zwei Haltedauern
});

test('Abstand zum Durchschnitt gestaffelt: eine Zeile je Durchschnitt, Schwellen aufsteigend, Fälle in Klammern', () => {
  const rows = [lad('50d', 50, 51, 114), lad('50d', 20, 3.7, 1703), lad('200w', 50, 12.5, 365), row(['sweep_d'], 'Sweep')];
  const h = C.ladderTable(rows, '6 months');
  assert.ok(h.indexOf('from 20%') < h.indexOf('from 50%'));
  assert.ok(h.includes('SMA 50 days') && h.includes('SMA 200 weeks') && !h.includes('Sweep'));
  assert.ok(h.includes('+51.0 <span class="dim">(114)</span>') && h.includes('+3.7 <span class="dim">(1,703)</span>'));
  assert.ok(h.includes('<td class="dim">–</td>'));                           // 200 Wochen hat keine 20-%-Zeile
  assert.strictEqual(C.ladderTable([row(['sweep_d'], 'Sweep')], '6 months'), '');
});

test('Urteil: Mehrwert, Abstand trägt, ohne Mehrwert, nicht gesichert', () => {
  assert.deepStrictEqual(C.verdictOf(pair, '12 months'), ['gestuetzt', 'Adds value']);
  assert.deepStrictEqual(C.verdictOf(Object.assign({}, pair, { adds: { '12 months': false } }), '12 months'), ['hinweis', 'Distance carries it']);
  assert.deepStrictEqual(C.verdictOf(Object.assign({}, pair, { adds: { '12 months': false }, sma: false }), '12 months'), ['hinweis', 'no added value']);
  assert.deepStrictEqual(C.verdictOf(pair, '6 months'), ['kein_vorteil', 'not confirmed']);
});

test('Bestenliste: nach z gereiht, ohne Doppelte, zu dünne Zeilen fehlen, höchstens zehn', () => {
  const rows = [];
  for (let i = 0; i < 14; i++) rows.push(row(['a' + i, 'b'], 'K' + i, { all: { z: i, excess: i, t: i, n: 80 } }));
  rows.push(row(['dünn', 'b'], 'dünn', { all: { z: 99, n: 39 } }));
  rows.push(row(['gleich', 'b'], 'gleich wie K13', { all: { z: 13, excess: 13, t: 13, n: 80 } }));    // dieselben Zahlen wie K13
  rows.push(row(['gleich2', 'b', 'c'], 'länger', { all: { z: 13, excess: 13, t: 13, n: 80 } }));
  rows.push(row(['einzel'], 'Einzel', { all: { z: 50 } }));
  const best = C.topCombos(rows, '6 months');
  assert.strictEqual(best.length, 10);
  assert.strictEqual(best[0].label, 'K13');
  assert.ok(best.every((r) => r.label !== 'dünn' && r.label !== 'Einzel' && r.label !== 'länger'));
  assert.deepStrictEqual(best.map((r) => r.label).slice(0, 3), ['K13', 'K12', 'K11']);
});

test('Kombinationstabelle nennt gleiche Varianten und das Urteil', () => {
  const h = C.comboTable([pair, pair2, row(['q', 'r'], 'Q + R')], '12 months');
  assert.ok(h.includes('3 more combinations hit the same cases'));
  assert.ok(h.includes('v-gestuetzt') && h.includes('Adds value'));
  assert.ok(!h.includes('SMA + S1'));                                      // dieselben Zahlen wie die erste Zeile
  assert.ok(h.includes('+84.6') && h.includes('+81.8') && h.includes('9.7'));
  assert.ok(C.comboTable([Object.assign({}, pair, { same: {} })], '12 months').indexOf('more') < 0);
  assert.match(C.comboTable([row(['a', 'b'], 'A', { same: { '12 months': 1 } })], '12 months'), /one more combination hits the same cases/);
  assert.strictEqual(C.comboTable([sma], '12 months'), '');
});

test('Mehrwert: Gruppen mit denselben Fällen, bester Baustein allein, Einstieg gegen Phase', () => {
  const rows = [sma, hole, pair, pair2];
  const g = C.addsGroups(rows, '12 months');
  assert.strictEqual(g.length, 1);
  assert.strictEqual(g[0].also.length, 1);
  const h = C.addsHtml(rows, '12 months');
  assert.ok(h.includes('54 cases: +84.6 points'));
  assert.ok(h.includes('the best component alone +48.5 points (≥ 50 % unter SMA 50, 100 oder 200 Tage)'));
  assert.ok(h.includes('that leaves +10.8 points (t-value 2.4, 37 phases): an indication, not proof'));
  assert.ok(h.includes('The same cases also result from: SMA + S1 (Woche)'));
  assert.match(C.addsHtml(rows, '6 months'), /After 6 months no combination beats its best single component/);
  const strong = Object.assign({}, pair, { episode: { '12 months': { lift: 30, t: 4.2, n: 60 } } });
  assert.ok(!C.addsHtml([sma, strong], '12 months').includes('an indication, not proof'));
  const noEp = Object.assign({}, pair, { episode: { '12 months': false } });
  assert.ok(!C.addsHtml([sma, noEp], '12 months').includes('sell-off that leaves'));
});

test('Ergebnis in Kürze: jede Aussage stammt aus den Zahlen des Laufs', () => {
  const rows = report().rows, sum = report().summary;
  const a = C.briefLine('6 months', sum['6 months'], rows);
  assert.ok(a.includes('217 of 1,228 rows') && a.includes('on average 2.5') && a.includes('Passing all checks at once: 163, of which 155 combinations'));
  assert.ok(a.includes('All of these combinations include the distance to an average'));
  assert.ok(a.includes('None does better than its best single component'));
  const b = C.briefLine('12 months', sum['12 months'], rows);
  assert.ok(b.includes('Better than the best single component: SMA + Hole (Woche) (likewise with S1 (Woche))'));
  // andere Zahlen, andere Aussage
  const some = C.briefLine('6 months', Object.assign({}, sum['6 months'], { robust_combos_without_sma: 4 }), rows);
  assert.ok(some.includes('4 of them work without the distance to an average') && !some.includes('All of these combinations'));
  const none = C.briefLine('6 months', Object.assign({}, sum['6 months'], { robust_combos_without_sma: 155 }), rows);
  assert.ok(none.includes('None of them includes the distance'));
  const empty = C.briefLine('6 months', Object.assign({}, sum['6 months'], { robust: 0, robust_combos: 0, robust_singles: 0 }), rows);
  assert.ok(empty.includes('Passing all checks at once: 0, of which 0 combinations') && !empty.includes('distance to an average'));
  assert.strictEqual(C.briefLine('6 months', null, rows), '');
});

test('Signale ohne den Abstand: kein Vorsprung wird nur behauptet, wenn es ihn nicht gibt', () => {
  assert.match(C.plainLine([sma, hole, s1]), /no single signal passes all checks.*Short term.*none shows a notable edge/);
  const good = row(['q6'], 'Quality score ≥ 6', { robust: { '12 months': true } });
  assert.match(C.plainLine([sma, hole, good]), /these pass all checks: Quality score ≥ 6\./);
  const quick = row(['div_d'], 'RSI-Divergenz (Tag)', { h: { '1 month': { t: 3.4, excess: 0.8 }, '3 months': { t: 5, excess: -2 } } });
  const t = C.plainLine([hole, quick]);
  assert.ok(t.includes('Short term (one week to three months) these stand out: RSI-Divergenz (Tag) (1 month +0.8)') && !t.includes('3 months'));     // nur positive, nur t ≥ 3
  const many = [];
  for (let i = 0; i < 4; i++) many.push(row(['m' + i], 'M' + i, { h: { '1 week': { t: 4, excess: 1 }, '1 month': { t: 4, excess: 1 } } }));
  assert.match(C.plainLine(many), /and 2 more/);
});

test('Krisenjahre: Zahlen aus den Zeilen, Tabelle zeigt Fälle insgesamt und außerhalb', () => {
  assert.strictEqual(C.crisisSentence([sma]), 'For prices 50% below one of the three daily averages, 239 of 279 cases (after twelve months) fall into the crisis years 2008/09 and 2020. Without them that leaves 40 cases with +42.7 points.');
  assert.strictEqual(C.crisisSentence([hole]), '');
  const h = C.calmTable([sma, lad('50d', 20, 1, 5), lad('50d', 50, 51, 114)]);
  assert.ok(h.includes('After 6 months') && h.includes('After 12 months') && h.includes('of these outside crisis years'));
  assert.ok(h.includes('<td class="num">279</td><td class="num">40</td><td class="num">+42.7</td>'));
  assert.ok(!h.includes('≥ 20 %'));                                         // von den Staffeln nur die 50-%-Zeilen
  assert.strictEqual(C.calmTable([hole]), '');
});

test('Seite: Reihenfolge, nichts Kaputtes, Haltedauer ab sechs Monaten zuerst', () => {
  const h = C.html(report());
  assert.ok(!/NaN|undefined|null/.test(h.replace(/<[^>]+>/g, '')));
  const at = (s) => { const i = h.indexOf(s); assert.ok(i >= 0, s); return i; };
  assert.ok(at('Results in brief') < at('The individual signals') && at('The individual signals') < at('How far below the average?') &&
    at('How far below the average?') < at('<h3>Combinations</h3>') && at('<h3>Combinations</h3>') < at('Does a combination really do better?') &&
    at('Does a combination really do better?') < at('How much comes from crisis recoveries?') && at('How much comes from crisis recoveries?') < at('Limits of this study'));
  assert.ok(at('After six months and longer') < at('<h4>Short term</h4>'));
  assert.ok(h.includes('499 stocks of today’s S&amp;P 500 from 2006 to 2026') && h.includes('1,314 rows') && h.includes('Calculated on: 2026-12-09 11:34 UTC'));
  assert.ok(h.includes('the edge would be gone if 16% (after 6 months) or 25% (after 12 months)'));
  // fehlen Teile der Daten, fehlen die Abschnitte, die Seite bleibt ganz
  const bare = C.html(report({ rows: [hole] }));
  assert.ok(!bare.includes('How far below the average?') && !bare.includes('crisis recoveries') && !/NaN|undefined/.test(bare.replace(/<[^>]+>/g, '')));
});

test('jede Erklärung, die die Seite braucht, steht im Glossar', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'docs', 'combos.js'), 'utf8');
  const keys = [...new Set([...src.matchAll(/'(cb_[a-z]+)'/g)].map((m) => m[1]))];
  assert.ok(keys.length >= 4);
  keys.forEach((k) => assert.ok(I.has(k), `Erklärung ${k} fehlt in info.js`));
});

test('der Bereich ist im Dashboard eingebunden', () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'docs', f), 'utf8');
  assert.match(read('app.js'), /kombinationen: \{ label: 'Combinations'/);
  assert.match(read('app.js'), /kombinationen: 'combos'/);
  assert.match(read('pages.js'), /view === 'kombinationen'\) box\.innerHTML = root\.ScreenerCombos\.html/);
});
