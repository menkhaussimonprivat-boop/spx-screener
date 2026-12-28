/* Portfolio im Trading Journal: Aufteilung, Korrelation, Streuungswert und die Prüfung einer Aktie. Aufruf: node --test tests/portfolio.test.js */
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../docs/trades.js');
const D = require('../docs/diary.js');
const P = require('../docs/portfolio.js');

const row = (ticker, price, cur, sector, country, more) => ({ ticker, name: ticker + ' Inc', price, cur, cur_m: cur === 'GBp' ? 'GBP' : cur, sector, country, ctry: 'US', mcap: 100, mcap_usd: { USD: 100, EUR: 110, GBp: 125 }[cur], ...more });
const ROWS = [row('AAA', 100, 'USD', 'Information Technology', 'United States'), row('BBB', 50, 'USD', 'Energy', 'United States'), row('BP.L', 400, 'GBp', 'Energy', 'United Kingdom', { ctry: 'GB' }),
  row('SAP.DE', 200, 'EUR', 'Information Technology', null, { ctry: 'DE' }), row('SAP', 220, 'USD', 'Information Technology', 'Germany'), row('XXX', 10, 'USD', '', null)];
const ctx = { rowOf: (s) => ROWS.find((r) => r.ticker === s) || null, usd: D.rates(ROWS) };
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} statt ${b}`);
const buy = (list) => list.reduce((d, [symbol, menge, waehrung = 'USD', seite = 'kauf']) => T.add(d, T.parse({ seite, symbol, menge: String(menge), preis: '10', waehrung, datum: '2026-12-01' }).values).data, T.empty()).trades;
const book = (list) => P.build(buy(list), ctx);

/* Zufällige, aber bei jedem Lauf gleiche Wochenrenditen. mix: Anteil einer gemeinsamen Bewegung, scale: Schwankung */
function rnd(seed) { let x = (seed * 100003 + 17) % 2147483647;                                  // weit auseinander: Benachbarte Startwerte liefen anfangs zusammen
  return () => { x = (x * 16807) % 2147483647; return x / 2147483647 + ((x = (x * 16807) % 2147483647) / 2147483647) - 1; }; }
const WEEKS = 160, market = (() => { const r = rnd(7); return Array.from({ length: WEEKS }, r); })();
function series(seed, mix, scale = 0.03, weeks = WEEKS) { const r = rnd(seed), o = Object.create(null); for (let i = WEEKS - weeks; i < WEEKS; i++) o[2800 + i] = scale * (mix * market[i] + (1 - mix) * r()); return o; }

test('offene Positionen werden je Unternehmen zusammengezählt, über Währungen und Zweitnotierungen hinweg', () => {
  const p = book([['AAA', 10], ['AAA', 5, 'EUR'], ['SAP.DE', 2, 'EUR'], ['SAP', 1], ['BP.L', 100, 'GBP'], ['BBB', 4], ['BBB', 4, 'USD', 'verkauf'], ['ETF1', 3, 'EUR']]);
  assert.deepEqual(p.items.map((x) => x.ticker), ['AAA', 'SAP.DE', 'BP.L']);                       // ganz verkauft: weg
  assert.deepEqual(p.blind, ['ETF1']);
  assert.equal(p.cur, 'USD');                                                                       // für 1.220 USD in Dollar gekauft, für 940 in Euro, für 500 in Pfund
  near(p.total, 2660);
  const e = book([['AAA', 5], ['SAP.DE', 5, 'EUR']]);
  assert.equal(e.cur, 'EUR'); near(e.total, 1000 + 500 / 1.1);
  near(p.items.reduce((s, x) => s + x.w, 0), 1);
  near(p.items[0].w, 1500 / (1500 + 660 + 500));
  assert.equal(P.build([], ctx).items.length, 0);
});

test('Sektoren und Länder: Anteile zählen zusammen, das Land kommt vom Sitz, sonst von der Börse', () => {
  const p = book([['AAA', 10], ['BBB', 10], ['BP.L', 100, 'GBP'], ['SAP.DE', 1, 'EUR'], ['XXX', 1]]), sec = P.groups(p, 'sector'), land = P.groups(p, 'country');
  assert.deepEqual(sec.map((g) => [g.label, g.sub, g.n]), [['Information Technology', 'AAA, SAP.DE', 2], ['Energy', 'BBB, BP.L', 2], ['Unknown', 'XXX', 1]]);
  assert.deepEqual(land.map((g) => g.label), ['United States', 'United Kingdom', 'Germany']);
  [sec, land, P.groups(p, 'holdings')].forEach((l) => near(l.reduce((s, g) => s + g.w, 0), 1));
});

test('mehr Gruppen als Farben: Der Rest wird grau zusammengefasst und bleibt einzeln aufgeführt', () => {
  const list = Array.from({ length: 12 }, (_, i) => ({ label: 'S' + i, w: (12 - i) / 78, value: 12 - i, n: 1 })), s = P.slices(list);
  assert.equal(new Set(s.top.map((g) => g.color)).size, 7);
  assert.equal(s.other.n, 5); near(s.other.w, 15 / 78); assert.equal(s.other.color, P.REST);
  assert.equal(P.slices(list.slice(0, 7)).other, null);
  const svg = P.donut(s.top.concat(s.other), 240, 'x');
  assert.equal((svg.match(/<path/g) || []).length, 8);
  assert.ok(!/NaN/.test(svg + P.donut([{ w: 1, color: '#000' }], 240, 'x')));
});

test('Wochenrenditen: Lücken und nicht bereinigte Splits zählen nicht', () => {
  const t = (i) => 20000 + 7 * i, r = P.weekly({ w: { t: [0, 1, 2, 4, 5, 6].map(t), c: [100, 110, 99, 120, 12, 12.6] } });
  assert.deepEqual(Object.values(r).map((x) => +x.toFixed(4)), [0.1, -0.1, 0.05]);
  assert.deepEqual(Object.keys(P.weekly(null)), []);
});

test('Streuungswert: 0 im Gleichschritt, 1 − 1/n bei n unabhängigen, gleich großen Aktien', () => {
  const same = { use: [0, 1], sd: [0.02, 0.05], r: [[1, 1], [1, 1]] }, free = { use: [0, 1, 2, 3], sd: [0.03, 0.03, 0.03, 0.03], r: [0, 1, 2, 3].map((i) => [0, 1, 2, 3].map((j) => +(i === j))) };
  near(P.risk([0.3, 0.7], same).score, 0); near(P.risk([0.3, 0.7], same).bets, 1);
  near(P.risk([1, 1, 1, 1], free).score, 75); near(P.risk([1, 1, 1, 1], free).bets, 4); near(P.risk([1, 1, 1, 1], free).avg, 0);
  near(P.risk([0.4, 0], { use: [0, 1], sd: [0.02, 0.05], r: [[1, 0], [0, 1]] }).score, 0);
  assert.ok(P.risk([0.97, 0.01, 0.01, 0.01], free).score < 10);                                    // fast alles in einer Aktie streut nicht
  assert.deepEqual([0, 39, 40, 60, 75, 100].map((v) => P.band(v)[1]), ['Concentrated', 'Concentrated', 'Moderately diversified', 'Well diversified', 'Broadly diversified', 'Broadly diversified']);
});

test('Korrelationen: nur die letzten zwei Jahre, zu kurze Reihen bleiben draußen', () => {
  const rel = P.relate([series(1, 0.8), series(2, 0.8), series(3, 0), series(4, 0.8, 0.03, 20), Object.create(null)]);
  assert.deepEqual(rel.use, [0, 1, 2]);
  assert.ok(rel.r[0][1] > 0.85 && Math.abs(rel.r[0][2]) < 0.3, `${rel.r[0][1]} ${rel.r[0][2]}`);
  assert.equal(rel.r[0][1], rel.r[1][0]);
  const a = series(1, 0.8), b = series(2, 0.8), alt = { ...a };
  for (let i = 0; i < 50; i++) alt[2800 + i] = 0.5;                                                 // älter als zwei Jahre
  near(P.relate([alt, b]).r[0][1], P.relate([a, b]).r[0][1]);
  assert.deepEqual(P.order(rel, 25), [0, 1, 2]);
  assert.equal(P.order(rel, 2).length, 2);
});

test('Aktie prüfen: Gleichlauf ballt oder ändert nichts, Unabhängiges streut, Größe zählt', () => {
  const p = book([['AAA', 10], ['BBB', 20]]), returns = [series(1, 0.85), series(2, 0.85)], ask = (seed, mix, x, scale, r = ROWS[5]) => P.check(p, returns, r, series(seed, mix, scale), x);
  const good = ask(11, 0, 0.1);
  assert.equal(good.verdict, 'up'); assert.ok(good.after > good.before); assert.ok(Math.abs(good.corr) < 0.3);
  assert.notEqual(ask(12, 0.95, 0.1).verdict, 'up');
  near(good.share, 0.1); near(good.amount, 2000 / 9); assert.deepEqual(good.sectorShare.map((x) => +x.toFixed(3)), [0, 0.1]);
  assert.deepEqual(good.largest.map((x) => +x.toFixed(3)), [0.5, 0.45]);
  const wide = book([['AAA', 10], ['BBB', 20], ['BP.L', 200, 'GBP'], ['SAP.DE', 5, 'EUR']]), all = [series(1, 0), series(2, 0), series(3, 0), series(5, 0)];
  const big = P.check(wide, all, ROWS[5], series(12, 0, 0.12), 0.2);                               // schwankt viermal so stark
  assert.equal(big.verdict, 'down'); assert.ok(big.wild > 3); assert.match(P.checkHtml(big, wide), /swings about \d\.\d times/);
  // ein Sektor ab 40 % wächst weiter: nie „streut“, auch wenn sich die Kurse unabhängig bewegen
  const tech = { ...ROWS[5], sector: 'Information Technology' }, mixed = P.check(p, returns, tech, series(11, 0), 0.1);
  assert.deepEqual([mixed.move, mixed.lump, mixed.verdict], ['up', 'sector', 'mixed']);
  assert.match(P.checkHtml(mixed, p), /Mixed effect.*the score rises\. But Information Technology would then make up 55% of the portfolio, up from 50%\./);
  const same = P.check(p, returns, tech, series(1, 0.85), 0.02);
  assert.deepEqual([same.move, same.verdict], ['flat', 'down']); assert.match(P.checkHtml(same, p), /Concentrates your portfolio.*The score itself hardly changes/);
  assert.equal(P.check({ ...p, items: p.items.map((x) => ({ ...x, sector: 'Information Technology' })) }, returns, tech, series(1, 0.85), 0.02).lump, '');   // schon 100 %: Es wächst nichts mehr
  // schon im Portfolio: Der Anteil wächst, verglichen wird mit dem Rest
  const more = P.check(p, returns, ROWS[0], null, 0.1);
  near(more.held, 0.5); near(more.share, 0.55); assert.equal(more.lump, 'self'); assert.notEqual(more.verdict, 'up'); assert.equal(more.closest.ticker, 'BBB'); near(more.corr, P.relate(returns).r[0][1]);
  const single = book([['AAA', 1]]);
  assert.match(P.checkHtml(P.check(single, [series(1, 0)], ROWS[0], null, 0.1), single), /your only holding/);
  assert.equal(P.check(p, returns, ROWS[5], Object.create(null), 0.1).verdict, null);               // kein Kursverlauf: kein Urteil, Sektor und Land trotzdem
  assert.match(P.checkHtml(P.check(p, returns, ROWS[5], Object.create(null), 0.1), p), /No verdict possible/);
  assert.deepEqual([1, 4, 9, 30].map(P.usualShare), [20, 20, 10, 2]);
});

test('Texte: Warnung bei Klumpen, Sonderfälle, nichts Ungefiltertes in der Seite', () => {
  const p = book([['AAA', 10], ['BBB', 10], ['BP.L', 50, 'GBP']]), rel = P.relate([series(1, 0), series(2, 0), series(3, 0)]), h = P.scoreHtml(p, rel);
  assert.match(h, /Watch the weights:<\/b> 57% in AAA, 57% in Information Technology and 86% in the United States\./);
  assert.match(P.scoreHtml(book([['AAA', 1]]), P.relate([series(1, 0)])), /single stock is not diversified/);
  assert.match(P.scoreHtml(p, P.relate([series(1, 0), Object.create(null), Object.create(null)])), /No score yet/);
  assert.match(P.scoreHtml(p, P.relate([series(1, 0), series(2, 0), Object.create(null)])), /too little price history: BP\.L/);
  const m = P.matrixHtml(p, rel);
  assert.equal((m.match(/<td data-a/g) || []).length, 6); assert.match(m, /Most alike: .*Least alike: /);
  assert.equal(P.matrixHtml(p, P.relate([series(1, 0)])), '');
  const evil = { ...p, items: p.items.map((x) => ({ ...x, ticker: '<u>', name: '<u>', sector: '<u>' })), blind: ['<u>'] };
  ['holdings', 'sector', 'country'].forEach((d) => assert.ok(!P.splitHtml(evil, d, true).includes('<u>')));
  assert.ok(!(P.scoreHtml(evil, rel) + P.matrixHtml(evil, rel) + P.blindHtml(evil)).includes('<u>'));
  assert.deepEqual([0.0004, 0.034, 0.0996, 0.25, 1].map(P.share), ['<0.1%', '3.4%', '10%', '25%', '100%']);
  assert.deepEqual([0.471, -0.2, -0.001].map(P.corr), ['0.47', '−0.20', '0.00']);
});

test('jedes Feld der Matrix bleibt lesbar, die Legende hat dieselben Farben', () => {
  const css = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'docs', 'app.css'), 'utf8'), ink = /--ink: #(\w{6})/.exec(css)[1].match(/../g).map((x) => parseInt(x, 16));
  const lum = (c) => c.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  for (let r = -1; r <= 1.0001; r += 0.05) { const c = (lum(P.shade(r)) + 0.05) / (lum(ink) + 0.05); assert.ok(c >= 4.5, `${r.toFixed(2)}: ${c}`); }
  [-1, 0, 1].forEach((r) => assert.ok(css.includes(`rgb(${P.shade(r).join(', ')})`), `Legende ${r}`));
});

/* ETFs: Der Lauf nennt mit inner, wie stark die Aktien darin üblicherweise schwanken. */
const FUND = { ...row('ETF1', 100, 'EUR', 'Broad market', null, { region: 'World' }), country: 'World', kind: 'etf', inner: 0.05 }, CHIPS = { ...FUND, ticker: 'ETF2', sector: 'Semiconductors' };
const fctx = { rowOf: (s) => ROWS.concat(FUND, CHIPS).find((r) => r.ticker === s) || null, usd: ctx.usd };

test('mit und ohne ETFs: Ohne zählen nur die Aktien, die Zahl der ETFs bleibt bekannt', () => {
  const trades = buy([['AAA', 12], ['ETF1', 10, 'EUR'], ['ETF2', 1, 'EUR']]), all = P.build(trades, fctx), only = P.build(trades, fctx, true);
  assert.deepEqual(all.items.map((x) => [x.ticker, x.fund, x.inner]), [['AAA', false, 0], ['ETF1', true, 0.05], ['ETF2', true, 0.05]]);
  assert.deepEqual(only.items.map((x) => x.ticker), ['AAA']); near(only.items[0].w, 1);
  assert.deepEqual([all.funds, only.funds, only.blind], [2, 2, []]);
});

test('Streuungswert: ein ETF ist in sich schon gestreut, eine einzelne Aktie nicht', () => {
  const calm = series(1, 0, 0.02), sd = P.relate([calm]).sd[0], etf = P.relate([calm], [sd * 2]), stock = P.relate([calm], [0]);
  near(P.risk([1], stock).score, 0);
  near(P.risk([1], etf).score, 75);                                                                  // halb so starke Schwankung wie die Aktien darin
  assert.ok(P.risk([0.5, 0.5], P.relate([calm, series(2, 0, 0.02)], [sd * 2, 0])).score > P.risk([0.5, 0.5], P.relate([calm, series(2, 0, 0.02)])).score);
  near(P.risk([1], P.relate([calm], [sd / 2])).score, 0);                                            // nie weniger als die eigene Schwankung
});

test('ein breiter ETF ist kein Klumpen, ein Branchen-ETF schon', () => {
  const text = (list) => { const p = P.build(buy(list), fctx); return P.scoreHtml(p, P.relate(p.items.map((_, i) => series(i + 1, 0)), p.items.map((x) => x.inner))); };
  assert.doesNotMatch(text([['ETF1', 80, 'EUR'], ['AAA', 10], ['BP.L', 100, 'GBP']]), /Watch the weights/);
  assert.match(text([['ETF2', 80, 'EUR'], ['AAA', 10], ['BP.L', 100, 'GBP']]), /in Semiconductors/);
  const p = P.build(buy([['AAA', 10], ['BP.L', 100, 'GBP']]), fctx), returns = [series(1, 0), series(2, 0)];
  const wide = P.check(p, returns, FUND, series(3, 0, 0.02), 0.5), chips = P.check(p, returns, CHIPS, series(3, 0, 0.02), 0.5);
  assert.deepEqual([wide.fund, wide.lump, wide.verdict], [true, '', 'up']);
  assert.notEqual(chips.lump, ''); assert.notEqual(chips.verdict, 'up');
});
