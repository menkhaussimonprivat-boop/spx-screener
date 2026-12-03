/* Rechen-Teil des Diagramm-Baukastens. Aufruf: node --test tests/charts.test.js */
const test = require('node:test');
const assert = require('node:assert');
const C = require('../docs/charts.js');

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);

test('gleitender Durchschnitt: null, solange das Fenster nicht voll ist', () => {
  assert.deepStrictEqual(C.sma([1, 2, 3, 4, 5], 2), [null, 1.5, 2.5, 3.5, 4.5]);
  assert.deepStrictEqual(C.sma([1, null, 3, 4], 2), [null, null, null, 3.5]);
  assert.deepStrictEqual(C.sma([1, 2], 5), [null, null]);
});

test('RSI nach Wilder: erster Wert nach n Veränderungen, danach geglättet', () => {
  const r = C.rsi([1, 2, 3, 2, 3, 4, 3, 5], 3);
  assert.deepStrictEqual(r.slice(0, 3), [null, null, null]);
  near(r[3], 100 - 100 / (1 + 2), 1e-9);                       // Gewinne 2/3, Verluste 1/3
  near(r[4], 100 - 100 / (1 + ((2 / 3 * 2 + 1) / 3) / ((1 / 3 * 2) / 3)), 1e-9);
  assert.strictEqual(C.rsi([1, 2, 3, 4, 5], 3)[4], 100);      // nur Anstiege
});

test('Achsenwerte sind rund und schließen die Daten ein', () => {
  assert.deepStrictEqual(C.niceTicks(0, 97, 4).ticks, [0, 25, 50, 75, 100]);
  assert.deepStrictEqual(C.niceTicks(-3.2, 12.9, 5).ticks, [-5, 0, 5, 10, 15]);
  const t = C.niceTicks(0.12, 0.31, 4);
  assert.ok(t.min <= 0.12 && t.max >= 0.31 && t.ticks.length >= 3);
  assert.deepStrictEqual(C.niceTicks(5, 5, 4).ticks.length >= 2, true);     // gleiche Grenzen ergeben trotzdem eine Achse
  assert.strictEqual(C.tickFormat(0.5, 1)(2.5), '2,5');
  assert.strictEqual(C.tickFormat(1e9, 1e9)(3e9), '3');
});

test('Einheit richtet sich nach dem größten Betrag', () => {
  assert.deepStrictEqual(C.unit(3.9e11), { div: 1e9, name: 'Mrd.' });
  assert.deepStrictEqual(C.unit(2.5e12), { div: 1e12, name: 'Bio.' });
  assert.deepStrictEqual(C.unit(7.5e7), { div: 1e6, name: 'Mio.' });
  assert.deepStrictEqual(C.unit(12), { div: 1, name: '' });
  assert.strictEqual(C.maxAbs([[1, -9, null], [4]]), 9);
});

test('Wachstum pro Jahr', () => {
  near(C.cagr(100, 121, 2), 10, 1e-9);
  assert.strictEqual(C.cagr(-5, 10, 3), null);                // negativer Startwert: nicht berechenbar
  near(C.growth([50, 100, null, 200, null], 3), (Math.pow(4, 1 / 3) - 1) * 100, 1e-9);
  assert.strictEqual(C.growth([1, 2], 5), null);
});

test('Suche auf der Zeitachse', () => {
  const xs = [10, 20, 30, 40];
  assert.strictEqual(C.nearest(xs, 24), 1);
  assert.strictEqual(C.nearest(xs, 26), 2);
  assert.strictEqual(C.nearest(xs, -5), 0);
  assert.strictEqual(C.nearest(xs, 99), 3);
  assert.strictEqual(C.nearest([], 1), -1);
  near(C.interp([0, 10, 20], [1, 3, 7], 15), 5);
  assert.strictEqual(C.interp([0, 10], [1, 3], 11), null);    // außerhalb der Stützstellen
  assert.strictEqual(C.interp([0, 10, 20], [1, null, 7], 5), null);
});

