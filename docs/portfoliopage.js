/* Ansicht „Portfolio“ im Trading Journal: Ringdiagramm mit Umschaltung, Streuungswert, Prüfung einer weiteren Aktie und Korrelationsmatrix.
   Gerechnet und beschriftet wird in portfolio.js. Hier stehen die Zeitreihen, die je Position nachgeladen werden, und alles, was auf Eingaben reagiert. */
(function (root) {
  'use strict';
  var A = root.ScreenerApp, P = root.ScreenerPortfolio, I = root.ScreenerInfo, UI = root.ScreenerUI, esc = UI.esc, icon = UI.icon, doc = root.document;
  var KEY = 'screener-portfolio-etf';                                /* „0“: ohne ETFs. Bleibt im Browser, damit die Ansicht beim nächsten Mal gleich ist. */
  var DIM = 'holdings', PICK = '', SIZE = null, BOOK = null, REL = null, RETURNS = null, OUT = null, turn = 0;          /* PICK: geprüfte Aktie, SIZE: Kaufgröße in Prozent */

  function part(name) { return OUT && OUT.isConnected ? OUT.querySelector('[data-pf=' + name + ']') : null; }
  function returnsOf(ticker) { return A.detail(ticker).then(P.weekly); }

  function html() {
    var ctx = A.DIARY.ctx();
    var only = A.read(KEY) === '0', trades = A.DIARY.data().trades;
    BOOK = P.build(trades, ctx, only);
    /* Ohne ETFs gibt es nichts umzuschalten. Wer nur ETFs hat, bekommt sie immer zu sehen. */
    if (only && !BOOK.items.length && BOOK.funds) { only = false; BOOK = P.build(trades, ctx); }
    var h = '<div class="trpage pf">' + A.DIARY.hint(), n = BOOK.items.length, mix = BOOK.items.some(function (x) { return !x.fund; });
    if (!n) return h + '<div class="group"><div class="empty"><b>' + (BOOK.blind.length ? 'No holdings with a price' : 'No open positions') + '</b><p>' +
      (BOOK.blind.length ? 'The screener has no price for ' + esc(BOOK.blind.join(', ')) + '. It covers stocks from the S&amp;P 500 and two Vanguard funds and popular ETFs, but no crypto and no certificates.' : 'Everything in your journal has been sold. Record a purchase to see how your portfolio is split.') +
      '</p><button type="button" class="btn primary" data-act="trNew">Add trade</button></div></div></div>';
    if (BOOK.funds && mix) h += '<div class="pfseg pffunds">' + UI.seg('pfFunds', [['1', 'With ETFs'], ['0', 'Stocks only']], only ? '0' : '1', 'Holdings to include') + '</div>';
    return h + '<h2 class="gh">Allocation</h2><div class="pfseg">' + UI.seg('pfDim', P.DIMS, DIM, 'Split by') + '</div><div class="group" data-pf="split">' + P.splitHtml(BOOK, DIM, true) + '</div>' + P.blindHtml(BOOK) +
      '<h2 class="gh"><span>Diversification' + I.btn('pf_score') + '</span></h2><div data-pf="score"><div class="group">' + A.wait() + '</div></div>' +
      '<h2 class="gh"><span>Check a stock' + I.btn('pf_check') + '</span></h2><div class="group" data-pf="check">' + checkHtml() + '</div>' +
      (n > 1 ? '<div data-pf="matrix"><h2 class="gh">Correlation</h2><div class="group">' + A.wait() + '</div></div>' : '') +
      '<p class="gf">Prices' + (ctx.date ? ' as of ' + esc(ctx.date) : '') + ' from the daily run, converted to ' + esc(BOOK.cur) + ' at that run’s exchange rate. Country means the company’s headquarters' + (BOOK.funds && !only ? ', for an ETF the region it invests in' : '') + '. Correlations come from the weekly returns of the last two years, each in its own currency. They describe the past: in a crash most stocks fall together. Not investment advice.</p></div>';
  }

  /* Die Zeitreihen kommen je Aktie einzeln. Bis dahin steht die Aufteilung schon da. Wer inzwischen weitergeblättert oder etwas geändert hat, bekommt nichts Altes. */
  function mount(out) {
    OUT = out; REL = RETURNS = null;
    var my = ++turn;
    if (!BOOK || !BOOK.items.length) return;
    Promise.all(BOOK.items.map(function (x) { return returnsOf(x.ticker); })).then(function (list) {
      if (my !== turn || !part('score')) return;
      RETURNS = list;
      REL = P.relate(list, BOOK.items.map(function (x) { return x.inner; }));
      part('score').innerHTML = P.scoreHtml(BOOK, REL);
      var m = part('matrix'), t = P.matrixHtml(BOOK, REL);
      if (m) m.innerHTML = t ? '<h2 class="gh"><span>Correlation' + I.btn('pf_corr') + '</span></h2>' + t : '';
      drawCheck();
    });
  }

  /* ── Eine Aktie prüfen ── */
  function size() { return SIZE || P.usualShare(BOOK.items.length); }
  function checkHtml() {
    var r = PICK && A.get(PICK);
    if (!r) return '<button type="button" class="item blue" data-act="pfPick">' + icon('suche') + '<span class="im">Choose a stock or ETF<small>Find out whether it would diversify or concentrate your portfolio</small></span></button>';
    return '<div class="item"><span class="im"><button type="button" class="mklink" data-t="' + esc(r.ticker) + '"><b>' + esc(r.ticker) + '</b></button><small>' + esc(r.name) + '</small></span><button type="button" class="btn" data-act="pfPick">Change</button></div>' +
      '<div class="pfsize"><span>Share after the purchase</span>' + UI.seg('pfSize', P.SHARES.map(function (s) { return [String(s), s + '%']; }), String(size()), 'Share after the purchase') + '</div><div data-pf="verdict">' + A.wait() + '</div>';
  }
  function drawCheck() {
    var box = part('verdict'), r = PICK && A.get(PICK), my = turn, book = BOOK;
    if (!box || !r || !RETURNS) return;
    returnsOf(r.ticker).then(function (own) {
      if (my !== turn || !box.isConnected) return;
      box.innerHTML = P.checkHtml(P.check(book, RETURNS, r, own, size() / 100), book);
    });
  }
  A.acts.pfPick = function () {
    A.pickStock({ single: true, title: 'Check a stock', pick: function (r) {
      PICK = r.ticker;
      var box = part('check');
      if (!box) return;
      box.innerHTML = checkHtml();
      drawCheck();
    } });
  };

  /* ── Umschalten, Zeigen und Antippen ── */
  /* Mit oder ohne ETFs ändert alles auf der Seite, deshalb wird sie neu gezeichnet. Bildausschnitt und Fokus bleiben. */
  function funds(v) {
    var y = A.scroller().scrollTop;
    A.write(KEY, v);
    A.render();
    A.scroller().scrollTop = y;
    var on = doc.querySelector('[data-seg=pfFunds] > [aria-checked=true]');
    if (on) on.focus({ preventScroll: true });
  }
  function light(i) {
    var box = part('split'), svg = box && box.querySelector('.pie');
    if (!svg) return;
    svg.classList.toggle('dim', i !== null);
    Array.prototype.forEach.call(box.querySelectorAll('[data-i]'), function (e) { e.classList.toggle('on', i !== null && +e.dataset.i === i); });
    box.querySelector('[data-mid]').innerHTML = P.midHtml(BOOK, DIM, i);
  }
  function pair(td) {
    var line = OUT.querySelector('[data-pair]');
    Array.prototype.forEach.call(OUT.querySelectorAll('.pfmat td.on'), function (x) { x.classList.remove('on'); });
    if (td) td.classList.add('on');
    if (line && REL) line.innerHTML = td ? P.pairHtml(BOOK, REL, +td.dataset.a, +td.dataset.b) : P.pairHtml(BOOK, REL, null);
  }
  function inside(ev, sel) { return OUT && ev.target.closest && OUT.contains(ev.target) ? ev.target.closest(sel) : null; }
  doc.addEventListener('click', function (ev) {
    var b = inside(ev, '[data-seg=pfDim] > button, [data-seg=pfFunds] > button, [data-seg=pfSize] > button, .pie [data-i], .pfmat td[data-a]');
    if (!b) { if (inside(ev, '.pfpie')) light(null); return; }
    if (b.dataset.v) {
      if (b.parentNode.dataset.seg === 'pfFunds') { funds(b.dataset.v); return; }
      UI.segSet(b.parentNode, b.dataset.v);
      if (b.parentNode.dataset.seg === 'pfSize') { SIZE = +b.dataset.v; drawCheck(); return; }
      DIM = b.dataset.v;
      part('split').innerHTML = P.splitHtml(BOOK, DIM, true);
    } else if (b.dataset.i !== undefined) light(+b.dataset.i);
    else pair(b);
  });
  /* Maus und Tastatur: Zeigen hebt hervor, Verlassen nimmt es zurück. Am Handy bleibt stehen, was angetippt wurde. */
  function over(ev) {
    if (ev.pointerType && ev.pointerType !== 'mouse') return;
    var b = inside(ev, '.pfsplit [data-i]'), td = inside(ev, '.pfmat td[data-a]');
    if (b) light(+b.dataset.i);
    else if (td) pair(td);
  }
  function gone(ev) {
    if (ev.pointerType && ev.pointerType !== 'mouse') return;
    var a = inside(ev, '.pfsplit'), m = inside(ev, '.pfmat'), to = ev.relatedTarget;
    if (a && !(to && a.contains(to) && to.closest('[data-i]'))) light(null);
    if (m && !(to && m.contains(to) && to.closest('td[data-a]'))) pair(null);
  }
  doc.addEventListener('pointerover', over);
  doc.addEventListener('pointerout', gone);
  doc.addEventListener('focusin', function (ev) { if (ev.target.matches(':focus-visible')) over(ev); });
  doc.addEventListener('focusout', gone);

  A.FOLIO = { html: html, mount: mount };
})(window);
