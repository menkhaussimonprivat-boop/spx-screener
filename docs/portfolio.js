/* Portfolio im Trading Journal: Aufteilung nach Aktien, Sektoren und Ländern, Korrelationen, Streuungswert und die Prüfung einer weiteren Aktie.
   Rechnen und Textbausteine ohne DOM (in tests/portfolio.test.js geprüft), die Seite dazu steht in portfoliopage.js.

   Der Streuungswert vergleicht zwei Schwankungen aus Wochenrenditen: die des Portfolios und die, die es hätte, wenn sich alle Aktien
   im Gleichschritt bewegten (Summe der gewichteten Einzelschwankungen). 0 = Gleichschritt, 100 = die Ausschläge heben sich ganz auf.
   n gleich große, gleich schwankende und voneinander unabhängige Aktien ergeben 1 − 1/n. Daraus folgt umgekehrt die Zahl unabhängiger Aktien.
   Ein ETF streut schon in sich. In die Summe der Einzelschwankungen geht er deshalb mit der üblichen Schwankung der Aktien ein, aus denen er
   besteht (inner aus screener/funds.py), sonst sähe ein Welt-ETF aus wie eine einzelne, besonders ruhige Aktie. */
(function (root, factory) {
  var node = typeof module === 'object' && module.exports;
  var api = factory(node ? require('./logic.js') : root.ScreenerLogic, node ? require('./trades.js') : root.ScreenerTrades,
    node ? require('./diary.js') : root.ScreenerDiary, node ? require('./info.js') : root.ScreenerInfo);
  if (node) module.exports = api;
  else root.ScreenerPortfolio = api;
})(typeof self !== 'undefined' ? self : this, function (L, T, D, I) {
  'use strict';

  var WEEKS = 104, MIN_WEEKS = 40;             /* zwei Jahre Wochenrenditen; unter 40 gemeinsamen Wochen sagt eine Korrelation zu wenig */
  var SLICES = 7;                              /* so viele Farben lassen sich sicher unterscheiden, der Rest wird „Other“ */
  var MATRIX = 25;                             /* mehr Zeilen liest niemand: Dann stehen nur die größten Positionen in der Matrix */
  var COLORS = ['#1E60A4', '#D9822B', '#008A7C', '#8E5BB5', '#6E9B2B', '#C93A70', '#4F9BD0'], REST = '#B4BDC4';
  var SHARES = [2, 5, 10, 20];
  var DIMS = [['holdings', 'Holdings'], ['sector', 'Sectors'], ['country', 'Countries']];

  function esc(s) { return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function nf(v, d) { return v.toLocaleString('en-US', { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 }); }
  /* Anteil in Prozent. Eine Nachkommastelle nur unter 10 %: Dort macht sie einen Unterschied. */
  function share(w) { var p = w * 100; return p > 0 && p < 0.05 ? '<0.1%' : nf(p, p < 9.95 && Math.abs(p - Math.round(p)) >= 0.05 ? 1 : 0) + '%'; }
  function corr(r) { return (r < -0.005 ? '−' : '') + nf(Math.abs(r), 2); }
  function plural(n, one, many) { return nf(n) + ' ' + (n === 1 ? one : many); }

  /* ── Bestand ── */
  /* Zwei Zeilen der Quellen nennen denselben Sektor anders als alle übrigen. */
  var SECTOR = { Healthcare: 'Health Care', 'Financial Services': 'Financials' };
  function isFund(row) { return !!row && row.kind === 'etf'; }
  /* Sammelbegriffe der ETFs sind keine Branche: Viel davon ist kein Klumpen, sondern das Gegenteil. */
  var MIXED = { 'Broad market': 1, Themes: 1, Bonds: 1, Commodities: 1 };
  function sectorOf(row) { return SECTOR[row.sector] || row.sector || 'Unknown'; }
  /* Sitz des Unternehmens. Fehlt er, gilt das Land der Börse. */
  function countryOf(row) { return row.country || (L.ctryOf(row) === 'US' ? 'United States' : L.countryName(L.ctryOf(row))) || 'Unknown'; }

  /* Offene Positionen je Unternehmen, über Währungen und Zweitnotierungen hinweg zusammengezählt.
     ctx = { rowOf, usd }. blind: Positionen ohne Kurs, sie zählen nirgends mit. stocksOnly lässt ETFs weg, funds zählt sie in jedem Fall. */
  function build(trades, ctx, stocksOnly) {
    var by = Object.create(null), blind = [], byCur = Object.create(null), total = 0, funds = Object.create(null);
    T.evaluate(trades).positions.forEach(function (p) {
      if (!(p.menge > 0)) return;
      var row = ctx.rowOf(p.symbol), q = D.priceIn(row, 'USD', ctx.usd), key, x;
      if (row && row.main) row = ctx.rowOf(row.main) || row;                                          /* Kurs der eigenen Notierung, alles andere von der Heimatbörse */
      key = row && row.main ? row.main : T.family(row ? L.yahooSymbol(row.ticker) : p.symbol)[0];
      if (isFund(row)) { funds[key] = 1; if (stocksOnly) return; }
      if (!q) { if (blind.indexOf(p.symbol) < 0) blind.push(p.symbol); return; }
      x = by[key] = by[key] || { key: key, row: row, name: row.name || p.name || p.symbol, sector: sectorOf(row), country: countryOf(row), usd: 0 };
      x.usd += p.menge * q.price;
      total += p.menge * q.price;
      var c = D.unit(p.waehrung)[0];
      byCur[c] = (byCur[c] || 0) + p.menge * q.price;
    });
    /* Gezeigt wird in der Währung, in der am meisten gekauft wurde: So denkt der Nutzer. */
    var cur = Object.keys(byCur).filter(function (c) { return ctx.usd[c] > 0; }).sort(function (a, b) { return byCur[b] - byCur[a]; })[0] || 'USD', rate = ctx.usd[cur] || 1;
    var items = Object.keys(by).map(function (k) { var x = by[k]; return { key: x.key, ticker: x.row.ticker, name: x.name, row: x.row, sector: x.sector, country: x.country, value: x.usd / rate, w: x.usd / total, fund: isFund(x.row), inner: isFund(x.row) && x.row.inner || 0 }; });
    items.sort(function (a, b) { return b.w - a.w || (a.ticker < b.ticker ? -1 : 1); });
    return { cur: cur, total: total / rate, items: items, blind: blind, funds: Object.keys(funds).length };
  }

  /* Anteile nach Aktie, Sektor oder Land, die größten zuerst. */
  function groups(p, dim) {
    if (dim === 'holdings') return p.items.map(function (x) { return { label: x.ticker, sub: x.name, ticker: x.ticker, w: x.w, value: x.value, n: 1 }; });
    var by = Object.create(null);
    p.items.forEach(function (x) {
      var k = x[dim], g = by[k] = by[k] || { label: k, sub: '', w: 0, value: 0, n: 0 };
      g.sub += (g.n ? ', ' : '') + x.ticker;
      g.w += x.w; g.value += x.value; g.n++;
    });
    return Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) { return b.w - a.w || (a.label < b.label ? -1 : 1); });
  }
  /* Farbe je Gruppe. Passen nicht alle in die Farben, bekommen die kleinsten zusammen das Grau von „Other“; eine einzelne lohnt das nicht. */
  function slices(list) {
    var fits = list.length <= SLICES, top = (fits ? list : list.slice(0, SLICES)).map(function (g, i) { return Object.assign({ color: COLORS[i] }, g); }), rest = fits ? [] : list.slice(SLICES);
    return { top: top, rest: rest, other: rest.length ? { label: 'Other', color: REST, n: rest.length, w: rest.reduce(function (s, g) { return s + g.w; }, 0), value: rest.reduce(function (s, g) { return s + g.value; }, 0) } : null };
  }

  /* ── Renditen und Korrelationen ── */
  /* Wochenrenditen aus den Zeitreihen der Aktienseite: Wochennummer → Rendite. Sprünge auf mehr als das Dreifache oder unter ein Drittel
     sind fast immer nicht bereinigte Splits. Eine einzige solche Woche würde die ganze Korrelation bestimmen. */
  function weekly(det) {
    var w = det && det.w, out = Object.create(null), last = null, at = null;
    if (!w || !w.t) return out;
    w.t.forEach(function (t, i) {
      var c = w.c[i], k = Math.floor((t + 3) / 7);
      if (!(c > 0)) return;
      if (last && k === at + 1 && c / last < 3 && c / last > 1 / 3) out[k] = c / last - 1;
      last = c; at = k;
    });
    return out;
  }
  function pairCorr(a, b, from) {
    var n = 0, sa = 0, sb = 0, aa = 0, bb = 0, ab = 0;
    for (var k in a) if (+k > from && k in b) { n++; sa += a[k]; sb += b[k]; }
    if (n < MIN_WEEKS) return null;
    sa /= n; sb /= n;
    for (k in a) if (+k > from && k in b) { aa += (a[k] - sa) * (a[k] - sa); bb += (b[k] - sb) * (b[k] - sb); ab += (a[k] - sa) * (b[k] - sb); }
    return aa > 0 && bb > 0 ? Math.max(-1, Math.min(1, ab / Math.sqrt(aa * bb))) : null;
  }
  function deviation(a, from) {
    var v = [], m;
    for (var k in a) if (+k > from) v.push(a[k]);
    if (v.length < MIN_WEEKS) return null;
    m = v.reduce(function (s, x) { return s + x; }, 0) / v.length;
    return Math.sqrt(v.reduce(function (s, x) { return s + (x - m) * (x - m); }, 0) / (v.length - 1));
  }
  /* returns: je Aktie die Wochenrenditen. use = Stellen der Aktien, mit denen sich rechnen lässt, sd und r beziehen sich auf alle Stellen.
     inner: je Stelle die übliche Schwankung der Aktien in einem ETF, 0 bei Aktien. top ist die Schwankung, die ohne jede Streuung zählt. */
  function relate(returns, inner) {
    var last = 0;
    returns.forEach(function (a) { for (var k in a) if (+k > last) last = +k; });
    var from = last - WEEKS, sd = returns.map(function (a) { return deviation(a, from); }), r = returns.map(function () { return []; }), use = [];
    returns.forEach(function (a, i) {
      if (!(sd[i] > 0)) return;
      /* Fehlt auch nur ein Paar, ließe sich die Schwankung des Portfolios nicht rechnen. Dann bleibt die Aktie draußen, die später an der Reihe ist: die kleinere. */
      var row = use.map(function (j) { return pairCorr(a, returns[j], from); });
      if (row.some(function (x) { return x === null; })) return;
      use.forEach(function (j, n) { r[i][j] = r[j][i] = row[n]; });
      r[i][i] = 1;
      use.push(i);
    });
    return { use: use, sd: sd, r: r, top: sd.map(function (s, i) { return Math.max(s, inner && inner[i] || 0); }) };
  }

  /* ── Streuungswert ── w: Gewichte für dieselben Stellen wie in rel, sie müssen sich nicht zu 1 summieren. */
  function risk(w, rel) {
    var top = 0, sum = 0, pairs = 0, avg = 0;
    rel.use.forEach(function (i) {
      top += w[i] * (rel.top || rel.sd)[i];
      rel.use.forEach(function (j) {
        sum += w[i] * w[j] * rel.sd[i] * rel.sd[j] * rel.r[i][j];
        if (j < i) { pairs += w[i] * w[j]; avg += w[i] * w[j] * rel.r[i][j]; }
      });
    });
    var part = top > 0 ? Math.max(0, Math.min(1, sum / (top * top))) : 1;
    return { score: 100 * (1 - part), bets: part > 0.01 ? 1 / part : 100, avg: pairs > 0 ? avg / pairs : null, sd: Math.sqrt(Math.max(0, sum)) };
  }
  var BANDS = [[75, 'Broadly diversified', 'Much of the ups and downs of single stocks cancels out.'],
    [60, 'Well diversified', 'A good part of the ups and downs of single stocks cancels out.'],
    [40, 'Moderately diversified', 'Some of the ups and downs cancel out, but your holdings still share many of their moves.'],
    [-1, 'Concentrated', 'Your holdings mostly move together. When one falls, the others tend to fall too.']];
  function band(score) { return BANDS.filter(function (b) { return score >= b[0]; })[0]; }

  /* Der Wert kennt nur die Kurse. Steckt viel in einer Aktie, einem Sektor oder einem Land, kann ein einzelnes Ereignis alles davon treffen, auch wenn die Kurse
     bisher auseinanderliefen. Die Schwelle für Länder liegt hoch, weil schon der Weltmarkt zu gut 60 % aus US-Aktien besteht. */
  var LIMITS = [0.25, 0.4, 0.75];
  function heavy(list) { return list.filter(function (x, i) { return x && x.w >= LIMITS[i]; }).map(function (x) { return share(x.w) + ' in ' + (x.label === 'United States' || x.label === 'United Kingdom' ? 'the ' : '') + x.label; }); }
  function join(list) { return list.length < 2 ? list.join('') : list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1]; }

  function weights(p) { return p.items.map(function (x) { return x.w; }); }
  function inners(items) { return items.map(function (x) { return x.inner || 0; }); }
  function most(p, dim, w) {
    var by = Object.create(null), best = null;
    p.forEach(function (x, i) { by[x[dim]] = (by[x[dim]] || 0) + w[i]; });
    Object.keys(by).forEach(function (k) { if (best === null || by[k] > by[best]) best = k; });
    return { label: best, w: by[best] };
  }

  /* ── Eine weitere Aktie prüfen ──
     Rechnet einen Kauf, der danach x (0 bis 1) des Portfolios ausmacht. returns = Renditen der Bestände, own = die der Aktie.
     Ob er streut oder ballt, entscheidet der Streuungswert. Die Schwelle nach oben wächst mit der Größe des Kaufs und mit dem Abstand zu 100:
     Einem breit gestreuten Portfolio kann keine einzelne Aktie mehr viel geben, und ein großer Kauf verschiebt immer etwas.
     Die Kurse sind aber nur die eine Hälfte: Wächst dabei ein Klumpen (lump) weiter, eine Aktie ab 25 % oder ein Sektor ab 40 %, heißt es nie „streut“. */
  function check(p, returns, row, own, x) {
    var key = T.family(L.yahooSymbol(row.ticker))[0], at = -1, items = p.items.slice(), rets = returns.slice();
    items.forEach(function (it, i) { if (it.key === key || it.ticker === row.ticker) at = i; });
    var held = at >= 0 ? items[at].w : 0;
    if (at < 0) { at = items.length; items.push({ key: key, ticker: row.ticker, name: row.name, sector: sectorOf(row), country: countryOf(row), w: 0, fund: isFund(row), inner: isFund(row) && row.inner || 0 }); rets.push(own); }
    var a = items.map(function (it) { return it.w; }), b = a.map(function (w, i) { return w * (1 - x) + (i === at ? x : 0); }), rel = relate(rets, inners(items)), mixed = MIXED[items[at].sector];
    var out = { ticker: row.ticker, name: row.name, held: held, share: b[at], x: x, amount: x / (1 - x) * p.total, sector: items[at].sector, country: items[at].country, fund: items[at].fund, verdict: null };
    function sum(dim, w) { return items.reduce(function (s, it, i) { return s + (it[dim] === items[at][dim] ? w[i] : 0); }, 0); }
    out.sectorShare = [sum('sector', a), sum('sector', b)];
    out.countryShare = [sum('country', a), sum('country', b)];
    out.largest = [Math.max.apply(null, a), Math.max.apply(null, b)];
    out.isLargest = b[at] === out.largest[1];
    if (held > 0.9999) { out.only = true; out.verdict = 'flat'; return out; }
    if (rel.use.indexOf(at) < 0 || rel.use.length < 2) return out;
    var A = risk(a, rel), B = risk(b, rel), cov = 0, rest = a.slice(), best = null;
    out.before = A.score; out.after = B.score;
    /* Wie sie zum Rest passt: ohne sie selbst, falls sie schon im Portfolio ist */
    rest[at] = 0;
    rel.use.forEach(function (i) {
      if (i === at) return;
      cov += rest[i] * rel.sd[i] * rel.r[i][at];
      if (best === null || rel.r[i][at] > rel.r[best][at]) best = i;
    });
    var sd = risk(rest, rel).sd;
    out.corr = sd > 0 ? cov / sd : 0;
    /* Wie stark sie schwankt, verglichen mit dem Durchschnitt der übrigen */
    var top = 0, sum = 0;
    rel.use.forEach(function (i) { top += rest[i] * rel.sd[i]; sum += rest[i]; });
    out.wild = rel.sd[at] / (top / sum);
    out.closest = { ticker: items[best].ticker, r: rel.r[best][at] };
    var d = B.score - A.score;
    out.move = d >= 0.35 * x * (100 - A.score) ? 'up' : d <= -4 * x ? 'down' : 'flat';
    out.lump = items[at].fund && (mixed || b[at] < LIMITS[1]) ? '' : b[at] >= LIMITS[0] && b[at] > a[at] ? 'self' : out.sectorShare[1] >= LIMITS[1] && out.sectorShare[1] - out.sectorShare[0] > 1e-6 ? 'sector' : '';
    out.verdict = !out.lump ? out.move : out.move === 'up' ? 'mixed' : 'down';
    return out;
  }
  /* Vorauswahl der Größe: was dem Durchschnitt der Positionen am nächsten kommt */
  function usualShare(n) { return SHARES.reduce(function (a, b) { return Math.abs(b - 100 / (n + 1)) < Math.abs(a - 100 / (n + 1)) ? b : a; }); }

  /* ── Zeichnung ── */
  /* Ring aus Kreisbögen mit einer Fuge in der Farbe der Fläche. Ein einziger Teil ist ein voller Kreis, den ein Bogen nicht zeichnen kann. */
  function donut(parts, size, title) {
    var c = size / 2, R = c - 3, r = R * 0.64, at = 0, sum = parts.reduce(function (s, g) { return s + g.w; }, 0) || 1;
    function pt(rad, a) { return (c + rad * Math.sin(a)).toFixed(2) + ' ' + (c - rad * Math.cos(a)).toFixed(2); }
    var h = '<svg class="pie" viewBox="0 0 ' + size + ' ' + size + '" role="img" aria-label="' + esc(title) + '">';
    parts.forEach(function (g, i) {
      var a0 = at, a1 = at + g.w / sum * 2 * Math.PI, big = a1 - a0 > Math.PI ? 1 : 0, d;
      at = a1;
      if (parts.length === 1) d = 'M' + pt(R, 0) + 'A' + R + ' ' + R + ' 0 1 1 ' + pt(R, Math.PI) + 'A' + R + ' ' + R + ' 0 1 1 ' + pt(R, 0) + 'ZM' + pt(r, 0) + 'A' + r + ' ' + r + ' 0 1 0 ' + pt(r, Math.PI) + 'A' + r + ' ' + r + ' 0 1 0 ' + pt(r, 0) + 'Z';
      else d = 'M' + pt(R, a0) + 'A' + R + ' ' + R + ' 0 ' + big + ' 1 ' + pt(R, a1) + 'L' + pt(r, a1) + 'A' + r.toFixed(2) + ' ' + r.toFixed(2) + ' 0 ' + big + ' 0 ' + pt(r, a0) + 'Z';
      h += '<path data-i="' + i + '" fill="' + g.color + '" d="' + d + '"/>';
    });
    return h + '</svg>';
  }

  /* Farbe einer Korrelation: Grau in der Mitte, Orange für Gleichlauf, Blau für Gegenlauf. Beide Enden sind so hell, dass die dunkle Schrift überall lesbar bleibt. */
  var MID = [240, 243, 245], SAME = [221, 116, 50], AGAINST = [86, 152, 212];
  function shade(r) { var to = r < 0 ? AGAINST : SAME, t = Math.min(1, Math.abs(r)); return MID.map(function (m, i) { return Math.round(m + (to[i] - m) * t); }); }

  /* Reihenfolge der Matrix: von der größten Position aus immer die ähnlichste als Nächstes. So stehen Gruppen, die zusammen laufen, beieinander. */
  function order(rel, max) {
    var left = rel.use.slice(0, max), out = left.splice(0, 1);
    while (left.length) {
      var from = out[out.length - 1], k = 0;
      left.forEach(function (j, n) { if (rel.r[from][j] > rel.r[from][left[k]]) k = n; });
      out.push(left.splice(k, 1)[0]);
    }
    return out;
  }
  function extremes(rel, list) {
    var hi = null, lo = null;
    list.forEach(function (i, n) { list.slice(n + 1).forEach(function (j) { var r = rel.r[i][j]; if (!hi || r > hi.r) hi = { i: i, j: j, r: r }; if (!lo || r < lo.r) lo = { i: i, j: j, r: r }; }); });
    return { hi: hi, lo: lo };
  }
  function together(r) { return r >= 0.7 ? 'move almost in step' : r >= 0.4 ? 'often move together' : r >= 0.15 ? 'move together only loosely' : r > -0.15 ? 'move independently of each other' : 'tend to move in opposite directions'; }

  /* ── Textbausteine ── */
  function info(k) { return I ? I.btn(k) : ''; }
  function money(v, cur) { return nf(v) + ' ' + esc(cur); }
  function rowHtml(g, i, p, open) {
    var body = '<i class="sw" style="background:' + g.color + '"></i><span class="im"><b>' + esc(g.label) + '</b>' + (g.sub ? '<small class="cut">' + esc(g.sub) + '</small>' : '') + '</span><span class="iv"><b class="num">' + share(g.w) + '</b><small class="num">' + money(g.value, p.cur) + '</small></span>';
    return g.ticker && open ? '<button type="button" class="item pfrow" data-i="' + i + '" data-t="' + esc(g.ticker) + '">' + body + '</button>' : '<div class="item pfrow" data-i="' + i + '">' + body + '</div>';
  }
  /* Ring und Liste. Die Liste ist zugleich Legende und Tabelle. */
  function splitHtml(p, dim, open) {
    var s = slices(groups(p, dim)), parts = s.top.concat(s.other || []), word = { holdings: ['holding', 'holdings'], sector: ['sector', 'sectors'], country: ['country', 'countries'] }[dim];
    var title = 'Portfolio by ' + word[0] + ': ' + parts.map(function (g) { return g.label + ' ' + share(g.w); }).join(', '), h;
    h = '<div class="pfsplit"><div class="pfpie">' + donut(parts, 240, title) + '<div class="pfmid" data-mid aria-hidden="true">' + midHtml(p, dim, null) + '</div></div><div class="pflist">' + s.top.map(function (g, i) { return rowHtml(g, i, p, open); }).join('');
    if (s.other) h += '<details class="pfrest" data-k="pf-' + dim + '"><summary class="item pfrow" data-i="' + s.top.length + '"><i class="sw" style="background:' + REST + '"></i><span class="im"><b>Other</b><small>' + plural(s.other.n, word[0], word[1]) + '</small></span><span class="iv"><b class="num">' + share(s.other.w) + '</b><small class="num">' + money(s.other.value, p.cur) + '</small></span>' +
      '<svg class="ic chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m5.6 9 6.4 6.4L18.4 9"/></svg></summary>' + s.rest.map(function (g) { return rowHtml(Object.assign({ color: REST }, g), s.top.length, p, open); }).join('') + '</details>';
    return h + '</div></div>';
  }
  /* Mitte des Rings: der Gesamtwert, beim Zeigen auf einen Teil dessen Anteil */
  function midHtml(p, dim, i) {
    var s = slices(groups(p, dim)), g = i === null ? null : s.top.concat(s.other || [])[i], n = p.items.length;
    return g ? '<b>' + share(g.w) + '</b><span>' + esc(g.label) + '</span>' : '<b>' + nf(p.total) + '</b><span>' + esc(p.cur) + ', ' + (p.items.some(function (x) { return x.fund; }) ? plural(n, 'holding', 'holdings') : plural(n, 'stock', 'stocks')) + '</span>';
  }

  function scoreHtml(p, rel) {
    var w = weights(p), left = p.items.filter(function (x, i) { return rel.use.indexOf(i) < 0; }), n = rel.use.length, h = '<div class="group pad pfscore">';
    var sec = most(p.items, 'sector', w), land = most(p.items, 'country', w), facts = [['Largest position', p.items[0].ticker, share(p.items[0].w)], ['Largest sector', sec.label, share(sec.w)], ['Largest country', land.label, share(land.w)]];
    if (p.items.length < 2) h += '<p class="pfword"><b>' + (p.items[0].fund ? 'A single ETF' : 'A single stock is not diversified') + '</b></p><p>The score needs at least two holdings. Use “Check a stock” below to see what would fit.</p>';
    else if (n < 2) h += '<p class="pfword"><b>No score yet</b></p><p>There is too little price history for your holdings. The score needs at least ' + MIN_WEEKS + ' weeks for two of them.</p>';
    else {
      var k = risk(w, rel), v = Math.round(k.score), b = band(v), like = nf(k.bets, k.bets < 9.95 ? 1 : 0).replace('.0', '');
      h += '<div class="pfhead"><p class="pfnum"><b>' + v + '</b><span>of 100</span></p><p class="pfword"><b>' + b[1] + '</b><span>' + b[2] + '</span></p></div>' +
        '<div class="pfscale" role="img" aria-label="Diversification score ' + v + ' of 100"><i style="left:' + v + '%"></i><span style="left:0">Concentrated</span><span style="left:40%">Moderate</span><span style="left:60%">Well</span><span style="left:75%">Broadly</span></div>';
      /* Ein breiter ETF, „Broad market“ oder „World“ sind kein Klumpen */
      var much = heavy([p.items[0].fund && MIXED[p.items[0].sector] ? null : { label: p.items[0].ticker, w: p.items[0].w }, MIXED[sec.label] ? null : sec, land.label === 'World' ? null : land]);
      if (much.length) h += '<p class="pfwarn"><b>Watch the weights:</b> ' + esc(join(much)) + '.</p>';
      facts = [['Behaves like', '', like + (like === '1' ? ' single stock' : ' unrelated stocks')], ['Average correlation', '', corr(k.avg)]].concat(facts);
    }
    h += '<dl class="pffacts">' + facts.map(function (f) { return '<div><dt>' + f[0] + (f[0] === 'Behaves like' ? info('pf_bets') : f[0] === 'Average correlation' ? info('pf_corr') : '') + '</dt><dd>' + (f[1] ? '<span>' + esc(f[1]) + '</span> ' : '') + '<b class="num">' + f[2] + '</b></dd></div>'; }).join('') + '</dl></div>';
    if (n >= 2 && left.length) h += '<p class="gf">Not in the score because of too little price history: ' + esc(left.map(function (x) { return x.ticker; }).join(', ')) + '.</p>';
    return h;
  }

  function matrixHtml(p, rel) {
    if (rel.use.length < 2) return '';
    var list = order(rel, MATRIX), name = function (i) { return p.items[i].ticker; };
    return '<div class="group pad pfmat"><div class="pfsc" tabindex="0" role="group" aria-label="Correlation matrix, scrollable"><table><thead><tr><td></td>' + list.map(function (i) { return '<th scope="col"><span>' + esc(name(i)) + '</span></th>'; }).join('') + '</tr></thead><tbody>' + list.map(function (i) {
      return '<tr><th scope="row">' + esc(name(i)) + '</th>' + list.map(function (j) {
        if (i === j) return '<td class="self" aria-label="same stock"></td>';
        return '<td data-a="' + i + '" data-b="' + j + '" style="background:rgb(' + shade(rel.r[i][j]) + ')">' + corr(rel.r[i][j]) + '</td>';
      }).join('') + '</tr>';
    }).join('') + '</tbody></table></div><p class="pfpair" data-pair>' + pairHtml(p, rel, null) + '</p>' +
      '<div class="pfkey" aria-hidden="true"><span>−1 opposite</span><i></i><span>0 unrelated</span><i></i><span>1 in step</span></div></div>' +
      (rel.use.length > MATRIX ? '<p class="gf">Shows your ' + MATRIX + ' largest positions.</p>' : '');
  }
  /* Satz unter der Matrix: das ähnlichste und das unähnlichste Paar, nach dem Antippen eines Felds dieses Paar */
  function pairHtml(p, rel, a, b) {
    function pr(x) { return '<b>' + esc(p.items[x.i].ticker) + '</b> and <b>' + esc(p.items[x.j].ticker) + '</b>'; }
    if (a !== null && a !== undefined) return pr({ i: a, j: b }) + ' ' + together(rel.r[a][b]) + ' (' + corr(rel.r[a][b]) + ').';
    var x = extremes(rel, order(rel, MATRIX));
    if (rel.use.length === 2) return pr(x.hi) + ' ' + together(x.hi.r) + ' (' + corr(x.hi.r) + ').';
    return 'Most alike: ' + pr(x.hi) + ' (' + corr(x.hi.r) + '). Least alike: ' + pr(x.lo) + ' (' + corr(x.lo.r) + ').';
  }

  var WORD = { up: ['Diversifies your portfolio', 'streut'], down: ['Concentrates your portfolio', 'ballt'], flat: ['Hardly changes your diversification', 'gleich'], mixed: ['Mixed effect', 'halb'] };
  function reason(c) {
    var t = esc(c.ticker), rest = ' (correlation ' + corr(c.corr) + ')';
    if (c.only) return t + ' is your only holding. Buying more of it adds no diversification.';
    var self = c.lump === 'self', lump = c.lump ? (self ? t : esc(c.sector)) + ' would then make up ' + share(self ? c.share : c.sectorShare[1]) + ' of the portfolio' : '', from = self ? c.held : c.sectorShare[0];
    if (c.lump && c.move === 'flat') return lump + (from ? ', up from ' + share(from) : '') + '. The score itself hardly changes.';
    if (c.move === 'down' && c.corr < 0.6) return (c.wild >= 1.25 ? t + ' swings about ' + nf(c.wild, 1) + ' times as much as your other holdings on average. At ' + share(c.share) + ' of the portfolio that weighs heavily.'
      : 'At ' + share(c.share) + ', ' + t + (c.isLargest ? ' would be your largest position' : ' would take up a lot of room') + ', and its own ups and downs would count more than the variety it adds.') + (c.lump === 'sector' ? ' ' + lump + '.' : '');
    var how = c.corr >= 0.7 ? 'moves almost in step with your other holdings' : c.corr >= 0.4 ? 'often moves with your other holdings' : c.corr >= 0.15 ? 'moves only loosely with your other holdings' : c.corr > -0.15 ? 'moves independently of your other holdings' : 'tends to move against your other holdings';
    if (c.verdict === 'mixed') return t + ' ' + how + rest + ', and the score rises. But ' + lump + (from ? ', up from ' + share(from) : '') + '.';
    if (c.fund && c.verdict === 'up' && c.corr >= 0.4) return t + ' ' + how + rest + '. It still helps, because it spreads the money across many ' + (c.sector === 'Bonds' ? 'bonds' : c.sector === 'Commodities' ? 'influences' : 'companies') + ' at once.';
    return t + ' ' + how + rest + (c.verdict === 'up' ? ', so part of its ups and downs cancels out.' : c.verdict === 'down' ? ', so it adds more of what you already own.' : c.corr >= 0.6 ? ', so it adds little that is new.'
      : c.before >= 60 ? '. Your portfolio is already well diversified, so one purchase changes little.' : '. At this size the effect is small.');
  }
  /* Ergebnis der Prüfung. c = check(…) */
  function checkHtml(c, p) {
    function row(label, from, to, extra) { return '<div><dt>' + label + '</dt><dd>' + (extra ? '<span>' + esc(extra) + '</span> ' : '') + '<b class="num">' + (from === to ? to : from + ' → ' + to) + '</b></dd></div>'; }
    var h = '<div class="pfverdict ' + (c.verdict ? WORD[c.verdict][1] : 'offen') + '" role="status"><b>' + (c.verdict ? WORD[c.verdict][0] : 'No verdict possible') + '</b><p>' +
      (c.verdict ? reason(c) : 'There is too little price history to compare ' + esc(c.ticker) + ' with your holdings. Sector and country are shown below.') + '</p></div><dl class="pffacts">';
    if (c.after !== undefined) h += row('Diversification score', String(Math.round(c.before)), String(Math.round(c.after)));
    h += row(c.held ? 'Share of ' + esc(c.ticker) : 'Largest position', share(c.held || c.largest[0]), share(c.held ? c.share : c.largest[1])) +
      row('Sector', share(c.sectorShare[0]), share(c.sectorShare[1]), c.sector) + row('Country', share(c.countryShare[0]), share(c.countryShare[1]), c.country);
    if (c.closest) h += '<div><dt>Most similar holding</dt><dd><span>' + esc(c.closest.ticker) + '</span> <b class="num">' + corr(c.closest.r) + '</b></dd></div>';
    return h + '</dl><p class="note">' + (c.held ? 'You already own ' + esc(c.ticker) + '. ' : '') + 'Calculated for a purchase of about ' + money(c.amount, p.cur) + ', which would then be ' + share(c.x) + ' of the portfolio.</p>';
  }
  function blindHtml(p) { return p.blind.length ? '<p class="gf">Not included, because the screener has no price for ' + (p.blind.length === 1 ? 'it' : 'them') + ': ' + esc(p.blind.join(', ')) + '. The shares above refer to the rest.</p>' : ''; }

  return { COLORS: COLORS, REST: REST, DIMS: DIMS, SHARES: SHARES, WEEKS: WEEKS, MIN_WEEKS: MIN_WEEKS, MATRIX: MATRIX,
    build: build, groups: groups, slices: slices, weekly: weekly, relate: relate, risk: risk, band: band, heavy: heavy, weights: weights, check: check, usualShare: usualShare, order: order, shade: shade, share: share, corr: corr,
    donut: donut, splitHtml: splitHtml, midHtml: midHtml, scoreHtml: scoreHtml, matrixHtml: matrixHtml, pairHtml: pairHtml, checkHtml: checkHtml, blindHtml: blindHtml, money: money, WORD: WORD, reason: reason };
});
