/* Eigene Kandidaten-Suchen: Was eine Suche verlangt, in Worten; welche Aktien sie findet und warum; Vorlagen zum Anfangen.
   Ohne DOM. Eine Suche ist ein Filter wie in der Aktienliste (logic.js), gespeichert in savedfilters.js. Dazu kommen die Auslöser der Regeln aus
   docs/data/hits.json, die der Lauf für alle Aktien mitschreibt (candidates.triggers im Python-Teil). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./logic.js'));
  else root.ScreenerSearches = factory(root.ScreenerLogic);
})(typeof self !== 'undefined' ? self : this, function (L) {
  'use strict';

  var STANDARD = 'standard';                                   /* Kennung der Suche aus config.yaml, die jeder sieht */

  /* Hängt jeder Aktie ihre Auslöser an und liefert das Verzeichnis der Regeln: { list, byKey, window, date }. Ohne Datei bleibt es leer. */
  function attach(rows, data) {
    var rules = (data && data.rules) || [], hits = (data && data.hits) || {}, byKey = Object.create(null);
    rules.forEach(function (r) { byKey[r.key] = r; });
    rows.forEach(function (row) {
      var mine = Object.prototype.hasOwnProperty.call(hits, row.ticker) ? hits[row.ticker] : [];
      row.hits = mine.filter(function (h) { return rules[h[0]]; }).map(function (h) { return { key: rules[h[0]].key, ago: h[1], date: h[2], since: h[3] === undefined ? null : h[3] }; });
    });
    return { list: rules, byKey: byKey, window: (data && data.window) || 30, date: (data && data.date) || null };
  }
  /* Bezeichnungen für Signale (meta.signals aus latest.json) und Regeln. Unbekanntes behält sein Kürzel, damit es sich entfernen lässt. */
  function names(signals, index) {
    var sig = Object.create(null);
    (signals || []).forEach(function (s) { sig[s.code] = s.label; });
    return {
      signal: function (code) { return sig[code] || code; },
      rule: function (key) { var r = index && index.byKey[key]; return r ? r.name : key; }
    };
  }

  function plain(x) { return x.toLocaleString('de-DE', { maximumFractionDigits: 2 }); }
  function unitOf(m) { return m.unit ? '\u00a0' + m.unit : ''; }

  /* Eine Grenze in Worten: „Qualitätsscore ab 7“, „30 % unter 200-Wochen-Schnitt“, „KGV aktuell 5 bis 15“. */
  function rangeText(f, key, lo, hi) {
    var m = L.METRIC[key], u = unitOf(m), name = m.name;
    if (key === 'fpe_sel') name += ' +' + f.peYear;
    if (m.under && lo === null && hi <= 0) return hi === 0 ? 'Kurs unter ' + m.under : plain(-hi) + u + ' unter ' + m.under;
    if (key === 'upside') {
      var by = f.fvMethod === 'fv' ? '' : ' (' + L.FV_METHODS.filter(function (x) { return x[0] === f.fvMethod; })[0][1] + ')';
      if (hi === null && lo >= 0) return lo === 0 ? 'Kurs unter Fair Value' + by : plain(lo) + u + ' unter Fair Value' + by;
      name += by;
    }
    if (m.unit === 'Jahre') u = (hi === null ? lo : hi) === 1 ? '\u00a0Jahr' : '\u00a0Jahren';       /* „ab 5 Jahren“ */
    return name + (lo !== null && hi !== null ? ' ' + plain(lo) + ' bis ' + plain(hi) : lo !== null ? ' ab ' + plain(lo) : ' bis ' + plain(hi)) + u;
  }
  function netText(f) {
    var parts = [], first = f.net[0];
    if (f.netMode === 'min' && f.net.every(function (v) { return v === first; })) return 'Spinnennetz: auf allen Achsen ab ' + first;
    L.AXES.forEach(function (a, i) { if (f.net[i] !== null) parts.push(a.name + (f.netMode === 'like' ? ' ' : ' ab ') + f.net[i]); });
    return (f.netMode === 'like' ? 'Profil zu ' + f.netCut + '\u00a0% wie ' : 'Spinnennetz: ') + parts.join(', ');
  }
  var LISTS = { S: 'S&P 500', W: 'FTSE All-World', A: 'FTSE Global All Cap' };

  /* Alle Bedingungen eines Filters einzeln: [{ id, text, kind }]. Mit der id nimmt without() genau diese eine heraus. kind trennt Auslöser vom Rest. */
  function conditions(f, n) {
    var out = [];
    function add(id, text, kind) { out.push({ id: id, text: text, kind: kind || 'wert' }); }
    f.rules.forEach(function (k) { add('regel:' + k, n.rule(k), 'ausloeser'); });
    f.signals.forEach(function (c) { add('sig:' + c, n.signal(c), 'ausloeser'); });
    if (f.onlyNew) add('neu', 'Neues Signal seit dem letzten Lauf', 'ausloeser');
    if (f.minSig !== null) add('minSig', 'Mindestens ' + plain(f.minSig) + (f.minSig === 1 ? ' Signal' : ' Signale'), 'ausloeser');
    if (f.q) add('q', '„' + f.q + '“');
    L.rangesOf(f).forEach(function (r) { add('wert:' + r.key, rangeText(f, r.key, r.lo, r.hi)); });
    if (f.growth) add('prognose', 'Wachstum laut Prognose');
    if (L.netSet(f.net)) add('netz', netText(f), 'netz');
    if (f.completeOnly) add('voll', 'Vollständige Daten');
    if (f.liste) add('liste', LISTS[f.liste]);
    if (f.region) add('region', f.region);
    if (f.land) add('land', L.countryName(f.land));
    if (f.sector) add('sector', f.sector);
    return out;
  }
  /* Eine Kopie des Filters ohne diese Bedingung. */
  function without(filter, id) {
    var f = JSON.parse(JSON.stringify(filter)), i = id.indexOf(':'), kind = i < 0 ? id : id.slice(0, i), key = i < 0 ? '' : id.slice(i + 1);
    if (kind === 'regel') f.rules = f.rules.filter(function (k) { return k !== key; });
    else if (kind === 'sig') f.signals = f.signals.filter(function (k) { return k !== key; });
    else if (kind === 'wert') L.setRange(f, key, null, null);
    else if (kind === 'neu') f.onlyNew = false;
    else if (kind === 'prognose') f.growth = false;
    else if (kind === 'netz') f.net = null;
    else if (kind === 'voll') f.completeOnly = false;
    else if (kind === 'minSig') f.minSig = null;
    else f[kind] = '';
    return f;
  }
  function either(list, all, max) {
    if (list.length > max) return list.slice(0, max - 1).join(', ') + (all ? ' und ' : ' oder ') + (list.length - max + 1) + ' weitere';
    return list.length < 2 ? list.join('') : list.slice(0, -1).join(', ') + (all ? ' und ' : ' oder ') + list[list.length - 1];
  }
  /* Der ganze Filter in ein, zwei Sätzen, wie er unter dem Namen der Suche steht. */
  function summary(f, n) {
    var parts = [], rest = conditions(f, n).filter(function (c) { return c.kind !== 'ausloeser' || c.id === 'neu' || c.id === 'minSig'; }).map(function (c) { return c.text; });
    if (f.rules.length) parts.push(either(f.rules.map(n.rule), f.ruleMode === 'all', 2) + (f.days === 1 ? ' am letzten Handelstag' : ' in den letzten ' + f.days + ' Handelstagen'));
    if (f.signals.length) parts.push(either(f.signals.map(n.signal), f.sigMode === 'all', 2));
    if (rest.length) parts.push(rest.slice(0, 5).join(', ') + (rest.length > 5 ? ' und ' + (rest.length - 5) + ' weitere' : ''));
    return parts.join('. ');
  }

  /* Wert einer Kennzahl für die Anzeige, mit Einheit. */
  function metricText(row, key, f) {
    var m = L.METRIC[key], v = L.value(row, key, f);
    if (typeof v !== 'number' || !isFinite(v)) return '–';
    if (key === 'quality') return v + '/10';
    if (key === 'mcap_usd') return L.fmtBig(v) + '\u00a0$';
    if (m.unit === '%') return L.fmtPct(v, Math.abs(v) < 10 ? 1 : 0, /_dist$|^chg_|^upside$|_upside$|^rev_|^ebit_cagr$|^eps_fc$|^div_cagr5$|^sh_chg5$/.test(key));
    if (m.unit === 'Jahre') return v + (v === 1 ? '\u00a0Jahr' : '\u00a0Jahre');
    return L.fmt(v, key === 'peg' ? 2 : /^rsi_/.test(key) ? 0 : 1);
  }
  /* Die Werte, nach denen eine Suche fragt, für eine Aktie: [[Name, Wert], …]. So steht bei jedem Treffer, warum er da ist. */
  function facts(row, f, max) {
    return L.rangesOf(f).slice(0, max || 4).map(function (r) { return [r.key === 'fpe_sel' ? 'KGV +' + f.peYear : L.METRIC[r.key].name, metricText(row, r.key, f)]; });
  }

  /* Wendet eine Suche an. Neu ist ein Treffer, dessen Auslöser am letzten Handelstag seiner Börse lag oder dessen Signal seit dem letzten Lauf dazukam.
     Sucht der Nutzer nur nach Kennzahlen, gibt es keinen Auslöser und damit kein „neu“ (dated = false). */
  function evaluate(rows, f) {
    var dated = f.rules.length > 0, signals = f.signals.length > 0, like = L.netSet(f.net) && f.netMode === 'like';
    var items = rows.filter(function (r) { return L.matches(r, f); }).map(function (r) {
      var hits = dated ? L.ruleHits(r, f) : [], own = signals ? (r.signals || []).filter(function (s) { return f.signals.indexOf(s) >= 0; }) : [];
      var fresh = dated ? hits.some(function (h) { return h.ago === 0; }) : own.some(function (s) { return (r.new_sig || []).indexOf(s) >= 0; });
      return { row: r, hits: hits, signals: own, ago: hits.length ? hits[0].ago : null, isNew: fresh, score: like ? L.netScore(r, f.net) : null };
    });
    return { items: sortItems(items, 'standard', f), nNew: items.filter(function (i) { return i.isNew; }).length, dated: dated || signals };
  }
  function kinds(hits) { var seen = Object.create(null), n = 0; hits.forEach(function (h) { if (!seen[h.key]) { seen[h.key] = 1; n++; } }); return n; }
  function down(a, b) { return (b === null || b === undefined ? -Infinity : b) - (a === null || a === undefined ? -Infinity : a) || 0; }
  /* how: „standard“ (Neues zuerst, dann mehr Gründe, dann Qualität) oder der Schlüssel einer Spalte, auf Wunsch mit „:asc“. Fehlende Werte stehen am Ende. */
  function sortItems(items, how, f) {
    if (how && how !== 'standard') {
      var p = how.split(':'), order = Object.create(null);
      L.sortRows(items.map(function (i) { return i.row; }), p[0], p[1] || 'desc', f).forEach(function (r, i) { order[r.ticker] = i; });
      return items.slice().sort(function (a, b) { return order[a.row.ticker] - order[b.row.ticker]; });
    }
    return items.slice().sort(function (a, b) {
      return down(a.score, b.score) || (b.isNew ? 1 : 0) - (a.isNew ? 1 : 0) || kinds(b.hits) + b.signals.length - kinds(a.hits) - a.signals.length ||
        (a.ago === null ? 0 : a.ago - b.ago) || down(a.row.quality, b.row.quality) || down(a.row.upside, b.row.upside) || String(a.row.ticker).localeCompare(String(b.row.ticker));
    });
  }

  function filter(x) { return Object.assign(JSON.parse(JSON.stringify(L.DEFAULT_FILTER)), x || {}); }
  /* Die Standard-Suche aus candidates.json als Filter, damit sie sich als eigene Suche weiterbearbeiten lässt. */
  function standardFilter(c) {
    var f = filter({ rules: ((c && c.setups) || []).map(function (s) { return s.key; }), days: (c && c.window) || 10, growth: !!(c && c.forecast_growth) });
    if (c && c.min_quality) f.minQuality = c.min_quality;
    if (c && c.min_mcap_musd) L.setRange(f, 'mcap_usd', c.min_mcap_musd / 1000, null);
    return f;
  }

  /* Vorlagen: ein Anfang, den jeder ändern kann. Grenzen aus der Verteilung über alle Aktien gewählt, sodass jede einige Dutzend Treffer liefert. */
  var TEMPLATES = [
    { key: 'quali', name: 'Günstige Qualität', text: 'Solide Firmen, deren Kurs weit unter dem errechneten Fair Value liegt.', icon: 'tag', color: 'blue',
      filter: filter({ minQuality: 8, minUpside: 25, growth: true, ranges: { mcap_usd: [1, null] } }) },
    { key: 'dividende', name: 'Solide Dividende', text: 'Ab 3 % Rendite, seit Jahren steigend und vom Gewinn gedeckt.', icon: 'coins', color: 'green',
      filter: filter({ minQuality: 5, ranges: { div_yield: [3, null], payout: [null, 70], div_streak: [5, null], mcap_usd: [1, null] } }) },
    { key: 'wachstum', name: 'Wachstum zum fairen Preis', text: 'Hohe Kapitalrendite, wachsender Gewinn und ein PEG unter 1.', icon: 'trend', color: 'purple',
      filter: filter({ minQuality: 7, maxPeg: 1, growth: true, ranges: { eps_fc: [10, null], roce: [15, null], mcap_usd: [1, null] } }) },
    { key: 'ausverkauf', name: 'Im Ausverkauf', text: 'Gute Firmen, die gerade überverkauft sind.', icon: 'down', color: 'orange',
      filter: filter({ minQuality: 6, maxRsiW: 35, ranges: { hi52_dist: [null, -25], mcap_usd: [1, null] } }) },
    { key: 'rundum', name: 'Rundum stark', text: 'Bei Preis, Wachstum, Rentabilität und Bilanz besser als die Mitte aller Aktien.', icon: 'web', color: 'teal',
      filter: filter({ net: [50, 50, 50, 50, 50, null] }) }
  ];

  /* Verteilung einer Kennzahl für den Schieberegler: 2 % der Werte an jedem Ende zählen in die Randklasse, sonst drückten Ausreißer alles in einen Balken. */
  function histogram(rows, key, f, count) {
    var m = L.METRIC[key], n = count || 32, v = [];
    rows.forEach(function (r) { var x = L.value(r, key, f); if (typeof x === 'number' && isFinite(x) && (!m.pos || x > 0)) v.push(x / m.scale); });
    if (v.length < 5) return null;
    v.sort(function (a, b) { return a - b; });
    function at(p) { return v[Math.min(v.length - 1, Math.max(0, Math.round(p * (v.length - 1))))]; }
    var lo = Math.floor(at(0.02) / m.step) * m.step, hi = Math.ceil(at(0.98) / m.step) * m.step, bins = [];
    if (hi <= lo) hi = lo + m.step;
    for (var i = 0; i < n; i++) bins.push(0);
    v.forEach(function (x) { bins[Math.max(0, Math.min(n - 1, Math.floor((x - lo) / (hi - lo) * n)))]++; });
    function tidy(x) { return Math.round(x * 1e6) / 1e6; }
    return { lo: tidy(lo), hi: tidy(hi), bins: bins, n: v.length, median: tidy(at(0.5)), missing: rows.length - v.length };
  }

  return {
    STANDARD: STANDARD, TEMPLATES: TEMPLATES, attach: attach, names: names, conditions: conditions, without: without, summary: summary, rangeText: rangeText,
    metricText: metricText, facts: facts, evaluate: evaluate, sortItems: sortItems, standardFilter: standardFilter, histogram: histogram, filter: filter
  };
});
