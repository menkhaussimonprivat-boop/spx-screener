/* Gespeicherte Filter: benannte Einstellungen der Filterleiste, die ein Klick wieder herstellt.
   Ohne DOM. Den Speicher stellt watchlists.js (createStore), die Kurzschrift der Filter logic.js (encodeState).
   Gespeichert werden nur die Filter, nicht Ansicht, Sortierung und Watchlist: Ein Filter soll in jeder Ansicht passen. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./logic.js'), require('./watchlists.js'));
  else root.ScreenerSavedFilters = factory(root.ScreenerLogic, root.ScreenerWatchlists);
})(typeof self !== 'undefined' ? self : this, function (L, W) {
  'use strict';

  var KEY = 'screener-filters', MAX_FILTERS = 50, MAX_STATE = 4000;

  function encode(filter) { return L.encodeState({ filter: filter }); }
  function decode(text) { return L.decodeState(text).filter; }

  /* Macht aus beliebigem Inhalt gültige Daten, wie bei den Watchlists. Die Kurzschrift geht einmal hin und zurück: Unbekanntes fällt dabei weg. */
  function sanitize(raw) {
    var out = { v: 1, filters: [] }, ids = Object.create(null), names = Object.create(null);
    (raw && typeof raw === 'object' && Array.isArray(raw.filters) ? raw.filters : []).forEach(function (f) {
      if (!f || typeof f !== 'object' || typeof f.state !== 'string' || f.state.length > MAX_STATE || out.filters.length >= MAX_FILTERS) return;
      var name = W.cleanName(f.name);
      if (!name) return;
      var id = typeof f.id === 'string' && /^[a-z0-9]{1,24}$/.test(f.id) && !ids[f.id] ? f.id : W.newId(ids);
      name = W.uniqueName(name, names);
      ids[id] = 1; names[name.toLowerCase()] = 1;
      out.filters.push({ id: id, name: name, state: encode(decode(f.state)) });
    });
    return out;
  }
  function findByName(d, name) {
    var low = W.cleanName(name).toLowerCase();
    return d.filters.filter(function (f) { return f.name.toLowerCase() === low; })[0] || null;
  }
  /* Speichert unter dem Namen. Gibt es ihn schon, wird der Filter ersetzt; nachfragen muss vorher die Oberfläche. */
  function save(d, name, filter) {
    var n = W.cleanName(name), state = encode(filter);
    if (!n) return { data: d, error: 'Bitte einen Namen eingeben.' };
    if (!state) return { data: d, error: 'Es ist kein Filter gesetzt.' };
    if (state.length > MAX_STATE) return { data: d, error: 'Dieser Filter ist zu lang zum Speichern.' };
    var c = JSON.parse(JSON.stringify(d)), old = findByName(c, n);
    if (old) { old.name = n; old.state = state; return { data: c, id: old.id }; }
    if (c.filters.length >= MAX_FILTERS) return { data: d, error: 'Mehr als ' + MAX_FILTERS + ' gespeicherte Filter sind nicht möglich.' };
    var ids = Object.create(null);
    c.filters.forEach(function (f) { ids[f.id] = 1; });
    var id = W.newId(ids);
    c.filters.push({ id: id, name: n, state: state });
    return { data: c, id: id };
  }
  function remove(d, id) { return { data: { v: 1, filters: d.filters.filter(function (f) { return f.id !== id; }) } }; }
  function find(d, id) { return d.filters.filter(function (f) { return f.id === id; })[0] || null; }
  function createStore(storage) { return W.createStore(storage, { key: KEY, sanitize: sanitize }); }

  return { KEY: KEY, MAX_FILTERS: MAX_FILTERS, encode: encode, decode: decode, sanitize: sanitize, findByName: findByName, find: find, save: save, remove: remove, createStore: createStore };
});
