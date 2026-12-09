/* Textbausteine des Reiters Kombinationen. Aufruf: node --test tests/ */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../docs/combos.js');
const I = require('../docs/info.js');

const NB = ' ';
const HZ = ['1 Woche', '2 Wochen', '1 Monat', '2 Monate', '3 Monate', '6 Monate', '12 Monate', '24 Monate'];
const KEY = ['6 Monate', '12 Monate'];

function hz(over) {
  return Object.assign({ n: 100, ret: 5, excess: 1, excess_median: 0, win: 55, t: 1, z: 1, timing: 0.5 }, over || {});
}
function row(keys, label, o) {
  o = o || {};
  const h = {};
  HZ.forEach((k) => { h[k] = hz(Object.assign({}, o.all, (o.h || {})[k])); });
  KEY.forEach((k) => { h[k] = Object.assign({ periods: [], calm: null, oos: null }, h[k]); });
  return { keys, label, size: keys.length, ladder: !!o.ladder, start: '2006-01-01', n: o.n || 100, sma: !!o.sma, h,
    robust: Object.assign({ '6 Monate': false, '12 Monate': false }, o.robust), adds: Object.assign({ '6 Monate': false, '12 Monate': false }, o.adds),
    episode: o.episode || {}, same: o.same || {} };
}
const meta = { generated_at: '2026-12-09 11:34 UTC', n_tickers: 499, n_atoms: 24, n_rows: 1314, start: '2006-01-01', from: '2005-01-03', to: '2026-11-27',
  horizons: Object.fromEntries(HZ.map((k, i) => [k, i + 1])) };
const sma = row(['sma_d50'], '≥ 50 % unter SMA 50, 100 oder 200 Tage', { sma: true, n: 284, robust: { '6 Monate': true, '12 Monate': true },
  h: { '6 Monate': { excess: 23.8, t: 4.1, calm: { n: 43, excess: 25 } }, '12 Monate': { n: 279, excess: 48.5, t: 5.2, calm: { n: 40, excess: 42.7 }, breakeven: 25 } } });
sma.h['6 Monate'].breakeven = 16;
const hole = row(['hole_w'], 'Volume Hole entsteht (Woche)', { n: 10121 });
const s1 = row(['s1_w'], 'Hole im fallenden blauen Band, S1 (Woche)', { n: 4121 });
const pair = row(['sma_d50', 'hole_w'], 'SMA + Hole (Woche)', { sma: true, robust: { '12 Monate': true }, adds: { '12 Monate': true },
  h: { '12 Monate': { n: 54, excess: 84.6, t: 9.7, z: 10.9, timing: 81.8 } }, episode: { '12 Monate': { lift: 10.8, t: 2.4, n: 37 } }, same: { '12 Monate': 3 } });
const pair2 = row(['sma_d50', 's1_w'], 'SMA + S1 (Woche)', { sma: true, robust: { '12 Monate': true }, adds: { '12 Monate': true },
  h: { '12 Monate': { n: 54, excess: 84.6, t: 9.7, z: 10.9, timing: 81.8 } }, episode: { '12 Monate': { lift: 10.8, t: 2.4, n: 37 } } });
const lad = (avg, d, ex, n) => row(['l_sma' + avg + '_' + d], '≥ ' + d + ' % unter SMA ' + avg, { ladder: true, sma: true, n, all: { excess: ex, t: ex / 3, n } });
const report = (over) => Object.assign({ meta, atoms: [], rows: [sma, hole, s1, pair, pair2, lad('50d', 50, 51, 114), lad('50d', 20, 3.7, 1703), lad('200w', 50, 12.5, 365)],
  summary: { '6 Monate': { tested: 1228, real_hits: 217, null_hits: 2.5, robust: 163, robust_singles: 8, robust_combos: 155, robust_combos_without_sma: 0, adds: [] },
    '12 Monate': { tested: 1219, real_hits: 245, null_hits: 4.5, robust: 190, robust_singles: 10, robust_combos: 180, robust_combos_without_sma: 0, adds: [['sma_d50', 'hole_w'], ['sma_d50', 's1_w']] } } }, over || {});

test('ohne Datei steht ein Hinweis da, wie sie entsteht', () => {
  assert.match(C.html(null), /Kombinationsstudie fehlt/);
  assert.match(C.html({ rows: [] }), /Workflow „Backtest“/);
});