test('Zeitachse: Jahre bei langen, Monate bei kurzen Spannen', () => {
  const day = (iso) => Math.round(Date.parse(iso + 'T00:00:00Z') / 864e5);
  const years = C.timeTicks(day('2016-12-02'), day('2026-11-20'), 6).map((t) => t.label);
  assert.deepStrictEqual(years, ['2018', '2020', '2022', '2024', '2026']);
  const months = C.timeTicks(day('2025-11-24'), day('2026-11-20'), 6);
  assert.deepStrictEqual(months.map((t) => t.label), ['Jän', 'Mär', 'Mai', 'Jul', 'Sep', 'Nov'].map((m, i) => (i === 0 ? '2026' : m)));
  assert.strictEqual(months[0].v, day('2026-01-01'));
  assert.strictEqual(C.dateLabel(day('2026-03-09')), '09.03.2026');
});

test('logarithmische Achse: runde Marken innerhalb der Spanne', () => {
  assert.deepStrictEqual(C.logTicks(1, 10000, 5), [1, 10, 100, 1000, 10000]);
  assert.deepStrictEqual(C.logTicks(8, 90, 4), [10, 20, 50]);
  assert.deepStrictEqual(C.logTicks(90, 310, 5), [100, 150, 200, 300]);
  const narrow = C.logTicks(101, 118, 4);                       // schmale Spanne: gewöhnliche runde Werte
  assert.ok(narrow.length >= 3 && narrow.every((v) => v >= 101 && v <= 118));
  assert.strictEqual(C.logLabel(1.5), '1,5');
  assert.strictEqual(C.logLabel(200), '200');
});

test('Zeitachse über Jahrzehnte: runde Jahreszahlen', () => {
  const day = (iso) => Math.round(Date.parse(iso + 'T00:00:00Z') / 864e5);
  assert.deepStrictEqual(C.timeTicks(day('1881-01-01'), day('2026-11-01'), 8).map((t) => t.label), ['1900', '1920', '1940', '1960', '1980', '2000', '2020']);
});

test('Balkenform: gerade Grundlinie, runde Kante am Daten-Ende', () => {
  assert.strictEqual(C.barPath(10, 100, 40, 12, 4), 'M10 100V44Q10 40 14 40H18Q22 40 22 44V100Z');     // nach oben
  assert.strictEqual(C.barPath(10, 100, 130, 12, 4), 'M10 100V126Q10 130 14 130H18Q22 130 22 126V100Z'); // nach unten
  assert.strictEqual(C.barPath(0, 50, 49, 10, 4).includes('Q'), true);                                   // sehr flach: Radius schrumpft
  assert.strictEqual(C.barPath(0, 50, 20, 10, 0), 'M0 50H10V20H0Z');
});

test('Linie mit Lücken beginnt nach jeder Lücke neu', () => {
  assert.strictEqual(C.linePath([[0, 1], [5, 2], null, [15, 4], [20, 5]]), 'M0 1L5 2M15 4L20 5');
});

test('Rang in Worten', () => {
  assert.strictEqual(C.rankWord(94), 'oberstes Fünftel');
  assert.strictEqual(C.rankWord(50), 'Mittelfeld');
  assert.strictEqual(C.rankWord(3), 'unterstes Fünftel');
  assert.strictEqual(C.rankWord(null), '');
});

test('Hilfen für Reihen', () => {
  assert.strictEqual(C.lastIndex([1, null, 3, null]), 2);
  assert.strictEqual(C.lastIndex([]), -1);
  assert.strictEqual(C.countValid([1, null, NaN, 4]), 2);
});

/* ── Spinnennetz ── */
test('Spinnennetz: Achse 0 zeigt nach oben, der Rest folgt im Uhrzeigersinn', () => {
  const top = C.radarPoint(0, 4, 100, 50, 60, 60), right = C.radarPoint(1, 4, 100, 50, 60, 60), mid = C.radarPoint(2, 4, 50, 50, 60, 60);
  near(top[0], 60, 1e-9); near(top[1], 10, 1e-9);
  near(right[0], 110, 1e-9); near(right[1], 60, 1e-9);
  near(mid[1], 85, 1e-9);                                           // halber Rang: halber Radius
  near(C.radarPoint(0, 4, 250, 50, 60, 60)[1], 10, 1e-9);           // Werte außerhalb von 0 bis 100 bleiben im Netz
  assert.strictEqual(C.radarAxis(0, -40, 6), 0);
  assert.strictEqual(C.radarAxis(40, 0, 4), 1);
  assert.strictEqual(C.radarAxis(-1, -40, 6), 0);                   // knapp links von oben: immer noch Achse 0
  assert.strictEqual(C.radarAxis(-40, -30, 6), 5);
});

