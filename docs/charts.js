/* Diagramm-Baukasten des Screeners: eigene SVG-Diagramme ohne Fremdbibliothek.
   Oben die reine Rechnung (in tests/charts.test.js geprüft), unten das Zeichnen im Browser. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ScreenerCharts = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DAY = 864e5;
  var MONTHS = ['Jän', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];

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

  function de(v, digits) { return v.toLocaleString('de-AT', { minimumFractionDigits: digits, maximumFractionDigits: digits }); }

  /* Einheit für große Beträge: alle Werte eines Diagramms teilen sich eine. */
  function unit(maxAbs) {
    if (maxAbs >= 1e12) return { div: 1e12, name: 'Bio.' };
    if (maxAbs >= 1e9) return { div: 1e9, name: 'Mrd.' };
    if (maxAbs >= 1e6) return { div: 1e6, name: 'Mio.' };
    if (maxAbs >= 1e4) return { div: 1e3, name: 'Tsd.' };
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
      for (y = d0.getUTCFullYear() + 1; y <= y1; y++) if ((y1 - y) % ystep === 0) out.push({ v: Date.UTC(y, 0, 1) / DAY, label: String(y) });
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
    return ('0' + d.getUTCDate()).slice(-2) + '.' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + '.' + d.getUTCFullYear();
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
    return r >= 80 ? 'oberstes Fünftel' : r >= 60 ? 'obere Hälfte' : r > 40 ? 'Mittelfeld' : r > 20 ? 'untere Hälfte' : 'unterstes Fünftel';
  }

  /* ── Zeichnen (nur im Browser) ── */
  var LIVE = [], GROUPS = {}, resizeBound = false;

  function attr(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function node(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
  function key(s) { var k = node('i', 'key ' + (s.type === 'bar' ? 'rect' : s.kind === 'tick' ? 'tick' : 'line')); k.style.background = s.color; if (s.dash || s.ctx === 2) k.classList.add('dash'); return k; }

  function onResize() {
    LIVE = LIVE.filter(function (c) { return c.el.isConnected; });
    LIVE.forEach(function (c) { if (c.el.clientWidth && c.el.clientWidth !== c.w) c.draw(); });
  }

  /* Kartesisches Diagramm: Linien, Flächen und Balken über einer Zeit- oder Kategorienachse. */
  function xy(el, cfg) {
    var S = cfg.series.filter(function (s) { return s && countValid(s.y) > 0; });
    el.innerHTML = '';
    el.className = 'chart';
    if (!S.length || (cfg.minPoints || 1) > Math.max.apply(null, S.map(function (s) { return countValid(s.y); }))) {
      el.appendChild(node('p', 'note', cfg.empty || 'Für dieses Diagramm fehlen die Daten.'));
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
    box.setAttribute('aria-label', (cfg.title || 'Diagramm') + '. Mit den Pfeiltasten links und rechts einzelne Werte ansteuern.');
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
      if (!hasBars && !cfg.zero && !isNum(cfg.ymin)) { var dataLo = lo, padY = (hi - lo) * 0.05 || Math.abs(hi) * 0.05 || 1; lo -= padY; hi += padY; if (dataLo >= 0 && lo < 0) lo = 0; }
      if (isNum(cfg.ymin)) lo = cfg.ymin;
      if (isNum(cfg.ymax)) hi = cfg.ymax;
      var T = cfg.yticks ? { min: lo, max: hi, step: cfg.yticks[1] - cfg.yticks[0], ticks: cfg.yticks } : niceTicks(lo, hi, Math.max(2, Math.round((H - 34) / 42)));
      var yfmt = cfg.yfmt || tickFormat(T.step, cfg.div);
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
      function Y(v) { return y1 - (v - T.min) / ((T.max - T.min) || 1) * (y1 - y0); }
      function px(s, i) { return X(s.x ? s.x[i] : (band ? i : xs[i])); }
      var base = Y(Math.max(T.min, Math.min(T.max, 0)));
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
          g += '<path d="' + barPath(bx, ya, yb, sw, sw >= 6 && isLastOfStack ? 4 : 0) + '" fill="' + fill + '"' + (s.est && s.est[i] ? ' fill-opacity=".42"' : '') + '/>';
          /* Kerbe: der Balken ist höher als das Bild und wurde gekappt */
          if (s.clip && s.clip[i]) g += '<path class="notch" d="M' + f1(bx - 1.5) + ' ' + f1(yb + 12) + 'L' + f1(bx + sw + 1.5) + ' ' + f1(yb + 7) + '"/>';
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
        g += '<line class="ref" x1="' + x0 + '" x2="' + f1(x1) + '" y1="' + ry + '" y2="' + ry + '"' + (r.color ? ' stroke="' + r.color + '"' : '') + '/>';
        if (r.label) g += '<text class="reflab" x="' + (r.right ? f1(x1 - 4) : x0 + 5) + '" y="' + f1(Y(r.y) + (r.below ? 13 : -5)) + '"' + (r.right ? ' text-anchor="end"' : '') + '>' + attr(r.label) + '</text>';
      });

      (cfg.marks || []).forEach(function (m) {
        if (m.i < 0 || m.i >= n) return;
        g += '<rect x="' + f1(X(band ? m.i : xs[m.i]) - 1.5) + '" y="' + f1(y1 - 10 - (m.row || 0) * 7) + '" width="3" height="6" rx="1" fill="' + m.color + '"/>';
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
        rows.push({ s: s, text: vfmt(v, s, i) + (s.est && s.est[i] || (isNum(s.estFrom) && !s.x && i >= s.estFrom) ? ' (Schätzung)' : '') });
      });
      h.querySelector('.hdots').innerHTML = dots;
      tip.textContent = '';
      tip.appendChild(node('b', 'th', cfg.tipHead ? cfg.tipHead(i) : (band ? String(cfg.xfmt ? cfg.xfmt(xs[i], i) : xs[i]) : dateLabel(xs[i]))));
      rows.forEach(function (r) {
        var line = node('div', 'tr');
        line.appendChild(key(r.s));
        line.appendChild(node('strong', '', r.text));
        line.appendChild(node('span', '', r.s.name));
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
    var det = node('details', 'ctable'), sum = node('summary', '', 'Werte als Tabelle');
    det.appendChild(sum);
    det.addEventListener('toggle', function () {
      if (!det.open || det.querySelector('table')) return;
      var wrap = node('div', 'scroll'), tb = node('table'), hr = node('tr'), cols = S.concat(cfg.tableExtra || []);
      hr.appendChild(node('th', '', cfg.xname || (band ? 'Jahr' : 'Datum')));
      cols.forEach(function (s) { hr.appendChild(node('th', '', s.name)); });
      tb.appendChild(hr);
      for (var i = n - 1; i >= 0; i--) {
        var tr = node('tr'), any = false;
        tr.appendChild(node('td', '', band ? String(cfg.xfmt ? cfg.xfmt(xs[i], i) : xs[i]) : dateLabel(xs[i])));
        cols.forEach(function (s) { var v = yAt(s, i); if (isNum(v)) any = true; tr.appendChild(node('td', '', isNum(v) ? (s.fmt || vfmt)(v, s, i) : '–')); });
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

  /* Liste aus Balken: je Zeile ein Name, ein Balken von 0 bis 100 und die Zahl dazu. Rückgabe: HTML. */
  function meters(rows) {
    var h = '<div class="meters">';
    rows.forEach(function (r) {
      var ok = isNum(r.rank);
      h += '<div class="mrow"><div class="mname">' + attr(r.name) + '<small>' + attr(r.detail || '') + '</small></div>' +
        '<div class="mbar" role="img" aria-label="' + attr(r.name + (ok ? ': Rang ' + r.rank + ' von 100' : ': nicht berechenbar')) + '">' + (ok ? '<i style="width:' + Math.max(1.5, r.rank) + '%"></i>' : '') + '</div>' +
        '<div class="mval">' + (ok ? '<b>' + r.rank + '</b><small>' + attr(rankWord(r.rank)) + '</small>' : '<small>nicht berechenbar</small>') + '</div></div>';
    });
    return h + '</div>';
  }

  return {
    isNum: isNum, sma: sma, rsi: rsi, niceTicks: niceTicks, unit: unit, tickFormat: tickFormat, maxAbs: maxAbs, cagr: cagr, growth: growth,
    lastIndex: lastIndex, countValid: countValid, nearest: nearest, interp: interp, timeTicks: timeTicks, dateLabel: dateLabel,
    barPath: barPath, linePath: linePath, rankWord: rankWord, de: de, xy: xy, range: range, meters: meters
  };
});
