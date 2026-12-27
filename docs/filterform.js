/* Filter-Editor: ein Formular für die Aktienliste, das Spinnennetz und die eigenen Kandidaten-Suchen.
   Eine Übersicht zeigt, was gilt; jede Bedingung hat ihre eigene Seite. Was sich einstellen lässt, steht in logic.js (METRICS, DEFAULT_FILTER),
   die Regeln und ihre Urteile kommen aus docs/data/hits.json. */
(function (root) {
  'use strict';
  var L = root.ScreenerLogic, Q = root.ScreenerSearches, N = root.ScreenerNet, I = root.ScreenerInfo, UI = root.ScreenerUI;
  var esc = UI.esc, icon = UI.icon;
  var FAM = { 'VH-System': 'fam-vh', 'RSI': 'fam-rsi', 'Durchschnitte': 'fam-sma', 'Volumen': 'fam-vol' };
  var DAYS = [1, 3, 5, 10, 20, 30];
  /* Urteile aus dem Backtest: Überschrift und ein Satz, was sie für eine Suche bedeuten. */
  var VERDICTS = [
    ['gestuetzt', 'Vom Backtest gestützt', 'Besser als die Durchschnittsaktie, auch nach Abzug des Marktrisikos.'],
    ['hinweis', 'Hinweis auf einen Vorteil', 'Im Backtest besser als die Durchschnittsaktie, statistisch aber nicht gesichert.'],
    ['marktrisiko', 'Nur höheres Marktrisiko', 'Vorne nur, weil diese Aktien stärker schwanken.'],
    ['kein_vorteil', 'Kein Vorteil im Backtest', 'Vom Durchschnitt nicht zu unterscheiden. Taugt zum Finden, nicht als Kaufgrund.'],
    ['schadet', 'Schlechter als der Durchschnitt', 'Nach diesen Auslösern liefen die Aktien im Backtest messbar schlechter.'],
    ['zu_wenig', 'Zu wenige Fälle', 'Für ein Urteil gab es zu wenige Käufe.']
  ];

  function plain(x) { return x === null ? '' : x.toLocaleString('de-DE', { maximumFractionDigits: 3, useGrouping: false }); }
  /* Zahl, wie sie jemand tippt: 12,5 oder 12.5 oder 1.250. Leer oder unlesbar heißt: keine Grenze. */
  function parse(text) {
    var t = String(text).replace(/[\s\u00a0]/g, '').replace('−', '-');
    t = /,/.test(t) ? t.replace(/\./g, '').replace(',', '.') : t.replace(/\.(?=\d{3}(\D|$))/g, '');
    var v = parseFloat(t);
    return isFinite(v) && /^[-+]?[\d.]+$/.test(t) ? v : null;
  }
  function unitOf(m) { return m.unit || (m.key === 'quality' ? 'Punkte' : ''); }

  /* o = { el, filter, rows(), signals, index, wide, change(filter, fertig), open(seite, titel, zurück), title(text), head, foot }
     open meldet eine Unterseite an den Bogen: Er legt sie in den Verlauf, damit die Zurück-Geste sie schließt. */
  function create(o) {
    var f = JSON.parse(JSON.stringify(o.filter)), PATH = ['start'], names = Q.names(o.signals, o.index), web = null, hist = null, tops = [];

    function changed(done) { o.change(f, done !== false); }
    function count(fn) { var n = 0; o.rows().forEach(function (r) { if (fn(r)) n++; }); return n.toLocaleString('de-DE'); }

    /* ── Bausteine ── */
    function go(page, text, value, cls) {
      return '<button type="button" class="item' + (cls ? ' ' + cls : '') + '" data-go-page="' + esc(page) + '"><span class="im">' + text + '</span>' + (value ? '<span class="iv cut">' + esc(value) + '</span>' : '') + icon('weiter', 'chev') + '</button>';
    }
    function sw(key, text, small, on) { return '<label class="item"><span class="im">' + esc(text) + (small ? '<small>' + esc(small) + '</small>' : '') + '</span>' + UI.toggle('data-sw="' + key + '"', on, text) + '</label>'; }
    function pick(key, text, value) { return '<button type="button" class="item" data-pick="' + key + '" aria-haspopup="menu" aria-expanded="false"><span class="im">' + esc(text) + '</span><span class="iv cut">' + esc(value) + '</span>' + icon('runter', 'chev') + '</button>'; }
    function tickRow(attr, on, text, small, right, lead) {
      return '<button type="button" class="item" role="checkbox" aria-checked="' + on + '" ' + attr + '>' + (lead || '') + '<span class="im">' + esc(text) + (small ? '<small class="two">' + esc(small) + '</small>' : '') + '</span>' +
        (right !== undefined && right !== null ? '<span class="iv">' + right + '</span>' : '') + '<span class="tk1">' + (on ? icon('haken', 'tick') : '') + '</span></button>';
    }
    function some(n, one, many) { return n ? n + ' ' + (n === 1 ? one : many) : 'Keine'; }
    function rules() { return o.index && o.index.list ? o.index.list : []; }

    /* ── Übersicht ── */
    function start() {
      var h = (o.head ? o.head() : ''), sets = L.rangesOf(f);
      h += '<p class="gl">Auslöser</p><div class="group">' + go('regeln', 'Regeln aus dem Backtest', some(f.rules.length, 'Regel', 'Regeln')) +
        go('signale', 'Technische Signale', f.signals.length || f.onlyNew || f.minSig !== null ? (f.signals.length ? some(f.signals.length, 'Signal', 'Signale') : 'Eingeschränkt') : 'Keine') + '</div>';
      h += '<p class="gl">Kennzahlen</p><div class="group">' + sets.map(function (r) {
        return go('wert:' + r.key, esc(Q.rangeText(f, r.key, r.lo, r.hi)));
      }).join('') + '<button type="button" class="item blue" data-go-page="kennzahl">' + icon('plus') + '<span class="im">Kennzahl hinzufügen</span></button></div>';
      h += '<p class="gl">Profil</p><div class="group">' + go('netz', N.finger(f.net || N.blank(), 34) + '<span>Spinnennetz</span>', L.netSet(f.net) ? (f.netMode === 'like' ? 'Ähnlich' : 'Mindestens') : 'Aus', 'netitem') + '</div>';
      h += '<p class="gl">Weitere Bedingungen</p><div class="group">' + sw('growth', 'Wachstum laut Prognose', 'Umsatz und Gewinn je Aktie steigen in jedem der nächsten drei Geschäftsjahre.', f.growth) +
        sw('completeOnly', 'Nur vollständige Daten', 'Alle zehn Qualitätskriterien und mindestens drei Fair-Value-Methoden sind berechenbar.', f.completeOnly) + '</div>';
      h += '<p class="gl">Aktien</p><div class="group">' + pick('liste', 'Liste', { S: 'S&P 500', W: 'FTSE All-World', A: 'Global All Cap' }[f.liste] || 'Alle') + pick('region', 'Region', f.region || 'Alle') +
        pick('land', 'Land', f.land ? L.countryName(f.land) : 'Alle') + pick('sector', 'Sektor', f.sector || 'Alle') + '</div>';
      h += '<div class="group"><button type="button" class="item red mid" data-reset' + (L.activeCount(f) ? '' : ' disabled') + '><span class="im">Filter zurücksetzen</span></button></div>';
      return h + (o.foot ? o.foot() : '');
    }

    /* ── Regeln ── */
    function rulesPage() {
      var list = rules(), h = '';
      if (!list.length) return '<div class="empty">' + icon('blitz') + '<b>Noch keine Auslöser</b><p>Die Treffer der Regeln kommen mit dem nächsten täglichen Lauf. Danach kannst du sie hier wählen.</p></div>';
      h += '<p class="gf lead">Die Regeln aus dem Backtest, täglich auf alle Aktien angewandt. Rechts steht, bei wie vielen Aktien sie im gewählten Zeitraum ausgelöst haben.</p>';
      h += '<div class="group">' + pick('days', 'Zeitraum', f.days === 1 ? 'Letzter Handelstag' : 'Letzte ' + f.days + ' Handelstage') + '</div>' + (f.rules.length > 1 ? '<div class="segrow">' + UI.seg('ruleMode', [['any', 'Eine genügt'], ['all', 'Alle zugleich']], f.ruleMode, 'Wie viele Regeln müssen auslösen?') + '</div>' : '');
      VERDICTS.forEach(function (v) {
        var mine = list.filter(function (r) { return r.kind !== 'kontrolle' && (r.verdict || 'zu_wenig') === v[0]; });
        if (!mine.length) return;
        h += '<p class="gl"><b>' + v[1] + '</b><br>' + v[2] + '</p><div class="group">' + mine.map(function (r) {
          return tickRow('data-rule="' + esc(r.key) + '"', f.rules.indexOf(r.key) >= 0, r.name, r.rule, count(function (x) { return (x.hits || []).some(function (h1) { return h1.key === r.key && h1.ago < f.days; }); }));
        }).join('') + '</div>';
      });
      return h;
    }

    /* ── Technische Signale ── */
    function signalsPage() {
      var h = '', group = null, open = false;
      h += '<div class="group">' + sw('onlyNew', 'Nur neue Signale', 'Seit dem letzten Lauf dazugekommen.', f.onlyNew) +
        '<div class="item"><span class="im">Mindestens aktiv</span><span class="iv">' + (f.minSig === null ? 'egal' : f.minSig + (f.minSig === 1 ? ' Signal' : ' Signale')) + '</span><span class="step"><button type="button" data-step="-1" aria-label="Weniger"' + (f.minSig === null ? ' disabled' : '') + '>' + icon('minus') + '</button><button type="button" data-step="1" aria-label="Mehr">' + icon('plus') + '</button></span></div></div>' +
        (f.signals.length > 1 ? '<div class="segrow">' + UI.seg('sigMode', [['any', 'Eines genügt'], ['all', 'Alle zugleich']], f.sigMode, 'Wie viele Signale müssen aktiv sein?') + '</div>' : '');
      (o.signals || []).forEach(function (s) {
        if (s.group !== group) { if (open) h += '</div>'; group = s.group; open = true; h += '<p class="gl">' + esc(group) + '</p><div class="group">'; }
        h += tickRow('data-sig="' + esc(s.code) + '"', f.signals.indexOf(s.code) >= 0, s.label, '', count(function (r) { return (r.signals || []).indexOf(s.code) >= 0; }), '<i class="fam ' + (FAM[s.group] || '') + '"></i>');
      });
      return h + (open ? '</div>' : '');
    }

    /* ── Kennzahl auswählen ── */
    function metricsPage() { return '<label class="search flat">' + icon('suche') + '<input type="search" data-find placeholder="Kennzahl suchen" aria-label="Kennzahl suchen" autocomplete="off" enterkeyhint="search"></label><div data-found>' + metricList('') + '</div>'; }
    function metricList(q) {
      var h = '', group = null, any = false, low = q.trim().toLowerCase();
      L.METRICS.forEach(function (m) {
        if (low && (m.name + ' ' + m.group).toLowerCase().indexOf(low) < 0) return;
        if (m.group !== group) { if (any) h += '</div>'; h += '<p class="gl">' + m.group + '</p><div class="group">'; group = m.group; any = true; }
        var r = L.rangeOf(f, m.key), on = r[0] !== null || r[1] !== null;
        h += '<button type="button" class="item" data-metric="' + m.key + '"><span class="im">' + m.name + '</span>' + (on ? icon('haken', 'tick') : '') + icon('weiter', 'chev') + '</button>';
      });
      return any ? h + '</div>' : '<p class="empty">Keine Kennzahl heißt so.</p>';
    }

    /* ── Eine Kennzahl eingrenzen ── */
    function metricPage(key) {
      var m = L.METRIC[key], r = L.rangeOf(f, key), h = '', u = unitOf(m);
      if (key === 'upside') h += '<div class="group mb">' + pick('fvMethod', 'Fair Value nach', L.FV_METHODS.filter(function (x) { return x[0] === f.fvMethod; })[0][1]) + '</div>';
      if (key === 'fpe_sel') h += '<div class="segrow">' + UI.seg('peYear', [1, 2, 3, 4, 5].map(function (y) { return [String(y), 'Jahr +' + y]; }), String(f.peYear), 'Geschäftsjahr') + '</div>';
      hist = Q.histogram(o.rows(), key, f, 40);
      h += '<div class="group pad">';
      if (hist) {
        h += '<div class="hist" aria-hidden="true">' + hist.bins.map(function (n) { return '<i style="height:' + (n ? Math.max(3, Math.round(Math.sqrt(n / Math.max.apply(null, hist.bins)) * 100)) : 0) + '%"></i>'; }).join('') + '</div>' +
          '<div class="range2"><div class="tr"><i></i></div><input type="range" data-end="0" aria-label="' + esc(m.name) + ', untere Grenze" min="0" max="100" step="any"><input type="range" data-end="1" aria-label="' + esc(m.name) + ', obere Grenze" min="0" max="100" step="any"></div>';
      }
      h += '<div class="vfields">' + [['Von', 0], ['Bis', 1]].map(function (x) {
        return '<label class="vfield"><span>' + x[0] + '</span><input type="text" inputmode="' + (hist && hist.lo < 0 ? 'text' : 'decimal') + '" data-num="' + x[1] + '" value="' + plain(r[x[1]]) + '" placeholder="offen" autocomplete="off">' + (u ? '<span>' + esc(u) + '</span>' : '') + '</label>';
      }).join('') + '</div></div>';
      if (hist) h += '<p class="gf">Mittlerer Wert aller Aktien: ' + esc(plain(+(Math.round(hist.median / m.step) * m.step).toFixed(4))) + (u ? '\u00a0' + esc(u) : '') + '. Vorhanden bei ' + hist.n.toLocaleString('de-DE') + ' Aktien' + (hist.missing ? ', die übrigen erfüllen keine Grenze.' : '.') + '</p>';
      h += '<div class="group"><button type="button" class="item red mid" data-clear' + (r[0] === null && r[1] === null ? ' disabled' : '') + '><span class="im">Grenze entfernen</span></button></div>';
      if (I && I.has(key)) h += '<p class="gl">So wird gerechnet</p><div class="group pad text">' + esc(I.text(key)) + '</div>';
      return h;
    }
    function pos(v) { return Math.max(0, Math.min(100, (v - hist.lo) / (hist.hi - hist.lo) * 100)); }
    function paintRange(key, fields) {
      var box = page(), r = L.rangeOf(f, key), i;
      if (hist) {
        var a = r[0] === null ? 0 : pos(r[0]), b = r[1] === null ? 100 : pos(r[1]), s = box.querySelectorAll('.range2 input'), tr = box.querySelector('.range2 .tr i');
        if (document.activeElement !== s[0]) s[0].value = a;
        if (document.activeElement !== s[1]) s[1].value = b;
        s[0].style.zIndex = a > 60 ? 2 : '';                       /* liegen beide Knöpfe rechts, bleibt der linke greifbar */
        tr.style.left = Math.min(a, b) + '%'; tr.style.right = 100 - Math.max(a, b) + '%';
        [0, 1].forEach(function (e) { s[e].setAttribute('aria-valuetext', r[e] === null ? 'offen' : plain(r[e]) + ' ' + unitOf(L.METRIC[key])); });
        var bars = box.querySelectorAll('.hist i');
        for (i = 0; i < bars.length; i++) { var mid = (i + 0.5) / bars.length * 100; bars[i].classList.toggle('in', mid >= a && mid <= b); }
      }
      if (fields) [0, 1].forEach(function (e) { box.querySelector('[data-num="' + e + '"]').value = plain(r[e]); });
      box.querySelector('[data-clear]').disabled = r[0] === null && r[1] === null;
    }

    /* ── Spinnennetz ── */
    function netPage() {
      return '<div class="segrow">' + UI.seg('netMode', [['min', 'Mindestens'], ['like', 'Ähnlich']], f.netMode, 'Art der Suche') + '</div><div class="group pad netbox"><div data-net></div></div>' +
        '<p class="gf" data-nettext>' + netText() + '</p><div data-cut>' + cutRow() + '</div><p class="gl">Genaue Werte</p><div class="group" data-netrows></div>' +
        '<div class="group"><button type="button" class="item red mid" data-netoff><span class="im">Spinnennetz nicht verwenden</span></button></div>';
    }
    function netText() { return f.netMode === 'like' ? 'Zieh die Griffe auf das Profil, das du suchst. Ganz innen heißt: Die Achse ist egal.' : 'Zieh jeden Griff auf den Rang, den eine Aktie mindestens haben soll. 50 ist die Mitte aller Aktien, 100 die beste.'; }
    function cutRow() { return f.netMode !== 'like' ? '' : '<div class="group"><div class="netrow set cut"><label for="netCut">Übereinstimmung</label><input class="range1" id="netCut" data-netcut type="range" min="60" max="97" step="1" value="' + f.netCut + '" style="--p:' + (f.netCut - 60) / 37 * 100 + '%"><output>ab ' + f.netCut + '\u00a0%</output></div></div>'; }
    function mountNet() {
      web = N.create(page().querySelector('[data-net]'), { net: f.net, mode: f.netMode, rows: page().querySelector('[data-netrows]'), input: function (net, done) { f.net = L.netSet(net) ? net : null; changed(done); } });
    }

    /* ── Seiten wechseln ── */
    var TITLES = { start: '', regeln: 'Regeln', signale: 'Signale', kennzahl: 'Kennzahlen', netz: 'Spinnennetz' };
    function titleOf(p) { return p.indexOf('wert:') === 0 ? L.METRIC[p.slice(5)].name : TITLES[p]; }
    function build(p) { return p === 'start' ? start() : p === 'regeln' ? rulesPage() : p === 'signale' ? signalsPage() : p === 'kennzahl' ? metricsPage() : p === 'netz' ? netPage() : metricPage(p.slice(5)); }
    function page() { return o.el.lastElementChild; }
    function scroller() { return o.el.closest('.sheet-body, .insp-body') || o.el; }
    function cur() { return PATH[PATH.length - 1]; }
    /* y: Scrollstand der neuen Seite. Die alte rückt um den Unterschied mit, sonst spränge sie beim Hinausgleiten. */
    function show(dir, y) {
      var old = page(), neu = document.createElement('div'), p = cur(), box = scroller(), from = box.scrollTop;
      neu.className = 'fp';
      neu.innerHTML = build(p);
      web = null;
      if (old) {
        if (dir && !UI.calm()) {
          neu.classList.add(dir > 0 ? 'from-r' : 'from-l');
          old.classList.add(dir > 0 ? 'to-l' : 'to-r');
          old.inert = true;
          setTimeout(function () { old.remove(); neu.classList.remove('from-r', 'from-l'); }, 330);
        } else old.remove();
      }
      o.el.appendChild(neu);
      if (p === 'netz') mountNet();
      if (p.indexOf('wert:') === 0) paintRange(p.slice(5));
      box.scrollTop = y;
      if (old && old.inert) old.style.top = box.scrollTop - from + 'px';
    }
    /* Dieselbe Seite neu zeichnen, ohne dass der Blick springt oder der Tastaturfokus verloren geht. */
    function redraw() {
      var a = document.activeElement, at = a && o.el.contains(a) ? Array.prototype.indexOf.call(page().querySelectorAll('button, input'), a) : -1;
      show(0, scroller().scrollTop);
      var again = at >= 0 && page().querySelectorAll('button, input')[at];
      if (again) again.focus({ preventScroll: true });
    }
    function open(p) {
      tops.push(scroller().scrollTop);
      PATH.push(p);
      show(1, 0);
      o.open(p, titleOf(p), back);
    }
    function back(instant) {
      if (PATH.length < 2) return;
      PATH.pop();
      show(instant ? 0 : -1, tops.pop() || 0);
      o.title(titleOf(cur()), PATH.length > 1);
    }

    /* ── Auswahl in Menüs ── */
    function menu(b, key) {
      var rows = o.rows(), items, seen = Object.create(null);
      function opts(all, list, now) { return (all ? [{ label: all, on: !now, value: '' }, '-'] : []).concat(list.map(function (x) { return { label: x[1], detail: x[2], on: x[0] === now, value: x[0] }; })); }
      if (key === 'liste') items = opts('Alle Aktien', [['S', 'S&P 500', '500 größte Firmen der USA'], ['W', 'FTSE All-World', 'Große und mittlere Firmen weltweit'], ['A', 'FTSE Global All Cap', 'Dazu kleine Firmen']], f.liste);
      else if (key === 'region') items = opts('Alle Regionen', L.REGIONS.map(function (x) { return [x[0], x[0]]; }), f.region);
      else if (key === 'land') {
        rows.forEach(function (r) { var c = L.ctryOf(r); seen[c] = (seen[c] || 0) + 1; });
        items = opts('Alle Länder', Object.keys(seen).sort(function (x, y) { return L.countryName(x).localeCompare(L.countryName(y), 'de'); }).map(function (c) { return [c, L.countryName(c) + ' (' + seen[c].toLocaleString('de-DE') + ')']; }), f.land);
      } else if (key === 'sector') {
        rows.forEach(function (r) { if (r.sector) seen[r.sector] = 1; });
        items = opts('Alle Sektoren', Object.keys(seen).sort().map(function (s) { return [s, s]; }), f.sector);
      } else if (key === 'fvMethod') items = opts('', L.FV_METHODS, f.fvMethod);
      else if (key === 'days') items = opts('', DAYS.map(function (d) { return [d, d === 1 ? 'Letzter Handelstag' : 'Letzte ' + d + ' Handelstage']; }), f.days);
      UI.menu(b, items, { right: true, pick: function (it) { f[key] = it.value; changed(); redraw(); } });
    }

    o.el.addEventListener('click', function (ev) {
      var b = ev.target.closest('button');
      if (!b || !o.el.contains(b)) return;
      var d = b.dataset, i;
      if (d.goPage) open(d.goPage);
      else if (d.pick) menu(b, d.pick);
      else if (d.metric) {
        var r = L.rangeOf(f, d.metric), m = L.METRIC[d.metric];
        if (r[0] === null && r[1] === null) { L.setRange(f, d.metric, m.start[0], m.start[1]); changed(); }       /* wer eine Kennzahl hinzufügt, bekommt gleich eine sinnvolle Grenze */
        redraw();
        open('wert:' + d.metric);
      } else if (d.rule || d.sig) {
        var list = d.rule ? f.rules : f.signals, v = d.rule || d.sig;
        i = list.indexOf(v);
        if (i >= 0) list.splice(i, 1); else list.push(v);
        changed(); redraw();
      } else if (d.step) { i = (f.minSig || 0) + Number(d.step); f.minSig = i > 0 ? Math.min(12, i) : null; changed(); redraw(); }
      else if (d.reset !== undefined) { f = Q.filter(); changed(); redraw(); }
      else if (d.clear !== undefined) { L.setRange(f, cur().slice(5), null, null); changed(); paintRange(cur().slice(5), true); }
      else if (d.netoff !== undefined) { f.net = null; web.set(null, f.netMode); changed(); }
      else if (d.v !== undefined && b.parentNode.dataset.seg) {
        var seg = b.parentNode, k = seg.dataset.seg;
        UI.segSet(seg, d.v);
        f[k] = k === 'peYear' ? Number(d.v) : d.v;
        changed();
        if (k === 'netMode') { web.set(f.net, f.netMode); f.net = L.netSet(web.get()) ? web.get() : null; page().querySelector('[data-cut]').innerHTML = cutRow(); page().querySelector('[data-nettext]').textContent = netText(); }
        else if (k === 'peYear') redraw();
      }
    });
    o.el.addEventListener('input', function (ev) {
      var t = ev.target, d = t.dataset, key = cur().slice(5), r;
      if (d.find !== undefined) page().querySelector('[data-found]').innerHTML = metricList(t.value);
      else if (d.num !== undefined) { r = L.rangeOf(f, key); r[+d.num] = parse(t.value); L.setRange(f, key, r[0], r[1]); paintRange(key); changed(false); }
      else if (d.end !== undefined && hist) {
        var m = L.METRIC[key], e = +d.end, x = Number(t.value), v = Math.round((hist.lo + x / 100 * (hist.hi - hist.lo)) / m.step) * m.step;
        r = L.rangeOf(f, key);
        r[e] = e ? (x >= 99.5 ? null : v) : (x <= 0.5 ? null : v);                                              /* am Anschlag ist die Grenze offen */
        if (r[0] !== null && r[1] !== null && r[0] > r[1]) r[1 - e] = r[e];
        L.setRange(f, key, r[0] === null ? null : +r[0].toFixed(4), r[1] === null ? null : +r[1].toFixed(4));
        paintRange(key, true); changed(false);
      } else if (d.netcut !== undefined) { f.netCut = Number(t.value); t.style.setProperty('--p', (f.netCut - 60) / 37 * 100 + '%'); t.nextElementSibling.textContent = 'ab ' + f.netCut + '\u00a0%'; changed(false); }
    });
    o.el.addEventListener('change', function (ev) {
      var d = ev.target.dataset;
      if (d.sw) { f[d.sw] = ev.target.checked; changed(); }
      else if (d.num !== undefined || d.end !== undefined || d.netcut !== undefined) changed();
    });
    o.el.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' && ev.target.dataset.num !== undefined) ev.target.blur(); });

    o.el.classList.add('fpages');
    show(0);
    o.title('', false);
    return {
      get: function () { return JSON.parse(JSON.stringify(f)); },
      /* Von außen geändert, etwa über eine Marke oder eine Vorlage */
      set: function (x) { f = JSON.parse(JSON.stringify(x)); redraw(); },
      goto: function (p) { open(p); },
      depth: function () { return PATH.length; },
      back: back, redraw: redraw
    };
  }

  root.ScreenerFilterForm = { create: create, parse: parse, VERDICTS: VERDICTS };
})(window);
