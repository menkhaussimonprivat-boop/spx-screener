/* Beispielportfolio für alle, die nicht angemeldet sind und noch keine Trades haben: Journal, Portfolio und Performance zeigen damit, was sie können.
   Die Trades sind ausgedacht, die Preise echte Schlusskurse der genannten Tage in Euro. Sie werden nur angezeigt: Nie landen sie im Speicher, im Konto,
   in der Liste „Owned“ oder auf einer Aktienseite. Mit dem ersten eigenen Trade verschwinden sie. Ohne DOM, geprüft in tests/example.test.js. */
(function (root, factory) {
  var api = factory(typeof module === 'object' && module.exports ? require('./trades.js') : root.ScreenerTrades);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ScreenerExample = api;
})(typeof self !== 'undefined' ? self : this, function (T) {
  'use strict';
  /* Tag, Seite, Kürzel, Name, Stück, Preis in Euro, Gründe */
  var LIST = [
    ['2023-02-01', 'kauf', 'VGWL.DE', 'Vanguard FTSE All-World UCITS ETF', 20, 97.56, { hypothese: 'A broad core for the portfolio, held for many years.' }],
    ['2023-03-15', 'kauf', 'ASML.AS', 'ASML Holding', 2, 568, { fundamentals: 'Only supplier of EUV lithography machines, large order backlog.', hypothese: 'Demand for advanced chips keeps growing.', invalidation: 'Orders fall for several quarters in a row.' }],
    ['2023-05-10', 'kauf', 'JNJ', 'Johnson & Johnson', 8, 147.43, { fundamentals: 'Steady cash flow, dividend raised for decades.' }],
    ['2023-06-14', 'kauf', 'SIE.DE', 'Siemens', 6, 164.34, { hypothese: 'Factory automation and grid investment support growth.' }],
    ['2023-09-12', 'kauf', 'KO', 'Coca-Cola', 20, 54.23, { fundamentals: 'Strong brand, pricing power.', hypothese: 'Holds up well when the economy slows.' }],
    ['2023-11-08', 'kauf', 'DIS', 'Walt Disney', 12, 79, { technicals: 'Trading near its low of the past years.', hypothese: 'Streaming turns profitable.', invalidation: 'Streaming losses grow again.' }],
    ['2024-01-17', 'kauf', 'AAPL', 'Apple', 5, 167.92, { fundamentals: 'Services revenue is growing faster than device sales.' }],
    ['2024-04-10', 'kauf', 'VGWL.DE', 'Vanguard FTSE All-World UCITS ETF', 10, 117.56, null],
    ['2024-06-12', 'kauf', '7203.T', 'Toyota Motor', 60, 19.02, { hypothese: 'Hybrids gain market share while the valuation is low.' }],
    ['2024-09-18', 'verkauf', 'DIS', 'Walt Disney', 12, 84.13, { hypothese: 'Streaming is profitable, the idea has played out.' }],
    ['2024-10-16', 'kauf', 'NESN.SW', 'Nestlé', 10, 89.35, { technicals: 'Well below its 200-week average.', invalidation: 'Sales volumes keep shrinking.' }],
    ['2025-01-08', 'verkauf', 'NESN.SW', 'Nestlé', 10, 80.11, { fundamentals: 'Volumes did not recover, so the idea was wrong.' }],
    ['2025-02-12', 'kauf', 'JPM', 'JPMorgan Chase', 4, 265.75, { fundamentals: 'High return on equity, strong capital base.' }],
    ['2025-04-09', 'kauf', 'COST', 'Costco Wholesale', 1, 879.01, { fundamentals: 'Membership fees make earnings predictable.' }],
    ['2025-07-16', 'verkauf', 'AAPL', 'Apple', 2, 181.06, { hypothese: 'Reducing the position to limit its weight.' }],
    ['2026-03-11', 'kauf', 'ALV.DE', 'Allianz', 3, 351.9, { fundamentals: 'Reliable dividend, moderate valuation.' }]];
  var ALL = T.sanitize({ trades: LIST.map(function (x, i) {
    return Object.assign({ id: i + 1, kennung: 'beispiel-' + (i + 1), erfasst: x[0] + 'T12:00:00.000Z', datum: x[0], zeit: '', seite: x[1], symbol: x[2], name: x[3], menge: x[4], preis: x[5], waehrung: 'EUR', gebuehr: 1 }, x[6]);
  }) }).trades;

  /* Nur Titel, die der Screener gerade kennt. Fehlt die Hälfte (etwa mit den Demodaten), zeigt das Beispiel nichts Sinnvolles mehr und entfällt. */
  function data(rowOf) {
    var list = ALL.filter(function (t) { return rowOf(t.symbol); });
    return list.length * 2 > ALL.length ? { v: 1, trades: JSON.parse(JSON.stringify(list)) } : null;
  }
  return { data: data, count: LIST.length };
});
