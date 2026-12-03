/* Reiter »Makro«: Übersicht aller Indikatoren zur Marktlage, darunter je Indikator Werte und Verlauf.
   Oben reine Textbausteine (in tests/macro.test.js geprüft), unten das Zeichnen der Diagramme im Browser.
   Die Zahlen kommen fertig gerechnet aus data/macro.json (screener/macro.py). */
(function (root, factory) {
  var node = typeof module === 'object' && module.exports;
  var api = factory(node ? require('./info.js') : root.ScreenerInfo, node ? require('./charts.js') : root.ScreenerCharts);
  if (node) module.exports = api;
  else root.ScreenerMacro = api;
})(typeof self !== 'undefined' ? self : this, function (I, C) {
  'use strict';

  var MONTHS = ['Jän', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
  var COLORS = ['var(--s1)', 'var(--s2)', 'var(--s3)'];

  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function esc(s) { return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function info(key) { return I ? I.btn(key) : ''; }

  /* Zahl mit Einheit. `signed` stellt bei positiven Werten ein Plus voran, etwa bei Veränderungen. */
  function fmt(v, unit, digits, signed) {
    if (!isNum(v)) return '–';
    var d = isNum(digits) ? digits : 1, s = C.de(Math.abs(v), d), zero = Number(Math.abs(v).toFixed(d)) === 0;
    var sign = zero ? '' : v < 0 ? '−' : signed ? '+' : '';
    return sign + s + (unit ? ' ' + unit : '');
  }

  /* Stand eines Werts, so genau wie die Quelle misst: Tag, Monat oder Quartal. */
  function dateText(iso, freq) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
    if (!m) return '–';
    if (freq === 'm') return MONTHS[+m[2] - 1] + ' ' + m[1];
    if (freq === 'q') return 'Q' + (Math.floor((+m[2] - 1) / 3) + 1) + ' ' + m[1];
    return m[3] + '.' + m[2] + '.' + m[1];
  }

  /* Einordnung in neutralen Worten: eine feste Schwelle, wo es eine gibt, sonst die Lage in der eigenen Geschichte. */
  function word(it) {
    if (!isNum(it.value)) return 'keine Daten';
    if (it.word) return it.word;
    return isNum(it.pctl) ? C.rankWord(it.pctl) : 'Historie noch zu kurz';
  }

  function staleTag(it) { return it.stale ? ' <span class="tag v-marktrisiko">veraltet</span>' : ''; }
  function valueText(it) { return fmt(it.value, it.unit, it.digits, it.signed); }

  function overviewHtml(data) {
    var h = '<div class="mkover" role="table" aria-label="Übersicht aller Indikatoren">' +
      '<div class="mkrow head" role="row"><span role="columnheader">Indikator</span><span role="columnheader">Wert</span>' +
      '<span role="columnheader">Perzentil' + info('mk_pctl') + '</span><span role="columnheader">Einordnung</span></div>';
    (data.groups || []).forEach(function (g) {
      var items = (data.indicators || []).filter(function (it) { return it.group === g[0]; });
      if (!items.length) return;
      h += '<div class="mkgroup" role="row"><span role="cell">' + esc(g[1]) + '</span></div>';
      items.forEach(function (it) {
        var p = isNum(it.pctl);
        h += '<div class="mkrow" role="row"><span role="cell" class="mkname"><button type="button" class="mklink" data-jump="mk-' + esc(it.key) + '">' + esc(it.name) + '</button>' + info('mk_' + it.key) + '</span>' +
          '<span role="cell" class="mkval"><b class="num">' + esc(valueText(it)) + '</b><small>' + (isNum(it.value) ? esc(dateText(it.date, it.freq)) + (it.estimated ? ', geschätzt' : '') : '') + staleTag(it) + '</small></span>' +
          '<span role="cell" class="mkpct">' + (p ? '<span class="mbar" aria-hidden="true"><i style="width:' + Math.max(1.5, it.pctl) + '%"></i></span><b class="num">' + it.pctl + '</b>' : '<span class="dim">–</span>') + '</span>' +
          '<span role="cell" class="mkword">' + esc(word(it)) + '</span></div>';
      });
    });
    return h + '</div>';
  }

  function figure(key, kind, i, c) {
    return '<figure class="fig"><figcaption><b>' + esc(c.title) + '</b>' + (c.sub ? '<span>' + esc(c.sub) + '</span>' : '') + '</figcaption>' +
      '<div class="chart" data-chart="' + esc(key) + ':' + kind + ':' + i + '"></div></figure>';
  }

  function tableHtml(t) {
    var h = '<div class="tablewrap"><table class="study"><thead><tr>';
    t.cols.forEach(function (c, i) { h += '<th scope="col" class="plain' + (i < 2 ? ' left' : '') + '">' + esc(c) + '</th>'; });
    h += '</tr></thead><tbody>';
    t.rows.forEach(function (r) {
      h += '<tr>';
      r.forEach(function (v, i) {
        if (i < 2) h += '<td class="left">' + esc(v) + '</td>';
        else h += '<td><span class="num' + (isNum(v) && v >= 0.05 ? ' pos' : isNum(v) && v <= -0.05 ? ' neg' : '') + '">' + esc(fmt(v, '%', 1, true)) + '</span></td>';
      });
      h += '</tr>';
    });
    return h + '</tbody></table></div>' + (t.note ? '<p class="note">' + esc(t.note) + '</p>' : '');
  }

  function sourcesHtml(list) {
    return (list || []).map(function (s) { return '<a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(s.name) + '</a>'; }).join(', ');
  }

  function detailHtml(it) {
    var h = '<article class="mkdetail" id="mk-' + esc(it.key) + '"><h4>' + esc(it.name) + info('mk_' + it.key) + staleTag(it) + '</h4>';
    if (it.note) h += '<p class="callout">' + esc(it.note) + '</p>';
    if (isNum(it.value)) {
      var kpi = [['Aktuell', valueText(it), dateText(it.date, it.freq) + (it.estimated ? ', geschätzt' : '')],
        ['Perzentil', isNum(it.pctl) ? String(it.pctl) : '–', word(it)],
        ['Median', isNum(it.median) ? fmt(it.median, it.unit, it.digits) : '–', isNum(it.median) && it.since ? 'seit ' + it.since : '']];
      h += '<dl class="kpis">' + kpi.map(function (k) { return '<div><dt>' + esc(k[0]) + '</dt><dd>' + esc(k[1]) + '</dd><small>' + esc(k[2]) + '</small></div>'; }).join('') + '</dl>';
    }
    if ((it.facts || []).length) h += '<ul class="limits">' + it.facts.map(function (f) { return '<li>' + esc(f) + '</li>'; }).join('') + '</ul>';
    if (it.table) h += tableHtml(it.table);
    if ((it.charts || []).length) h += '<div class="mkcharts">' + it.charts.map(function (c, i) { return figure(it.key, 'charts', i, c); }).join('') + '</div>';
    if ((it.small || []).length) h += '<div class="cgrid four">' + it.small.map(function (c, i) { return figure(it.key, 'small', i, c); }).join('') + '</div>';
    return h + '<p class="note">Quelle: ' + sourcesHtml(it.sources) + '</p></article>';
  }

  function html(data) {
    if (!data || !(data.indicators || []).length) {
      return '<div class="page"><h2>Makro</h2><p class="lead">Noch keine Makrodaten vorhanden. Sie entstehen beim nächsten vollen Lauf des Screeners.</p></div>';
    }
    var stale = data.indicators.filter(function (it) { return it.stale; });
    var h = '<div class="page mkpage"><h2>Marktlage</h2><p class="lead">Wo steht der Markt gegenüber seiner eigenen Geschichte? Ein hohes oder niedriges Perzentil beschreibt die Lage, ' +
      'es sagt weder Zeitpunkt noch Richtung der nächsten Bewegung voraus. Keine Anlageberatung.</p>';
    if (stale.length) h += '<p class="callout">Veraltet: ' + esc(stale.map(function (it) { return it.name; }).join(', ')) + '. Gezeigt wird der letzte bekannte Stand.</p>';
    h += overviewHtml(data);
    (data.groups || []).forEach(function (g) {
      var items = data.indicators.filter(function (it) { return it.group === g[0]; });
      if (items.length) h += '<h3>' + esc(g[1]) + '</h3>' + items.map(detailHtml).join('');
    });
    return h + '</div>';
  }

  /* Einstellungen eines Diagramms für den Baukasten in charts.js. */
  function chartConfig(c, small) {
    function vfmt(v) { return fmt(v, c.unit, c.digits); }
    var single = c.series.length === 1, b = c.bounds || [];
    return {
      ymin: b[0], ymax: b[1],
      title: c.title, x: c.t, log: !!c.log, h: small ? 140 : 220, table: !small, vfmt: vfmt,
      series: c.series.map(function (s, i) { return { name: s.name, y: s.y, color: COLORS[i % COLORS.length], end: !small && single }; }),
      refs: (c.refs || []).map(function (r) {
        return { y: r.y, label: r.label === 'Median' ? 'Median ' + fmt(r.y, c.unit, c.digits) : r.label === 'null' ? '' : r.label };
      })
    };
  }

  /* ── Nur im Browser ── */
  function mount(root, data, Charts) {
    if (!data || !(data.indicators || []).length) return;
    var byKey = {};
    data.indicators.forEach(function (it) { byKey[it.key] = it; });
    Array.prototype.forEach.call(root.querySelectorAll('[data-chart]'), function (el) {
      var p = el.getAttribute('data-chart').split(':'), it = byKey[p[0]], c = it && it[p[1]] && it[p[1]][+p[2]];
      if (c) Charts.xy(el, chartConfig(c, p[1] === 'small'));
    });
    var page = root.querySelector('.mkpage');
    if (page) page.addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-jump]'), target = b && root.querySelector('#' + b.getAttribute('data-jump'));
      if (target) target.scrollIntoView({ block: 'start' });
    });
  }

  return { fmt: fmt, dateText: dateText, word: word, html: html, chartConfig: chartConfig, mount: mount };
});
