/* Was ein Nutzer im Online-Chart anlegt: Zeichnungen je Aktie, Pine-Skripte, eigene Float-Werte und das Layout.
   Ohne DOM. Der Chart (docs/chart) arbeitet damit. Das Dashboard kennt den Teil nur, damit Anmelden, Abmelden und Löschen
   auf beiden Seiten dasselbe tun: Beide teilen sich denselben Speicher des Browsers und dasselbe Konto. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./watchlists.js'));
  else root.ScreenerChartData = factory(root.ScreenerWatchlists);
})(typeof self !== 'undefined' ? self : this, function (W) {
  'use strict';

  var KEY = 'screener-chart', OWN = 'screener-konto-chart', MAX_LAYOUT = 200000;
  var SYMBOL = /^[A-Z0-9_][A-Z0-9_.\-]{0,39}$/i, SCRIPT = /^[\p{L}\p{N}_\[(][\p{L}\p{N}_ \-+().\[\]&,%]{0,79}$/u;
  var LAYOUTS = ['breit', 'schmal'];                             /* Rechner und Handy brauchen je ein eigenes Layout */

  function str(x) { return JSON.stringify(x); }
  /* Sortierte Schlüssel: Gleicher Inhalt ergibt immer denselben Text, sonst sähe jeder Abgleich eine Änderung. */
  function map(raw, okKey, clean) {
    var out = {};
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) Object.keys(raw).sort().forEach(function (k) {
      var v = k !== '__proto__' && okKey(k) ? clean(raw[k]) : null;
      if (v !== null) out[k] = v;
    });
    return out;
  }
  function validScript(name) { return SCRIPT.test(name) && name.indexOf('..') < 0; }
  function sanitize(raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    return {
      v: 1,
      zeichnungen: map(raw.zeichnungen, function (k) { return SYMBOL.test(k); }, function (d) { return d && Array.isArray(d.drawings) && d.drawings.length ? d : null; }),
      skripte: map(raw.skripte, validScript, function (t) { return typeof t === 'string' ? t : null; }),
      float: map(raw.float, function (k) { return k.length <= 24; }, function (n) { return Number.isSafeInteger(n) && n > 0 ? n : null; }),
      layout: map(raw.layout, function (k) { return LAYOUTS.indexOf(k) >= 0; }, function (t) { return typeof t === 'string' && t.length <= MAX_LAYOUT ? t : null; })
    };
  }
  function empty() { return sanitize(null); }

  /* Drei Stände je Eintrag, undefined = nicht vorhanden. Geändert hat ihn nur eine Seite: Sie gilt. Beide: join entscheidet. */
  function mergeMap(base, local, remote, join) {
    var out = {};
    Object.keys(Object.assign({}, remote, local)).forEach(function (k) {
      var b = base[k], l = local[k], r = remote[k];
      if (str(l) === str(r) || str(r) === str(b)) r = l;
      else if (str(l) !== str(b)) r = l === undefined ? r : r === undefined ? l : join(k, b, l, r, out);
      if (r !== undefined) out[k] = r;
    });
    return out;
  }
  function byId(doc) {
    var out = {};
    ((doc && doc.drawings) || []).forEach(function (d) { out[d.id] = d; });
    return out;
  }
  /* Dieselbe Aktie auf zwei Geräten bearbeitet: Strich für Strich vereinigen, damit keiner verloren geht. */
  function joinDrawings(b, l, r) {
    var B = byId(b), R = byId(r), rename = {};
    var mine = l.drawings.map(function (d) {
      if (B[d.id] || !R[d.id] || str(R[d.id]) === str(d)) return d;
      var id = d.id, n = 2;                                      /* zufällig gleiche Kennung für zwei verschiedene Striche */
      while (R[id] || l.drawings.some(function (x) { return x.id === id; })) id = d.id + '-' + n++;
      rename[d.id] = id;
      return Object.assign({}, d, { id: id });
    });
    var all = mergeMap(B, byId({ drawings: mine }), R, function (k, x, y) { return y; });
    var seen = {}, doc = Object.assign({}, r, l), groups = {};
    doc.drawings = r.drawings.concat(mine).map(function (d) { return d.id; }).filter(function (id) { return all[id] && !seen[id] && (seen[id] = true); }).map(function (id) { return all[id]; });
    (r.groups || []).concat(l.groups || []).forEach(function (g) {
      var ids = g.ids.map(function (id) { return (l.groups || []).indexOf(g) >= 0 && rename[id] || id; }), old = groups[g.id];
      groups[g.id] = Object.assign({}, g, { ids: (old ? old.ids : []).concat(ids).filter(function (id, i, a) { return all[id] && a.indexOf(id) === i; }) });
    });
    delete doc.groups;
    if (Object.keys(groups).length) doc.groups = Object.keys(groups).map(function (k) { return groups[k]; });
    return doc;
  }
  /* base = Stand des letzten Abgleichs, null beim ersten Mal: Dann wird vereinigt und nichts gelöscht. */
  function merge(base, local, remote) {
    var b = base || empty(), mine = function (k, x, l) { return l; };
    return sanitize({
      zeichnungen: mergeMap(b.zeichnungen, local.zeichnungen, remote.zeichnungen, function (k, x, l, r) { return joinDrawings(x, l, r); }),
      /* Zwei Fassungen eines Skripts lassen sich nicht mischen. Die von hier bekommt einen eigenen Namen. */
      skripte: mergeMap(b.skripte, local.skripte, remote.skripte, function (k, x, l, r, out) {
        var n = 2, name;
        do { name = k.slice(0, 74) + ' (' + n++ + ')'; } while (local.skripte[name] !== undefined || remote.skripte[name] !== undefined || out[name] !== undefined);
        out[name] = l;
        return r;
      }),
      float: mergeMap(b.float, local.float, remote.float, mine),
      layout: mergeMap(b.layout, local.layout, remote.layout, base ? mine : function (k, x, l, r) { return r; })
    });
  }
  function createStore(storage) { return W.createStore(storage, { key: KEY, sanitize: sanitize }); }

  /* Der Teil für createSession in account.js. write bekommt den neuen Stand. */
  function part(store, write) {
    return { key: OWN, doc: 'charts', label: 'Chart', tooBig: 'konto/chart-zu-gross', sanitize: sanitize, merge: merge, empty: empty, read: store.get, write: write };
  }

  return { KEY: KEY, OWN: OWN, sanitize: sanitize, empty: empty, merge: merge, validScript: validScript, createStore: createStore, part: part };
});
