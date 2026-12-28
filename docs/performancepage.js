/* Ansicht „Performance“ im Trading Journal: die eigenen Einzelaktien gegen gängige Indizes, als Linien, Tabelle und Jahr für Jahr.
   Gerechnet und beschriftet wird in performance.js. Hier werden die Tageskurse aller je gehandelten Aktien geladen (dieselben Dateien wie im Online-Chart)
   und die Umschalter bedient. Geladen wird erst, wenn jemand die Ansicht öffnet: Bei vielen Trades sind das einige Megabyte. */
(function (root) {
  'use strict';
  var A = root.ScreenerApp, F = root.ScreenerPerformance, C = root.ScreenerCharts, L = root.ScreenerLogic, UI = root.ScreenerUI, esc = UI.esc, doc = root.document;
  var KEY = 'screener-vergleich', FILES = Object.create(null), OUT = null, RUN = null, turn = 0;
  /* Auswahl des Nutzers, bleibt im Browser: Indizes, Zeitraum, Prozent oder Geld */
  var SET = { index: F.INDICES.filter(function (x) { return x.on; }).map(function (x) { return x.key; }), span: '1', unit: 'pct' };
  try {
    var old = JSON.parse(A.read(KEY) || '{}');
    if (Array.isArray(old.index)) SET.index = old.index.filter(function (k) { return F.INDICES.some(function (x) { return x.key === k; }); });
    if (F.SPANS.some(function (s) { return s[0] === old.span; })) SET.span = old.span;
    if (old.unit === 'cash') SET.unit = 'cash';
  } catch (e) { /* unlesbar: Voreinstellung */ }

  function part(name) { return OUT && OUT.isConnected ? OUT.querySelector('[data-pv=' + name + ']') : null; }

  /* ── Laden ── Fehlt eine Datei, steht dort null. Ein Fehler der Verbindung wird dagegen gemeldet: Sonst sähe eine Aktie ohne Netz aus wie eine ohne Kurse. */
  function get(path, zip) {
    if (root.__PERF__) return Promise.resolve(F.series(root.__PERF__[path]));
    var date = (A.META && A.META.data_date) || '';
    return FILES[path] || (FILES[path] = fetch('data/' + path + '?v=' + date).then(function (r) {
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(r.status);
      return zip ? new Response(r.body.pipeThrough(new root.DecompressionStream('gzip'))).json() : r.json();
    }).then(F.series).catch(function (e) { delete FILES[path]; throw e; }));
  }
  function bars(symbol) { return get('bars/' + encodeURIComponent(L.fileKey(symbol)) + '.bin', true); }
  /* Höchstens acht auf einmal, damit am Handy nichts anderes warten muss */
  function all(keys, load) {
    var out = Object.create(null), at = 0;
    function next() { if (at >= keys.length) return null; var k = keys[at++]; return load(k).then(function (s) { out[k] = s; return next(); }); }
    return Promise.all([0, 1, 2, 3, 4, 5, 6, 7].map(next)).then(function () { return out; });
  }
  function load(p) {
    var by = Object.create(null);
    F.INDICES.forEach(function (x) { by[x.key] = x.symbol; });
    return Promise.all([all(p.stocks.map(function (x) { return x.symbol; }).filter(Boolean), bars), all(p.curs, function (c) { return get('fx/' + c + '.json'); }), all(Object.keys(by), function (k) { return bars(by[k]); })])
      .then(function (d) { return { bars: d[0], fx: d[1], index: d[2] }; });
  }

  /* ── Seite ── */
  var PLAN = null;
  function html() {
    PLAN = F.plan(A.DIARY.data().trades, A.DIARY.ctx());
    var h = '<div class="trpage pf pv">' + A.DIARY.hint();
    if (!PLAN.stocks.length) return h + '<div class="group"><div class="empty"><b>No stocks in your journal yet</b><p>This view compares your single stocks with common indices. ETFs, crypto and certificates don’t count.</p><button type="button" class="btn primary" data-act="trNew">Add trade</button></div></div></div>';
    return h + '<div data-pv="all"><div class="group">' + A.wait() + '</div></div></div>';
  }
  function mount(out) {
    OUT = out; RUN = null;
    var my = ++turn;
    if (!PLAN || !PLAN.stocks.length) return;
    load(PLAN).then(function (d) {
      if (my !== turn || !part('all')) return;
      RUN = F.run(PLAN, d);
      draw();
    }, function () {
      if (my !== turn || !part('all')) return;
      part('all').innerHTML = '<div class="group">' + A.empty('info', 'The prices could not be loaded', 'Check your connection and try again.', '<button type="button" class="btn" data-act="pvAgain">Try again</button>') + '</div>';
    });
  }
  A.acts.pvAgain = function () { A.render(); };

  function keys() { return SET.index.filter(function (k) { return RUN.index[k]; }); }
  function chip(x) {
    var on = SET.index.indexOf(x.key) >= 0;
    return '<button type="button" class="chip line" data-ix="' + x.key + '" aria-pressed="' + on + '" style="--c:' + x.color + '"><i></i>' + esc(x.name) + '</button>';
  }
  function draw() {
    var list = F.INDICES.filter(function (x) { return RUN.index[x.key]; }), sp = F.spans(RUN);
    part('all').innerHTML = '<div class="pvbar">' + (sp.length > 1 ? '<div class="pfseg">' + UI.seg('pvSpan', sp, span(), 'Period') + '</div>' : '') + '<div class="pfseg">' + UI.seg('pvUnit', [['pct', 'Percent'], ['cash', RUN.cur]], SET.unit, 'Show as') + '</div></div>' +
      '<div class="group pad"><div data-pv="word"></div><div data-pv="chart"></div><div class="pvlines" role="group" aria-label="Lines in the chart"><span class="chip line own"><i></i>Your stocks</span>' + list.map(chip).join('') + '</div><p class="note" data-pv="unit"></p></div>' +
      '<h2 class="gh"><span>Comparison' + root.ScreenerInfo.btn('pv_how') + '</span></h2><div class="group pad" data-pv="table"></div><h2 class="gh">Year by year</h2><div class="group pad" data-pv="years"></div>' + F.noteHtml(RUN);
    fill();
  }
  /* Der gemerkte Zeitraum kann länger sein als die eigene Geschichte, dann gilt alles. */
  function span() { return F.spans(RUN).some(function (s) { return s[0] === SET.span; }) ? SET.span : 'all'; }
  function fill() {
    var from = F.startOf(RUN, span()), k = keys(), rows = F.compare(RUN, from, k), money = SET.unit === 'cash', p = F.points(RUN, from, k, money);
    part('word').innerHTML = F.verdictHtml(rows, RUN.cur);
    part('table').innerHTML = F.tableHtml(rows, RUN.cur);
    part('years').innerHTML = F.yearsHtml(F.years(RUN, k), rows);
    part('unit').textContent = money ? 'Gain since ' + A.date(F.isoOf(p.x[0])) + '. For an index: the same amounts bought and sold on the same days.' : 'Change since ' + A.date(F.isoOf(p.x[0])) + ', however much money was invested at the time.';
    C.xy(part('chart'), { title: 'Your stocks compared with indices', h: UI.phone.matches ? 270 : 340, x: p.x, minPoints: 2, zero: true, refs: [{ y: 0 }],
      vfmt: money ? function (v) { return F.cash(v, '', true); } : function (v) { return L.fmtPct(v, 1, true); }, yfmt: money ? function (v) { return F.cash(v, ''); } : function (v) { return Math.round(v) + '%'; },
      /* Die eigene Linie zuletzt, damit sie über den anderen liegt. Die Namen stehen schon in den Schaltern darunter, die zugleich die Legende sind. */
      series: p.index.map(function (s) { return { name: s.name, type: 'line', y: s.y, color: s.color, quiet: true }; }).concat([{ name: 'Your stocks', type: 'line', y: p.own, color: 'var(--ink)', w: 2.8, end: true, quiet: true }]) });
  }

  doc.addEventListener('click', function (ev) {
    var b = OUT && RUN && ev.target.closest && OUT.contains(ev.target) ? ev.target.closest('[data-seg=pvSpan] > button, [data-seg=pvUnit] > button, [data-ix]') : null;
    if (!b || !part('chart')) return;
    if (b.dataset.ix) {
      var i = SET.index.indexOf(b.dataset.ix);
      if (i < 0) SET.index.push(b.dataset.ix); else SET.index.splice(i, 1);
      b.setAttribute('aria-pressed', i < 0);
    } else {
      UI.segSet(b.parentNode, b.dataset.v);
      SET[b.parentNode.dataset.seg === 'pvSpan' ? 'span' : 'unit'] = b.dataset.v;
    }
    A.write(KEY, JSON.stringify(SET));
    fill();
  });

  A.PERF = { html: html, mount: mount };
})(window);