test('ein Feld: fett erst ab t = 3, Strich ohne Wert, Vorzeichen deutsch', () => {
  assert.match(C.cell({ excess: 5.04, t: 2.9, z: 1.2, win: 61 }), /<td class="num" title="t-Wert 2,9, z-Wert 1,2, 61 % im Plus">\+5,0<\/td>/);
  assert.match(C.cell({ excess: -1.26, t: -3.4, z: 0, win: 40 }), /class="num strong".*−1,3/);
  assert.strictEqual(C.cell(null), '<td class="dim">–</td>');
  assert.strictEqual(C.cell({ excess: null }), '<td class="dim">–</td>');
});

test('Einzelsignale: Namen maskiert, Spalten wie bestellt', () => {
  const h = C.signalTable([row(['x'], 'A<B> & C', { n: 6450 })], ['6 Monate', '12 Monate']);
  assert.ok(h.includes('A&lt;B&gt; &amp; C') && !h.includes('<B>'));
  assert.ok(h.includes('6.450') && h.indexOf('6 Monate') < h.indexOf('12 Monate'));
  assert.strictEqual((h.match(/<td class="num/g) || []).length, 3);        // Fälle und zwei Haltedauern
});

test('Abstand zum Durchschnitt gestaffelt: eine Zeile je Durchschnitt, Schwellen aufsteigend, Fälle in Klammern', () => {
  const rows = [lad('50d', 50, 51, 114), lad('50d', 20, 3.7, 1703), lad('200w', 50, 12.5, 365), row(['sweep_d'], 'Sweep')];
  const h = C.ladderTable(rows, '6 Monate');
  assert.ok(h.indexOf('ab 20' + NB + '%') < h.indexOf('ab 50' + NB + '%'));
  assert.ok(h.includes('SMA 50 Tage') && h.includes('SMA 200 Wochen') && !h.includes('Sweep'));
  assert.ok(h.includes('+51,0 <span class="dim">(114)</span>') && h.includes('+3,7 <span class="dim">(1.703)</span>'));
  assert.ok(h.includes('<td class="dim">–</td>'));                           // 200 Wochen hat keine 20-%-Zeile
  assert.strictEqual(C.ladderTable([row(['sweep_d'], 'Sweep')], '6 Monate'), '');
});

test('Urteil: Mehrwert, Abstand trägt, ohne Mehrwert, nicht gesichert', () => {
  assert.deepStrictEqual(C.verdictOf(pair, '12 Monate'), ['gestuetzt', 'Mehrwert']);
  assert.deepStrictEqual(C.verdictOf(Object.assign({}, pair, { adds: { '12 Monate': false } }), '12 Monate'), ['hinweis', 'Abstand trägt']);
  assert.deepStrictEqual(C.verdictOf(Object.assign({}, pair, { adds: { '12 Monate': false }, sma: false }), '12 Monate'), ['hinweis', 'ohne Mehrwert']);
  assert.deepStrictEqual(C.verdictOf(pair, '6 Monate'), ['kein_vorteil', 'nicht gesichert']);
});

test('Bestenliste: nach z gereiht, ohne Doppelte, zu dünne Zeilen fehlen, höchstens zehn', () => {
  const rows = [];
  for (let i = 0; i < 14; i++) rows.push(row(['a' + i, 'b'], 'K' + i, { all: { z: i, excess: i, t: i, n: 80 } }));
  rows.push(row(['dünn', 'b'], 'dünn', { all: { z: 99, n: 39 } }));
  rows.push(row(['gleich', 'b'], 'gleich wie K13', { all: { z: 13, excess: 13, t: 13, n: 80 } }));    // dieselben Zahlen wie K13
  rows.push(row(['gleich2', 'b', 'c'], 'länger', { all: { z: 13, excess: 13, t: 13, n: 80 } }));
  rows.push(row(['einzel'], 'Einzel', { all: { z: 50 } }));
  const best = C.topCombos(rows, '6 Monate');
  assert.strictEqual(best.length, 10);
  assert.strictEqual(best[0].label, 'K13');
  assert.ok(best.every((r) => r.label !== 'dünn' && r.label !== 'Einzel' && r.label !== 'länger'));
  assert.deepStrictEqual(best.map((r) => r.label).slice(0, 3), ['K13', 'K12', 'K11']);
});

test('Kombinationstabelle nennt gleiche Varianten und das Urteil', () => {
  const h = C.comboTable([pair, pair2, row(['q', 'r'], 'Q + R')], '12 Monate');
  assert.ok(h.includes('3 weitere Kombinationen treffen dieselben Fälle'));
  assert.ok(h.includes('v-gestuetzt') && h.includes('Mehrwert'));
  assert.ok(!h.includes('SMA + S1'));                                      // dieselben Zahlen wie die erste Zeile
  assert.ok(h.includes('+84,6') && h.includes('+81,8') && h.includes('9,7'));
  assert.ok(C.comboTable([Object.assign({}, pair, { same: {} })], '12 Monate').indexOf('weitere') < 0);
  assert.match(C.comboTable([row(['a', 'b'], 'A', { same: { '12 Monate': 1 } })], '12 Monate'), /eine weitere Kombination trifft dieselben Fälle/);
  assert.strictEqual(C.comboTable([sma], '12 Monate'), '');
});

test('Mehrwert: Gruppen mit denselben Fällen, bester Baustein allein, Einstieg gegen Phase', () => {
  const rows = [sma, hole, pair, pair2];
  const g = C.addsGroups(rows, '12 Monate');
  assert.strictEqual(g.length, 1);
  assert.strictEqual(g[0].also.length, 1);
  const h = C.addsHtml(rows, '12 Monate');
  assert.ok(h.includes('54 Fälle: +84,6 Punkte'));
  assert.ok(h.includes('der beste Baustein allein +48,5 Punkte (≥ 50 % unter SMA 50, 100 oder 200 Tage)'));
  assert.ok(h.includes('bleiben +10,8 Punkte (t-Wert 2,4, 37 Phasen): ein Hinweis, kein Beweis'));
  assert.ok(h.includes('Dieselben Fälle ergeben sich mit: SMA + S1 (Woche)'));
  assert.match(C.addsHtml(rows, '6 Monate'), /Nach 6 Monaten bringt keine Kombination mehr als ihr bester Baustein allein/);
  const strong = Object.assign({}, pair, { episode: { '12 Monate': { lift: 30, t: 4.2, n: 60 } } });
  assert.ok(!C.addsHtml([sma, strong], '12 Monate').includes('Hinweis, kein Beweis'));
  const noEp = Object.assign({}, pair, { episode: { '12 Monate': false } });
  assert.ok(!C.addsHtml([sma, noEp], '12 Monate').includes('Absturzphase bleiben'));
});

test('Ergebnis in Kürze: jede Aussage stammt aus den Zahlen des Laufs', () => {
  const rows = report().rows, sum = report().summary;
  const a = C.briefLine('6 Monate', sum['6 Monate'], rows);
  assert.ok(a.includes('217 von 1.228 Zeilen') && a.includes('im Schnitt 2,5') && a.includes('bestehen 163, davon 155 Kombinationen'));
  assert.ok(a.includes('Alle diese Kombinationen enthalten den Abstand zu einem Durchschnitt'));
  assert.ok(a.includes('Mehr als ihr bester Baustein allein bringt keine'));
  const b = C.briefLine('12 Monate', sum['12 Monate'], rows);
  assert.ok(b.includes('Mehr als der beste Baustein allein bringt: SMA + Hole (Woche) (ebenso mit S1 (Woche))'));
  // andere Zahlen, andere Aussage
  const some = C.briefLine('6 Monate', Object.assign({}, sum['6 Monate'], { robust_combos_without_sma: 4 }), rows);
  assert.ok(some.includes('4 davon kommen ohne den Abstand zu einem Durchschnitt aus') && !some.includes('Alle diese Kombinationen'));
  const none = C.briefLine('6 Monate', Object.assign({}, sum['6 Monate'], { robust_combos_without_sma: 155 }), rows);
  assert.ok(none.includes('Keine davon enthält den Abstand'));
  const empty = C.briefLine('6 Monate', Object.assign({}, sum['6 Monate'], { robust: 0, robust_combos: 0, robust_singles: 0 }), rows);
  assert.ok(empty.includes('bestehen 0, davon 0 Kombinationen') && !empty.includes('Abstand zu einem Durchschnitt'));
  assert.strictEqual(C.briefLine('6 Monate', null, rows), '');
});

test('Signale ohne den Abstand: kein Vorsprung wird nur behauptet, wenn es ihn nicht gibt', () => {
  assert.match(C.plainLine([sma, hole, s1]), /kein Einzelsignal alle Prüfungen.*Auch kurzfristig.*keines einen auffälligen Vorsprung/);
  const good = row(['q6'], 'Qualitätsscore ≥ 6', { robust: { '12 Monate': true } });
  assert.match(C.plainLine([sma, hole, good]), /besteht Qualitätsscore ≥ 6\./);
  const quick = row(['div_d'], 'RSI-Divergenz (Tag)', { h: { '1 Monat': { t: 3.4, excess: 0.8 }, '3 Monate': { t: 5, excess: -2 } } });
  const t = C.plainLine([hole, quick]);
  assert.ok(t.includes('Kurzfristig (eine Woche bis drei Monate) fällt auf: RSI-Divergenz (Tag) (1 Monat +0,8)') && !t.includes('3 Monate'));     // nur positive, nur t ≥ 3
  const many = [];
  for (let i = 0; i < 4; i++) many.push(row(['m' + i], 'M' + i, { h: { '1 Woche': { t: 4, excess: 1 }, '1 Monat': { t: 4, excess: 1 } } }));
  assert.match(C.plainLine(many), /und 2 weitere/);
});

test('Krisenjahre: Zahlen aus den Zeilen, Tabelle zeigt Fälle insgesamt und außerhalb', () => {
  assert.strictEqual(C.crisisSentence([sma]), 'Beim Abstand von 50' + NB + '% unter einem der drei Tages-Durchschnitte liegen 239 von 279 Fällen (nach zwölf Monaten) in den Krisenjahren 2008/09 und 2020. Ohne sie bleiben 40 Fälle mit +42,7 Punkten.');
  assert.strictEqual(C.crisisSentence([hole]), '');
  const h = C.calmTable([sma, lad('50d', 20, 1, 5), lad('50d', 50, 51, 114)]);
  assert.ok(h.includes('nach 6 Monaten') && h.includes('nach 12 Monaten') && h.includes('davon ohne Krisenjahre'));
  assert.ok(h.includes('<td class="num">279</td><td class="num">40</td><td class="num">+42,7</td>'));
  assert.ok(!h.includes('≥ 20 %'));                                         // von den Staffeln nur die 50-%-Zeilen
  assert.strictEqual(C.calmTable([hole]), '');
});

test('Seite: Reihenfolge, nichts Kaputtes, Haltedauer ab sechs Monaten zuerst', () => {
  const h = C.html(report());
  assert.ok(!/NaN|undefined|null/.test(h.replace(/<[^>]+>/g, '')));
  const at = (s) => { const i = h.indexOf(s); assert.ok(i >= 0, s); return i; };
  assert.ok(at('Ergebnis in Kürze') < at('Die einzelnen Signale') && at('Die einzelnen Signale') < at('Wie tief unter dem Durchschnitt?') &&
    at('Wie tief unter dem Durchschnitt?') < at('<h3>Kombinationen</h3>') && at('<h3>Kombinationen</h3>') < at('Bringt eine Kombination wirklich mehr?') &&
    at('Bringt eine Kombination wirklich mehr?') < at('Wie viel kommt aus Krisenerholungen?') && at('Wie viel kommt aus Krisenerholungen?') < at('Grenzen dieser Studie'));
  assert.ok(at('Nach sechs Monaten und länger') < at('<h4>Kurzfristig</h4>'));
  assert.ok(h.includes('499 Aktien des heutigen S&amp;P 500 von 2006 bis 2026') && h.includes('1.314 Zeilen') && h.includes('Stand der Rechnung: 2026-12-09 11:34 UTC'));
  assert.ok(h.includes('wäre der Vorsprung weg, wenn 16' + NB + '% (nach 6 Monaten) beziehungsweise 25' + NB + '% (nach 12 Monaten)'));
  // fehlen Teile der Daten, fehlen die Abschnitte, die Seite bleibt ganz
  const bare = C.html(report({ rows: [hole] }));
  assert.ok(!bare.includes('Wie tief unter dem Durchschnitt?') && !bare.includes('Krisenerholungen') && !/NaN|undefined/.test(bare.replace(/<[^>]+>/g, '')));
});

test('jede Erklärung, die die Seite braucht, steht im Glossar', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'docs', 'combos.js'), 'utf8');
  const keys = [...new Set([...src.matchAll(/'(cb_[a-z]+)'/g)].map((m) => m[1]))];
  assert.ok(keys.length >= 4);
  keys.forEach((k) => assert.ok(I.has(k), `Erklärung ${k} fehlt in info.js`));
});

test('der Reiter ist im Dashboard eingebunden', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'docs', 'index.html'), 'utf8');
  assert.ok(html.includes('<script src="combos.js"></script>'));
  assert.ok(html.indexOf('strategies.js') < html.indexOf('combos.js'));                                   // combos.js braucht strategies.js
  assert.ok(html.includes("kombinationen: { label: 'Kombinationen', file: 'data/combos.json' }"));
  assert.ok(html.includes("tabBtn('kombinationen', PAGES.kombinationen.label)") && html.includes("name === 'kombinationen'"));
});
