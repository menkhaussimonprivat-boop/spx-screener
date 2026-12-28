/* Reiter „Trading Journal“: Kurse in der Kaufwährung, Summen, Anzeige und Punkte im Kursdiagramm. */
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../docs/trades.js');
const D = require('../docs/diary.js');

const ROWS = [
  { ticker: 'SAP.DE', name: 'SAP SE', price: 200, cur: 'EUR', cur_m: 'EUR', ctry: 'DE', mcap: 100, mcap_usd: 110 },
  { ticker: 'AAPL', name: 'Apple', price: 220, cur: 'USD', cur_m: 'USD', mcap: 5, mcap_usd: 5 },
  { ticker: 'BP.L', name: 'BP', price: 400, cur: 'GBp', cur_m: 'GBP', ctry: 'GB', mcap: 10, mcap_usd: 12.5 }];
const rowOf = (s) => ROWS.find((r) => r.ticker === s) || null;
const usd = D.rates(ROWS), ctx = { rowOf, usd, signed: false, canSign: true, filter: '', date: '25 Dec 2026' };
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} statt ${b}`);
const add = (d, o) => T.add(d, T.parse({ seite: 'kauf', symbol: 'SAP.DE', menge: '10', preis: '100', waehrung: 'EUR', datum: '2026-12-01', ...o }).values).data;

test('Kurs in der Währung des Kaufs, auch bei Pence', () => {
  near(D.priceIn(rowOf('SAP.DE'), 'EUR', usd).price, 200);
  near(D.priceIn(rowOf('AAPL'), 'EUR', usd).price, 200);
  assert.equal(D.priceIn(rowOf('AAPL'), 'EUR', usd).from, 'USD');
  near(D.priceIn(rowOf('BP.L'), 'GBP', usd).price, 4);
  near(D.priceIn(rowOf('BP.L'), 'GBp', usd).price, 400);
  assert.equal(D.priceIn(rowOf('SAP.DE'), 'CHF', usd), null);                 // kein Wechselkurs: lieber nichts als falsch
  assert.equal(D.priceIn(null, 'EUR', usd), null);
});

test('Summen je Währung, Positionen ohne Kurs werden genannt', () => {
  const d = [{}, { symbol: 'XYZ' }, { seite: 'verkauf', menge: '4', preis: '150', datum: '2026-12-02' }, { symbol: 'AAPL', waehrung: 'USD' }].reduce(add, T.empty());
  const s = D.summary(T.evaluate(d.trades), ctx);
  assert.deepEqual(s.sums.map((x) => [x.cur, x.value, x.gain, x.real, x.open, x.blind]), [['EUR', 1200, 600, 200, 2, 1], ['USD', 2200, 1200, 0, 1, 0]]);
});

test('Texte aus Trades werden nie zu HTML', () => {
  let d = add(T.empty(), { hypothese: '<img src=x onerror=alert(1)>' });
  d = T.sanitize({ trades: d.trades.map((t) => ({ ...t, name: '<b>', hinweis: '<i>', art: 'gutschrift' })) });
  for (const h of [D.html(d, ctx), D.stockHtml(d, 'SAP.DE', ctx), D.formHtml(d.trades[0], { edit: true, today: '2026-12-27' })]) assert.ok(!/<img|<b>&|<i>|<b><\/b>/.test(h) && !h.includes('<b>,'), h);
  assert.match(D.html(d, ctx), /&lt;img/);
});

test('ohne Trades: Hinweis statt leerer Tabellen, Aktienseite ohne Abschnitt', () => {
  const h = D.html(T.empty(), ctx);
  assert.match(h, /No trades yet/);
  assert.ok(h.includes('data-act="trNew"') && h.includes('data-act="trImport"') && h.includes('trades.json'));   // vorhandene Trades nachladen, ohne zu suchen
  assert.equal(D.stockHtml(T.empty(), 'SAP.DE', ctx), '');
});

test('leeres Journal mit Konto: abgeglichen, unterwegs oder gescheitert ist nicht dasselbe', () => {
  const at = (o) => D.html(T.empty(), { ...ctx, signed: true, sync: 'ok', message: '', ...o });
  assert.match(at({}), /There are no trades in your account yet/);
  for (const sync of ['', 'läuft', 'offen']) assert.ok(/Syncing your account/.test(at({ sync })) && !/no trades/i.test(at({ sync })), sync);
  const bad = at({ sync: 'fehler', message: 'Kein <Netz>.' });
  assert.ok(/not synced/.test(bad) && bad.includes('Kein &lt;Netz&gt;.') && bad.includes('data-act="kontoSync"') && !/no trades in your account/.test(bad));
});

test('Währung zum Auswählen: geläufige zuerst, dann die der Aktienliste, eine unbekannte bleibt wählbar', () => {
  const list = D.currencies(ROWS.concat([{ cur: 'SEK', cur_m: 'SEK' }, { cur: 'GBX' }, { cur: null }, {}]));
  assert.deepEqual(list, ['EUR', 'USD', 'GBP', 'CHF', 'JPY', 'GBp', 'SEK']);
  const pick = (cur) => /<select name="waehrung">(.*?)<\/select>/.exec(D.formHtml({ seite: 'kauf', waehrung: cur }, { today: '2026-12-27', currencies: list }))[1];
  const chosen = (h) => [...h.matchAll(/<option value="([^"]*)" selected>/g)].map((m) => m[1]);
  assert.deepEqual([chosen(pick('GBp')), chosen(pick('EUR'))], [['GBp'], ['EUR']]);          // Pence und Pfund sind zweierlei
  assert.match(pick('EUR'), /^<option value="EUR" selected>EUR – Euro<\/option>/);
  assert.match(pick('GBp'), /Pence \(London\)/);
  assert.ok(pick('XTS').startsWith('<option value="XTS" selected>') && !/<b>/.test(pick('<b>')));
});

test('mit lazy zeichnet die Seite die Trades selbst, sonst stehen sie gleich da', () => {
  const d = [{}, { symbol: 'AAPL', datum: '2026-12-02' }].reduce(add, T.empty()), n = (h) => h.split('<details class="trade"').length - 1;
  assert.equal(n(D.html(d, ctx)), 2);
  const h = D.html(d, { ...ctx, lazy: true });
  assert.ok(n(h) === 0 && h.includes('data-trades></div>'));
});

test('Punkte sitzen am Handelstag, sonst am letzten Handelstag davor', () => {
  const day = (s) => Date.parse(s) / 864e5, days = ['2026-12-01', '2026-12-04', '2026-12-07'].map(day);
  const d = [{ datum: '2026-12-01' }, { datum: '2026-12-05' }, { datum: '2026-12-04', menge: '5' }, { seite: 'verkauf', datum: '2026-12-20', menge: '1' }, { datum: '2026-11-30' }].reduce(add, T.empty());
  const p = D.pins(d, 'SAP.DE', days);
  assert.deepEqual(p.map((x) => [x.i, x.label, x.text.length]), [[0, 'B', 1], [1, 'B', 2], [2, 'S', 1]]);
  assert.equal(D.pins(d, 'SAP', days).length, 3);                             // andere Notierung derselben Aktie
});

test('Verkaufen: zur Auswahl steht genau, was laut Journal da ist', () => {
  const trades = [{}, { symbol: 'AAPL', waehrung: 'USD', menge: '4' }, { symbol: 'AAPL', waehrung: 'EUR', menge: '2' }, { symbol: 'BP.L', waehrung: 'GBP' }, { symbol: 'BP.L', waehrung: 'GBP', seite: 'verkauf' }, { symbol: 'BTC-EUR', menge: '0.5' }]
    .reduce(add, T.empty()).trades, list = D.holdings(trades, rowOf);
  assert.deepEqual(list.map((p) => [p.symbol, p.name, p.waehrung, p.menge]), [['AAPL', 'Apple', 'EUR', 2], ['AAPL', 'Apple', 'USD', 4], ['BTC-EUR', '', 'EUR', 0.5], ['SAP.DE', 'SAP SE', 'EUR', 10]]);
  const h = D.formHtml({ seite: 'verkauf' }, { today: '2026-12-28', holdings: list.concat({ symbol: '<b>', name: '<b>', waehrung: 'EUR', menge: 1 }) });
  assert.match(h, /AAPL – Apple \(USD\)/); assert.match(h, /SAP\.DE – SAP SE<\/option>/); assert.ok(!h.includes('<b>'));
  assert.match(D.formHtml({ seite: 'verkauf' }, { today: '2026-12-28' }), /Nothing to sell yet/);
  assert.equal(D.holding(list, 'AAPL', 'USD').menge, 4); assert.equal(D.holding(list, 'AAPL', 'CHF').menge, 2);
  assert.equal(D.holding(list, 'SAP', 'USD').symbol, 'SAP.DE');                             // Zweitnotierung derselben Aktie
  assert.equal(D.holding(list, 'BP.L', 'GBP'), null);
  assert.equal(D.sellError(list[3], 10), ''); assert.match(D.sellError(list[3], 10.5), /You own 10 shares of SAP\.DE/);
});

test('einen Verkauf bearbeiten: Er zählt nicht gegen sich selbst, ein Verkauf ohne Kauf bleibt möglich', () => {
  const trades = [{}, { seite: 'verkauf', menge: '10' }, { seite: 'verkauf', symbol: 'AAPL', waehrung: 'USD', menge: '3' }].reduce(add, T.empty()).trades;
  assert.deepEqual(D.holdings(trades, rowOf), []);
  const own = D.holdings(trades, rowOf, trades[1]);
  assert.deepEqual(own.map((p) => [p.symbol, p.menge]), [['SAP.DE', 10]]);
  assert.equal(D.sellError(own[0], 10, trades[1]), '');
  const lone = D.holding(D.holdings(trades, rowOf, trades[2]), 'AAPL', 'USD');
  assert.equal(lone.menge, 0); assert.equal(D.sellError(lone, 3, trades[2]), ''); assert.notEqual(D.sellError(lone, 4, trades[2]), '');
});