test('Spinnennetz: Achsen ohne Wert werden übersprungen, unter drei Werten gibt es keine Fläche', () => {
  const d = C.radarPath([100, null, 50, 0], 50, 60, 60);
  assert.strictEqual(d, 'M60 10L60 85L60 60Z');
  assert.strictEqual(C.radarPath([10, null, null, 20], 50, 60, 60), '');
  const mini = C.radarMini([80, 60, 40, 20, 50, null], 96, 'var(--s2)');
  assert.ok(mini.startsWith('<svg class="rmini" width="96" height="96"') && (mini.match(/<path/g) || []).length === 3 && mini.includes('aria-hidden="true"'));
  assert.strictEqual((C.radarMini([null, null, 1, 2], 96, 'red').match(/<path/g) || []).length, 2);   // nur das Gitter
});

/* ── Vergleichszeilen ── */
test('Vergleichszeile: die Null liegt immer auf der Spur', () => {
  const s = C.trackScale([20, 10, null, 30]);
  assert.strictEqual(s.lo, 0);
  assert.strictEqual(s.pos(0), 3);
  assert.strictEqual(s.pos(30), 97);
  near(s.pos(15), 50, 1e-9);
  const neg = C.trackScale([-10, 30]);
  near(neg.pos(0), 3 + 10 / 40 * 94, 0.01);
  assert.strictEqual(C.trackScale([null, undefined]), null);
  assert.strictEqual(C.trackScale([0]).pos(0), 3);                   // alles null: keine Division durch null
});

test('Vergleichszeilen: nur was vorkommt, steht in der Legende; Zeilen ohne heutigen Wert entfallen', () => {
  const html = C.tracks([
    { name: 'ROIC', label: 'ROIC<button>i</button>', marks: { now: 12, past: 6, peer: 14, all: null }, text: '<b>12 %</b>', aria: 'ROIC: 12 %' },
    { name: 'ROCE', marks: { now: null, past: 5, peer: 9 } },
    { name: 'Marge <roh>', marks: { now: -4, peer: 3 } }
  ], { labels: { past: 'Vor drei Jahren' } });
  assert.strictEqual((html.match(/class="trow"/g) || []).length, 2);
  assert.ok(html.includes('ROIC<button>i</button>') && html.includes('Marge &lt;roh&gt;'));       // fertige Bezeichnung bleibt, Rohtext wird maskiert
  assert.ok(html.includes('aria-label="ROIC: 12 %"'));
  const legend = html.slice(0, html.indexOf('class="trow"'));
  assert.ok(legend.includes('Heute') && legend.includes('Vor drei Jahren') && legend.includes('Branche (Median)') && !legend.includes('Alle Aktien'));
  assert.ok(/class="lk" style="left:[\d.]+%;width:[\d.]+%"/.test(html));                           // Verbindung von früher zu heute
  assert.ok(html.includes('class="z"'));                                                           // Nullmarke, wenn Werte beiderseits liegen
  assert.strictEqual(C.tracks([{ name: 'x', marks: {} }]), '');
});

test('Rangliste: Marke der Vergleichsgruppe und fertige Bezeichnung', () => {
  const html = C.meters([{ name: 'Bewertung', label: 'Bewertung<button>i</button>', detail: 'Fair Value +14 %', rank: 73, peer: 55 }, { name: 'Bilanz', rank: null }]);
  assert.ok(html.includes('Bewertung<button>i</button>') && html.includes('<u style="left:55%"></u>') && html.includes('Rang 73 von 100, Vergleichsgruppe 55'));
  assert.ok(html.includes('Bilanz: nicht berechenbar') && (html.match(/<u /g) || []).length === 1);
});
