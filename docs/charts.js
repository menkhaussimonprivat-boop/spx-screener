/* Diagramm-Baukasten des Screeners: eigene SVG-Diagramme ohne Fremdbibliothek.
   Oben die reine Rechnung (in tests/charts.test.js geprüft), unten das Zeichnen im Browser. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ScreenerCharts = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DAY = 864e5;
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  /* ── Rechnen ── */
  function isNum(v) { return typeof v === 'number' && isFinite(v); }

  /* Einfacher gleitender Durchschnitt; null, solange das Fenster nicht voll ist. */
  function sma(a, n) {
    var out = [], sum = 0, cnt = 0;
    for (var i = 0; i < a.length; i++) {
      if (isNum(a[i])) { sum += a[i]; cnt++; }
      if (i >= n && isNum(a[i - n])) { sum -= a[i - n]; cnt--; }
      out.push(i >= n - 1 && cnt === n ? sum / n : null);
    }
    return out;
  }

  /* RSI nach Wilder, wie in TradingView und in screener/indicators.py. */
  function rsi(a, n) {
    var out = [], ag = 0, al = 0;
    function val() { return al === 0 ? 100 : 100 - 100 / (1 + ag / al); }
    for (var i = 0; i < a.length; i++) {
      if (i === 0) { out.push(null); continue; }
      var ch = a[i] - a[i - 1], g = ch > 0 ? ch : 0, l = ch < 0 ? -ch : 0;
      if (i <= n) { ag += g / n; al += l / n; out.push(i === n ? val() : null); }
      else { ag = (ag * (n - 1) + g) / n; al = (al * (n - 1) + l) / n; out.push(val()); }
    }
    return out;
  }

  /* Runde Achsenwerte: Schritte von 1, 2, 2,5 oder 5 mal Zehnerpotenz. */
  function niceTicks(lo, hi, count) {
    if (!isNum(lo) || !isNum(hi)) return { min: 0, max: 1, step: 1, ticks: [0, 1] };
    if (lo > hi) { var t = lo; lo = hi; hi = t; }
    if (lo === hi) { var pad = Math.abs(lo) * 0.1 || 1; lo -= pad; hi += pad; }
    var raw = (hi - lo) / Math.max(1, count), mag = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / mag;
    var step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * mag;
    var min = Math.floor(lo / step + 1e-9) * step, max = Math.ceil(hi / step - 1e-9) * step, ticks = [];
    for (var k = 0; min + k * step <= max + step * 1e-6; k++) ticks.push(+(min + k * step).toPrecision(12));
    return { min: +min.toPrecision(12), max: +max.toPrecision(12), step: step, ticks: ticks };
  }

  /* Marken einer logarithmischen Achse zwischen lo und hi (beide positiv): je Zehnerpotenz so wenige Stufen wie möglich,
     bei schmalen Spannen gewöhnliche runde Werte. */
  function logTicks(lo, hi, count) {
    var sets = [[1], [1, 3], [1, 2, 5], [1, 1.5, 2, 3, 5, 7]], need = Math.max(3, count - 1), k, e, out = [];
    function within(v) { return v >= lo * (1 - 1e-9) && v <= hi * (1 + 1e-9); }
    for (k = 0; k < sets.length; k++) {
      out = [];
      for (e = Math.floor(Math.log10(lo)); e <= Math.ceil(Math.log10(hi)); e++) {
        sets[k].forEach(function (m) { var v = +(m * Math.pow(10, e)).toPrecision(12); if (within(v)) out.push(v); });
      }
      if (out.length >= need) return out;
    }
    var lin = niceTicks(lo, hi, count).ticks.filter(within);
    return lin.length > out.length ? lin : out;
  }

  /* Beschriftung einer Marke der logarithmischen Achse: so viele Nachkommastellen, wie dieser Wert braucht. */
  function logLabel(v) {
    var d = 0;
    while (d < 3 && Math.abs(v * Math.pow(10, d) - Math.round(v * Math.pow(10, d))) > 1e-6) d++;
    return de(v, d);
  }

  function de(v, digits) { return v.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits }); }

  /* Einheit für große Beträge: alle Werte eines Diagramms teilen sich eine. */
  function unit(maxAbs) {
    if (maxAbs >= 1e12) return { div: 1e12, name: 'tn' };
    if (maxAbs >= 1e9) return { div: 1e9, name: 'bn' };
    if (maxAbs >= 1e6) return { div: 1e6, name: 'm' };
    if (maxAbs >= 1e4) return { div: 1e3, name: 'k' };
    return { div: 1, name: '' };
  }

  /* Achsenbeschriftung: so viele Nachkommastellen, wie der Schritt braucht. */
  function tickFormat(step, div) {
    var s = Math.abs(step / (div || 1)), d = s >= 1 ? 0 : s >= 0.1 ? 1 : s >= 0.01 ? 2 : 3;
    return function (v) { return de(v / (div || 1), d); };
  }

  function maxAbs(arrays) {
    var m = 0;
    arrays.forEach(function (a) { (a || []).forEach(function (v) { if (isNum(v) && Math.abs(v) > m) m = Math.abs(v); }); });
    return m;
  }

  function cagr(first, last, years) {
    if (!isNum(first) || !isNum(last) || !(years > 0) || first <= 0 || last <= 0) return null;
    return (Math.pow(last / first, 1 / years) - 1) * 100;
  }

  /* Wachstum pro Jahr über die letzten `back` Einträge einer Jahresreihe. */
  function growth(a, back) {
    var j = a.length - 1;
    while (j >= 0 && !isNum(a[j])) j--;
    var i = j - back;
    return i >= 0 ? cagr(a[i], a[j], back) : null;
  }

  function lastIndex(a) { for (var i = (a || []).length - 1; i >= 0; i--) if (isNum(a[i])) return i; return -1; }
  function countValid(a) { var c = 0; (a || []).forEach(function (v) { if (isNum(v)) c++; }); return c; }

  /* Index des nächstgelegenen Wertes in einer aufsteigend sortierten Reihe. */
  function nearest(xs, v) {
    var lo = 0, hi = xs.length - 1;
    if (hi < 0) return -1;
    while (hi - lo > 1) { var mid = (lo + hi) >> 1; if (xs[mid] <= v) lo = mid; else hi = mid; }
    return Math.abs(xs[lo] - v) <= Math.abs(xs[hi] - v) ? lo : hi;
  }

  /* Wert einer Linie mit eigenen Stützstellen an der Stelle v (gerade Verbindung, null außerhalb). */
  function interp(xs, ys, v) {
    for (var i = 0; i < xs.length - 1; i++) {
      if (v >= xs[i] && v <= xs[i + 1] && isNum(ys[i]) && isNum(ys[i + 1])) {
        return xs[i + 1] === xs[i] ? ys[i] : ys[i] + (ys[i + 1] - ys[i]) * (v - xs[i]) / (xs[i + 1] - xs[i]);
      }
    }
    return null;
  }

  /* Achsenmarken für eine Zeitachse in Tagen seit 1970: Jahre, bei kurzen Spannen Monate. */
  function timeTicks(t0, t1, maxLabels) {
    var d0 = new Date(t0 * DAY), d1 = new Date(t1 * DAY), out = [], years = (t1 - t0) / 365.25, room = Math.max(1, maxLabels);
    var y1 = d1.getUTCFullYear(), y, k;
    if (years > 2.5) {
      var ystep = Math.max(1, Math.ceil(years / room));
      /* Sehr lange Reihen (Jahrzehnte): runde Jahreszahlen statt eines Rasters, das vom letzten Jahr aus zählt. */
      var round = ystep >= 5 ? [5, 10, 20, 25, 50, 100].filter(function (s) { return s >= ystep; })[0] : null;
      for (y = d0.getUTCFullYear() + 1; y <= y1; y++) if (round ? y % round === 0 : (y1 - y) % ystep === 0) out.push({ v: Date.UTC(y, 0, 1) / DAY, label: String(y) });
    } else {
      var k1 = y1 * 12 + d1.getUTCMonth(), mstep = Math.max(1, Math.ceil(years * 12 / room));
      for (k = d0.getUTCFullYear() * 12 + d0.getUTCMonth() + 1; k <= k1; k++) {
        if ((k1 - k) % mstep) continue;
        out.push({ v: Date.UTC(Math.floor(k / 12), k % 12, 1) / DAY, label: k % 12 === 0 ? String(Math.floor(k / 12)) : MONTHS[k % 12] });
      }
    }
    return out;
  }

  function dateLabel(t) {
    var d = new Date(t * DAY);
    return d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()] + ' ' + d.getUTCFullYear();
  }

  /* Balken mit abgerundetem Daten-Ende und gerader Grundlinie. y0 = Grundlinie, y1 = Daten-Ende (Bildschirmkoordinaten). */
  function barPath(x, y0, y1, w, r) {
    var h = Math.abs(y1 - y0);
    r = Math.max(0, Math.min(r, w / 2, h));
    var s = y1 < y0 ? -1 : 1, f = function (v) { return +v.toFixed(2); };
    if (!r) return 'M' + f(x) + ' ' + f(y0) + 'H' + f(x + w) + 'V' + f(y1) + 'H' + f(x) + 'Z';
    return 'M' + f(x) + ' ' + f(y0) + 'V' + f(y1 - s * r) + 'Q' + f(x) + ' ' + f(y1) + ' ' + f(x + r) + ' ' + f(y1) +
      'H' + f(x + w - r) + 'Q' + f(x + w) + ' ' + f(y1) + ' ' + f(x + w) + ' ' + f(y1 - s * r) + 'V' + f(y0) + 'Z';
  }

  /* Linienpfad mit Lücken an fehlenden Werten. pts: [[x, y] | null]. */
  function linePath(pts) {
    var d = '', pen = false;
    pts.forEach(function (p) {
      if (!p) { pen = false; return; }
      d += (pen ? 'L' : 'M') + (+p[0].toFixed(1)) + ' ' + (+p[1].toFixed(1));
      pen = true;
    });
    return d;
  }

  /* Prozentrang als Wort, für Leser ohne Zahlengefühl. */
  function rankWord(r) {
    if (!isNum(r)) return '';
    return r >= 80 ? 'top fifth' : r >= 60 ? 'upper half' : r > 40 ? 'middle' : r > 20 ? 'lower half' : 'bottom fifth';
  }

  /* ── Zeichnen (nur im Browser) ── */
  var LIVE = [], GROUPS = {}, resizeBound = false;

  function attr(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function node(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
  function key(s) {
    var k = node('i', 'key ' + (s.type === 'bar' ? 'rect' : s.kind === 'tick' ? 'tick' : s.kind === 'ring' ? 'ring' : s.kind === 'dot' ? 'dotk' : 'line'));
    if (s.kind === 'ring') k.style.borderColor = s.color; else k.style.background = s.color;
    if (s.opacity) k.style.opacity = s.opacity;
    if (s.dash) k.classList.add('dash');
    return k;
  }
  /* Schätzungen in Balken: 1 = Konsens der Analysten, 2 = eigene Hochrechnung. Je weiter weg von gemeldeten Zahlen, desto blasser. */
  var EST_OPACITY = { 1: 0.5, 2: 0.26 }, EST_WORD = { 1: ' (estimate)', 2: ' (projection)' }, EST_NAME = { 1: 'Analyst estimate', 2: 'Projection' };
  function estLevel(s, i) { var e = s.est && s.est[i]; return e === 2 ? 2 : e ? 1 : 0; }

  function onResize() {
    LIVE = LIVE.filter(function (c) { return c.el.isConnected; });
    LIVE.forEach(function (c) { if (c.el.clientWidth && c.el.clientWidth !== c.w) c.draw(); });
  }

  /* Kartesisches Diagramm: Linien, Flächen und Balken über einer Zeit- oder Kategorienachse. */
  function xy(el, cfg) {
    var S = cfg.series.filter(function (s) { return s && countValid(s.y) > 0; });
    /* Logarithmisch nur, wenn alle Werte positiv sind; sonst bleibt die Achse linear. */
    var logScale = !!cfg.log && S.every(function (s) { return s.type !== 'bar' && s.y.every(function (v) { return !isNum(v) || v > 0; }); });
    el.innerHTML = '';
    el.className = 'chart';
    if (!S.length || (cfg.minPoints || 1) > Math.max.apply(null, S.map(function (s) { return countValid(s.y); }))) {
      el.appendChild(node('p', 'note', cfg.empty || 'There is no data for this chart.'));
      return null;
    }
    var c = { el: el, cfg: cfg, i: -1, w: 0, geo: null };
    var xs = cfg.x, n = xs.length, band = !!cfg.band;
    var vfmt = cfg.vfmt || function (v) { return de(v, 1); };

    var legendItems = S.filter(function (s) { return !s.quiet; }).concat(cfg.legendExtra || []);
    if (legendItems.length >= 2) {
      var lg = node('div', 'legend');
      legendItems.forEach(function (s) { var it = node('span'); it.appendChild(key(s)); it.appendChild(document.createTextNode(s.name)); lg.appendChild(it); });
      el.appendChild(lg);
    }
    if (cfg.caption) el.appendChild(node('div', 'pcap', cfg.caption));
    var box = node('div', 'plot');
    box.tabIndex = 0;
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', (cfg.title || 'Chart') + '. Use the left and right arrow keys to step through the values.');
    var tip = node('div', 'tip');
    tip.hidden = true;
    el.appendChild(box);

    function yAt(s, i) { return s.x ? (i >= 0 && i < n ? interp(s.x, s.y, band ? i : xs[i]) : null) : s.y[i]; }

    c.draw = function () {
      var W = Math.max(140, Math.floor(el.clientWidth || 320)), H = cfg.h || 200;
      c.w = W;
      var lo = Infinity, hi = -Infinity;
      function ext(v) { if (isNum(v)) { if (v < lo) lo = v; if (v > hi) hi = v; } }
      var stackSum = {};
      S.forEach(function (s) {
        if (s.type === 'bar' && s.stack) {
          var acc = stackSum[s.stack] = stackSum[s.stack] || { pos: [], neg: [] };
          s.y.forEach(function (v, i) { if (!isNum(v)) return; if (v >= 0) acc.pos[i] = (acc.pos[i] || 0) + v; else acc.neg[i] = (acc.neg[i] || 0) + v; });
        } else s.y.forEach(ext);
      });
      Object.keys(stackSum).forEach(function (k) { stackSum[k].pos.forEach(ext); stackSum[k].neg.forEach(ext); });
      (cfg.refs || []).forEach(function (r) { ext(r.y); });
      if (cfg.zone) { ext(cfg.zone.y0); ext(cfg.zone.y1); }
      var hasBars = S.some(function (s) { return s.type === 'bar'; });
      if (hasBars || cfg.zero) ext(0);
      if (!logScale && !hasBars && !cfg.zero && !isNum(cfg.ymin)) { var dataLo = lo, padY = (hi - lo) * 0.05 || Math.abs(hi) * 0.05 || 1; lo -= padY; hi += padY; if (dataLo >= 0 && lo < 0) lo = 0; }
      if (isNum(cfg.ymin)) lo = cfg.ymin;
      if (isNum(cfg.ymax)) hi = cfg.ymax;
      var nTicks = Math.max(2, Math.round((H - 34) / 42)), T;
      if (logScale) {
        var pad = Math.pow(hi / lo, 0.04) || 1;
        if (hi === lo) pad = 1.1;
        T = { min: lo / pad, max: hi * pad, step: 0, ticks: logTicks(lo / pad, hi * pad, nTicks) };
      } else T = cfg.yticks ? { min: lo, max: hi, step: cfg.yticks[1] - cfg.yticks[0], ticks: cfg.yticks } : niceTicks(lo, hi, nTicks);
      var yfmt = cfg.yfmt || (logScale ? logLabel : tickFormat(T.step, cfg.div));
      var ylab = T.ticks.map(yfmt);
      var ml = isNum(cfg.ml) ? cfg.ml : Math.min(66, Math.max(26, Math.max.apply(null, ylab.map(function (s) { return s.length; })) * 6.4 + 10));
      var ends = S.filter(function (s) { return s.end && s.type !== 'bar'; });
      var endTxt = ends.map(function (s) { var j = lastIndex(s.y); return j < 0 ? '' : (s.endLabel ? s.endLabel(s.y[j]) : vfmt(s.y[j], s)); });
      var mr = isNum(cfg.mr) ? cfg.mr : ends.length ? Math.min(92, Math.max.apply(null, endTxt.map(function (s) { return s.length; })) * 6.6 + 16) : 8;
      var mt = 10, mb = 22 + (cfg.strip ? 9 : 0);
      var x0 = ml, x1 = W - mr, y0 = mt, y1 = H - mb, pw = Math.max(10, x1 - x0), bw = pw / Math.max(1, n);
      var xmin = Infinity, xmax = -Infinity;
      if (!band) {
        xs.forEach(function (v) { if (v < xmin) xmin = v; if (v > xmax) xmax = v; });
        S.forEach(function (s) { (s.x || []).forEach(function (v) { if (v < xmin) xmin = v; if (v > xmax) xmax = v; }); });
        if (xmax === xmin) xmax = xmin + 1;
      }
      function X(v) { return band ? x0 + bw * (v + 0.5) : x0 + (v - xmin) / (xmax - xmin) * pw; }
      function Y(v) {
        if (logScale) return y1 - Math.log(Math.max(v, T.min) / T.min) / (Math.log(T.max / T.min) || 1) * (y1 - y0);
        return y1 - (v - T.min) / ((T.max - T.min) || 1) * (y1 - y0);
      }
      function px(s, i) { return X(s.x ? s.x[i] : (band ? i : xs[i])); }
      var base = logScale ? y1 : Y(Math.max(T.min, Math.min(T.max, 0)));
      var g = '', f1 = function (v) { return +v.toFixed(1); };

      T.ticks.forEach(function (v, k) {
        g += '<line class="grid" x1="' + x0 + '" x2="' + f1(x1) + '" y1="' + f1(Y(v)) + '" y2="' + f1(Y(v)) + '"/>';
        g += '<text class="ax" x="' + (x0 - 6) + '" y="' + f1(Y(v) + 3.5) + '" text-anchor="end">' + attr(ylab[k]) + '</text>';
      });
      if (cfg.zone && isNum(cfg.zone.y0) && isNum(cfg.zone.y1)) {
        var zx = Math.max(x0, X(cfg.zone.x0) - (band ? bw / 2 : 0)), zt = Math.max(y0, Y(Math.max(cfg.zone.y0, cfg.zone.y1))), zb = Math.min(y1, Y(Math.min(cfg.zone.y0, cfg.zone.y1)));
        if (zb > zt) g += '<rect class="zone" x="' + f1(zx) + '" y="' + f1(zt) + '" width="' + f1(Math.max(2, x1 - zx)) + '" height="' + f1(Math.max(2, zb - zt)) + '"/>';
      }

      /* Balken */
      var slots = [], slotOf = {};
      S.forEach(function (s) {
        if (s.type !== 'bar') return;
        var id = s.stack ? 'st:' + s.stack : 'se:' + S.indexOf(s);
        if (slotOf[id] === undefined) { slotOf[id] = slots.length; slots.push(id); }
        s._slot = slotOf[id];
      });
      var k = slots.length, inner = k > 1 ? bw * 0.84 : bw * 0.72;
      var sw = k ? Math.max(1, Math.min(24, inner / k - (k > 1 && bw > 14 ? 2 : 0))) : 0;
      var posB = {}, negB = {};
      S.forEach(function (s) {
        if (s.type !== 'bar') return;
        var isLastOfStack = !s.stack || S.filter(function (o) { return o.type === 'bar' && o.stack === s.stack; }).pop() === s;
        for (var i = 0; i < n; i++) {
          var v = s.y[i];
          if (!isNum(v)) continue;
          var bx = px(s, i) - (k * sw + (k - 1) * (k > 1 && bw > 14 ? 2 : 0)) / 2 + s._slot * (sw + (k > 1 && bw > 14 ? 2 : 0));
          var from = 0;
          if (s.stack) { var m = v >= 0 ? posB : negB, id = s.stack + ':' + i; from = m[id] || 0; m[id] = from + v; }
          var ya = Y(from), yb = Y(from + v);
          if (s.stack && from !== 0 && Math.abs(yb - ya) > 3) ya += v >= 0 ? -2 : 2;       /* 2 px Fuge zwischen gestapelten Teilen */
          if (Math.abs(yb - ya) < 0.6) yb = ya + (v >= 0 ? -0.6 : 0.6);
          var fill = s.colors && s.colors[i] ? s.colors[i] : s.color;
          g += '<path d="' + barPath(bx, ya, yb, sw, sw >= 6 && isLastOfStack ? 4 : 0) + '" fill="' + fill + '"' + (estLevel(s, i) ? ' fill-opacity="' + EST_OPACITY[estLevel(s, i)] + '"' : '') + '/>';
          /* Kerbe: der Balken ist höher als das Bild und wurde gekappt */
          if (s.clip && s.clip[i]) {
            var dn = v < 0 ? -1 : 1;             /* nach unten gekappte Balken tragen die Kerbe am unteren Ende */
            g += '<path class="notch" d="M' + f1(bx - 1.5) + ' ' + f1(yb + 12 * dn) + 'L' + f1(bx + sw + 1.5) + ' ' + f1(yb + 7 * dn) + '"/>';
          }
        }
      });

      /* Flächen und Linien */
      S.forEach(function (s) {
        if (s.type === 'bar') return;
        var m = s.x ? s.x.length : n, pts = [], i;
        for (i = 0; i < m; i++) pts.push(isNum(s.y[i]) ? [px(s, i), Y(s.y[i])] : null);
        if (s.type === 'area') {
          var run = [];
          pts.concat([null]).forEach(function (p) {
            if (p) { run.push(p); return; }
            if (run.length > 1) g += '<path d="' + linePath(run) + 'L' + f1(run[run.length - 1][0]) + ' ' + f1(y1) + 'L' + f1(run[0][0]) + ' ' + f1(y1) + 'Z" fill="' + s.color + '" fill-opacity=".10"/>';
            run = [];
          });
        }
        var cut = isNum(s.estFrom) ? s.estFrom : m;
        var solid = pts.map(function (p, j) { return j < cut ? p : null; }), dashed = pts.map(function (p, j) { return j >= cut - 1 ? p : null; });
        var cls = 'ln' + (s.ctx ? ' ctx' : '');
        g += '<path class="' + cls + '" d="' + linePath(solid) + '" stroke="' + s.color + '"' + (s.dash ? ' stroke-dasharray="5 4"' : '') + (s.w ? ' stroke-width="' + s.w + '"' : '') + '/>';
        if (cut < m) g += '<path class="' + cls + '" d="' + linePath(dashed) + '" stroke="' + s.color + '" stroke-dasharray="2 5" stroke-opacity=".8"/>';
      });

      /* Bezugslinien (Schwelle, Median, Fair Value): gestrichelt, damit sie nicht wie Gitter aussehen */
      (cfg.refs || []).forEach(function (r) {
        if (!isNum(r.y) || r.y < T.min || r.y > T.max) return;
        var ry = f1(Y(r.y));
        var rc = r.cls ? ' ' + r.cls : '';                          /* z. B. „peer“: Median der Vergleichsgruppe in ihrer Farbe */
        g += '<line class="ref' + rc + '" x1="' + x0 + '" x2="' + f1(x1) + '" y1="' + ry + '" y2="' + ry + '"' + (r.color ? ' stroke="' + r.color + '"' : '') + '/>';
        if (r.label) g += '<text class="reflab' + rc + '" x="' + (r.right ? f1(x1 - 4) : x0 + 5) + '" y="' + f1(Y(r.y) + (r.below ? 13 : -5)) + '"' + (r.right ? ' text-anchor="end"' : '') + '>' + attr(r.label) + '</text>';
      });

      (cfg.marks || []).forEach(function (m) {
        if (m.i < 0 || m.i >= n) return;
        g += '<rect x="' + f1(X(band ? m.i : xs[m.i]) - 1.5) + '" y="' + f1(y1 - 10 - (m.row || 0) * 7) + '" width="3" height="6" rx="1" fill="' + m.color + '"/>';
      });

      /* Eigene Käufe (K, unter der Linie) und Verkäufe (V, darüber). Die Lage zeigt den Tag, der Preis steht im Hinweistext. */
      var many = (cfg.pins || []).length > 16;                       /* z. B. ein Sparplan: Mit Buchstaben läge der Kurs unter lauter Kästchen, dann genügen Pfeile */
      (cfg.pins || []).forEach(function (m) {
        var v = S[0].y[m.i];
        if (m.i < 0 || m.i >= n || !isNum(v)) return;
        if (many) {
          var ax = f1(X(band ? m.i : xs[m.i])), ay = Y(v) + (m.up ? 5 : -5), s1 = m.up ? 1 : -1;
          g += '<g class="pin' + (m.up ? '' : ' sell') + '"><path d="M' + ax + ' ' + f1(ay) + 'l3.6 ' + 6.5 * s1 + 'h-7.2z"/></g>';
          return;
        }
        var mx = Math.min(x1 - 8, Math.max(x0 + 8, X(band ? m.i : xs[m.i]))), my = Y(v) + (m.up ? 17 : -17), dir = m.up ? -1 : 1;
        my = Math.min(y1 - 8, Math.max(y0 + 8, my));
        g += '<g class="pin' + (m.up ? '' : ' sell') + '"><path d="M' + f1(mx - 4) + ' ' + f1(my + 7 * dir) + 'h8l-4 ' + 5 * dir + 'z"/><rect x="' + f1(mx - 8) + '" y="' + f1(my - 7) + '" width="16" height="14" rx="2"/><text x="' + f1(mx) + '" y="' + f1(my + 4) + '" text-anchor="middle">' + attr(m.label) + '</text></g>';
      });

      if (cfg.strip) {
        var st = cfg.strip.values, a = 0;
        for (var q = 1; q <= st.length; q++) {
          if (q < st.length && st[q] === st[a]) continue;
          var sx = band ? x0 + bw * a : X(xs[a]) - pw / n / 2, ex = band ? x0 + bw * q : X(xs[q - 1]) + pw / n / 2;
          g += '<rect x="' + f1(Math.max(x0, sx)) + '" y="' + f1(y1 + 3) + '" width="' + f1(Math.max(0.5, Math.min(x1, ex) - Math.max(x0, sx))) + '" height="5" fill="' + cfg.strip.colors[st[a]] + '"/>';
          a = q;
        }
      }

      /* End-Punkte und End-Beschriftung; kollidierende Beschriftungen entfallen, die Legende trägt sie */
      var used = [];
      ends.forEach(function (s, e) {
        var j = lastIndex(s.y);
        if (j < 0) return;
        var ex2 = px(s, j), ey = Y(s.y[j]);
        if (!s.ctx) g += '<circle class="dot" cx="' + f1(ex2) + '" cy="' + f1(ey) + '" r="4" fill="' + s.color + '"/>';
        if (used.some(function (u) { return Math.abs(u - ey) < 13; })) return;
        used.push(ey);
        g += '<text class="endlab" x="' + f1(ex2 + 8) + '" y="' + f1(ey + 4) + '">' + attr(endTxt[e]) + '</text>';
      });

      /* x-Achse */
      g += '<line class="grid base" x1="' + x0 + '" x2="' + f1(x1) + '" y1="' + f1(hasBars ? base : y1) + '" y2="' + f1(hasBars ? base : y1) + '"/>';
      var ly = H - 6;
      if (band) {
        var every = Math.max(1, Math.ceil(n * (cfg.xw || 34) / pw));
        var anchor = isNum(cfg.xanchor) ? cfg.xanchor : n - 1;
        for (var b = 0; b < n; b++) if (Math.abs(anchor - b) % every === 0) g += '<text class="ax" x="' + f1(X(b)) + '" y="' + ly + '" text-anchor="middle">' + attr(cfg.xfmt ? cfg.xfmt(xs[b], b) : xs[b]) + '</text>';
      } else {
        timeTicks(xmin, xmax, Math.floor(pw / 46)).forEach(function (t) {
          if (X(t.v) < x0 + 12 || X(t.v) > x1 - 8) return;
          g += '<line class="tick" x1="' + f1(X(t.v)) + '" x2="' + f1(X(t.v)) + '" y1="' + f1(y1) + '" y2="' + f1(y1 + 4) + '"/><text class="ax" x="' + f1(X(t.v)) + '" y="' + ly + '" text-anchor="middle">' + t.label + '</text>';
        });
      }
      g += '<g class="hover" visibility="hidden"><rect class="hband" y="' + y0 + '" height="' + f1(y1 - y0) + '"/><line class="cross" y1="' + y0 + '" y2="' + f1(y1) + '"/><g class="hdots"></g></g>';
      box.innerHTML = '<svg width="' + W + '" height="' + H + '" aria-hidden="true">' + g + '</svg>';
      box.appendChild(tip);
      c.geo = { x0: x0, x1: x1, y0: y0, y1: y1, bw: bw, X: X, Y: Y, px: px, W: W };
      if (c.i >= 0) show(c.i, true);
    };

    function hide() {
      c.i = -1;
      tip.hidden = true;
      var h = box.querySelector('.hover');
      if (h) h.setAttribute('visibility', 'hidden');
    }

    function show(i, linked) {
      var G = c.geo, h = box.querySelector('.hover');
      if (!G || !h || i < 0 || i >= n) return hide();
      c.i = i;
      var cx = G.X(band ? i : xs[i]);
      h.setAttribute('visibility', 'visible');
      var hb = h.querySelector('.hband'), cr = h.querySelector('.cross');
      hb.setAttribute('x', (cx - G.bw / 2).toFixed(1)); hb.setAttribute('width', Math.max(2, G.bw).toFixed(1));
      hb.style.display = band ? '' : 'none';
      cr.setAttribute('x1', cx.toFixed(1)); cr.setAttribute('x2', cx.toFixed(1));
      cr.style.display = band ? 'none' : '';
      var dots = '', rows = [];
      S.forEach(function (s) {
        var v = yAt(s, i);
        if (!isNum(v)) return;
        if (s.type !== 'bar') dots += '<circle class="dot" cx="' + cx.toFixed(1) + '" cy="' + G.Y(v).toFixed(1) + '" r="4" fill="' + s.color + '"/>';
        /* Schätzwerte: Heißt die Reihe nach dem gemeldeten Stand (estName), tritt die Art der Schätzung an die Stelle des Namens. */
        var lv = estLevel(s, i), swap = lv && s.estName;
        rows.push({ s: swap ? { type: 'bar', color: s.colors && s.colors[i] ? s.colors[i] : s.color, opacity: EST_OPACITY[lv] } : s, name: swap ? EST_NAME[lv] : s.name,
          text: vfmt(v, s, i) + (lv ? (swap ? '' : EST_WORD[lv]) : isNum(s.estFrom) && !s.x && i >= s.estFrom ? (s.estWord || ' (estimate)') : '') });
      });
      h.querySelector('.hdots').innerHTML = dots;
      tip.textContent = '';
      tip.appendChild(node('b', 'th', cfg.tipHead ? cfg.tipHead(i) : (band ? String(cfg.xfmt ? cfg.xfmt(xs[i], i) : xs[i]) : dateLabel(xs[i]))));
      rows.forEach(function (r) {
        var line = node('div', 'tr');
        line.appendChild(key(r.s));
        line.appendChild(node('strong', '', r.text));
        line.appendChild(node('span', '', r.name));
        tip.appendChild(line);
      });
      (cfg.tipExtra ? cfg.tipExtra(i) : []).forEach(function (t) { tip.appendChild(node('div', 'tx', t)); });
      tip.hidden = !(rows.length || tip.childNodes.length > 1);
      var tw = tip.offsetWidth || 150, left = cx + 12;
      if (left + tw > G.W - 2) left = cx - 12 - tw;
      tip.style.left = Math.max(2, left) + 'px';
      if (!linked && cfg.group) (GROUPS[cfg.group] || []).forEach(function (o) { if (o !== c && o.el.isConnected) o.showX(band ? i : xs[i]); });
    }
    c.showX = function (v) { show(band ? v : nearest(xs, v), true); };
    c.hide = hide;

    function fromEvent(ev) {
      var G = c.geo, r = box.getBoundingClientRect(), mx = ev.clientX - r.left;
      if (!G || mx < G.x0 - 8 || mx > G.x1 + 8) return -1;
      if (band) return Math.max(0, Math.min(n - 1, Math.floor((mx - G.x0) / G.bw)));
      return nearest(xs, invX(mx));
    }
    function invX(mx) {                       /* Umkehrung der x-Skala über zwei bekannte Punkte */
      var G = c.geo, a = xs[0], b = xs[n - 1], pa = G.X(a), pb = G.X(b);
      return pb === pa ? a : a + (mx - pa) / (pb - pa) * (b - a);
    }
    function leaveAll() { hide(); if (cfg.group) (GROUPS[cfg.group] || []).forEach(function (o) { if (o !== c) o.hide(); }); }
    box.addEventListener('pointermove', function (ev) { var i = fromEvent(ev); if (i < 0) leaveAll(); else if (i !== c.i) show(i); });
    box.addEventListener('pointerdown', function (ev) { var i = fromEvent(ev); if (i >= 0) show(i); });
    box.addEventListener('pointerleave', function (ev) { if (ev.pointerType !== 'touch') leaveAll(); });
    box.addEventListener('blur', leaveAll);
    box.addEventListener('focus', function () { if (c.i < 0 && box.matches(':focus-visible')) show(Math.max(0, lastShown())); });
    box.addEventListener('keydown', function (ev) {
      if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight' && ev.key !== 'Escape') return;
      if (ev.key === 'Escape') { if (c.i >= 0) { ev.stopPropagation(); leaveAll(); } return; }
      ev.preventDefault();
      var i = c.i < 0 ? lastShown() : c.i + (ev.key === 'ArrowLeft' ? -1 : 1);
      show(Math.max(0, Math.min(n - 1, i)));
    });
    function lastShown() { var m = -1; S.forEach(function (s) { if (!s.x) m = Math.max(m, lastIndex(s.y)); }); return m < 0 ? n - 1 : m; }

    /* Tabellenansicht: dieselben Zahlen ohne Diagramm, erst beim Aufklappen gebaut */
    var det = node('details', 'ctable'), sum = node('summary', '', 'Values as a table');
    det.appendChild(sum);
    det.addEventListener('toggle', function () {
      if (!det.open || det.querySelector('table')) return;
      var wrap = node('div', 'scroll'), tb = node('table'), hr = node('tr'), cols = S.concat(cfg.tableExtra || []);
      hr.appendChild(node('th', '', cfg.xname || (band ? 'Year' : 'Date')));
      cols.forEach(function (s) { hr.appendChild(node('th', '', s.tableName || s.name)); });
      tb.appendChild(hr);
      for (var i = n - 1; i >= 0; i--) {
        var tr = node('tr'), any = false;
        tr.appendChild(node('td', '', band ? String(cfg.xfmt ? cfg.xfmt(xs[i], i) : xs[i]) : dateLabel(xs[i])));
        cols.forEach(function (s) { var v = yAt(s, i); if (isNum(v)) any = true; tr.appendChild(node('td', '', isNum(v) ? (s.fmt || vfmt)(v, s, i) + (estLevel(s, i) ? EST_WORD[estLevel(s, i)] : isNum(s.estFrom) && !s.x && i >= s.estFrom ? (s.estWord || ' (estimate)') : '') : '–')); });
        if (any) tb.appendChild(tr);
      }
      wrap.appendChild(tb);
      det.appendChild(wrap);
    });
    if (cfg.table !== false) el.appendChild(det);

    c.draw();
    LIVE.push(c);
    if (cfg.group) (GROUPS[cfg.group] = (GROUPS[cfg.group] || []).filter(function (o) { return o.el.isConnected; })).push(c);
    if (!resizeBound && typeof window !== 'undefined') { resizeBound = true; window.addEventListener('resize', function () { (window.requestAnimationFrame || setTimeout)(onResize); }); }
    return c;
  }

  /* Spanne mit Markierungen auf einer Linie (Kurs gegen Fair-Value-Methoden, Kursziele). Rückgabe: HTML. */
  function range(cfg) {
    var vals = cfg.marks.map(function (m) { return m.v; }).concat(cfg.span || []).filter(isNum);
    if (vals.length < 2) return '';
    var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals), sp = (hi - lo) || Math.abs(hi) || 1;
    function P(v) { return (4 + (v - lo) / sp * 92).toFixed(2); }
    var h = '<div class="range" role="img" aria-label="' + attr(cfg.title || '') + '"><div class="rline"></div>';
    if (cfg.span && isNum(cfg.span[0]) && isNum(cfg.span[1])) h += '<div class="rspan" style="left:' + P(Math.min(cfg.span[0], cfg.span[1])) + '%;width:' + Math.max(0.6, P(Math.max(cfg.span[0], cfg.span[1])) - P(Math.min(cfg.span[0], cfg.span[1]))).toFixed(2) + '%"></div>';
    cfg.marks.forEach(function (m) {
      if (!isNum(m.v)) return;
      var p = +P(m.v), side = p > 72 ? ' r' : p < 28 ? ' l' : '';
      h += '<div class="rmark ' + (m.cls || '') + (m.up ? ' up' : '') + side + '" style="left:' + p + '%"' + (m.small ? ' title="' + attr(m.label) + '"' : '') + '>' + (m.small ? '' : '<span>' + attr(m.label) + '</span>') + '</div>';
    });
    return h + '</div>';
  }

  /* Liste aus Balken: je Zeile ein Name, ein Balken von 0 bis 100 und die Zahl dazu. Rückgabe: HTML.
     r.label ist die Bezeichnung als fertiges HTML (mit Info-Knopf), r.peer der Rang der Vergleichsgruppe als Marke auf dem Balken. */
  function meters(rows) {
    var h = '<div class="meters">';
    rows.forEach(function (r) {
      var ok = isNum(r.rank), pk = isNum(r.peer);
      h += '<div class="mrow"><div class="mname">' + (r.label || attr(r.name)) + '<small>' + attr(r.detail || '') + '</small></div>' +
        '<div class="mbar" role="img" aria-label="' + attr(r.name + (ok ? ': rank ' + r.rank + ' of 100' : ': not available') + (pk ? ', peer group ' + r.peer : '')) + '">' +
        (ok ? '<i style="width:' + Math.max(1.5, r.rank) + '%"></i>' : '') + (pk ? '<u style="left:' + Math.max(0, Math.min(100, r.peer)) + '%"></u>' : '') + '</div>' +
        '<div class="mval">' + (ok ? '<b>' + r.rank + '</b><small>' + attr(rankWord(r.rank)) + '</small>' : '<small>not available</small>') + '</div></div>';
    });
    return h + '</div>';
  }

  /* ── Spinnennetz ── */
  /* Punkt auf Achse i von n bei Wert v (0 bis 100). Achse 0 zeigt nach oben, weiter im Uhrzeigersinn. */
  function radarPoint(i, n, v, R, cx, cy) {
    var a = -Math.PI / 2 + i * 2 * Math.PI / n, r = R * Math.max(0, Math.min(100, v)) / 100;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  }
  /* Geschlossener Linienzug durch alle Achsen mit Wert. Fehlende Achsen werden übersprungen. */
  function radarPath(values, R, cx, cy) {
    var n = values.length, pts = [];
    values.forEach(function (v, i) { if (isNum(v)) pts.push(radarPoint(i, n, v, R, cx, cy)); });
    if (pts.length < 3) return '';
    return pts.map(function (p, k) { return (k ? 'L' : 'M') + (+p[0].toFixed(1)) + ' ' + (+p[1].toFixed(1)); }).join('') + 'Z';
  }
  /* Achse, auf die ein Punkt (dx, dy vom Mittelpunkt aus) am ehesten zeigt. */
  function radarAxis(dx, dy, n) {
    var a = Math.atan2(dy, dx) + Math.PI / 2, step = 2 * Math.PI / n;
    return ((Math.round(a / step) % n) + n) % n;
  }

  /* Spinnennetz mit ein oder zwei Flächen. cfg: { title, axes: [{ name, lines? }], series: [{ name, color, values, dash? }] }
     Eine Reihe mit dash wird gestrichelt und ohne Füllung gezeichnet, so bleibt sie auch ohne Farbsehen unterscheidbar. */
  function radar(el, cfg) {
    var A = cfg.axes, n = A.length, S = cfg.series.filter(function (s) { return s && countValid(s.values) >= 3; });
    el.innerHTML = '';
    el.className = 'chart radar';
    if (!S.length) { el.appendChild(node('p', 'note', cfg.empty || 'There is no data for the spider chart.')); return null; }
    var c = { el: el, i: -1, w: 0 };
    if (S.length >= 2) {
      var lg = node('div', 'legend');
      S.forEach(function (s) { var it = node('span'); it.appendChild(key(s.dash ? { color: s.color, dash: true } : { type: 'bar', color: s.color })); it.appendChild(document.createTextNode(s.name)); lg.appendChild(it); });
      el.appendChild(lg);
    }
    var box = node('div', 'plot');
    box.tabIndex = 0;
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', (cfg.title || 'Spider chart') + '. Use the arrow keys to step through the axes.');
    var tip = node('div', 'tip');
    tip.hidden = true;
    el.appendChild(box);
    function lines(a) { return a.lines || [a.name]; }

    c.draw = function () {
      var W = Math.max(220, Math.floor(el.clientWidth || 320));
      c.w = W;
      /* Seitliche Beschriftungen bestimmen, wie viel Platz das Netz bekommt. */
      var side = 0;
      A.forEach(function (a, i) {
        var cos = Math.cos(-Math.PI / 2 + i * 2 * Math.PI / n);
        if (Math.abs(cos) > 0.3) lines(a).forEach(function (t) { side = Math.max(side, t.length * 6.5 + 14); });
      });
      var R = Math.max(54, Math.min(cfg.maxR || 128, (W - 2 * side) / 2)), mt = 30, mb = 34, H = Math.round(2 * R + mt + mb), cx = W / 2, cy = mt + R;
      var g = '', f1 = function (v) { return +v.toFixed(1); }, i;
      [25, 50, 75, 100].forEach(function (lv) {
        var ring = [];
        for (i = 0; i < n; i++) ring.push(lv);
        g += '<path class="grid' + (lv === 50 ? ' mid' : '') + '" d="' + radarPath(ring, R, cx, cy) + '" fill="none"/>';
      });
      for (i = 0; i < n; i++) {
        var e = radarPoint(i, n, 100, R, cx, cy);
        g += '<line class="grid spoke" data-ax="' + i + '" x1="' + f1(cx) + '" y1="' + f1(cy) + '" x2="' + f1(e[0]) + '" y2="' + f1(e[1]) + '"/>';
      }
      S.slice().reverse().forEach(function (s) {
        g += '<path d="' + radarPath(s.values, R, cx, cy) + '" fill="' + (s.dash ? 'none' : s.color) + '" fill-opacity=".14" stroke="' + s.color + '" stroke-width="2"' + (s.dash ? ' stroke-dasharray="6 4"' : '') + ' stroke-linejoin="round"/>';
      });
      S.slice().reverse().forEach(function (s, k) {
        s.values.forEach(function (v, j) {
          if (!isNum(v)) return;
          var p = radarPoint(j, n, v, R, cx, cy);
          g += '<circle class="dot" data-ax="' + j + '" cx="' + f1(p[0]) + '" cy="' + f1(p[1]) + '" r="' + (k === S.length - 1 ? 4 : 3.5) + '" fill="' + s.color + '"/>';
        });
      });
      A.forEach(function (a, j) {
        var ang = -Math.PI / 2 + j * 2 * Math.PI / n, cos = Math.cos(ang), sin = Math.sin(ang), ls = lines(a);
        var x = cx + (R + 9) * cos, y = cy + (R + 9) * sin, anchor = cos > 0.3 ? 'start' : cos < -0.3 ? 'end' : 'middle';
        var y0 = sin < -0.3 ? y - 4 - (ls.length - 1) * 13 : sin > 0.3 ? y + 12 : y + 4 - (ls.length - 1) * 6.5;
        ls.forEach(function (t, q) { g += '<text class="rlab" data-ax="' + j + '" x="' + f1(x) + '" y="' + f1(y0 + q * 13) + '" text-anchor="' + anchor + '">' + attr(t) + '</text>'; });
      });
      box.innerHTML = '<svg width="' + W + '" height="' + H + '" aria-hidden="true">' + g + '</svg>';
      box.appendChild(tip);
      c.geo = { cx: cx, cy: cy, R: R, W: W };
      if (c.i >= 0) show(c.i);
    };

    function mark(i) {
      Array.prototype.forEach.call(box.querySelectorAll('[data-ax]'), function (e) { e.classList.toggle('on', +e.getAttribute('data-ax') === i); });
    }
    function hide() { c.i = -1; tip.hidden = true; mark(-1); }
    function show(i) {
      var G = c.geo;
      if (!G) return;
      c.i = i;
      mark(i);
      tip.textContent = '';
      tip.appendChild(node('b', 'th', A[i].name));
      S.forEach(function (s) {
        var line = node('div', 'tr'), v = s.values[i];
        line.appendChild(key({ color: s.color, dash: s.dash }));
        line.appendChild(node('strong', '', isNum(v) ? (cfg.vfmt ? cfg.vfmt(v) : de(v, 0)) : '–'));
        line.appendChild(node('span', '', s.name));
        tip.appendChild(line);
      });
      if (A[i].detail) tip.appendChild(node('div', 'tx', A[i].detail));
      tip.hidden = false;
      var p = radarPoint(i, n, 62, G.R, G.cx, G.cy), tw = tip.offsetWidth || 150, th = tip.offsetHeight || 60;
      tip.style.left = Math.max(2, Math.min(G.W - tw - 2, p[0] - tw / 2)) + 'px';
      tip.style.top = Math.max(2, p[1] - th / 2) + 'px';
    }
    function fromEvent(ev) {
      var G = c.geo, r = box.getBoundingClientRect(), dx = ev.clientX - r.left - G.cx, dy = ev.clientY - r.top - G.cy;
      return Math.sqrt(dx * dx + dy * dy) > G.R + 46 ? -1 : radarAxis(dx, dy, n);
    }
    box.addEventListener('pointermove', function (ev) { var i = fromEvent(ev); if (i < 0) hide(); else if (i !== c.i) show(i); });
    box.addEventListener('pointerdown', function (ev) { var i = fromEvent(ev); if (i >= 0) show(i); });
    box.addEventListener('pointerleave', function (ev) { if (ev.pointerType !== 'touch') hide(); });
    box.addEventListener('blur', hide);
    box.addEventListener('focus', function () { if (c.i < 0 && box.matches(':focus-visible')) show(0); });
    box.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') { if (c.i >= 0) { ev.stopPropagation(); hide(); } return; }
      if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') return;
      ev.preventDefault();
      show(c.i < 0 ? 0 : (c.i + (ev.key === 'ArrowLeft' ? n - 1 : 1)) % n);
    });
    c.draw();
    LIVE.push(c);
    if (!resizeBound && typeof window !== 'undefined') { resizeBound = true; window.addEventListener('resize', function () { (window.requestAnimationFrame || setTimeout)(onResize); }); }
    return c;
  }

  /* Kleines Spinnennetz ohne Beschriftung, für Karten. Rückgabe: SVG als Text. */
  function radarMini(values, size, color) {
    var R = size / 2 - 3, c = size / 2, n = values.length, ring = function (lv) { var a = []; for (var i = 0; i < n; i++) a.push(lv); return radarPath(a, R, c, c); };
    var d = radarPath(values, R, c, c);
    return '<svg class="rmini" width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '" aria-hidden="true"><path class="grid" d="' + ring(100) + '" fill="none"/><path class="grid" d="' + ring(50) + '" fill="none"/>' +
      (d ? '<path d="' + d + '" fill="' + color + '" fill-opacity=".16" stroke="' + color + '" stroke-width="1.5" stroke-linejoin="round"/>' : '') + '</svg>';
  }

  /* ── Vergleichszeilen: je Kennzahl eine Spur mit Marken (heute, früher, Branche, alle Aktien). Rückgabe: HTML. ── */
  /* Lage der Marken in Prozent der Spurbreite. Die Null liegt immer auf der Spur, damit Abstände vergleichbar bleiben. */
  function trackScale(values) {
    var v = values.filter(isNum);
    if (!v.length) return null;
    var lo = Math.min.apply(null, v.concat([0])), hi = Math.max.apply(null, v.concat([0]));
    if (hi === lo) hi = lo + 1;
    return { lo: lo, hi: hi, pos: function (x) { return +(3 + (x - lo) / (hi - lo) * 94).toFixed(2); } };
  }
  var TRACK_KINDS = { now: 'Today', past: 'Earlier', peer: 'Industry (median)', all: 'All stocks (median)' };
  /* rows: [{ name, label, marks: { now, past, peer, all }, text, aria }]; label ist die Bezeichnung als fertiges HTML,
     opt.labels überschreibt die Namen in der Legende. */
  function tracks(rows, opt) {
    opt = opt || {};
    var labels = opt.labels || {}, used = {}, body = '';
    rows.forEach(function (r) {
      var m = r.marks || {};
      if (!isNum(m.now)) return;
      var sc = trackScale([m.now, m.past, m.peer, m.all]), marks = '';
      if (sc.lo < 0 && sc.hi > 0) marks += '<i class="z" style="left:' + sc.pos(0) + '%"></i>';
      if (isNum(m.past)) {
        var a = sc.pos(Math.min(m.past, m.now)), b = sc.pos(Math.max(m.past, m.now));
        marks += '<i class="lk" style="left:' + a + '%;width:' + Math.max(0, b - a).toFixed(2) + '%"></i>';
      }
      ['all', 'peer', 'past', 'now'].forEach(function (k) { if (isNum(m[k])) { used[k] = 1; marks += '<i class="mk ' + k + '" style="left:' + sc.pos(m[k]) + '%"></i>'; } });
      body += '<div class="trow"><div class="tname">' + (r.label || attr(r.name)) + '</div><div class="trk" role="img" aria-label="' + attr(r.aria || r.name) + '">' + marks + '</div><div class="tval">' + (r.text || '') + '</div></div>';
    });
    if (!body) return '';
    var lg = '';
    ['now', 'past', 'peer', 'all'].forEach(function (k) { if (used[k]) lg += '<span><i class="mk ' + k + '"></i>' + attr(labels[k] || TRACK_KINDS[k]) + '</span>'; });
    return '<div class="tracks"><div class="legend tlegend">' + lg + '</div>' + body + '</div>';
  }

  return {
    isNum: isNum, sma: sma, rsi: rsi, niceTicks: niceTicks, logTicks: logTicks, logLabel: logLabel, unit: unit, tickFormat: tickFormat, maxAbs: maxAbs, cagr: cagr, growth: growth,
    lastIndex: lastIndex, countValid: countValid, nearest: nearest, interp: interp, timeTicks: timeTicks, dateLabel: dateLabel,
    barPath: barPath, linePath: linePath, rankWord: rankWord, de: de, xy: xy, range: range, meters: meters,
    radarPoint: radarPoint, radarPath: radarPath, radarAxis: radarAxis, radar: radar, radarMini: radarMini, trackScale: trackScale, tracks: tracks
  };
});
