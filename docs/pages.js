/* Bereiche „Trading Journal“ (die Ansichten „Portfolio“ und „Performance“ darin stehen in portfoliopage.js und performancepage.js) und „Makro“ (mit Backtest und Kombinationen, solange app.js sie nicht ausblendet: „Analyse“). Den Inhalt liefern diary.js, macro.js, strategies.js und combos.js, hier steht nur, wie er in die Seite kommt. */
(function (root) {
  'use strict';
  var A = root.ScreenerApp, L = root.ScreenerLogic, UI = root.ScreenerUI, icon = UI.icon, doc = root.document, $ = A.$;

  /* ── Trading Journal ── */
  /* Ohne diese Angabe sähe ein leeres Konto aus wie eines, das noch nicht geladen ist oder sich nicht lesen ließ. */
  function account() {
    var s = A.KONTO ? A.KONTO.status() : null;
    if (!s) return { signed: false, sync: '', message: '' };
    /* In diesem Browser zuletzt angemeldet, die Anmeldung lädt noch */
    if (!s.user && !s.loaded && !s.message && A.KONTO.remembered()) return { signed: true, sync: 'läuft', message: '' };
    return { signed: !!s.user, known: !s.user && A.KONTO.remembered(), sync: s.sync, message: s.message };
  }
  A.DIARY = root.ScreenerDiary.create({
    ui: UI, store: A.TS, rows: function () { return A.ROWS; }, rowOf: A.get, account: account, canSign: !!root.SCREENER_FIREBASE,
    dateText: function () { return A.META && A.META.data_date ? A.date(A.META.data_date) : ''; }, pick: function (o) { A.pickStock(o); }, example: root.ScreenerExample.data,
    touch: function () { if (A.KONTO) A.KONTO.touch(); }, changed: function () { A.diaryChanged(); },
    lists: function (fn) { A.wlUpdate(fn); A.wlAlign(); A.listsChanged(); }
  });
  A.diaryChanged = function () {
    if (!A.META) return;
    if (A.area() === 'tagebuch') { var y = A.scroller().scrollTop; A.render(); A.scroller().scrollTop = y; }
    A.stockTrades();
  };
  ['trNew', 'trEdit', 'trDelete', 'trExport', 'trImport', 'trFilter'].forEach(function (a) { A.acts[a] = function (b) { A.DIARY.act(a, b); }; });
  /* Journal, Portfolio und Performance sind drei Ansichten desselben Bereichs. Ohne Trades gibt es noch nichts umzuschalten. */
  function views() { return A.DIARY.data().trades.length ? '<div class="tools pftabs">' + UI.seg('journal', [['tagebuch', 'Journal'], ['portfolio', 'Portfolio'], ['performance', 'Performance']], A.STATE.view, 'View') + '</div>' : ''; }
  A.pages.tagebuch = {
    build: function () { /* alles in update: Der Inhalt hängt nur an den Trades */ },
    update: function (out) {
      /* Aufgeklappte Einträge bleiben offen, wenn sich etwas ändert. */
      var open = Array.prototype.map.call(out.querySelectorAll('details[open][data-k]'), function (d) { return d.dataset.k; });
      /* Hunderte Trades auf einmal zu zeichnen dauert am Handy spürbar. Erst kommen so viele, wie auf den Schirm passen, mindestens aber die bisher gezeigten: Sonst spränge die Seite nach oben. */
      var had = out.querySelectorAll('[data-trades] > *').length;
      if (A.leave) A.leave();
      var page = A.DIARY.data().trades.length ? { portfolio: A.FOLIO, performance: A.PERF }[A.STATE.view] : null;
      out.innerHTML = views() + (page || A.DIARY).html();
      if (page) page.mount(out);
      var box = out.querySelector('[data-trades]');
      A.leave = box ? A.chunks(box, A.DIARY.list(), A.DIARY.row, { step: 40, first: Math.max(40, had) }) : null;
      Array.prototype.forEach.call(out.querySelectorAll('details[data-k]'), function (d) { d.open = open.indexOf(d.dataset.k) >= 0; });
    },
    head: function () {
      return { title: 'Trading Journal', sub: A.STATE.view === 'portfolio' ? 'What you own and how well it is diversified' : A.STATE.view === 'performance' ? 'Your single stocks compared with the market' : 'Buys and sells with the reasons behind them', right: '<button type="button" class="round' + (UI.phone.matches ? '' : ' wide') + '" data-act="trNew"' + (UI.phone.matches ? ' aria-label="Add trade"' : '') + '>' + icon('plus') + (UI.phone.matches ? '' : 'Add trade') + '</button>' };
    }
  };

  /* ── Makro, Backtest, Kombinationen ── */
  function show(view, box, d) {
    if (view === 'makro') { box.innerHTML = root.ScreenerMacro.html(d); root.ScreenerMacro.mount(box, d, root.ScreenerCharts); }
    else if (view === 'kombinationen') box.innerHTML = root.ScreenerCombos.html(d);
    else A.load('kandidaten').then(function (c) {
      if (A.STATE.view !== view) return;
      box.innerHTML = root.ScreenerStrategies.backtestHtml(d, ((c && c.setups) || []).filter(function (s) { return s.chosen; }).map(function (s) { return s.key; }));
      if (d) root.ScreenerStrategies.mountBacktest(box, d, root.ScreenerCharts);
    });
  }
  A.pages.analyse = {
    key: function () { return 'analyse-' + A.STATE.view; },
    build: function (out) {
      var view = A.STATE.view;
      out.innerHTML = (UI.phone.matches && A.EVAL.length > 1 ? '<div class="tools">' + UI.seg('analyse', A.EVAL.map(function (k) { return [k, A.ANALYSE[k].label]; }), view, 'Analysis') + '</div>' : '') + '<div data-page>' + A.wait() + '</div>';
      A.load(view).then(function (d) { if (A.STATE.view === view && out.dataset.key === 'analyse-' + view) show(view, out.querySelector('[data-page]'), d); });
    },
    head: function () { return { title: UI.phone.matches && A.EVAL.length > 1 ? 'Analysis' : A.ANALYSE[A.STATE.view].label }; }
  };
  doc.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-seg=analyse] > button, [data-seg=journal] > button'), name = b && b.parentNode.dataset.seg;
    if (!b || b.dataset.v === A.STATE.view) return;
    A.go(b.dataset.v, null, true);
    /* Die Umschaltung wird neu gezeichnet. Wer sie mit der Tastatur bedient, bleibt trotzdem auf ihr. */
    if (name === 'journal') { b = $('out').querySelector('[data-seg=journal] > [aria-checked=true]'); if (b) b.focus({ preventScroll: true }); }
  });
})(window);
