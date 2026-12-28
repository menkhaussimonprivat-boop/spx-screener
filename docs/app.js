/* Kern des Dashboards: gemeinsamer Zustand, Navigation, Kopfzeile, Adresszeile und Start.
   Die Bereiche melden sich hier an: stocks.js (Aktien), finder.js (Kandidaten), netpage.js (Spinnennetz), lists.js (Watchlists),
   detail.js (Aktienseite), pages.js (Trading Journal und Makro), konto.js (Konto). Alle teilen sich das Objekt ScreenerApp. */
(function (root) {
  'use strict';
  var doc = root.document, L = root.ScreenerLogic, I = root.ScreenerInfo, W = root.ScreenerWatchlists, F = root.ScreenerSavedFilters, T = root.ScreenerTrades,
    C = root.ScreenerChartData, Q = root.ScreenerSearches, N = root.ScreenerNet, UI = root.ScreenerUI, esc = UI.esc, icon = UI.icon;

  var A = root.ScreenerApp = {
    META: null, ROWS: [], BY: Object.create(null), INDEX: Q.attach([], null), NAMES: null, hitsReady: false,
    pages: {}, acts: {}, STORAGE: null, KONTO: null, DIARY: null
  };
  try { A.STORAGE = root.localStorage; } catch (e) { /* ohne Speicher weiterarbeiten */ }
  A.WS = W.createStore(A.STORAGE);
  A.FS = F.createStore(A.STORAGE);
  A.TS = T.createStore(A.STORAGE);
  A.CS = C.createStore(A.STORAGE);
  function $(id) { return doc.getElementById(id); }
  A.$ = $;
  function read(key) { try { return A.STORAGE && A.STORAGE.getItem(key); } catch (e) { return null; } }
  function write(key, text) { try { A.STORAGE.setItem(key, text); } catch (e) { /* Speicher nicht verfügbar */ } }
  A.read = read; A.write = write;

  /* ── Bereiche ──
     Am Handy fünf Reiter, am Rechner die Seitenleiste. „view“ ist die Ansicht in der Adresszeile (#ansicht=…); alte Links gelten weiter. */
  /* Zurzeit nicht zu sehen, aber nicht gelöscht: Code, Daten und Tests dieser Ansichten bleiben. Zum Zurückholen genügt es, sie hier zu streichen.
     Der Wert ist die Ansicht, zu der alte Links und Lesezeichen so lange führen. */
  var HIDDEN = { vh: 'signale', backtest: 'makro', kombinationen: 'makro' };
  A.shown = function (view) { return !HIDDEN[view]; };
  var ANALYSE = { makro: { label: 'Macro', icon: 'makro' }, backtest: { label: 'Backtest', icon: 'backtest' }, kombinationen: { label: 'Combinations', icon: 'kombinationen' } };
  /* Ist nur eine Auswertung zu sehen, heißt der Bereich wie sie und braucht keine Umschaltung. Bei mehreren heißt er „Analyse“. */
  var EVAL = Object.keys(ANALYSE).filter(A.shown), ONLY = EVAL.length === 1 ? ANALYSE[EVAL[0]] : null;
  A.ANALYSE = ANALYSE; A.EVAL = EVAL;
  var AREAS = [
    { key: 'kandidaten', label: 'Candidates', icon: 'kandidaten', views: ['kandidaten'] },
    { key: 'aktien', label: 'Stocks', icon: 'aktien', views: ['signale', 'bewertung', 'qualitaet', 'vh', 'technik'] },
    { key: 'netz', label: 'Spider chart', icon: 'netz', views: ['netz'] },
    { key: 'tagebuch', label: 'Trading Journal', prefix: 'Trading ', icon: 'tagebuch', views: ['tagebuch', 'portfolio', 'performance'] },
    { key: 'analyse', label: ONLY ? ONLY.label : 'Analysis', icon: ONLY ? ONLY.icon : 'analyse', views: ['makro', 'backtest', 'kombinationen'] }
  ];
  function areaOf(view) { return AREAS.filter(function (a) { return a.views.indexOf(view) >= 0; })[0] || null; }
  A.area = function () { return areaOf(A.STATE.view).key; };
  var LAST = { aktien: 'signale', tagebuch: 'tagebuch', analyse: 'makro' };                    /* zuletzt benutzte Ansicht je Reiter */

  /* ── Zustand und Adresszeile ── */
  function hashPart(name) { var m = new RegExp('(?:^|[#&])' + name + '=([^&]*)').exec(root.location.hash); if (!m) return null; try { return decodeURIComponent(m[1]); } catch (e) { return ''; } }
  /* Teil der Adresse, der Filter und Ansicht beschreibt. aktie, trade und charts sind Sprungziele und zählen nicht dazu. */
  function stateHash() { return root.location.hash.replace(/^#/, '').split('&').filter(function (p) { return p && !/^(aktie|trade|charts)=/.test(p); }).join('&'); }
  A.hashPart = hashPart;
  A.TOUCHED = !!stateHash();       /* Der Nutzer hat auf dieser Seite schon etwas eingestellt: Dann ändert ein Abgleich die Anzeige nicht mehr unter seinen Händen. */
  A.NET = null;
  function setState(s) {
    if (!areaOf(s.view)) s.view = 'signale';
    if (HIDDEN[s.view]) { s.view = HIDDEN[s.view]; s.sortKey = null; }                       /* die Sortierung gehörte zu ihren Spalten */
    /* Im Bereich Spinnennetz beschreibt der Filter das Netz. Die Aktienliste behält ihren eigenen. */
    if (s.view === 'netz') { if (L.encodeState({ filter: s.filter })) A.NET = s.filter; s.filter = (A.STATE && A.STATE.filter) || Q.filter(); }
    A.STATE = s;
    remember();
  }
  A.setState = setState;
  function remember() { var a = areaOf(A.STATE.view); if (a && LAST[a.key]) LAST[a.key] = A.STATE.view; }
  /* In die Adresse kommt nur, was zur sichtbaren Ansicht gehört: bei den Kandidaten die Suche, bei den Aktien Filter, Liste und Sortierung.
     Den Rest kennt der Speicher des Browsers, address() ergänzt ihn beim Öffnen. */
  function encoded() {
    var s = A.STATE, area = areaOf(s.view).key;
    if (area === 'netz') return L.encodeState({ filter: A.NET || Q.filter(), view: 'netz' });
    /* Ohne Filter bliebe die Adresse hier leer, und eine leere Adresse führt beim ersten Besuch zu den Kandidaten. */
    if (area === 'aktien') return L.encodeState({ filter: s.filter, view: s.view, watch: s.watch, sortKey: s.sortKey, sortDir: s.sortDir }) || 'ansicht=signale';
    return L.encodeState({ filter: Q.filter(), view: s.view, search: area === 'kandidaten' ? s.search : '' });
  }
  function address(h) {
    var s = L.decodeState(h), old = A.STATE, area = (areaOf(s.view) || AREAS[1]).key;
    if (old && area !== 'aktien') {
      if (area !== 'netz' && !L.encodeState({ filter: s.filter })) s.filter = old.filter;
      if (!s.watch) s.watch = old.watch;
      if (!s.sortKey) { s.sortKey = old.sortKey; s.sortDir = old.sortDir; }
    }
    if (old && area !== 'kandidaten') s.search = old.search;
    setState(s);
  }
  (function () {
    var net = read('screener-netz'), saved = read('screener-state'), h = stateHash();
    A.NET = net ? L.decodeState(net).filter : Q.filter({ net: N.PRESETS[0].net.slice() });
    if (h) { A.STATE = saved ? L.decodeState(saved) : null; address(h); }
    else if (typeof saved === 'string') setState(L.decodeState(saved));         /* auch leer: Dann war zuletzt die Aktienliste ohne Filter offen */
    else { var s = L.decodeState(''); s.view = 'kandidaten'; setState(s); }
  })();
  /* Die Adresse zeigt immer, was gerade zu sehen ist: die offene Aktie oder den Stand der Liste. */
  function syncUrl() {
    var top = UI.top();
    if (top && top.k === 'aktie') { UI.replace('#aktie=' + encodeURIComponent(L.yahooSymbol(top.id))); return; }
    var h = encoded();
    UI.replace(h ? '#' + h : root.location.pathname + root.location.search);
  }
  A.syncUrl = syncUrl;
  A.save = function (quiet) {
    syncUrl();
    write('screener-state', L.encodeState(A.STATE));
    if (A.NET) write('screener-netz', L.encodeState({ filter: A.NET }));
    if (quiet) return;
    A.TOUCHED = true;
    if (A.KONTO) A.KONTO.touch();
  };

  /* ── Text und Zahlen ── */
  A.date = function (iso, short) { return L.fmtDate(iso, short) || iso || '–'; };
  function stamp(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}) UTC$/.exec(String(s || ''));
    if (!m) return s || '';
    var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]));
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ' at ' + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  }
  A.int = function (n) { return n.toLocaleString('en-US'); };
  A.plural = function (n, one, many) { return A.int(n) + ' ' + (n === 1 ? one : many); };
  function cc(r) { var c = L.ctryOf(r); return c === 'US' ? '' : '<span class="cc" title="' + esc(L.countryName(c)) + '">' + esc(c) + '</span>'; }
  A.cc = cc;
  function dir(v) { return v === null || v === undefined || Math.abs(v) < 0.05 ? '' : v > 0 ? ' up' : ' down'; }
  A.pill = function (v, d) { return '<span class="pill' + dir(v) + '">' + L.fmtPct(v, d === undefined ? 1 : d, true) + '</span>'; };
  A.price = function (r) { return L.money(L.fmtPrice(r.price), L.curOf(r)); };
  /* Kursverlauf eines Jahres: 30 Zeichen aus latest.json (signals.spark), jedes eine Höhe von 0 bis 63. */
  var SPARK = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  A.spark = function (r, w, h) {
    var s = r.spark;
    if (typeof s !== 'string' || s.length < 2) return '';
    var d = '', n = s.length;
    for (var i = 0; i < n; i++) d += (i ? 'L' : 'M') + (i / (n - 1) * w).toFixed(1) + ' ' + (h - 1.5 - SPARK.indexOf(s.charAt(i)) / 63 * (h - 3)).toFixed(1);
    return '<svg class="spark ' + (SPARK.indexOf(s.charAt(n - 1)) >= SPARK.indexOf(s.charAt(0)) ? 'up' : 'down') + '" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" aria-hidden="true"><path d="' + d + '"/></svg>';
  };
  A.finger = function (r, size, wish) { return N.finger(L.radarValues(r), size, wish); };
  /* Eine Aktie als Zeile. o = { value: rechte Spalte (HTML), more: darunter (HTML), act: statt des Öffnens, right: ganz rechts } */
  A.row = function (r, o) {
    o = o || {};
    return '<button type="button" class="srow" ' + (o.act || 'data-t="' + esc(r.ticker) + '"') + '>' + A.finger(r, 42) + '<span class="who"><b>' + esc(r.ticker) + cc(r) + '</b><span>' + esc(r.name) + '</span></span>' +
      (o.spark === false ? '<span></span>' : A.spark(r, 58, 26) || '<span></span>') + '<span class="val">' + (o.value || '<span class="num">' + A.price(r) + '</span>' + A.pill(r.chg_1d)) + '</span>' + (o.more ? '<span class="more">' + o.more + '</span>' : '') + '</button>';
  };
  /* Lange Listen stückweise: erst so viel, wie auf den Schirm passt, der Rest beim Scrollen. Der Knopf hilft, wenn das Scrollen nicht bemerkt wird.
     o = { step, first: so viele gleich, root: scrollendes Element, after: Element, hinter dem der Knopf steht }. Rückgabe: aufhören. */
  A.chunks = function (box, list, draw, o) {
    o = typeof o === 'number' ? { step: o } : o || {};
    var step = o.step || 40, at = 0, spy = null, btn = UI.node('<button type="button" class="btn big morebtn">Show more</button>');
    function add() {
      var n = at ? step : o.first || step;
      box.insertAdjacentHTML('beforeend', list.slice(at, at + n).map(function (x) { return draw(x); }).join(''));
      at += n;
      if (at >= list.length) { btn.remove(); if (spy) spy.disconnect(); }
      else if (spy) { spy.unobserve(btn); spy.observe(btn); }                                    /* neu ansetzen: Der Beobachter meldet nur Wechsel */
    }
    box._list = list; box.dataset.seq = '';                                                      /* für A.seqOf: Blättern geht auch über das noch nicht Gezeichnete */
    add();
    if (at < list.length) {
      (o.after || box).insertAdjacentElement('afterend', btn);
      btn.addEventListener('click', function (ev) { ev.stopPropagation(); add(); });
      if (root.IntersectionObserver) { spy = new root.IntersectionObserver(function (es) { if (es[es.length - 1].isIntersecting) add(); }, { root: o.root || (UI.phone.matches ? null : $('main')), rootMargin: '900px 0px' }); spy.observe(btn); }
    }
    return function () { if (spy) spy.disconnect(); };
  };
  /* Die Reihe, aus der eine Aktie geöffnet wird: alle Aktien der sichtbaren Liste in ihrer Reihenfolge. Auf der Aktienseite blättert man darin weiter. */
  A.seqOf = function (b) {
    var from = b.closest('.mhits, #out'), P = A.pages[A.area()], seen = Object.create(null), list = [];
    if (!from) return null;
    function add(t) { if (t && !seen[t]) { seen[t] = 1; list.push(t); } }
    Array.prototype.forEach.call(from.querySelectorAll('[data-seq], [data-t]'), function (e) {
      if (e._list) e._list.forEach(function (x) { add((x.row || x).ticker); });
      else if (!e.closest('[data-seq]')) add(e.dataset.t);
    });
    return list.length > 1 ? { name: P.seqName ? P.seqName() : P.head().title, list: list } : null;
  };
  A.empty = function (ic, title, text, btn) { return '<div class="empty">' + icon(ic) + '<b>' + esc(title) + '</b>' + (text ? '<p>' + esc(text) + '</p>' : '') + (btn || '') + '</div>'; };
  A.wait = function () { return '<div class="wait" role="status"><i class="spin"></i>Loading</div>'; };

  /* Ticker, wie ihn der Nutzer tippt, zum Ticker der Daten: BRK-B findet BRK.B. */
  A.resolve = function (t) {
    var k = W.normTicker(t);
    if (!k) return '';
    if (A.BY[k] || A.MORE[k]) return k;
    return [k.replace(/-/g, '.'), L.yahooSymbol(k)].filter(function (x) { return A.BY[x]; })[0] || '';
  };
  /* Zeile zu einem Ticker: eine Aktie des Screeners oder ein Titel aus funds.json (ETF, Zweitnotierung). Letztere stehen nur in A.MORE:
     In die Aktienliste, die Ränge und die Suche nach Kandidaten gehören sie nicht, weil ihnen fast alle Kennzahlen fehlen. */
  A.MORE = Object.create(null);
  A.get = function (t) { var k = A.resolve(t); return A.BY[k] || A.MORE[k] || null; };
  /* Was die Seite zu einem Titel öffnet: Eine Zweitnotierung führt zu der Aktie, für die es Kennzahlen gibt. */
  A.pageOf = function (t) { var r = A.get(t); return r && r.main ? A.get(r.main) || r : r; };
  /* Kennzahlen, die ein Preis in der Währung der Heimatbörse sind. Für die Zweitnotierung gelten sie nicht, Verhältniszahlen dagegen schon. */
  var PRICED = /^(fv($|_)|eps\d|hole_(bot|top)_|poc_[dw]$|liq_|ladder_res_|tgt_(mean|low|high)$|dps_)/;
  function lineRow(r, m) {
    var o = Object.assign({}, m);
    Object.keys(o).forEach(function (k) { if (PRICED.test(k)) o[k] = null; });
    Object.keys(r).forEach(function (k) { if (r[k] !== null && r[k] !== undefined) o[k] = r[k]; });
    o.idx = '-';
    return o;
  }
  function addFunds(d) {
    ((d && d.rows) || []).forEach(function (r) {
      var k = W.normTicker(r.ticker), m = r.main && A.BY[W.normTicker(r.main)];
      if (!k || A.BY[k] || (r.main && !m)) return;
      A.MORE[k] = m ? lineRow(r, m) : Object.assign({ idx: '-', ctry: 'ETF', country: r.region }, r);
    });
    T.addTwins(Object.keys(A.MORE).filter(function (k) { return A.MORE[k].main; }).map(function (k) { return [L.yahooSymbol(A.MORE[k].main), A.MORE[k].ticker]; }));
  }
  /* Treffer für einen Suchtext, das Naheliegende zuerst: genauer Ticker, Anfang des Tickers, Anfang des Namens, Anfang eines Worts. */
  A.lookup = function (text, max) {
    var q = String(text || '').trim().toLowerCase(), out = [];
    if (!q) return out;
    A.ROWS.forEach(add);
    /* ETFs nach den Aktien, eine Zweitnotierung nur beim genauen Ticker: Sonst stünde fast jede große Firma doppelt da. */
    Object.keys(A.MORE).forEach(function (k) { if (!A.MORE[k].main || k.toLowerCase() === q) add(A.MORE[k]); });
    function add(r) {
      var t = r.ticker.toLowerCase(), n = String(r.name || '').toLowerCase(), i;
      var s = t === q ? 0 : t.split('.')[0] === q ? 1 : n.indexOf(q) === 0 ? 2 : t.indexOf(q) === 0 ? 3 : (i = n.indexOf(q)) > 0 ? (/[\s\-.&(]/.test(n.charAt(i - 1)) ? 4 : 6) : t.indexOf(q) > 0 ? 5 : -1;
      if (s >= 0) out.push([s, -(r.mcap_usd || 0), r]);
    }
    out.sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
    return out.slice(0, max || 8).map(function (x) { return x[2]; });
  };

  /* ── Seiten mit eigenen Daten, die erst beim Öffnen geladen werden ── */
  var FILES = { kandidaten: 'candidates', makro: 'macro', backtest: 'backtest', kombinationen: 'combos', treffer: 'hits' }, LOADED = {};
  A.load = function (name) {
    if (!(name in LOADED)) {
      var pre = root.__PAGES__ && root.__PAGES__[name];
      LOADED[name] = pre ? Promise.resolve(pre) : fetch('data/' + FILES[name] + '.json', { cache: 'no-cache' })
        .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
        .catch(function () { return null; });
    }
    return LOADED[name];
  };

  /* ── Kopfzeile ──
     head = { title, act (Titel ist ein Knopf), sub, left, right (HTML) }. Am Handy wandert der große Titel beim Scrollen in die Leiste. */
  var watcher = null;
  function header(h) {
    var bar = $('bar'), big = $('large');
    bar.querySelector('.b1').innerHTML = h.left || '';
    bar.querySelector('.b2').textContent = h.title;
    bar.querySelector('.b3').innerHTML = (h.right || '') + (h.left ? '' : A.avatar ? '<span class="only-phone">' + A.avatar() + '</span>' : '');
    big.classList.toggle('in', !!h.left);                                                       /* Platz für den Zurück-Knopf links */
    big.innerHTML = '<h1 tabindex="-1">' + (h.act ? '<button type="button" data-act="' + h.act + '" aria-haspopup="menu" aria-expanded="false"><span>' + esc(h.title) + '</span>' + icon('runter') + '</button>' : esc(h.title)) + '</h1>' + (h.sub ? '<p>' + h.sub + '</p>' : '');
    doc.title = h.title + ' – Stock Screener';
    if (watcher) watcher.disconnect();
    if (!root.IntersectionObserver) return;
    watcher = new root.IntersectionObserver(function (es) { bar.classList.toggle('on', !es[es.length - 1].isIntersecting); }, { root: UI.phone.matches ? null : $('main'), rootMargin: (UI.phone.matches ? '-54px' : '-26px') + ' 0px 0px 0px' });        /* am Rechner steht der Titel auf Höhe der Leiste */
    watcher.observe(big.firstChild);
  }
  A.header = header;
  A.scroller = function () { return UI.phone.matches ? doc.scrollingElement : $('main'); };
  var SCROLL = {};
  A.toTop = function (smooth) { A.scroller().scrollTo({ top: 0, behavior: smooth && !UI.calm() ? 'smooth' : 'auto' }); };

  /* ── Navigation ── */
  /* prefix: der Teil der Beschriftung, der auf sehr schmalen Handys entfällt */
  function navHtml() {
    return AREAS.map(function (a) { return '<button type="button" data-area="' + a.key + '" aria-label="' + a.label + '">' + icon(a.icon) + '<span>' + (a.prefix ? '<span class="lg">' + a.prefix + '</span>' : '') + a.label.slice((a.prefix || '').length) + '</span></button>'; }).join('');
  }
  function sideHtml() {
    function b(attr, ic, label) { return '<button type="button" class="sitem" ' + attr + '>' + icon(ic) + '<span>' + esc(label) + '</span><em></em></button>'; }
    return '<div class="brand"><img src="icons/icon.svg" width="28" height="28" alt="">Stock Screener</div>' +
      '<div class="find"><label class="search">' + icon('suche') + '<input id="find" type="search" placeholder="Search stocks" aria-label="Search stocks" autocomplete="off" spellcheck="false" role="combobox" aria-expanded="false" aria-controls="found" aria-autocomplete="list"><button type="button" class="clear" data-act="findClear" aria-label="Clear search" tabindex="-1"><i>' + icon('kreuz') + '</i></button></label></div>' +
      '<div class="side-sc"><div class="sgroup">' + AREAS.slice(0, ONLY ? 5 : 4).map(function (a) { return b('data-area="' + a.key + '"', a.icon, a.label); }).join('') + '</div>' +
      (ONLY ? '' : '<p class="sl0">Analysis</p><div class="sgroup">' + EVAL.map(function (k) { return b('data-view="' + k + '"', ANALYSE[k].icon, ANALYSE[k].label); }).join('') + '</div>') + '<p class="sl0">Lists<button type="button" data-act="wlNew" aria-label="New list">' + icon('plus') + '</button></p><div class="sgroup" id="sideLists"></div></div><div class="side-foot" id="sideFoot"></div>';
  }
  function mark() {
    var v = A.STATE.view, area = A.area();
    Array.prototype.forEach.call(doc.querySelectorAll('#tabbar [data-area], #side .sitem'), function (b) {
      var on = b.dataset.area ? b.dataset.area === area && !(area === 'aktien' && A.STATE.watch && b.closest('#side')) : b.dataset.view ? b.dataset.view === v : area === 'aktien' && !!b.dataset.wl && b.dataset.wl === A.STATE.watch;
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
  }
  A.mark = mark;
  /* Wechselt den Bereich oder die Ansicht. Was offen ist, geht vorher zu, damit der Verlauf stimmt.
     exact: genau diese Ansicht. Sonst meint ein Name, der auch ein Reiter ist (tagebuch), die dort zuletzt benutzte. */
  A.go = function (view, then, exact) {
    UI.popAll(function () {
      var old = A.STATE.view, to = !exact && LAST[view] || view;
      to = HIDDEN[to] || to;
      if (old !== to) {
        SCROLL[areaOf(old).key] = A.scroller().scrollTop;
        A.STATE.view = to;
        A.STATE.sortKey = null;
        remember();
      }
      if (then) then();
      A.save();
      A.render();
      var same = areaOf(old) === areaOf(to);
      if (!same) A.scroller().scrollTop = UI.phone.matches && !then ? SCROLL[areaOf(to).key] || 0 : 0;
    });
  };
  A.render = function () {
    if (!A.META) return;
    var area = A.area(), P = A.pages[area], out = $('out'), key = P.key ? P.key() : area;
    doc.body.dataset.at = area;                                     /* nicht data-area: Das trägt jeder Knopf, der den Bereich wechselt */
    if (out.dataset.key !== key) {
      if (A.leave) { A.leave(); A.leave = null; }
      out.dataset.key = key;
      out.className = 'out out-' + area;
      out.innerHTML = '';
      P.build(out);
    }
    if (P.update) P.update(out);
    header(P.head());
    foot(P.foot ? P.foot() : '');
    mark();
  };
  /* Baut die Seite neu auf, auch wenn sich der Bereich nicht geändert hat. */
  A.rebuild = function () { $('out').dataset.key = ''; A.render(); };
  function foot(extra) {
    var m = A.META, uni = m.universe || {}, scope = uni.allcap ? 'S&amp;P 500, Vanguard FTSE All-World and Vanguard FTSE Global All Cap' : uni.etf ? 'S&amp;P 500 and Vanguard FTSE All-World' : 'S&amp;P 500';
    $('foot').innerHTML = extra + '<p>Prices as of ' + esc(A.date(m.data_date)) + ', calculated on ' + esc(stamp(m.generated_at)) + (m.demo || !A.ROWS.length ? '' : ', ' + A.int(A.ROWS.length) + ' stocks from ' + scope) + '. ' + esc(m.sources || '') +
      ' Signals and metrics are calculated from this data and may contain errors. Not investment advice.</p>';
  }

  /* Hinweise über dem Inhalt: Beispieldaten, Testlauf, alte Kurse, unbekannte Aktie */
  function notes() {
    var m = A.META, list = [], n = A.ROWS.length, age = m.demo || !m.data_date ? 0 : Math.floor((Date.now() - new Date(m.data_date + 'T00:00:00Z').getTime()) / 864e5);
    if (m.demo) list.push('<b>Sample data.</b> The stocks DEMO01 to DEMO40 are made up. After the first real run you will see real stocks here.');
    if (m.partial) list.push('<b>Test run.</b> This data only contains ' + n + ' selected stocks. The next full run shows all of them again.');
    if (age > 5) list.push('<b>Prices are ' + age + ' days old.</b> The daily run probably failed. The repository shows why under “Actions”.');
    if (n && m.n_with_fundamentals !== undefined && m.n_with_fundamentals < n * 0.8) list.push('Fundamentals are available for ' + A.int(m.n_with_fundamentals) + ' of ' + A.int(n) + ' stocks so far. The rest will follow with the next runs.');
    $('banner').innerHTML = list.map(function (t) { return '<div class="hint">' + icon('achtung') + '<div>' + t + '</div></div>'; }).join('');
  }
  A.notes = notes;

  /* ── Suche in der Seitenleiste: Treffer als Liste zum Durchgehen mit den Pfeiltasten ── */
  var found = [], at = -1;
  function findShow() {
    var inp = $('find'), box = $('found'), q = inp.value.trim();
    if (box) box.remove();
    found = A.lookup(q, 8); at = found.length ? 0 : -1;
    inp.setAttribute('aria-expanded', !!q);
    if (!q) { inp.removeAttribute('aria-activedescendant'); return; }
    box = UI.node('<div class="found" id="found" role="listbox" aria-label="Results"></div>');
    box.innerHTML = (found.length ? found.map(function (r, i) {
      return '<button type="button" role="option" id="f' + i + '" tabindex="-1" data-t="' + esc(r.ticker) + '" aria-selected="' + (i === at) + '">' + A.finger(r, 32) + '<span><b>' + esc(r.ticker) + cc(r) + '</b><small>' + esc(r.name) + '</small></span><span class="num">' + A.price(r) + '</span></button>';
    }).join('') : '<p>No stock found. The screener covers stocks from the S&amp;P 500 and two Vanguard funds.</p>') +
      (found.length ? '<button type="button" class="all" data-act="findList" tabindex="-1">Show all results in the list</button>' : '');
    inp.closest('.find').appendChild(box);
    findMark();
  }
  function findMark() {
    var box = $('found');
    if (!box) return;
    Array.prototype.forEach.call(box.querySelectorAll('[role=option]'), function (b, i) { b.setAttribute('aria-selected', i === at); });
    if (at >= 0) $('find').setAttribute('aria-activedescendant', 'f' + at); else $('find').removeAttribute('aria-activedescendant');
  }
  function findHide() { var b = $('found'); if (b) b.remove(); var i = $('find'); if (i) i.setAttribute('aria-expanded', 'false'); }
  A.findHide = findHide;
  A.acts.findClear = function () { $('find').value = ''; findShow(); $('find').focus(); };
  A.acts.findList = function () { var q = $('find').value.trim(); findHide(); $('find').value = ''; A.go('aktien', function () { A.STATE.filter = Q.filter({ q: q }); delete A.STATE.watch; }); };

  /* ── Ereignisse ── */
  doc.addEventListener('click', function (ev) {
    var t = ev.target, b;
    if (!t.closest) return;
    if ($('found') && !t.closest('.find')) findHide();
    if ((b = t.closest('[data-act]'))) { if (A.acts[b.dataset.act]) A.acts[b.dataset.act](b, ev); return; }
    if ((b = t.closest('[data-area]'))) { if (b.dataset.area === A.area() && !UI.depth() && !(A.STATE.watch && b.closest('#side'))) A.toTop(true); else A.go(b.dataset.area, b.closest('#side') && b.dataset.area === 'aktien' ? function () { delete A.STATE.watch; } : null); return; }
    if ((b = t.closest('[data-view]'))) { A.go(b.dataset.view); return; }
    if ((b = t.closest('[data-t]'))) { if ($('find').value) { findHide(); $('find').value = ''; } A.open(b.dataset.t, b.closest('dialog') ? false : A.seqOf(b)); }
  });
  function bindFind() {
    var inp = $('find');
    inp.addEventListener('input', findShow);
    inp.addEventListener('focus', function () { if (inp.value) findShow(); });
    inp.addEventListener('keydown', function (ev) {
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { if (!found.length) return; ev.preventDefault(); at = (at + (ev.key === 'ArrowDown' ? 1 : found.length - 1)) % found.length; findMark(); }
      else if (ev.key === 'Enter' && at >= 0 && $('found')) { var t = found[at].ticker; findHide(); inp.value = ''; inp.blur(); A.open(t); }
      else if (ev.key === 'Escape') { if (inp.value) { ev.preventDefault(); inp.value = ''; findShow(); } else inp.blur(); }
    });
  }
  /* „/“ springt ins Suchfeld, wie auf vielen Seiten. */
  doc.addEventListener('keydown', function (ev) {
    if (ev.key !== '/' || ev.ctrlKey || ev.metaKey || ev.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(ev.target.tagName) || UI.depth()) return;
    var i = UI.phone.matches ? $('q') : $('find');
    if (i) { ev.preventDefault(); i.focus(); }
  });
  A.acts.skip = function () { $('main').focus(); };

  /* ── Verlauf ── */
  UI.reopen = function (x) {
    if (x.k === 'aktie') return A.layerStock(x.id);
    if (x.k === 'suche') return A.layerSearch(x.id);
    return null;
  };
  UI.settled = function () { if (A.META) syncUrl(); };
  /* Ein Link aus der E-Mail, dem Charting-Tool oder dem Online-Chart, während die Seite schon offen ist. Beim Blättern im Verlauf meldet
     der Browser dasselbe Ereignis, dort trägt der Eintrag aber schon einen Zustand. */
  root.addEventListener('hashchange', function () {
    if (!A.META || root.history.state) return;
    if (stateHash()) { address(stateHash()); A.save(); A.rebuild(); }
    jump();
  });
  /* Sprungziele in der Adresse: #aktie=SAP.DE öffnet eine Aktie, #trade=SAP.DE das Formular im Trading Journal.
     charts nennt die Portnummer, unter der das Charting-Tool auf diesem Rechner läuft. Übernommen wird nur sie: So kann kein fremder Link den Knopf umbiegen. */
  function jump() {
    var port = hashPart('charts'), stock = hashPart('aktie'), trade = hashPart('trade'), known;
    if (/^\d{4,5}$/.test(port || '')) write('screener-charts', port);
    syncUrl();
    if (trade !== null) { A.go('tagebuch', function () { setTimeout(function () { A.DIARY.open(trade.toUpperCase()); }, 0); }); return; }
    if (!stock) return;
    known = A.pageOf(stock.toUpperCase());
    if (known) { A.open(known.ticker); return; }
    var old = $('fehlt'), note = UI.node('<div class="hint" id="fehlt">' + icon('info') + '<div><b>' + esc(stock.slice(0, 32)) + ' is not in the screener.</b> It covers stocks from the S&amp;P 500 and two Vanguard funds, plus popular ETFs, but no indices, currencies or crypto. Stocks listed on several exchanges appear only with their main listing.</div></div>');
    if (old) old.remove();
    $('banner').prepend(note);
    A.toTop();
  }

  /* Ein anderer Tab hat Listen, Suchen oder Trades geändert. */
  root.addEventListener('storage', function (ev) {
    if (!A.META) return;
    if (ev.key === null || ev.key === F.KEY) A.searchesChanged();
    if (ev.key === null || ev.key === T.KEY) A.diaryChanged();
    if (ev.key === null || ev.key === W.KEY) A.listsChanged(true);
  });
  /* Handy und Rechner bauen ihre Seiten verschieden auf. */
  UI.phone.addEventListener('change', function () { if (A.META) { A.rebuild(); if (A.kontoChanged) A.kontoChanged(); } });

  /* Auslöser der Regeln: eine eigene Datei, weil nur Suchen mit Regeln sie brauchen. Sie kommt nach dem ersten Bild. */
  A.loadHits = function () {
    return A.load('treffer').then(function (d) {
      if (A.hitsReady) return;
      A.INDEX = Q.attach(A.ROWS, d);
      A.NAMES = Q.names(A.META.signals, A.INDEX);
      A.hitsReady = true;
      A.searchesChanged();
    });
  };

  function ready(data, more) {
    A.META = data.meta || {};
    A.META.signals = A.META.signals || [];
    A.ROWS = L.unpack(data);
    A.BY = Object.create(null);
    A.ROWS.forEach(function (r) { var k = W.normTicker(r.ticker); if (k) A.BY[k] = r; });
    addFunds(more);
    A.NAMES = Q.names(A.META.signals, A.INDEX);
    A.listsReady();
    $('load').remove();
    doc.body.classList.add('ready');
    notes();
    var rest = UI.stored().length, stack = UI.stored().filter(function (x) { return x.k === 'aktie' || x.k === 'suche'; }), h = root.location.hash;
    if (A.STATE.view !== 'kandidaten') stack = stack.filter(function (x) { return x.k === 'aktie'; });
    A.render();
    /* Nach dem Neuladen steht der Verlauf noch dort, wo er war: Die Ebenen werden wieder geöffnet, ohne neue Einträge anzulegen. */
    if (stack.length) { stack.forEach(function (x) { var l = UI.reopen(x); if (l) UI.adopt(l); }); rest -= UI.depth(); }
    else if (/aktie=|trade=|charts=/.test(h)) { rest = 0; jump(); }
    else if (A.STATE.view === 'kandidaten' && A.STATE.search && UI.phone.matches) { var id = A.STATE.search; rest = 0; delete A.STATE.search; syncUrl(); A.openSearch(id); }
    syncUrl();
    /* Ein Formular oder Bogen geht nach dem Neuladen nicht wieder auf, hat aber noch seinen Eintrag im Verlauf. Er wird übersprungen, sonst täte die erste Zurück-Geste nichts. */
    if (rest > 0) root.history.go(-rest);
    A.loadHits();
  }

  A.start = function () {
    root.name = 'aktien-screener';                                   /* unter diesem Namen findet der Chart diesen Tab wieder und öffnet keinen zweiten */
    $('tabbar').innerHTML = navHtml();
    $('side').innerHTML = sideHtml();
    bindFind();
    if (A.kontoStart) A.kontoStart();
    if (I) I.init(doc, root);
    if (root.__DATA__) { ready(root.__DATA__, root.__FUNDS__); return; }
    function get(name) { return fetch('data/' + name + '.json', { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }); }
    /* Beide zusammen: Kämen die ETFs später, stünden sie im Portfolio erst als „ohne Kurs“ da. Fehlen sie, geht es ohne sie weiter. */
    Promise.all([get('latest'), get('funds').catch(function () { return null; })]).then(function (d) { ready(d[0], d[1]); }).catch(function (e) {
      if (A.META) throw e;
      ready({ meta: { signals: [] }, rows: [] });
    });
  };
})(window);
