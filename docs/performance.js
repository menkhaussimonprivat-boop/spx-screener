/* Wertentwicklung der Einzelaktien im Trading Journal, verglichen mit gängigen Indizes.
   Rechnen und Textbausteine ohne DOM (in tests/performance.test.js geprüft), die Seite dazu steht in performancepage.js.

   Zwei Fragen, zwei Rechnungen:
   1. Wie gut war die Auswahl? Zeitgewichtete Rendite: Tag für Tag (Bestand am Abend + Verkäufe + Dividenden) ÷ (Bestand am Vorabend + Käufe) − 1,
      aneinandergehängt. Wie viel Geld wann floss, spielt damit keine Rolle, sonst sähe jede Einzahlung aus wie ein Gewinn. So rechnen auch Fonds und Indizes.
   2. Was hat es in Geld gebracht? Dieselben Beträge an denselben Tagen in den Index, und bei jedem Verkauf derselbe Anteil davon wieder heraus.
   ETFs, Krypto und Hebelpapiere bleiben draußen: Geprüft wird die Auswahl einzelner Aktien. Ordergebühren zählen mit, Steuern nicht. */
(function (root, factory) {
  var node = typeof module === 'object' && module.exports;
  var api = factory(node ? require('./logic.js') : root.ScreenerLogic, node ? require('./diary.js') : root.ScreenerDiary, node ? require('./info.js') : root.ScreenerInfo);
  if (node) module.exports = api;
  else root.ScreenerPerformance = api;
})(typeof self !== 'undefined' ? self : this, function (L, D, I) {
  'use strict';

  var DAY = 864e5, YEAR = 365.25;
  /* Die Indizes als ETFs in Euro: Die lassen sich wirklich kaufen, ihre Kurse liegen täglich vor, und Dividenden sind enthalten (im Kurs oder als Ausschüttung).
     Die Farbe gehört zum Index, nicht zur Reihenfolge der Auswahl. */
  var INDICES = [
    { key: 'world', name: 'MSCI World', symbol: 'EUNL.DE', color: '#1E60A4', on: true }, { key: 'sp500', name: 'S&P 500', symbol: 'SXR8.DE', color: '#D9822B', on: true },
    { key: 'nasdaq', name: 'Nasdaq 100', symbol: 'SXRV.DE', color: '#008A7C', on: true }, { key: 'allworld', name: 'FTSE All-World', symbol: 'VGWL.DE', color: '#8E5BB5' },
    { key: 'europe', name: 'STOXX Europe 600', symbol: 'EXSA.DE', color: '#6E9B2B' }, { key: 'dax', name: 'DAX', symbol: 'EXS1.DE', color: '#C93A70' },
    { key: 'em', name: 'Emerging markets', symbol: 'IS3N.DE', color: '#4F9BD0' }];
  var SPANS = [['ytd', 'YTD'], ['1', '1Y'], ['3', '3Y'], ['5', '5Y'], ['all', 'All']];

  function esc(s) { return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function dayOf(iso) { return Math.round(Date.parse(iso + 'T00:00:00Z') / DAY); }
  function isoOf(day) { return new Date(day * DAY).toISOString().slice(0, 10); }
  function yearOf(day) { return new Date(day * DAY).getUTCFullYear(); }

  /* ── Was zählt als Einzelaktie? ──
     Kennt der Screener das Papier, sagt er es. Sonst entscheiden Kürzel und Name: Hebelpapiere und Optionsscheine stehen im Journal nur mit ihrer ISIN,
     ebenso Aktien, die es nicht mehr gibt. Diese sollen aber mitzählen, sonst fehlten gerade die Fehlschläge. */
  var CRYPTO = /-(USD|EUR|GBP|CHF|USDT|BTC)$/, OTHER = /^\^|=[FX]$/, ISIN = /^[A-Z]{2}[A-Z0-9]{9}\d$/;
  var LEVER = /\b(long|short|call|put|turbo|mini|knock|open end|faktor|factor|warrant|optionsschein|zertifikat|certificate|bonus|discount)\b/i;
  var FUND = /\b(ETF|ETC|ETN|ETP|UCITS|iShares|Xtrackers|SPDR|WisdomTree|VanEck|Lyxor|Index Fund|Physical (Gold|Silver))\b/i;
  function kindOf(symbol, name, row) {
    if (row) return row.kind === 'etf' ? 'etf' : 'stock';
    if (CRYPTO.test(symbol)) return 'crypto';
    if (OTHER.test(symbol)) return 'other';
    if (FUND.test(name || '')) return 'etf';
    if (ISIN.test(symbol) && LEVER.test(name || '')) return 'lever';
    return 'stock';
  }

  /* Trades nach Papier sortiert. ctx.rowOf wie im Journal. left: was nicht mitzählt, je Art die Zahl der Papiere.
     Gerechnet wird in der Währung, in der am meisten gekauft wurde. */
  function plan(trades, ctx) {
    var by = Object.create(null), left = { etf: 0, crypto: 0, lever: 0, other: 0 }, seen = Object.create(null), sum = Object.create(null), stocks = [];
    trades.slice().sort(function (a, b) { return a.datum < b.datum ? -1 : a.datum > b.datum ? 1 : (a.zeit || '') < (b.zeit || '') ? -1 : (a.zeit || '') > (b.zeit || '') ? 1 : a.id - b.id; }).forEach(function (t) {
      var row = ctx.rowOf(t.symbol), kind = kindOf(t.symbol, t.name, row), k = row ? row.ticker : t.symbol, u, x;
      if (kind !== 'stock') { if (!seen[k]) { seen[k] = 1; left[kind]++; } return; }
      u = D.unit(t.waehrung);
      x = by[k];
      if (!x) stocks.push(x = by[k] = { key: k, symbol: row ? L.yahooSymbol(row.ticker) : '', name: row ? row.name : t.name || t.symbol, cur: row ? D.unit(row.cur || (L.ctryOf(row) === 'US' ? 'USD' : '')) : null, trades: [] });
      x.trades.push({ day: dayOf(t.datum), buy: t.seite === 'kauf', qty: t.menge, price: t.preis / u[1], fee: (t.gebuehr || 0) / u[1], cur: u[0] });
      if (t.seite === 'kauf') sum[u[0]] = (sum[u[0]] || 0) + t.menge * t.preis / u[1];
    });
    var cur = Object.keys(sum).sort(function (a, b) { return sum[b] - sum[a]; })[0] || 'EUR', curs = Object.create(null);
    curs[cur] = 1; curs.EUR = 1;
    stocks.forEach(function (x) { if (x.cur) curs[x.cur[0]] = 1; x.trades.forEach(function (t) { curs[t.cur] = 1; }); });
    return { cur: cur, stocks: stocks, left: left, curs: Object.keys(curs).filter(function (c) { return c !== 'USD'; }) };
  }

  /* ── Dateien des Laufs auspacken ── Abstände wieder zu Werten zusammenzählen (Gegenstück zu screener/bars.py und funds.write_fx) */
  function series(file) {
    if (!file || !file.d || !file.d.length) return null;
    var f = Math.pow(10, file.k), day = 0, c = 0, out = { days: [], c: [], dv: file.dv || [], sp: file.sp || [] };
    file.d.forEach(function (step, i) { day += step; c += file.c[i]; out.days.push(day); out.c.push(c / f); });
    return out;
  }
  /* Letzter bekannter Wert je Tag des Kalenders, davor null */
  function fill(days, s) {
    var j = -1;
    return days.map(function (d) { while (j + 1 < s.days.length && s.days[j + 1] <= d) j++; return j < 0 ? null : s.c[j]; });
  }

  /* Umrechnung je Tag in die Währung der Auswertung. fx: Währung → Einheiten je Dollar. Fehlt eine Währung, ist das Ergebnis null. */
  function converter(days, fx, cur) {
    var per = Object.create(null), MEMO = Object.create(null);
    function usd(c) {
      if (!(c in per)) {
        if (c === 'USD') per[c] = days.map(function () { return 1; });
        else { var v = fx[c] ? fill(days, fx[c]) : null, first = v && v.filter(function (x) { return x > 0; })[0]; per[c] = first ? v.map(function (x) { return x || first; }) : null; }
      }
      return per[c];
    }
    return function (from) {
      if (from in MEMO) return MEMO[from];
      var a = from === cur ? null : usd(from), b = from === cur ? null : usd(cur);
      return (MEMO[from] = from === cur ? days.map(function () { return 1; }) : a && b ? days.map(function (_, i) { return b[i] / a[i]; }) : null);
    };
  }

  /* Kurse im Vergleich zu den eingetragenen Preisen. Die Kurse sind um Splits bereinigt, ein von Hand eingetragener Trade vielleicht nicht: Dann passt sein Preis erst
     nach dem Umrechnen. Passt er gar nicht (falsche Einheit, andere Aktie unter dem Kürzel), taugen die Kurse nicht für diese Aktie. Rückgabe: Faktor oder null. */
  function splitFactor(price, close, day, splits) {
    var f = splits.reduce(function (p, s) { return s[0] > day && s[1] > 0 ? p * s[1] : p; }, 1), r = price / close;
    function off(x) { return Math.abs(Math.log(x)); }
    if (f !== 1 && off(r / f) < off(r) && off(r / f) < Math.log(1.6)) return f;
    return off(r) < Math.log(2) ? 1 : null;
  }

  /* ── Rechnen ──
     data = { bars: Kürzel → series, fx: Währung → { days, c }, index: Schlüssel → series }.
     Ergebnis: days, level (Wertentwicklung, Start 1), index je Schlüssel (in derselben Währung, mit Dividenden), legs je Aktie für den Vergleich in Geld,
     carried: Aktien ohne brauchbare Kurse. Sie stehen bis zum Verkauf zum letzten eigenen Preis da. */
  function run(p, data) {
    if (!p.stocks.length) return null;
    var first = Infinity, last = 0, traded = Object.create(null), days = [], d;
    p.stocks.forEach(function (x) { x.trades.forEach(function (t) { first = Math.min(first, t.day); last = Math.max(last, t.day); traded[t.day] = 1; }); });
    [data.bars, data.index].forEach(function (m) { Object.keys(m).forEach(function (k) { if (m[k]) last = Math.max(last, m[k].days[m[k].days.length - 1]); }); });
    /* Jeder Werktag, dazu Wochenenden, an denen gehandelt wurde. Der erste Tag ist der Vorabend des ersten Kaufs. */
    for (d = first - 1; d <= last; d++) if (d === first - 1 || (d + 3) % 7 < 5 || traded[d]) days.push(d);
    var at = Object.create(null), n = days.length, conv = converter(days, data.fx, p.cur), carried = [];
    days.forEach(function (x, i) { at[x] = i; });
    function zeros() { return days.map(function () { return 0; }); }
    var held = zeros(), buys = zeros(), sells = zeros(), divs = zeros(), legs = [];

    p.stocks.forEach(function (x) {
      var s = data.bars[x.symbol], rate = x.cur && conv(x.cur[0]), px = null, factors = [];
      if (s && rate) {
        px = fill(days, s).map(function (c, i) { return c === null ? null : c / x.cur[1] * rate[i]; });
        factors = x.trades.map(function (t) {
          var i = at[t.day], r = conv(t.cur), c = px[i];
          return !r ? null : c === null || !t.price ? 1 : splitFactor(t.price * r[i], c, t.day, s.sp);
        });
        /* Einzelne Ausreißer (Tippfehler, Kurssprung am selben Tag) sollen nicht die ganze Reihe verwerfen */
        if (factors.filter(function (f) { return f === null; }).length * 2 > factors.length) px = null;
      }
      if (!px) carried.push(x.name);
      var qty = zeros(), value = zeros(), leg = { key: x.key, name: x.name, buy: [], sell: [], div: zeros(), value: value }, q = 0, lastPrice = 0, k = 0, dv = Object.create(null);
      if (px) s.dv.forEach(function (e) { dv[e[0]] = (dv[e[0]] || 0) + e[1]; });
      for (var i = 0; i < n; i++) {
        var div = 0;
        /* Dividende auf den Bestand vom Vorabend. Fällt der Tag auf kein Datum des Kalenders, kommt sie am nächsten. */
        if (px && i) for (var y = days[i - 1] + 1; y <= days[i]; y++) if (dv[y]) div += q * dv[y] / x.cur[1] * rate[i];
        for (; k < x.trades.length && x.trades[k].day === days[i]; k++) {
          var t = x.trades[k], r = conv(t.cur), f = px && factors[k] || 1, pr, m, part;
          if (!r) continue;
          pr = t.price * r[i] / f; m = t.qty * f; lastPrice = pr;
          if (t.buy) { leg.buy.push([i, m * pr + t.fee * r[i]]); buys[i] += m * pr + t.fee * r[i]; q += m; }
          else if (q > 0) {                                          /* Verkauf ohne passenden Kauf: Das Journal weist darauf hin, hier zählt nur, was da war */
            part = Math.min(m, q);
            var cash = Math.max(0, part * pr - t.fee * r[i] * part / m);
            leg.sell.push([i, cash, part / q]);
            sells[i] += cash;
            q = q - part < 1e-9 * m ? 0 : q - part;
          }
        }
        qty[i] = q; leg.div[i] = div; divs[i] += div;
        value[i] = q * (px && px[i] !== null ? px[i] : lastPrice);
        held[i] += value[i];
      }
      legs.push(leg);
    });

    var level = [1], idle = 0;
    for (var j = 1; j < n; j++) {
      var into = held[j - 1] + buys[j];
      if (!(into > 0)) idle++;
      level[j] = level[j - 1] * (into > 0 ? (held[j] + sells[j] + divs[j]) / into : 1);
    }
    var index = Object.create(null);
    INDICES.forEach(function (x) {
      var s = data.index[x.key], rate = conv('EUR'), c = s && rate && fill(days, s), v, dv = Object.create(null);
      if (!c || c[0] === null) return;
      s.dv.forEach(function (e) { dv[e[0]] = (dv[e[0]] || 0) + e[1]; });
      v = [1];
      for (var i = 1; i < n; i++) { var div = 0; for (var y = days[i - 1] + 1; y <= days[i]; y++) div += dv[y] || 0; v[i] = v[i - 1] * (c[i] + div) * rate[i] / (c[i - 1] * rate[i - 1]); }
      index[x.key] = v;
    });
    return { cur: p.cur, days: days, level: level, held: held, index: index, legs: legs, carried: carried, idle: idle, left: p.left, n: p.stocks.length };
  }

  /* ── Auswertung eines Zeitraums ── */
  /* Beginn: der letzte Tag davor, denn von dessen Schlusskurs an wird gezählt. Liegt er vor dem ersten Kauf, gilt dieser. */
  function startOf(r, span) {
    if (span === 'all') return 0;
    var end = new Date(r.days[r.days.length - 1] * DAY), d = span === 'ytd' ? Date.UTC(end.getUTCFullYear(), 0, 1) / DAY - 1 : Date.UTC(end.getUTCFullYear() - (+span), end.getUTCMonth(), end.getUTCDate()) / DAY, i = 0;
    while (i + 1 < r.days.length && r.days[i + 1] <= d) i++;
    return i;
  }
  /* Nur Zeiträume, die kürzer sind als die eigene Geschichte */
  function spans(r) { return SPANS.filter(function (s) { return s[0] === 'all' || startOf(r, s[0]) > 0; }); }
  function stats(v, days, from) {
    var n = v.length - 1, total = v[n] / v[from] - 1, years = (days[n] - days[from]) / YEAR, top = v[from], fall = 0;
    for (var i = from; i <= n; i++) { if (v[i] > top) top = v[i]; if (v[i] / top - 1 < fall) fall = v[i] / top - 1; }
    return { total: total, year: years > 1.05 && total > -1 ? Math.pow(1 + total, 1 / years) - 1 : null, fall: fall };
  }
  /* Gewinn in Geld ab dem Tag from, für jeden Tag bis zum Schluss. Was damals schon da war, zählt wie ein Kauf zum Kurs jenes Tages.
     v = null: die Aktien selbst, sonst derselbe Weg im Index: je Aktie eigene Anteile, damit ein Verkauf genau den passenden Teil auflöst. */
  function gains(r, from, v) {
    var n = r.days.length, flow = new Float64Array(n), units = new Float64Array(n), out = [];
    r.legs.forEach(function (g) {
      var u = v ? g.value[from] / v[from] : 0, ev = [], at = from;
      flow[from] -= g.value[from];
      g.buy.forEach(function (e, k) { if (e[0] > from) ev.push([e[0], 0, k, e[1]]); });
      g.sell.forEach(function (e, k) { if (e[0] > from) ev.push([e[0], 1, k, e[1], e[2]]); });
      ev.sort(function (a, b) { return a[0] - b[0] || a[1] - b[1] || a[2] - b[2]; }).forEach(function (e) {
        if (v) for (; at < e[0]; at++) units[at] += u;
        if (!e[1]) { flow[e[0]] -= e[3]; if (v) u += e[3] / v[e[0]]; }
        else if (!v) flow[e[0]] += e[3];
        else { flow[e[0]] += u * e[4] * v[e[0]]; u *= 1 - e[4]; }
      });
      if (v) for (; at < n; at++) units[at] += u;
      else for (var i = from + 1; i < n; i++) flow[i] += g.div[i];
    });
    for (var i = from, sum = 0; i < n; i++) { sum += flow[i]; out[i] = sum + (v ? units[i] * v[i] : r.held[i]); }
    return out;
  }
  function gain(r, from, v) { return gains(r, from, v)[r.days.length - 1]; }
  function paidIn(r, from) { return r.legs.reduce(function (s, g) { return s + g.value[from] + g.buy.reduce(function (a, e) { return a + (e[0] > from ? e[1] : 0); }, 0); }, 0); }
  /* Zeilen der Vergleichstabelle: erst die eigenen Aktien, dann die gewählten Indizes in ihrer festen Reihenfolge */
  function compare(r, from, keys) {
    var rows = [Object.assign({ key: 'own', name: 'Your stocks', color: 'var(--ink)', gain: gain(r, from, null) }, stats(r.level, r.days, from))];
    INDICES.forEach(function (x) { if (keys.indexOf(x.key) >= 0 && r.index[x.key]) rows.push(Object.assign({ key: x.key, name: x.name, color: x.color, gain: gain(r, from, r.index[x.key]) }, stats(r.index[x.key], r.days, from))); });
    return rows;
  }
  /* Rendite je Kalenderjahr, das jüngste zuerst. part: Jahr ist nicht vollständig */
  function years(r, keys) {
    var out = [], n = r.days.length - 1, lines = [r.level].concat(INDICES.filter(function (x) { return keys.indexOf(x.key) >= 0 && r.index[x.key]; }).map(function (x) { return r.index[x.key]; }));
    for (var y = yearOf(r.days[n]); y >= yearOf(r.days[1] || r.days[0]); y--) {
      var a = 0, b = 0;
      r.days.forEach(function (d, i) { if (yearOf(d) < y) a = i; if (yearOf(d) <= y) b = i; });
      out.push({ year: y, from: r.days[a] + 1, to: r.days[b], part: a === 0 && isoOf(r.days[1]).slice(5) > '01-04' ? 'first' : b === n && isoOf(r.days[n]).slice(5) < '12-28' ? 'last' : '', v: lines.map(function (l) { return l[b] / l[a] - 1; }) });
    }
    return out;
  }
  /* Punkte für das Diagramm seit Beginn, in Prozent oder als Gewinn in Geld. Über mehr als zwei Jahre genügt ein Punkt je Woche. */
  function points(r, from, keys, money) {
    var n = r.days.length - 1, step = n - from > 540 ? 5 : 1, pick = [];
    for (var i = n; i > from; i -= step) pick.unshift(i);
    pick.unshift(from);
    function line(v) { var g = money ? gains(r, from, v) : null; v = v || r.level; return pick.map(function (i) { return g ? g[i] : (v[i] / v[from] - 1) * 100; }); }
    return { x: pick.map(function (i) { return r.days[i]; }), own: line(null), index: INDICES.filter(function (x) { return keys.indexOf(x.key) >= 0 && r.index[x.key]; }).map(function (x) { return { key: x.key, name: x.name, color: x.color, y: line(r.index[x.key]) }; }) };
  }

  /* ── Textbausteine ── */
  function info(k) { return I ? I.btn(k) : ''; }
  function pct(v, d) { return v === null ? '–' : L.fmtPct(v * 100, d === undefined ? 1 : d, true); }
  function cash(v, cur, sign) { return (v < -0.5 ? '−' : sign && v > 0.5 ? '+' : '') + Math.round(Math.abs(v)).toLocaleString('en-US') + (cur ? ' ' + esc(cur) : ''); }
  function tone(v) { return v > 0.0005 ? ' class="num up"' : v < -0.0005 ? ' class="num down"' : ' class="num"'; }
  /* Urteil in Worten gegen den ersten gewählten Index. Rendite und Geld können sich widersprechen, dann lag es an den Zeitpunkten und der Größe der Käufe. */
  function verdictHtml(rows, cur) {
    var a = rows[0], b = rows[1], h, d, g;
    if (!b) return '<p class="pfword"><b>Your stocks returned ' + pct(a.total) + '</b><span>That is ' + cash(a.gain, cur, true) + '. Choose an index below the chart to compare.</span></p>';
    d = (a.total - b.total) * 100; g = a.gain - b.gain;
    h = Math.abs(d) < 0.5 ? 'Your stocks are level with the ' + esc(b.name) : 'Your stocks are ' + Math.abs(d).toLocaleString('en-US', { maximumFractionDigits: Math.abs(d) < 10 ? 1 : 0 }) + ' points ' + (d > 0 ? 'ahead of' : 'behind') + ' the ' + esc(b.name);
    return '<p class="pfword"><b>' + h + '</b><span>In money: your stocks ' + (a.gain < 0 ? 'lost ' : 'made ') + cash(Math.abs(a.gain), cur) + '. The same amounts in the ' + esc(b.name) + ' on the same days would have ' + (b.gain < 0 ? 'lost ' : 'made ') + cash(Math.abs(b.gain), cur) + '.' +
      ((Math.abs(d) >= 0.5 && d * g < 0 && Math.abs(g) >= 1) || (a.total * a.gain < 0 && Math.abs(a.total) >= 0.01 && Math.abs(a.gain) >= 1) ? ' Percent and money disagree because the percentage counts every day equally, also those with little money invested.' : '') + '</span></p>';
  }
  function tableHtml(rows, cur) {
    var py = rows.some(function (x) { return x.year !== null; });      /* bis zu einem Jahr stünde dort dasselbe wie daneben */
    return '<div class="scroll"><table class="pfcmp"><thead><tr><th scope="col"><span class="sr">Name</span></th><th scope="col">Return</th>' + (py ? '<th scope="col">Per year</th>' : '') + '<th scope="col">Largest drop' + info('pv_fall') + '</th><th scope="col">Gain, ' + esc(cur) + info('pv_gain') + '</th></tr></thead><tbody>' + rows.map(function (x) {
      return '<tr' + (x.key === 'own' ? ' class="own"' : '') + '><th scope="row"><i class="key" style="background:' + x.color + '"></i>' + esc(x.name) + '</th><td' + tone(x.total) + '>' + pct(x.total) + '</td>' + (py ? '<td class="num">' + pct(x.year) + '</td>' : '') + '<td class="num">' + pct(x.fall) + '</td><td' + tone(x.gain) + '>' + cash(x.gain, '', true) + '</td></tr>';
    }).join('') + '</tbody></table></div>';
  }
  function yearsHtml(list, rows) {
    return '<div class="scroll"><table class="pfcmp pfyears"><thead><tr><th scope="col">Year</th>' + rows.map(function (x) { return '<th scope="col">' + esc(x.name) + '</th>'; }).join('') + '</tr></thead><tbody>' + list.map(function (y) {
      return '<tr><th scope="row">' + y.year + (y.part ? '<small>' + (y.part === 'first' ? 'from ' : 'to ') + esc(L.fmtDate(isoOf(y.part === 'first' ? y.from : y.to), true)) + '</small>' : '') + '</th>' + y.v.map(function (v, i) { return '<td' + (i ? ' class="num"' : tone(v)) + '>' + pct(v) + '</td>'; }).join('') + '</tr>';
    }).join('') + '</tbody></table></div>';
  }
  /* Was nicht mitzählt und womit gerechnet wurde */
  function noteHtml(r) {
    var l = r.left, out = [];
    function add(n, one, many) { if (n) out.push(n + ' ' + (n === 1 ? one : many)); }
    add(l.etf, 'ETF', 'ETFs'); add(l.lever, 'certificate or warrant', 'certificates and warrants'); add(l.crypto, 'cryptocurrency', 'cryptocurrencies'); add(l.other, 'other product', 'other products');
    return '<p class="gf">Includes all ' + r.n + ' stocks you have ever recorded, also the ones you sold.' + (out.length ? ' Left out: ' + out.join(', ') + '.' : '') +
      (r.carried.length ? ' No price history for ' + esc(r.carried.join(', ')) + ': counted at the prices of your own trades.' : '') +
      (r.idle > 20 ? ' On ' + r.idle + ' trading days you held no stocks. Your line stays flat there, cash earns nothing in this calculation.' : '') + '</p>' +
      '<p class="gf">Everything in ' + esc(r.cur) + ', with dividends and your order fees, before taxes. Each index is represented by an ETF you can buy (' + INDICES.filter(function (x) { return r.index[x.key]; }).map(function (x) { return esc(x.name) + ': ' + esc(x.symbol); }).join(', ') + '). Past performance says little about the future. Not investment advice.</p>';
  }

  return { INDICES: INDICES, SPANS: SPANS, kindOf: kindOf, plan: plan, series: series, fill: fill, splitFactor: splitFactor, run: run, startOf: startOf, spans: spans, stats: stats, gains: gains, gain: gain, paidIn: paidIn, compare: compare, years: years, points: points,
    cash: cash, dayOf: dayOf, isoOf: isoOf, verdictHtml: verdictHtml, tableHtml: tableHtml, yearsHtml: yearsHtml, noteHtml: noteHtml };
});
