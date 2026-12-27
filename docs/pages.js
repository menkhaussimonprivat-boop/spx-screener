/* Bereiche „Tagebuch“ und „Analyse“. Den Inhalt liefern diary.js, macro.js, strategies.js und combos.js, hier steht nur, wie er in die Seite kommt. */
(function (root) {
  'use strict';
  var A = root.ScreenerApp, L = root.ScreenerLogic, UI = root.ScreenerUI, icon = UI.icon, doc = root.document;

  /* ── Tagebuch ── */
  A.DIARY = root.ScreenerDiary.create({
    ui: UI, store: A.TS, rows: function () { return A.ROWS; }, rowOf: function (s) { return A.BY[A.resolve(s)] || null; }, signed: function () { return A.signedIn(); }, canSign: !!root.SCREENER_FIREBASE,
    dateText: function () { return A.META && A.META.data_date ? A.deDate(A.META.data_date) : ''; }, pick: function (o) { A.pickStock(o); },
    touch: function () { if (A.KONTO) A.KONTO.touch(); }, changed: function () { A.diaryChanged(); },
    lists: function (fn) { A.wlUpdate(fn); A.wlAlign(); A.listsChanged(); }
  });
  A.diaryChanged = function () {
    if (!A.META) return;
    if (A.area() === 'tagebuch') { var y = A.scroller().scrollTop; A.render(); A.scroller().scrollTop = y; }
    A.stockTrades();
  };
  ['trNew', 'trEdit', 'trDelete', 'trExport', 'trImport', 'trFilter'].forEach(function (a) { A.acts[a] = function (b) { A.DIARY.act(a, b); }; });
  A.pages.tagebuch = {
    build: function () { /* alles in update: Der Inhalt hängt nur an den Trades */ },
    update: function (out) {
      /* Aufgeklappte Einträge bleiben offen, wenn sich etwas ändert. */
      var open = Array.prototype.map.call(out.querySelectorAll('details[open][data-k]'), function (d) { return d.dataset.k; });
      out.innerHTML = A.DIARY.html();
      Array.prototype.forEach.call(out.querySelectorAll('details[data-k]'), function (d) { d.open = open.indexOf(d.dataset.k) >= 0; });
    },
    head: function () {
      return { title: 'Tagebuch', sub: 'Käufe und Verkäufe mit den Gründen dahinter', right: '<button type="button" class="round' + (UI.phone.matches ? '' : ' wide') + '" data-act="trNew"' + (UI.phone.matches ? ' aria-label="Trade eintragen"' : '') + '>' + icon('plus') + (UI.phone.matches ? '' : 'Trade eintragen') + '</button>' };
    }
  };

  /* ── Analyse: Marktlage, Backtest, Kombinationen ── */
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
      out.innerHTML = (UI.phone.matches ? '<div class="tools">' + UI.seg('analyse', Object.keys(A.ANALYSE).map(function (k) { return [k, A.ANALYSE[k].label]; }), view, 'Analyse') + '</div>' : '') + '<div data-page>' + A.wait() + '</div>';
      A.load(view).then(function (d) { if (A.STATE.view === view && out.dataset.key === 'analyse-' + view) show(view, out.querySelector('[data-page]'), d); });
    },
    head: function () { return { title: UI.phone.matches ? 'Analyse' : A.ANALYSE[A.STATE.view].label }; }
  };
  doc.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-seg=analyse] > button');
    if (b && b.dataset.v !== A.STATE.view) A.go(b.dataset.v);
  });
})(window);
