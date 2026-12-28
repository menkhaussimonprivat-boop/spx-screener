/* Trading Journal: Trades prüfen, zusammenführen und auswerten. Ohne DOM, damit es sich allein testen lässt.
   Dieselben Trades benutzt das Charting-Tool (daten/trades.json), daher die deutschen Feldnamen und Yahoo-Kürzel.
   Gerechnet wird nach Durchschnittskosten, Ordergebühren verteuern den Kauf und schmälern den Verkauf, Steuern bleiben außen vor. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./logic.js'), require('./watchlists.js'));
  else root.ScreenerTrades = factory(root.ScreenerLogic, root.ScreenerWatchlists);
})(typeof self !== 'undefined' ? self : this, function (L, W) {
  'use strict';

  var KEY = 'screener-trades', MAX_WORDS = 20000;
  var TEXTS = [['technicals', 'Technicals'], ['fundamentals', 'Fundamentals'], ['hypothese', 'Hypothesis'], ['invalidation', 'Invalidation']];
  var FIELDS = ['seite', 'symbol', 'name', 'menge', 'preis', 'waehrung', 'gebuehr', 'datum', 'zeit', 'technicals', 'fundamentals', 'hypothese', 'invalidation', 'original'];
  var SYMBOL = /^[A-Z0-9^][A-Z0-9.\-=^&_]{0,23}$/, ISIN = /^[A-Z]{2}[A-Z0-9]{9}\d$/;       /* ISIN statt Kürzel: Papiere ohne Yahoo-Kurs, z. B. Optionsscheine */
  /* Notierungen derselben Aktie, die Heimatbörse zuerst: Der Trade kann die eine nennen, die Liste „Owned“ die andere.
     Hier stehen die wichtigsten, alle übrigen kommen aus den Daten des Screeners dazu (addTwins). */
  var TWINS = [['SAP.DE', 'SAP'], ['GOOGL', 'GOOG'], ['9618.HK', 'JD'], ['NOVO-B.CO', 'NVO'], ['9988.HK', 'BABA'], ['9888.HK', 'BIDU']];
  /* pairs = [[Kürzel im Screener, Zweitnotierung], …] */
  function addTwins(pairs) {
    pairs.forEach(function (p) {
      var a = family(p[0]), b = family(p[1]);
      if (a.indexOf(p[1]) >= 0) return;
      if (b.length > 1) return;                                      /* gehört schon zu einer anderen Aktie */
      if (a.length > 1) a.push(p[1]); else TWINS.push([p[0], p[1]]);
    });
  }

  function pos(v) { return typeof v === 'number' && isFinite(v) && v > 0; }
  function isDate(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    var d = new Date(s + 'T00:00:00Z');
    return !isNaN(d) && d.toISOString().slice(0, 10) === s;
  }
  function isTime(s) { return /^([01]\d|2[0-3]):[0-5]\d$/.test(s); }
  function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

  /* Ein Trade in fester Reihenfolge der Felder oder null, wenn sich mit ihm nicht rechnen lässt. Unbekannte Felder bleiben erhalten. */
  function clean(t) {
    if (!t || typeof t !== 'object' || typeof t.kennung !== 'string' || !/^[\w-]{1,64}$/.test(t.kennung)) return null;
    if (typeof t.id !== 'number' || t.id < 1 || t.id % 1 || (t.seite !== 'kauf' && t.seite !== 'verkauf')) return null;
    if (typeof t.symbol !== 'string' || !SYMBOL.test(t.symbol) || !pos(t.menge) || !(pos(t.preis) || t.preis === 0)) return null;
    if (typeof t.waehrung !== 'string' || !/^[A-Za-z]{3}$/.test(t.waehrung) || !isDate(t.datum) || (t.zeit && !isTime(t.zeit)) || (t.gebuehr && !pos(t.gebuehr))) return null;
    var o = { id: t.id, kennung: t.kennung, erfasst: typeof t.erfasst === 'string' ? t.erfasst : '' };
    FIELDS.forEach(function (k) { o[k] = t[k] === undefined || t[k] === null ? '' : t[k]; });
    Object.keys(t).sort().forEach(function (k) { if (!(k in o) && k !== '__proto__' && /^(string|number|boolean)$/.test(typeof t[k])) o[k] = t[k]; });
    return o;
  }
  /* Ältere Sicherungen des Charting-Tools kennen noch keine Kennung. Sie bekommen dieselbe wie dort (server/trades.py), damit nichts doppelt ankommt. */
  function withKeys(list) {
    return list.map(function (t) {
      if (!t || typeof t !== 'object' || t.kennung) return t;
      var c = JSON.parse(JSON.stringify(t));
      c.kennung = 'a' + t.id + '-' + String(t.erfasst || '').replace(/\D/g, '').slice(0, 14);
      return c;
    });
  }
  function byKey(list, key) { return list.filter(function (t) { return t.kennung === key; })[0] || null; }
  function sanitize(raw) {
    var out = { v: 1, trades: [] }, seen = Object.create(null);
    (raw && Array.isArray(raw.trades) ? raw.trades : []).forEach(function (t) {
      var c = clean(t);
      if (c && !seen[c.kennung]) { seen[c.kennung] = 1; out.trades.push(c); }
    });
    return renumber(out);
  }
  function empty() { return { v: 1, trades: [] }; }
  /* Die laufende Nummer vergibt jedes Gerät für sich. Treffen zwei gleiche zusammen, behält sie der Trade, der schon länger im Konto steht. */
  function renumber(d) {
    var used = Object.create(null), max = d.trades.reduce(function (m, t) { return Math.max(m, t.id); }, 0);
    d.trades.forEach(function (t) { if (used[t.id]) t.id = ++max; used[t.id] = 1; });
    return d;
  }

  /* Drei Stände wie bei den Watchlists: base = letzter Abgleich, null beim ersten Mal. Gelöscht wird nur, was die andere Seite nicht inzwischen geändert hat. */
  function merge(base, local, remote) {
    var B = base ? base.trades : [], out = [];
    remote.trades.forEach(function (r) {
      var l = byKey(local.trades, r.kennung), b = byKey(B, r.kennung);
      if (!l) { if (!b || !same(b, r)) out.push(r); return; }
      if (!b) { out.push(r); return; }
      var m = {};
      Object.keys(r).concat(Object.keys(l)).forEach(function (k) {
        var v = l[k] !== b[k] ? l[k] : r[k];
        if (v !== undefined) m[k] = v;
      });
      out.push(m);
    });
    local.trades.forEach(function (l) {
      if (byKey(remote.trades, l.kennung)) return;
      var b = byKey(B, l.kennung);
      if (!b || !same(b, l)) out.push(l);
    });
    return sanitize(JSON.parse(JSON.stringify({ trades: out })));
  }

  /* Zeitlich. Ohne Uhrzeit zählt die Reihenfolge der Eingabe: nicht vor früher genannten Trades desselben Tages. */
  function sorted(trades) {
    var late = Object.create(null), at = Object.create(null);
    trades.slice().sort(function (a, b) { return a.id - b.id; }).forEach(function (t) {
      var k = t.symbol + '|' + t.datum, v = t.zeit || late[k] || '';
      at[t.id] = v;
      if (!late[k] || v > late[k]) late[k] = v;
    });
    function cmp(a, b) { return a < b ? -1 : a > b ? 1 : 0; }
    return trades.slice().sort(function (a, b) { return cmp(a.datum, b.datum) || cmp(at[a.id], at[b.id]) || a.id - b.id; });
  }

  /* Trades mit Ergebnis je Verkauf und Positionen je Aktie und Währung. */
  function evaluate(trades) {
    var P = Object.create(null), list = [], out = sorted(trades).map(function (raw) {
      var t = {}, k = raw.symbol + '|' + raw.waehrung, p = P[k], fee = raw.gebuehr || 0;
      Object.keys(raw).forEach(function (x) { t[x] = raw[x]; });
      if (!p) list.push(p = P[k] = { symbol: raw.symbol, name: '', waehrung: raw.waehrung, menge: 0, schnitt: 0, realisiert: 0, ohneKauf: 0, verkauft: false });
      if (raw.name) p.name = raw.name;
      if (raw.seite === 'kauf') {
        var sum = p.menge + raw.menge;
        p.schnitt = (p.menge * p.schnitt + raw.menge * raw.preis + fee) / sum;
        p.menge = sum;
        return t;
      }
      var part = Math.min(raw.menge, p.menge), lack = raw.menge - part;
      t.ohneKauf = lack < 1e-9 * raw.menge ? 0 : lack;                                   /* Rundungsrest zählt nicht */
      t.ergebnis = part ? part * (raw.preis - fee / raw.menge - p.schnitt) : null;
      t.einstand = part ? part * p.schnitt : null;
      if (part) p.verkauft = true;
      p.realisiert += t.ergebnis || 0;
      p.ohneKauf += t.ohneKauf;
      p.menge -= part;
      if (p.menge < 1e-9 * raw.menge) p.menge = 0;
      return t;
    });
    return { trades: out, positions: list };
  }

  /* ── Eingabe ── */
  /* Englische und deutsche Schreibweise. Der Punkt trennt wie überall auf der Seite die Nachkommastellen. 1,234 könnte beides heißen und wird
     nachgefragt statt geraten, ebenso wird 187,50 verstanden: Auf deutschen Handys zeigt die Zifferntastatur nur das Komma. */
  function number(text) {
    var s = String(text || '').replace(/\s/g, '');
    if (/^[1-9]\d{0,2},\d{3}$/.test(s)) return { error: s + ' is ambiguous. Write ' + s.replace(',', '') + ' or ' + s.replace(',', '.') + '.' };
    if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s) && /,.*[,.]/.test(s)) s = s.replace(/,/g, '');
    else if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s) && /\..*[,.]/.test(s) || /^\d+,\d+$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
    return /^\d+(\.\d+)?$/.test(s) ? { value: Number(s) } : { error: '“' + s + '” is not a positive number.' };
  }
  function today(now) { return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(now || new Date()); }
  /* Angaben aus dem Formular (alles Text) → { values } oder { error, field }. */
  function parse(f, now) {
    var v = {}, bad = null;
    function fail(field, error) { if (!bad) bad = { field: field, error: error }; }
    function num(field, label, optional) {
      if (!String(f[field] || '').trim()) { if (!optional) fail(field, label + ' is missing.'); v[field] = ''; return; }
      var n = number(f[field]);
      if (n.error) fail(field, label + ': ' + n.error);
      else if (!n.value && !optional && !(f.frei && field === 'preis')) fail(field, label + ' has to be greater than 0.');
      v[field] = n.value;
    }
    v.seite = f.seite;
    if (v.seite !== 'kauf' && v.seite !== 'verkauf') fail('seite', 'Choose buy or sell.');
    v.symbol = L.yahooSymbol(String(f.symbol || '').trim().toUpperCase());
    if (!SYMBOL.test(v.symbol)) fail('symbol', v.symbol ? '“' + v.symbol.slice(0, 32) + '” is not a valid ticker.' : 'The ticker is missing.');
    num('menge', 'Number of shares'); num('preis', 'Price');
    v.waehrung = String(f.waehrung || '').trim();
    if (v.waehrung !== 'GBp') v.waehrung = v.waehrung.toUpperCase();
    if (!/^[A-Za-z]{3}$/.test(v.waehrung)) fail('waehrung', 'Choose a currency.');
    num('gebuehr', 'Fee', true);
    v.datum = String(f.datum || '');
    if (!isDate(v.datum)) fail('datum', 'The date is missing.');
    else if (v.datum > today(now)) fail('datum', 'The date is in the future.');
    v.zeit = String(f.zeit || '').slice(0, 5);
    if (v.zeit && !isTime(v.zeit)) fail('zeit', 'Time as HH:MM.');
    TEXTS.forEach(function (t) { v[t[0]] = String(f[t[0]] || '').trim().slice(0, MAX_WORDS); });
    return bad || { values: v };
  }

  /* ── Änderungen: rein, geben { data, … } zurück ── */
  function newKey() {
    var a = new Uint8Array(16), s = '';
    crypto.getRandomValues(a);
    for (var i = 0; i < a.length; i++) s += (a[i] + 256).toString(16).slice(1);
    return s;
  }
  function add(d, values, now) {
    var t = { id: d.trades.reduce(function (m, x) { return Math.max(m, x.id); }, 0) + 1, kennung: newKey(), erfasst: (now || new Date()).toISOString() };
    Object.keys(values).forEach(function (k) { t[k] = values[k]; });
    return { data: sanitize({ trades: d.trades.concat([t]) }), kennung: t.kennung };
  }
  function edit(d, kennung, values) {
    if (!byKey(d.trades, kennung)) return { data: d, error: 'This trade no longer exists.' };
    return { kennung: kennung, data: sanitize({ trades: d.trades.map(function (t) {
      if (t.kennung !== kennung) return t;
      var c = JSON.parse(JSON.stringify(t));
      Object.keys(values).forEach(function (k) { c[k] = values[k]; });
      return c;
    }) }) };
  }
  function remove(d, kennung) { return { data: { v: 1, trades: d.trades.filter(function (t) { return t.kennung !== kennung; }) } }; }

  /* ── Owned ──
     Nur der Wechsel zählt: Kommt eine Aktie durch einen Trade ins Depot, wandert sie in die Liste, ist alles verkauft, geht sie wieder.
     Wer die Liste von Hand ändert, dem redet das Journal nicht hinein. */
  function open(trades) {
    var s = Object.create(null);
    evaluate(trades).positions.forEach(function (p) { if (p.menge > 0 && !ISIN.test(p.symbol)) s[p.symbol] = 1; });
    return s;
  }
  function family(symbol) { return TWINS.filter(function (g) { return g.indexOf(symbol) >= 0; })[0] || [symbol]; }
  function applyOwned(lists, before, after) {
    var a = open(before), b = open(after), res = { data: W.withOwned(lists) };
    function inOwned(symbol) { var f = family(symbol); return W.find(res.data, W.OWNED).tickers.filter(function (t) { return f.indexOf(L.yahooSymbol(t)) >= 0; }); }
    Object.keys(a).forEach(function (s) {
      if (family(s).some(function (x) { return b[x]; })) return;
      inOwned(s).forEach(function (t) { res = W.removeTicker(res.data, W.OWNED, t); });
    });
    Object.keys(b).forEach(function (s) { if (!a[s] && !inOwned(s).length) res = W.addTickers(res.data, W.OWNED, [s]); });
    return { data: res.data };
  }

  function createStore(storage) { return W.createStore(storage, { key: KEY, sanitize: sanitize }); }

  return {
    KEY: KEY, TEXTS: TEXTS, ISIN: ISIN, withKeys: withKeys, clean: clean, sanitize: sanitize, empty: empty, merge: merge, evaluate: evaluate, number: number, today: today, parse: parse,
    add: add, edit: edit, remove: remove, find: function (d, k) { return byKey(d.trades, k); }, family: family, addTwins: addTwins, applyOwned: applyOwned, createStore: createStore
  };
});
