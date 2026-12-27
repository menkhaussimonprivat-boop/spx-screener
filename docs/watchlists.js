/* Watchlists: beliebig viele benannte Listen von Tickern, die ein Browser über mehrere Besuche hinweg behält.
   Ohne DOM, damit sich alles separat testen lässt; der Speicher (localStorage) wird übergeben.
   Die Listen liegen in diesem Browser. Auf andere Geräte kommen sie über das Konto (account.js) oder als Datei (exportJson, importMerge).
   Alles, was von außen kommt (gespeicherter Text, importierte Datei), geht durch sanitize: Es wird nie dem Inhalt vertraut. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ScreenerWatchlists = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var KEY = 'screener-watchlists';
  var MAX_NAME = 40, MAX_LISTS = 50, MAX_TICKERS = 1000, MAX_IMPORT = 1000000;

  function empty() { return { v: 1, lists: [] }; }
  function clone(d) { return JSON.parse(JSON.stringify(d)); }
  /* Karten ohne Prototyp: Ein Name wie „constructor“ oder „__proto__“ darf keinen Treffer vortäuschen. */
  function map() { return Object.create(null); }

  /* Feste Liste der Aktien im Besitz. Sie heißt überall gleich und trägt immer dieselbe Kennung: So finden Screener und Charting-Tool sie im selben Konto.
     Gespeichert wird sie erst, wenn etwas geändert wird; bis dahin ergänzt withOwned sie für die Anzeige. */
  var OWNED = 'owned', OWNED_NAME = 'Owned';

  /* Ticker wie im Dashboard: Großbuchstaben, Ziffern, Punkt, Bindestrich (BRK.B, 7203.T, M&M.NS).
     Aus dem Charting-Tool kommen auch Indizes, Währungen und Futures von Yahoo dazu (^GDAXI, EURUSD=X, GC=F). */
  function normTicker(x) {
    var t = String(x === null || x === undefined ? '' : x).trim().toUpperCase();
    return /^[A-Z0-9^][A-Z0-9.\-_&=]{0,31}$/.test(t) ? t : '';
  }
  /* Eingabe mit mehreren Tickern, getrennt durch Leerzeichen, Komma, Semikolon oder Zeilenumbruch. */
  function parseTickers(text) {
    var seen = map(), tickers = [], invalid = [];
    String(text === null || text === undefined ? '' : text).split(/[\s,;]+/).forEach(function (tok) {
      if (!tok) return;
      var t = normTicker(tok);
      if (!t) { invalid.push(tok.slice(0, 32)); return; }
      if (!seen[t]) { seen[t] = 1; tickers.push(t); }
    });
    return { tickers: tickers, invalid: invalid };
  }
  function cleanName(x) {
    return String(x === null || x === undefined ? '' : x).replace(/[\u0000-\u001f\u007f\s]+/g, ' ').trim().slice(0, MAX_NAME).trim();
  }
  function newId(taken) {
    var id;
    do { id = 'w' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); } while (taken[id]);
    return id;
  }
  function idsOf(d) { var m = map(); d.lists.forEach(function (l) { m[l.id] = 1; }); return m; }
  function uniqueName(name, taken) {
    if (!taken[name.toLowerCase()]) return name;
    for (var n = 2; ; n++) {
      var cand = name.slice(0, MAX_NAME - String(n).length - 3).trim() + ' (' + n + ')';
      if (!taken[cand.toLowerCase()]) return cand;
    }
  }

  /* Macht aus beliebigem Inhalt gültige Daten. Fehlerhaftes fällt weg, nichts wirft. */
  function sanitize(raw) {
    var out = empty(), ids = map(), names = map();
    var lists = raw && typeof raw === 'object' && Array.isArray(raw.lists) ? raw.lists : [];
    /* Owned zuerst: Sie steht immer vorn und behält ihren Namen, auch wenn eine andere Liste genauso heißt. Für die Obergrenze zählt sie nicht mit. */
    lists = lists.filter(function (l) { return l && typeof l === 'object'; });
    lists = lists.filter(function (l) { return l.id === OWNED; }).slice(0, 1).concat(lists.filter(function (l) { return l.id !== OWNED; }));
    lists.forEach(function (l) {
      if (countOwn(out) >= MAX_LISTS) return;
      var name = l.id === OWNED ? OWNED_NAME : cleanName(l.name);
      if (!name) return;
      var id = typeof l.id === 'string' && /^[a-z0-9]{1,24}$/.test(l.id) && !ids[l.id] ? l.id : newId(ids);
      var seen = map(), tickers = [];
      (Array.isArray(l.tickers) ? l.tickers : []).forEach(function (t) {
        t = normTicker(t);
        if (t && !seen[t] && tickers.length < MAX_TICKERS) { seen[t] = 1; tickers.push(t); }
      });
      name = uniqueName(name, names);
      ids[id] = 1; names[name.toLowerCase()] = 1;
      out.lists.push({ id: id, name: name, tickers: tickers });
    });
    return out;
  }

  /* Zahl der selbst angelegten Listen, also ohne Owned. */
  function countOwn(d) { return d.lists.filter(function (l) { return l.id !== OWNED; }).length; }
  /* Derselbe Stand mit Owned an erster Stelle. Eine selbst angelegte Liste dieses Namens wird dazu übernommen, statt eine zweite daneben zu stellen. */
  function withOwned(d) {
    if (find(d, OWNED)) return d;
    var c = clone(d), mine = c.lists.filter(function (l) { return l.name.toLowerCase() === OWNED_NAME.toLowerCase(); })[0];
    return { v: 1, lists: [{ id: OWNED, name: OWNED_NAME, tickers: mine ? mine.tickers : [] }].concat(c.lists.filter(function (l) { return l !== mine; })) };
  }
  /* Schreibt Ticker um, z. B. BRK-B aus dem Charting-Tool zu BRK.B. fn liefert den neuen Ticker oder '' für „bleibt“. Doppelte fallen weg. */
  function mapTickers(d, fn) {
    var c = clone(d), changed = false;
    c.lists.forEach(function (l) {
      var seen = map();
      l.tickers = l.tickers.map(function (t) { var n = normTicker(fn(t)) || t; if (n !== t) changed = true; return n; })
        .filter(function (t) { if (seen[t]) return false; seen[t] = 1; return true; });
    });
    return { data: c, changed: changed };
  }

  function find(d, id) {
    for (var i = 0; i < d.lists.length; i++) if (d.lists[i].id === id) return d.lists[i];
    return null;
  }
  function nameTaken(d, name, exceptId) {
    var low = name.toLowerCase();
    return d.lists.some(function (l) { return l.id !== exceptId && l.name.toLowerCase() === low; });
  }
  function fail(d, error) { return { data: d, error: error }; }

  /* Die Änderungen sind rein: Sie lassen die Eingabe unberührt und geben { data, … } oder { data, error } zurück. */
  function createList(d, name) {
    var n = cleanName(name);
    if (!n) return fail(d, 'Bitte einen Namen eingeben.');
    if (countOwn(d) >= MAX_LISTS) return fail(d, 'Mehr als ' + MAX_LISTS + ' Watchlists sind nicht möglich.');
    if (nameTaken(d, n)) return fail(d, 'Es gibt schon eine Watchlist „' + n + '“.');
    var c = clone(d), id = newId(idsOf(c));
    c.lists.push({ id: id, name: n, tickers: [] });
    return { data: c, id: id };
  }
  function renameList(d, id, name) {
    var n = cleanName(name);
    if (!find(d, id)) return fail(d, 'Diese Watchlist gibt es nicht mehr.');
    if (id === OWNED) return fail(d, 'Die Liste „' + OWNED_NAME + '“ lässt sich nicht umbenennen.');
    if (!n) return fail(d, 'Bitte einen Namen eingeben.');
    if (nameTaken(d, n, id)) return fail(d, 'Es gibt schon eine Watchlist „' + n + '“.');
    var c = clone(d);
    find(c, id).name = n;
    return { data: c, id: id };
  }
  function deleteList(d, id) {
    if (!find(d, id)) return fail(d, 'Diese Watchlist gibt es nicht mehr.');
    if (id === OWNED) return fail(d, 'Die Liste „' + OWNED_NAME + '“ lässt sich nicht löschen.');
    var c = clone(d);
    c.lists = c.lists.filter(function (l) { return l.id !== id; });
    return { data: c };
  }
  /* Rückgabe: added = neu aufgenommen, already = standen schon drin, full = wegen der Obergrenze nicht aufgenommen. */
  function addTickers(d, id, tickers) {
    if (!find(d, id)) return fail(d, 'Diese Watchlist gibt es nicht mehr.');
    var c = clone(d), l = find(c, id), have = map(), added = [], already = [], full = [];
    l.tickers.forEach(function (t) { have[t] = 1; });
    (tickers || []).forEach(function (raw) {
      var t = normTicker(raw);
      if (!t) return;
      if (have[t]) { if (already.indexOf(t) < 0) already.push(t); return; }
      if (l.tickers.length >= MAX_TICKERS) { full.push(t); return; }
      have[t] = 1; l.tickers.push(t); added.push(t);
    });
    return { data: c, added: added, already: already, full: full };
  }
  function removeTicker(d, id, ticker) {
    if (!find(d, id)) return fail(d, 'Diese Watchlist gibt es nicht mehr.');
    var t = normTicker(ticker), c = clone(d), l = find(c, id);
    l.tickers = l.tickers.filter(function (x) { return x !== t; });
    return { data: c };
  }
  /* Schaltet eine Aktie in einer Liste um. on = steht danach drin. */
  function toggleTicker(d, id, ticker) {
    var l = find(d, id), t = normTicker(ticker);
    if (!l) return fail(d, 'Diese Watchlist gibt es nicht mehr.');
    if (!t) return fail(d, 'Dieser Ticker ist ungültig.');
    if (l.tickers.indexOf(t) >= 0) { var r = removeTicker(d, id, t); r.on = false; return r; }
    var a = addTickers(d, id, [t]);
    if (a.full.length) return fail(d, 'Mehr als ' + MAX_TICKERS + ' Aktien je Watchlist sind nicht möglich.');
    a.on = true;
    return a;
  }
  /* Alle Listen, in denen die Aktie steht. */
  function listsOf(d, ticker) {
    var t = normTicker(ticker);
    return t ? d.lists.filter(function (l) { return l.tickers.indexOf(t) >= 0; }) : [];
  }

  /* ── Sichern und Übertragen ── */
  function exportJson(d) { return JSON.stringify({ v: 1, lists: d.lists }, null, 2); }
  /* Führt eine gesicherte Datei in die vorhandenen Listen ein, ohne etwas zu löschen:
     Listen mit gleichem Namen (ohne Rücksicht auf Groß- und Kleinschreibung) bekommen die fehlenden Aktien dazu, die übrigen kommen neu hinzu. */
  function importMerge(d, text) {
    if (typeof text !== 'string' || !text.trim()) return fail(d, 'Die Datei ist leer.');
    if (text.length > MAX_IMPORT) return fail(d, 'Die Datei ist zu groß für eine Watchlist-Sicherung.');
    var parsed;
    try { parsed = JSON.parse(text); } catch (e) { return fail(d, 'Die Datei ist keine Watchlist-Sicherung (kein gültiges JSON).'); }
    var inc = sanitize(parsed);
    if (!inc.lists.length) return fail(d, 'In der Datei steht keine Watchlist.');
    var c = clone(d), ids = idsOf(c), made = 0, merged = 0, tickers = 0, skipped = 0;
    inc.lists.forEach(function (l) {
      var low = l.name.toLowerCase(), mine = null;
      c.lists.forEach(function (x) { if (x.name.toLowerCase() === low) mine = x; });
      if (mine) {
        var before = mine.tickers.length, r = addTickers({ v: 1, lists: [mine] }, mine.id, l.tickers);
        mine.tickers = r.data.lists[0].tickers;
        if (mine.tickers.length > before) { merged++; tickers += mine.tickers.length - before; }
        return;
      }
      if (l.id !== OWNED && countOwn(c) >= MAX_LISTS) { skipped++; return; }
      var id = ids[l.id] ? newId(ids) : l.id;
      ids[id] = 1;
      c.lists.push({ id: id, name: l.name, tickers: l.tickers.slice() });
      made++; tickers += l.tickers.length;
    });
    return { data: c, made: made, merged: merged, tickers: tickers, skipped: skipped };
  }

  /* ── Speicher ──
     Jede Änderung liest erst den aktuellen Stand und schreibt dann zurück: Zwei offene Tabs überschreiben sich so nicht.
     Geht der Speicher nicht (privater Modus, gesperrt, voll), arbeitet die Seite mit dem Stand im Arbeitsspeicher weiter
     und meldet das über persistent().
     Gespeicherte Filter und der Kontostand nutzen denselben Speicher mit eigenem Schlüssel: opt = { key, sanitize }. */
  function createStore(storage, opt) {
    var key = opt ? opt.key : KEY, clean = opt ? opt.sanitize : sanitize;
    var mem = clean(null), failed = false, usable = !!storage;
    function read() {
      var raw = null;
      try { raw = storage ? storage.getItem(key) : null; usable = !!storage; } catch (e) { usable = false; return mem; }
      if (failed) return mem;                       /* Der letzte Schreibversuch ist gescheitert: Der Stand im Speicher ist neuer als der gespeicherte. */
      if (raw === null) return clean(null);
      try { return clean(JSON.parse(raw)); } catch (e) { return clean(null); }
    }
    function write(d) {
      mem = d;
      try { storage.setItem(key, JSON.stringify(d)); failed = false; return true; } catch (e) { failed = true; return false; }
    }
    return {
      get: read,
      /* fn bekommt den aktuellen Stand und liefert { data } oder { error }. Zurück kommt dasselbe, ergänzt um saved. */
      update: function (fn) {
        var cur = read(), res = fn(cur) || {};
        if (res.error || !res.data) { if (!res.data) res.data = cur; return res; }
        res.saved = write(res.data);
        return res;
      },
      persistent: function () { read(); return usable && !failed; }
    };
  }

  return {
    OWNED: OWNED, OWNED_NAME: OWNED_NAME, withOwned: withOwned, countOwn: countOwn, mapTickers: mapTickers,
    cleanName: cleanName, uniqueName: uniqueName, newId: newId,
    KEY: KEY, MAX_NAME: MAX_NAME, MAX_LISTS: MAX_LISTS, MAX_TICKERS: MAX_TICKERS,
    normTicker: normTicker, parseTickers: parseTickers, sanitize: sanitize, empty: empty, find: find, listsOf: listsOf,
    createList: createList, renameList: renameList, deleteList: deleteList, addTickers: addTickers, removeTicker: removeTicker, toggleTicker: toggleTicker,
    exportJson: exportJson, importMerge: importMerge, createStore: createStore
  };
});
