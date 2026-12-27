/* Spinnennetz zum Anfassen: Sechs Griffe legen fest, welches Profil eine Aktie haben soll. Oben Rechnen und Zeichnen ohne DOM
   (in tests/net.test.js geprüft), unten der Editor im Browser. Die Achsen stehen in logic.js (AXES), jede zählt als Rang von 0 bis 100. */
(function (root, factory) {
  var node = typeof module === 'object' && module.exports;
  var api = factory(node ? require('./logic.js') : root.ScreenerLogic, node ? require('./charts.js') : root.ScreenerCharts);
  if (node) module.exports = api;
  else root.ScreenerNet = api;
})(typeof self !== 'undefined' ? self : this, function (L, C) {
  'use strict';

  var N = L.AXES.length, STEP = 5;
  /* Die Null liegt nicht in der Mitte, sondern auf einem kleinen Ring: Sonst lägen alle Griffe, die auf „egal“ stehen, übereinander. */
  var W = 384, H = 352, CX = 192, CY = 176, R0 = 27, R = 116;

  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function blank() { var a = []; for (var i = 0; i < N; i++) a.push(null); return a; }
  /* Rang, wie ihn ein Griff annehmen kann: in Fünferschritten, oder null für „egal“. Mindestens 0 ist keine Bedingung und zählt als egal. */
  function clean(v, mode) {
    if (!isNum(v) || v < 0) return null;
    var x = Math.round(Math.min(100, v) / STEP) * STEP;
    return mode === 'min' && x === 0 ? null : x;
  }
  function norm(net, mode) { return blank().map(function (_, i) { return clean(net ? net[i] : null, mode); }); }
  function angle(i) { return -Math.PI / 2 + i * 2 * Math.PI / N; }
  function radius(v) { return isNum(v) ? R0 + (R - R0) * v / 100 : R0; }
  function point(i, r) { return [CX + r * Math.cos(angle(i)), CY + r * Math.sin(angle(i))]; }
  function xy(p) { return (+p[0].toFixed(1)) + ' ' + (+p[1].toFixed(1)); }
  function poly(rs) { return rs.map(function (r, i) { return (i ? 'L' : 'M') + xy(point(i, r)); }).join('') + 'Z'; }
  /* Rang, auf den ein Punkt der Zeichenfläche auf der Achse i zeigt. Nahe der Mitte heißt „egal“. */
  function valueAt(i, x, y, mode) {
    var a = angle(i), r = (x - CX) * Math.cos(a) + (y - CY) * Math.sin(a);
    return r < R0 * (mode === 'min' ? 1.12 : 0.55) ? null : clean((r - R0) / (R - R0) * 100, mode);
  }
  /* Achse, die einem Punkt am nächsten liegt. */
  function axisAt(x, y) { return C.radarAxis(x - CX, y - CY, N); }
  function word(v, mode) { return v === null ? 'egal' : mode === 'like' ? String(v) : 'ab ' + v; }

  /* Mittlerer Rang auf den gefragten Achsen, ohne Vorgabe auf allen mit Wert: Danach ordnet die Seite die Treffer. */
  function strength(row, net) {
    var any = L.netSet(net), sum = 0, n = 0;
    L.AXES.forEach(function (a, i) { var v = a.rank(row); if (v !== null && (!any || net[i] !== null)) { sum += v; n++; } });
    return n >= (any ? 1 : 4) ? sum / n : null;
  }
  /* Treffer eines Profils in der Reihenfolge, in der sie am besten passen: [{ row, score }]. */
  function rank(rows, net, mode) {
    var like = mode === 'like' && L.netSet(net);
    return rows.map(function (r) { return { row: r, score: like ? L.netScore(r, net) : strength(r, net) }; }).filter(function (x) { return x.score !== null; })
      .sort(function (a, b) { return b.score - a.score || (b.row.mcap_usd || 0) - (a.row.mcap_usd || 0) || String(a.row.ticker).localeCompare(String(b.row.ticker)); });
  }

  /* Das Netz im Kleinen als Erkennungszeichen einer Aktie. wish: gesuchtes Profil, gestrichelt darüber. Rückgabe: SVG als Text. */
  function ringOf(size) { var a = []; for (var i = 0; i < N; i++) a.push(100); return C.radarPath(a, size / 2 - 1, size / 2, size / 2); }
  var RINGS = Object.create(null);
  function finger(values, size, wish) {
    var c = size / 2, d = C.radarPath(values, c - 1, c, c), w = wish && wish.filter(isNum).length >= 3 ? C.radarPath(wish, c - 1, c, c) : '';
    return '<svg class="finger" width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '" aria-hidden="true"><path class="g" d="' + (RINGS[size] || (RINGS[size] = ringOf(size))) + '"/>' +
      (d ? '<path class="p" d="' + d + '"/>' : '') + (w ? '<path class="w" d="' + w + '"/>' : '') + '</svg>';
  }

  /* Fertige Profile zum Anfangen */
  var PRESETS = [
    { name: 'Rundum stark', net: [50, 50, 50, 50, 50, null] },
    { name: 'Günstig und solide', net: [75, null, null, 60, 60, null] },
    { name: 'Wachstum', net: [null, 75, 70, 60, null, null] },
    { name: 'Hohe Ausschüttung', net: [50, null, null, 50, 50, 80] }
  ];

  /* ── Zeichnung ── */
  function label(i, v, mode) {
    var a = angle(i), cos = Math.cos(a), sin = Math.sin(a), p = point(i, R + 21), ls = L.AXES[i].lines || [L.AXES[i].name];
    var anchor = cos > 0.3 ? 'start' : cos < -0.3 ? 'end' : 'middle', n = ls.length + 1, h = 16.5;
    if (anchor === 'middle' && ls.length === 1) return '<text class="axl" x="' + CX + '" y="' + (sin < 0 ? CY - R - 24 : CY + R + 34) + '" text-anchor="middle">' + ls[0] + ' <tspan class="axv" data-w="' + i + '">' + word(v, mode) + '</tspan></text>';
    var y = p[1] - (n * h) / 2 + 12.5;
    return ls.concat([null]).map(function (t, k) {
      return '<text class="' + (t === null ? 'axv" data-w="' + i : 'axl') + '" x="' + p[0].toFixed(1) + '" y="' + (y + k * h).toFixed(1) + '" text-anchor="' + anchor + '">' + (t === null ? word(v, mode) : t) + '</text>';
    }).join('');
  }
  function area(net, mode) {
    if (mode !== 'like') return L.netSet(net) ? poly(net.map(radius)) : '';
    var pts = [];
    net.forEach(function (v, i) { if (v !== null) pts.push(xy(point(i, radius(v)))); });
    return pts.length > 1 ? 'M' + pts.join('L') + 'Z' : '';
  }
  function svg(net, mode) {
    var g = '';
    [100, 75, 50, 25, 0].forEach(function (lv) { g += '<path class="ring' + (lv === 100 ? ' out' : lv === 50 ? ' mid' : '') + '" d="' + poly(blank().map(function () { return radius(lv); })) + '"/>'; });
    for (var i = 0; i < N; i++) { var a = point(i, R0), b = point(i, R); g += '<line class="spoke" x1="' + a[0].toFixed(1) + '" y1="' + a[1].toFixed(1) + '" x2="' + b[0].toFixed(1) + '" y2="' + b[1].toFixed(1) + '"/>'; }
    g += '<path class="area" d="' + area(net, mode) + '"/>';
    net.forEach(function (v, k) { g += '<g class="lab' + (v === null ? ' off' : '') + '" data-lab="' + k + '">' + label(k, v, mode) + '</g>'; });
    net.forEach(function (v, k) {
      var p = point(k, radius(v));
      g += '<g class="knob' + (v === null ? ' off' : '') + '" data-knob="' + k + '" transform="translate(' + xy(p) + ')" tabindex="0" role="slider" aria-label="' + L.AXES[k].name + '" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + (v || 0) + '" aria-valuetext="' + word(v, mode) + '">' +
        '<circle class="hit" r="25"/><circle class="kn" r="14"/><circle class="kd" r="5"/></g>';
    });
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" role="group" aria-label="Spinnennetz. Jeder Griff ist eine Achse, mit den Pfeiltasten verschieben.">' + g + '</svg>';
  }
  function rowsHtml(net, mode) {
    return net.map(function (v, i) {
      return '<div class="netrow' + (v === null ? '' : ' set') + '" data-nr="' + i + '"><label for="ax' + i + '">' + L.AXES[i].name + '</label><input class="range1" id="ax' + i + '" type="range" min="' + (mode === 'like' ? -STEP : 0) + '" max="100" step="' + STEP +
        '" value="' + (v === null ? (mode === 'like' ? -STEP : 0) : v) + '" aria-valuetext="' + word(v, mode) + '"><output>' + word(v, mode) + '</output></div>';
    }).join('');
  }

  /* ── Editor im Browser ──
     el bekommt das Netz, o.rows (wahlweise) die Schieberegler dazu. o = { net, mode, rows, input(net, fertig) }. */
  function create(el, o) {
    var mode = o.mode === 'like' ? 'like' : 'min', net = norm(o.net, mode), box = null;
    function draw() {
      el.innerHTML = svg(net, mode);
      el.classList.add('netedit');
      el.classList.toggle('like', mode === 'like');
      box = el.firstChild;
      if (o.rows) o.rows.innerHTML = rowsHtml(net, mode);
      paint();
    }
    function paint(i) {
      box.querySelector('.area').setAttribute('d', area(net, mode));
      net.forEach(function (v, k) {
        if (i !== undefined && i !== k) return;
        var g = box.querySelector('[data-knob="' + k + '"]'), t = word(v, mode), lab = box.querySelector('[data-lab="' + k + '"]');
        g.setAttribute('transform', 'translate(' + xy(point(k, radius(v))) + ')');
        g.classList.toggle('off', v === null);
        lab.classList.toggle('off', v === null);
        g.setAttribute('aria-valuenow', v || 0);
        g.setAttribute('aria-valuetext', t);
        box.querySelector('[data-w="' + k + '"]').textContent = t;
        var r = o.rows && o.rows.querySelector('[data-nr="' + k + '"]');
        if (!r) return;
        var s = r.querySelector('input');
        if (document.activeElement !== s || Number(s.value) !== v) s.value = v === null ? s.min : v;
        s.style.setProperty('--p', (Number(s.value) - s.min) / (s.max - s.min) * 100 + '%');
        s.setAttribute('aria-valuetext', t);
        r.querySelector('output').textContent = t;
        r.classList.toggle('set', v !== null);
      });
    }
    function set(i, v, done) {
      if (net[i] === v) { if (done) o.input(net.slice(), true); return; }
      net[i] = v;
      paint(i);
      o.input(net.slice(), !!done);
    }
    function local(ev) { var r = box.getBoundingClientRect(); return [(ev.clientX - r.left) / r.width * W, (ev.clientY - r.top) / r.height * H]; }
    var hold = null;
    el.addEventListener('pointerdown', function (ev) {
      var g = ev.target.closest('[data-knob]');
      if (!g || ev.button) return;
      var p = local(ev), i = +g.dataset.knob, at = point(i, radius(net[i]));
      hold = { i: i, g: g, id: ev.pointerId, dx: at[0] - p[0], dy: at[1] - p[1] };                   /* der Griff springt beim Anfassen nicht unter den Finger */
      g.setPointerCapture(ev.pointerId);
      g.classList.add('drag');
      ev.preventDefault();
      g.focus({ preventScroll: true });
    });
    el.addEventListener('pointermove', function (ev) {
      if (!hold || ev.pointerId !== hold.id) return;
      var p = local(ev);
      set(hold.i, valueAt(hold.i, p[0] + hold.dx, p[1] + hold.dy, mode));
    });
    function drop(ev) { if (!hold || ev.pointerId !== hold.id) return; hold.g.classList.remove('drag'); var i = hold.i; hold = null; set(i, net[i], true); tapped = Date.now(); }
    var tapped = 0;
    el.addEventListener('pointerup', drop);
    el.addEventListener('pointercancel', drop);
    /* Antippen einer Stelle im Netz setzt die Achse dort. Der Klick nach dem Loslassen eines Griffs zählt nicht. */
    el.addEventListener('click', function (ev) {
      if (Date.now() - tapped < 80 || ev.target.closest('[data-knob]')) return;
      var p = local(ev), d = Math.hypot(p[0] - CX, p[1] - CY);
      if (d > R + 12) return;
      var i = axisAt(p[0], p[1]);
      set(i, valueAt(i, p[0], p[1], mode), true);
    });
    el.addEventListener('keydown', function (ev) {
      var g = ev.target.closest('[data-knob]'), k = ev.key, i = g && +g.dataset.knob, v = g && net[i];
      if (!g) return;
      if (k === 'ArrowUp' || k === 'ArrowRight') v = v === null ? (mode === 'like' ? 0 : STEP) : Math.min(100, v + STEP);
      else if (k === 'ArrowDown' || k === 'ArrowLeft') v = v === null || v === 0 ? null : clean(v - STEP, mode);
      else if (k === 'PageUp') v = Math.min(100, (v || 0) + 20);
      else if (k === 'PageDown') v = v === null || v < 20 ? null : clean(v - 20, mode);
      else if (k === 'Home') v = null;
      else if (k === 'End') v = 100;
      else return;
      ev.preventDefault();
      set(i, v, true);
    });
    if (o.rows) {
      o.rows.addEventListener('input', function (ev) { var r = ev.target.closest('[data-nr]'); if (r) set(+r.dataset.nr, clean(Number(ev.target.value), mode)); });
      o.rows.addEventListener('change', function (ev) { var r = ev.target.closest('[data-nr]'); if (r) set(+r.dataset.nr, clean(Number(ev.target.value), mode), true); });
    }
    draw();
    return {
      set: function (values, how) { mode = how === 'like' ? 'like' : 'min'; net = norm(values, mode); draw(); },
      get: function () { return net.slice(); }
    };
  }

  return { N: N, STEP: STEP, PRESETS: PRESETS, blank: blank, clean: clean, norm: norm, valueAt: valueAt, axisAt: axisAt, point: point, radius: radius, word: word, strength: strength, rank: rank, finger: finger, svg: svg, rowsHtml: rowsHtml, create: create };
});
