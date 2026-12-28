/* Aktienseite als Fenster über der Liste. Den Inhalt der Abschnitte liefert stock.js, hier stehen Kopf, Knöpfe und der Verlauf:
   Jede Aktie ist ein eigener Schritt. Wer aus der Vergleichsgruppe eine andere öffnet, kommt mit Zurück wieder zur vorigen, an dieselbe Stelle. */
(function (root) {
  'use strict';
  var A = root.ScreenerApp, L = root.ScreenerLogic, S = root.ScreenerStock, W = root.ScreenerWatchlists, UI = root.ScreenerUI, esc = UI.esc, icon = UI.icon, $ = A.$, doc = root.document;
  var STATE_SIGNALS = { rsi_w_os: 1, u_sma200w: 1, u_sma50w: 1, u_sma100d: 1 };         /* gelten, solange die Bedingung stimmt, und haben kein Datum */
  var OPENED = [], CACHE = Object.create(null), spy = null;                                 /* OPENED: offene Aktien übereinander, { r, y, seq, sec } */

  function dialog() { return $('detail'); }
  function now() { return OPENED[OPENED.length - 1] || null; }
  /* Zeitreihen einer Aktie: erst beim Öffnen geladen, danach für diesen Besuch gemerkt. */
  function load(t) {
    if (root.__DETAIL__) return Promise.resolve(root.__DETAIL__[t] || null);
    if (!A.META.n_detail) return Promise.resolve(null);
    return CACHE[t] || (CACHE[t] = fetch('data/detail/' + encodeURIComponent(L.fileKey(t)) + '.json', { cache: 'no-cache' }).then(function (res) { return res.ok ? res.json() : null; }).catch(function () { delete CACHE[t]; return null; }));
  }
  A.detail = load;                                                   /* auch das Portfolio rechnet mit diesen Zeitreihen */
  /* Das Charting-Tool für den Mac läuft auf dem Rechner des Nutzers. Seine Portnummer merkt sich der Browser beim ersten Sprung von dort hierher. */
  function port() { var p = A.read('screener-charts'); return /^\d{4,5}$/.test(p || '') ? p : ''; }
  function ctxOf(r) { return { L: L, META: A.META, esc: esc, date: A.date, rows: A.ROWS, pins: function (days) { return A.DIARY.pins(L.yahooSymbol(r.ticker), days); } }; }

  function signalsHtml(r) {
    if (!(r.signals || []).length) return '<p class="note">No active signal.</p>';
    return '<ul class="siglist">' + A.META.signals.filter(function (s) { return r.signals.indexOf(s.code) >= 0; }).map(function (s) {
      return '<li><i class="' + (A.FAM[s.group] || '') + '"></i><span>' + esc(s.label) + ((r.new_sig || []).indexOf(s.code) >= 0 ? ' <b class="new">new</b>' : '') + '</span><em>' + esc(STATE_SIGNALS[s.code] ? 'now' : L.ageText((r.sig_age || {})[s.code], /_w$/.test(s.code))) + '</em></li>';
    }).join('') + '</ul>';
  }
  /* Regeln aus dem Backtest, die bei dieser Aktie in den letzten 30 Handelstagen ausgelöst haben */
  function rulesHtml(r) {
    var seen = Object.create(null), list = (r.hits || []).filter(function (h) { if (seen[h.key]) return false; seen[h.key] = 1; return true; });
    if (!list.length) return '';
    return '<h4>Triggered rules</h4><ul class="siglist">' + list.slice(0, 8).map(function (h) {
      var rule = A.INDEX.byKey[h.key] || {};
      return '<li><span>' + esc(A.NAMES.rule(h.key)) + '<small>' + esc(rule.verdict_label ? 'In the backtest: ' + rule.verdict_label : '') + '</small></span><em>' + esc(h.ago === 0 ? A.date(h.date, true) : h.ago === 1 ? '1 trading day ago' : h.ago + ' trading days ago') + '</em></li>';
    }).join('') + '</ul>';
  }
  function similarHtml(r) { return L.radarValues(r).some(function (v) { return v !== null; }) ? '<button type="button" class="btn" data-act="dSimilar">' + icon('netz') + 'Stocks with a similar profile</button>' : ''; }
  function notesHtml(r) {
    if (fund(r)) return '<p class="note">Prices as of ' + esc(A.date(r.date)) + ', from Yahoo Finance.</p>' + linksHtml(r);
    var h = '';
    if ((r.notes || []).length) h += '<h4>Notes on the data</h4><ul class="siglist">' + r.notes.map(function (n) { return '<li><span>' + esc(n) + '</span></li>'; }).join('') + '</ul>';
    h += '<p class="note">Prices as of ' + esc(A.date(r.date)) + (r.fy_end ? ', last annual report as of ' + esc(A.date(r.fy_end)) : '') + (r.est_date ? ', estimates retrieved on ' + esc(A.date(r.est_date)) : '') + '. Financial statements: ' +
      (r.src === 'yahoo' ? 'Yahoo Finance (four years at most)' : r.src === 'sec' || !r.src && L.ctryOf(r) === 'US' ? 'SEC EDGAR' : 'none yet') + '. Prices, dividends, estimates and price targets: Yahoo Finance.</p>';
    return h + linksHtml(r);
  }
  function linksHtml(r) {
    return A.META.demo ? '' : '<div class="links"><a href="' + tv(r) + '" target="_blank" rel="noopener">Open in TradingView</a><a href="' + yf(r) + '" target="_blank" rel="noopener">Open in Yahoo Finance</a></div>';
  }
  function tv(r) { return 'https://www.tradingview.com/chart/?symbol=' + encodeURIComponent(L.tvSymbol(r.ticker)); }
  function yf(r) { return 'https://finance.yahoo.com/quote/' + encodeURIComponent(L.yahooSymbol(r.ticker)); }
  function chart(r) { return 'chart/#aktie=' + encodeURIComponent(L.yahooSymbol(r.ticker)); }

  /* ── Blättern ──
     seq = { name, list }: die Reihe, aus der die Aktie geöffnet wurde. Der Tab merkt sie sich, damit das Blättern auch nach dem Neuladen und
     nach einem Abstecher in den Chart weitergeht. Ohne sie gilt die erste eigene Liste, in der die Aktie steht. */
  var SEQ = 'screener-folge';
  function keepSeq(seq) { try { root.sessionStorage.setItem(SEQ, JSON.stringify(seq)); } catch (e) { /* dann eben ohne */ } }
  /* Eine Zweitnotierung öffnet die Seite ihrer Heimatbörse. In der Reihe steht deshalb gleich diese, sonst fände das Blättern seine Stelle nicht wieder. */
  function pages(seq) {
    var seen = Object.create(null);
    return { name: seq.name, list: seq.list.map(function (t) { var r = A.pageOf(t); return r ? r.ticker : ''; }).filter(function (t) { if (!t || seen[t]) return false; seen[t] = 1; return true; }) };
  }
  A.forgetSeq = function () { try { root.sessionStorage.removeItem(SEQ); } catch (e) { /* gesperrt */ } };          /* beim Abmelden: Es kann eine Liste des Kontos sein */
  function seqFor(t) {
    var s = null, k = W.normTicker(t);
    try { s = JSON.parse(root.sessionStorage.getItem(SEQ)); } catch (e) { /* unlesbar oder gesperrt */ }
    if (s && Array.isArray(s.list) && s.list.indexOf(t) >= 0) return s;
    var l = A.wlData().lists.filter(function (x) { return x.tickers.indexOf(k) >= 0; })[0], own = l && pages({ name: l.name, list: l.tickers });
    return own && own.list.length > 1 ? own : null;
  }
  function beside(x, n) { return x.seq ? x.seq.list[x.seq.list.indexOf(x.r.ticker) + n] || '' : ''; }
  function pagerHtml(x) {
    if (!x.seq) return '';
    var prev = beside(x, -1), next = beside(x, 1), where = A.int(x.seq.list.indexOf(x.r.ticker) + 1) + ' of ' + A.int(x.seq.list.length);
    return '<nav class="pager" aria-label="Browse “' + esc(x.seq.name) + '”"><button type="button" data-act="dPrev" aria-label="Previous stock' + (prev ? ': ' + esc(prev) : '') + '"' + (prev ? '' : ' disabled') + '>' + icon('zurueck') + '<span>' + esc(prev) + '</span></button>' +
      '<button type="button" class="where" data-act="dSeq" aria-haspopup="menu" aria-expanded="false"><b>' + esc(x.seq.name) + '</b><span class="num">' + where + '</span></button>' +
      '<button type="button" data-act="dNext" aria-label="Next stock' + (next ? ': ' + esc(next) : '') + '"' + (next ? '' : ' disabled') + '><span>' + esc(next) + '</span>' + icon('weiter') + '</button></nav>';
  }
  /* Eine andere Aktie der Reihe auf derselben Ebene: Zurück führt danach zur Liste und nicht durch alle durchgeblätterten Aktien.
     Der Abschnitt bleibt stehen, so lassen sich zum Beispiel die Bewertungen einer ganzen Liste nacheinander ansehen. */
  function flip(ticker, way) {
    var x = now(), top = UI.top(), r = A.pageOf(ticker), d = dialog(), on = d.querySelector('.snav [aria-current=true]'), key = d.contains(doc.activeElement) && doc.activeElement.dataset.act;
    if (!r || !x || !top || top.k !== 'aktie') return;
    x.sec = d.scrollTop > 240 && on ? on.dataset.go : '';
    x.r = r; x.y = 0;
    UI.rename(top, r.ticker, '#aktie=' + encodeURIComponent(L.yahooSymbol(r.ticker)));
    render(0);
    A.slide(d.querySelector('.d-body'), way);
    var b = key && d.querySelector('.pager [data-act=' + key + ']:not(:disabled)');
    (b || $('dTitle')).focus({ preventScroll: true });
  }
  function step(n) { var x = now(), t = x && beside(x, n); if (t) flip(t, n); }
  A.acts.dPrev = function () { step(-1); };
  A.acts.dNext = function () { step(1); };
  A.acts.dSeq = function (b) {
    var x = now(), all = x.seq.list, i = all.indexOf(x.r.ticker), from = all.length > 120 ? Math.max(0, i - 50) : 0;          /* sehr lange Reihen: der Ausschnitt um die gezeigte Aktie */
    UI.menu(b, all.slice(from, from + 120).map(function (t, k) { var r = A.get(t) || {}; return { label: t, detail: r.name || '', on: from + k === i, act: function () { flip(t, from + k > i ? 1 : -1); } }; }), { title: x.seq.name, right: !UI.phone.matches });
  };
  UI.swipe(dialog(), '.plot, .snav, .tablewrap, .scroll, .pager, input, textarea', function (n) { if (UI.top() && UI.top().k === 'aktie') step(n); });
  doc.addEventListener('keydown', function (ev) {
    if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight' || ev.defaultPrevented || ev.ctrlKey || ev.metaKey || ev.altKey || ev.shiftKey || !now() || !UI.top() || UI.top().k !== 'aktie') return;
    if (ev.target.closest && ev.target.closest('.plot, input, textarea, select, .seg, .menu, .radar')) return;        /* dort bewegen die Pfeiltasten etwas anderes */
    ev.preventDefault();
    step(ev.key === 'ArrowRight' ? 1 : -1);
  });

  function fund(r) { return r.kind === 'etf'; }
  function listLabel(t) { var n = A.inLists(t); return n ? (n === 1 ? 'In 1 list' : 'In ' + n + ' lists') : 'Save'; }
  function headHtml(r) {
    var where = fund(r) ? ['ETF', r.sector, r.region].join(', ') : [r.sector || '', L.ctryOf(r) === 'US' ? '' : 'Exchange ' + L.countryName(L.ctryOf(r))].filter(Boolean).join(', ');
    return '<header class="d-bar"><button type="button" class="round" data-act="dBack" aria-label="' + (OPENED.length > 1 ? 'Back to ' + esc(OPENED[OPENED.length - 2].r.ticker) : 'Close') + '">' + icon(OPENED.length > 1 || UI.phone.matches ? 'zurueck' : 'kreuz') + '</button>' +
      '<div class="d-t" aria-hidden="true"><b>' + esc(r.ticker) + '</b><span class="num">' + A.price(r) + '</span></div><div class="d-r">' + (UI.phone.matches ? '' : pagerHtml(now())) + '<button type="button" class="round" data-act="dMore" aria-label="More" aria-haspopup="menu" aria-expanded="false">' + icon('mehr') + '</button></div></header>' +
      '<div class="d-hero"><div class="d-id"><h2 id="dTitle" tabindex="-1">' + esc(r.ticker) + '</h2><p>' + esc(r.name) + '</p>' + (where ? '<small>' + esc(where) + '</small>' : '') + '</div>' +
      '<div class="d-px"><span class="num">' + A.price(r) + '</span>' + A.pill(r.chg_1d, 1) + '</div>' +
      '<div class="d-act"><a class="btn" href="' + chart(r) + '"' + (UI.phone.matches ? '' : ' target="charting-online"') + '>' + icon('kerzen') + 'Chart</a><button type="button" class="btn" data-act="trNew" data-s="' + esc(r.ticker) + '">' + icon('tagebuch') + 'Trade</button>' +
      '<button type="button" class="btn" data-act="dList" id="dList" aria-haspopup="menu" aria-expanded="false">' + icon('merken') + '<span>' + listLabel(r.ticker) + '</span></button></div></div>' + (fund(r) ? '' : S.nav());
  }
  function render(y) {
    var x = now(), r = x.r, d = dialog(), ctx = ctxOf(r);
    d.className = 'nodata';
    d.innerHTML = '<div class="d-in">' + headHtml(r) + '<div class="d-body">' + (fund(r) ? S.fundPage : S.page)(r, { signals: signalsHtml(r), rules: rulesHtml(r), similar: similarHtml(r), notes: notesHtml(r), trades: A.DIARY.stockHtml(L.yahooSymbol(r.ticker)) }, ctx) + '</div>' + (UI.phone.matches ? pagerHtml(x) : '') + '</div>';
    UI.show(d);
    place();
    watch(d);
    load(r.ticker).then(function (det) {
      if (now() !== x || !d.open) return;
      (fund(r) ? S.fundMount : S.mount)(d, r, det, ctx);
      if (y || x.sec) place();                                                               /* erst jetzt hat die Seite ihre volle Höhe */
      [1, -1].forEach(function (n) { var t = beside(x, n); if (t) load(t); });                /* die Nachbarn schon holen: So blättert es sich ohne Warten */
    });
    function place() {
      var s = x.sec && d.querySelector('#' + x.sec);
      if (s) s.scrollIntoView({ block: 'start', behavior: 'auto' }); else d.scrollTop = y || 0;
    }
  }
  /* Kopf und Abschnittsleiste folgen dem Scrollen. */
  function watch(d) {
    if (spy) { spy.forEach(function (s) { s.disconnect(); }); spy = null; }
    if (!root.IntersectionObserver) return;
    var bar = d.querySelector('.d-bar'), nav = d.querySelector('.snav'), seen = Object.create(null), a;
    a = new root.IntersectionObserver(function (es) { bar.classList.toggle('on', !es[es.length - 1].isIntersecting); }, { root: d, rootMargin: (UI.phone.matches ? -54 : -28) + 'px 0px 0px 0px' });
    a.observe(d.querySelector('.d-hero h2'));
    if (!nav) { spy = [a]; return; }                                                          /* die Seite eines ETFs ist zu kurz für Abschnitte */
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

  /* seq: die Reihe zum Blättern; false = keine, ohne Angabe die gemerkte */
  A.layerStock = function (ticker, seq) {
    var r = A.pageOf(ticker);
    if (!r) return null;
    if (now()) { now().y = dialog().scrollTop; now().sec = ''; }
    if (seq) keepSeq(seq = pages(seq));
    OPENED.push({ r: r, y: 0, seq: seq === false ? null : seq || seqFor(r.ticker) });
    render(0);
    doc.querySelector('#dTitle').focus({ preventScroll: true });
    return { k: 'aktie', id: r.ticker, close: function (instant) {
      OPENED.pop();
      if (now()) { render(now().y); return; }
      if (spy) { spy.forEach(function (s) { s.disconnect(); }); spy = null; }
      UI.hide(dialog(), instant, function () { if (!now()) dialog().innerHTML = ''; });
    } };
  };
  A.open = function (ticker, seq) {
    var top = UI.top();
    if (top && top.k === 'aktie' && now() && now().r.ticker === ticker) { dialog().scrollTo({ top: 0, behavior: UI.calm() ? 'auto' : 'smooth' }); return; }
    var layer = A.layerStock(ticker, seq);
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
    var r = now().r, items = (fund(r) ? [] : [{ label: 'Stocks with a similar profile', icon: 'netz', act: function () { A.similar(r); } }]).concat([{ label: 'Add trade', icon: 'tagebuch', act: function () { A.DIARY.open(r.ticker); } }, '-', { label: 'Chart with drawings', icon: 'kerzen', act: function () { if (UI.phone.matches) root.location.href = chart(r); else root.open(chart(r), 'charting-online'); } }]);
    if (port()) items.push({ label: 'Chart on the Mac', detail: 'The charting tool has to be running there', icon: 'kerzen', act: function () { root.open('http://localhost:' + port() + '/#aktie=' + encodeURIComponent(L.yahooSymbol(r.ticker)), 'charting'); } });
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
