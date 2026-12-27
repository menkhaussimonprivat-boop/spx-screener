/* Aktienseite als Fenster über der Liste. Den Inhalt der Abschnitte liefert stock.js, hier stehen Kopf, Knöpfe und der Verlauf:
   Jede Aktie ist ein eigener Schritt. Wer aus der Vergleichsgruppe eine andere öffnet, kommt mit Zurück wieder zur vorigen, an dieselbe Stelle. */
(function (root) {
  'use strict';
  var A = root.ScreenerApp, L = root.ScreenerLogic, S = root.ScreenerStock, W = root.ScreenerWatchlists, UI = root.ScreenerUI, esc = UI.esc, icon = UI.icon, $ = A.$, doc = root.document;
  var STATE_SIGNALS = { rsi_w_os: 1, u_sma200w: 1, u_sma50w: 1, u_sma100d: 1 };         /* gelten, solange die Bedingung stimmt, und haben kein Datum */
  var OPENED = [], CACHE = Object.create(null), spy = null;                                 /* OPENED: offene Aktien übereinander, { r, y } */

  function dialog() { return $('detail'); }
  function now() { return OPENED[OPENED.length - 1] || null; }
  /* Zeitreihen einer Aktie: erst beim Öffnen geladen, danach für diesen Besuch gemerkt. */
  function load(t) {
    if (root.__DETAIL__) return Promise.resolve(root.__DETAIL__[t] || null);
    if (!A.META.n_detail) return Promise.resolve(null);
    return CACHE[t] || (CACHE[t] = fetch('data/detail/' + encodeURIComponent(L.fileKey(t)) + '.json', { cache: 'no-cache' }).then(function (res) { return res.ok ? res.json() : null; }).catch(function () { delete CACHE[t]; return null; }));
  }
  /* Das Charting-Tool für den Mac läuft auf dem Rechner des Nutzers. Seine Portnummer merkt sich der Browser beim ersten Sprung von dort hierher. */
  function port() { var p = A.read('screener-charts'); return /^\d{4,5}$/.test(p || '') ? p : ''; }
  function ctxOf(r) { return { L: L, META: A.META, esc: esc, deDate: A.deDate, rows: A.ROWS, pins: function (days) { return A.DIARY.pins(L.yahooSymbol(r.ticker), days); } }; }

  function signalsHtml(r) {
    if (!(r.signals || []).length) return '<p class="note">Kein Signal aktiv.</p>';
    return '<ul class="siglist">' + A.META.signals.filter(function (s) { return r.signals.indexOf(s.code) >= 0; }).map(function (s) {
      return '<li><i class="' + (A.FAM[s.group] || '') + '"></i><span>' + esc(s.label) + ((r.new_sig || []).indexOf(s.code) >= 0 ? ' <b class="new">neu</b>' : '') + '</span><em>' + esc(STATE_SIGNALS[s.code] ? 'aktuell' : L.ageText((r.sig_age || {})[s.code], /_w$/.test(s.code))) + '</em></li>';
    }).join('') + '</ul>';
  }
  /* Regeln aus dem Backtest, die bei dieser Aktie in den letzten 30 Handelstagen ausgelöst haben */
  function rulesHtml(r) {
    var seen = Object.create(null), list = (r.hits || []).filter(function (h) { if (seen[h.key]) return false; seen[h.key] = 1; return true; });
    if (!list.length) return '';
    return '<h4>Ausgelöste Regeln</h4><ul class="siglist">' + list.slice(0, 8).map(function (h) {
      var rule = A.INDEX.byKey[h.key] || {};
      return '<li><span>' + esc(A.NAMES.rule(h.key)) + '<small>' + esc(rule.verdict_label ? 'Im Backtest: ' + rule.verdict_label : '') + '</small></span><em>' + esc(h.ago === 0 ? A.deDate(h.date, true) : h.ago === 1 ? 'vor 1 Handelstag' : 'vor ' + h.ago + ' Handelstagen') + '</em></li>';
    }).join('') + '</ul>';
  }
  function similarHtml(r) { return L.radarValues(r).some(function (v) { return v !== null; }) ? '<button type="button" class="btn" data-act="dSimilar">' + icon('netz') + 'Aktien mit ähnlichem Profil</button>' : ''; }
  function notesHtml(r) {
    var h = '';
    if ((r.notes || []).length) h += '<h4>Hinweise zu den Daten</h4><ul class="siglist">' + r.notes.map(function (n) { return '<li><span>' + esc(n) + '</span></li>'; }).join('') + '</ul>';
    h += '<p class="note">Kurse vom ' + esc(A.deDate(r.date)) + (r.fy_end ? ', letzter Jahresabschluss zum ' + esc(A.deDate(r.fy_end)) : '') + (r.est_date ? ', Schätzungen abgerufen am ' + esc(A.deDate(r.est_date)) : '') + '. Bilanzdaten: ' +
      (r.src === 'yahoo' ? 'Yahoo Finance (höchstens vier Jahre)' : r.src === 'sec' || !r.src && L.ctryOf(r) === 'US' ? 'SEC EDGAR' : 'noch keine') + '. Kurse, Dividenden, Schätzungen und Kursziele: Yahoo Finance.</p>';
    if (!A.META.demo) h += '<div class="links"><a href="' + tv(r) + '" target="_blank" rel="noopener">In TradingView öffnen</a><a href="' + yf(r) + '" target="_blank" rel="noopener">Bei Yahoo Finance öffnen</a></div>';
    return h;
  }
  function tv(r) { return 'https://www.tradingview.com/chart/?symbol=' + encodeURIComponent(L.tvSymbol(r.ticker)); }
  function yf(r) { return 'https://finance.yahoo.com/quote/' + encodeURIComponent(L.yahooSymbol(r.ticker)); }
  function chart(r) { return 'chart/#aktie=' + encodeURIComponent(L.yahooSymbol(r.ticker)); }

  function listLabel(t) { var n = A.inLists(t); return n ? (n === 1 ? 'In 1 Liste' : 'In ' + n + ' Listen') : 'Merken'; }
  function headHtml(r) {
    var where = [r.sector || '', L.ctryOf(r) === 'US' ? '' : 'Börse ' + L.countryName(L.ctryOf(r))].filter(Boolean).join(', ');
    return '<header class="d-bar"><button type="button" class="round" data-act="dBack" aria-label="' + (OPENED.length > 1 ? 'Zurück zu ' + esc(OPENED[OPENED.length - 2].r.ticker) : 'Schließen') + '">' + icon(OPENED.length > 1 || UI.phone.matches ? 'zurueck' : 'kreuz') + '</button>' +
      '<div class="d-t" aria-hidden="true"><b>' + esc(r.ticker) + '</b><span class="num">' + A.price(r) + '</span></div><button type="button" class="round" data-act="dMore" aria-label="Mehr" aria-haspopup="menu" aria-expanded="false">' + icon('mehr') + '</button></header>' +
      '<div class="d-hero"><div class="d-id"><h2 id="dTitle" tabindex="-1">' + esc(r.ticker) + '</h2><p>' + esc(r.name) + '</p>' + (where ? '<small>' + esc(where) + '</small>' : '') + '</div>' +
      '<div class="d-px"><span class="num">' + A.price(r) + '</span>' + A.pill(r.chg_1d, 1) + '</div>' +
      '<div class="d-act"><a class="btn" href="' + chart(r) + '"' + (UI.phone.matches ? '' : ' target="charting-online"') + '>' + icon('kerzen') + 'Chart</a><button type="button" class="btn" data-act="trNew" data-s="' + esc(r.ticker) + '">' + icon('tagebuch') + 'Trade</button>' +
      '<button type="button" class="btn" data-act="dList" id="dList" aria-haspopup="menu" aria-expanded="false">' + icon('merken') + '<span>' + listLabel(r.ticker) + '</span></button></div></div>' + S.nav();
  }
  function render(y) {
    var x = now(), r = x.r, d = dialog(), ctx = ctxOf(r);
    d.className = 'nodata';
    d.innerHTML = '<div class="d-in">' + headHtml(r) + '<div class="d-body">' + S.page(r, { signals: signalsHtml(r), rules: rulesHtml(r), similar: similarHtml(r), notes: notesHtml(r), trades: A.DIARY.stockHtml(L.yahooSymbol(r.ticker)) }, ctx) + '</div></div>';
    UI.show(d);
    d.scrollTop = y || 0;
    watch(d);
    load(r.ticker).then(function (det) {
      if (now() !== x || !d.open) return;
      S.mount(d, r, det, ctx);
      if (y) d.scrollTop = y;                                                                /* erst jetzt hat die Seite ihre volle Höhe */
    });
  }
  /* Kopf und Abschnittsleiste folgen dem Scrollen. */
  function watch(d) {
    if (spy) { spy.forEach(function (s) { s.disconnect(); }); spy = null; }
    if (!root.IntersectionObserver) return;
    var bar = d.querySelector('.d-bar'), nav = d.querySelector('.snav'), seen = Object.create(null), a;
    a = new root.IntersectionObserver(function (es) { bar.classList.toggle('on', !es[es.length - 1].isIntersecting); }, { root: d, rootMargin: (UI.phone.matches ? -54 : -28) + 'px 0px 0px 0px' });
    a.observe(d.querySelector('.d-hero h2'));
    var b = new root.IntersectionObserver(function (es) {
      es.forEach(function (e) { seen[e.target.id] = e.isIntersecting; });
      var first = S.SECTIONS.filter(function (s) { return seen[s[0]]; })[0];
      if (!first) return;
      Array.prototype.forEach.call(nav.children, function (c) {
        var on = c.dataset.go === first[0];
        if (on && c.getAttribute('aria-current') !== 'true') nav.scrollTo({ left: c.offsetLeft - nav.clientWidth / 2 + c.offsetWidth / 2, behavior: UI.calm() ? 'auto' : 'smooth' });
        if (on) c.setAttribute('aria-current', 'true'); else c.removeAttribute('aria-current');
      });
    }, { root: d, rootMargin: '-112px 0px -55% 0px' });
    S.SECTIONS.forEach(function (s) { var e = d.querySelector('#' + s[0]); if (e) b.observe(e); });
    spy = [a, b];
  }

  A.layerStock = function (ticker) {
    var r = A.BY[W.normTicker(ticker)] || A.BY[A.resolve(ticker)];
    if (!r) return null;
    if (now()) now().y = dialog().scrollTop;
    OPENED.push({ r: r, y: 0 });
    render(0);
    doc.querySelector('#dTitle').focus({ preventScroll: true });
    return { k: 'aktie', id: r.ticker, close: function (instant) {
      OPENED.pop();
      if (now()) { render(now().y); return; }
      if (spy) { spy.forEach(function (s) { s.disconnect(); }); spy = null; }
      UI.hide(dialog(), instant, function () { if (!now()) dialog().innerHTML = ''; });
    } };
  };
  A.open = function (ticker) {
    var top = UI.top();
    if (top && top.k === 'aktie' && now() && now().r.ticker === ticker) { dialog().scrollTo({ top: 0, behavior: UI.calm() ? 'auto' : 'smooth' }); return; }
    var layer = A.layerStock(ticker);
    if (layer) UI.push(layer, '#aktie=' + encodeURIComponent(L.yahooSymbol(layer.id)));
  };
  UI.guard(dialog(), function (already) { if (already) { if (OPENED.length) UI.popAll(); } else UI.pop(); });
  dialog().addEventListener('click', function (ev) {
    if (ev.target === dialog()) { UI.pop(null, OPENED.length); return; }                      /* neben das Fenster getippt */
    var b = ev.target.closest('[data-go]'), s = b && dialog().querySelector('#' + b.dataset.go);
    if (s) s.scrollIntoView({ block: 'start', behavior: UI.calm() ? 'auto' : 'smooth' });
  });
  A.acts.dBack = function () { UI.pop(); };
  A.acts.dSimilar = function () { A.similar(now().r); };
  A.acts.dList = function (b) { A.stockLists(b, now().r.ticker); };
  A.acts.dMore = function (b) {
    var r = now().r, items = [{ label: 'Aktien mit ähnlichem Profil', icon: 'netz', act: function () { A.similar(r); } }, { label: 'Trade eintragen', icon: 'tagebuch', act: function () { A.DIARY.open(r.ticker); } }, '-', { label: 'Chart mit Zeichnungen', icon: 'kerzen', act: function () { root.open(chart(r), 'charting-online'); } }];
    if (port()) items.push({ label: 'Chart auf dem Mac', detail: 'Das Charting-Tool muss dort laufen', icon: 'kerzen', act: function () { root.open('http://localhost:' + port() + '/#aktie=' + encodeURIComponent(L.yahooSymbol(r.ticker)), 'charting'); } });
    if (!A.META.demo) items.push({ label: 'TradingView', icon: 'raus', act: function () { root.open(tv(r), '_blank', 'noopener'); } }, { label: 'Yahoo Finance', icon: 'raus', act: function () { root.open(yf(r), '_blank', 'noopener'); } });
    UI.menu(b, items, { right: true });
  };

  /* Listen haben sich geändert: nur der Knopf im Kopf hängt davon ab. */
  A.stockChanged = function () { var b = $('dList'); if (b && now()) b.querySelector('span').textContent = listLabel(now().r.ticker); };
  /* Trades haben sich geändert: der Abschnitt mit den eigenen Trades und die Marken im Kursdiagramm */
  A.stockTrades = function () {
    var x = now(), box = $('dTrades');
    if (!x || !box) return;
    box.innerHTML = A.DIARY.stockHtml(L.yahooSymbol(x.r.ticker));
    load(x.r.ticker).then(function (det) { if (det && now() === x) S.repin(dialog(), x.r, det, ctxOf(x.r)); });
  };
})(window);
