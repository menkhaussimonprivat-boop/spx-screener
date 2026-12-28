/* Konto eines Nutzers: liest und schreibt Watchlists, Suchen und Trades in Firestore, und zwar mit der Anmeldung dieses Nutzers.
   Damit gelten die Zugriffsregeln aus firestore.rules auch hier. Selbst ein Fehler im Connector käme nicht an fremde Daten.
   Die Dokumente sind dieselben wie im Browser (docs/account.js, docs/cloud.js). Eine Änderung sieht dort aus wie die eines weiteren Geräts. */
'use strict';
const { W, F, T, ACC } = require('./shared.js');
const { bad } = require('./filters.js');

const TRIES = 5;

/* o = { project, uid, token: () => Promise<ID-Token>, fetch, host (nur für den Emulator) } */
function createKonto(o) {
  const get = o.fetch || fetch, root = 'projects/' + o.project + '/databases/(default)/documents';
  const url = (o.host || 'https://firestore.googleapis.com') + '/v1/' + root;
  const path = (name) => root + '/' + name + '/' + o.uid;

  async function call(method, body) {
    const res = await get(url + ':' + method, { method: 'POST', headers: { Authorization: 'Bearer ' + await o.token(), 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) });
    const data = await res.json().catch(() => null);
    if (res.ok) return data;
    const e = new Error('Firestore ' + method + ': HTTP ' + res.status);
    e.status = String((((Array.isArray(data) ? data[0] : data) || {}).error || {}).status || res.status);
    throw e;
  }
  /* { nutzer: { raw, stamp }, trades: … }, raw = Inhalt des Dokuments oder null, stamp = Stand für die Bedingung beim Schreiben */
  async function read(names) {
    const list = await call('batchGet', { documents: names.map(path) }), out = {};
    list.forEach((x) => {
      const doc = x.found, name = String(doc ? doc.name : x.missing || '').split('/').slice(-2)[0];
      if (!name) return;
      let raw = null;
      if (doc) {
        try { raw = JSON.parse(doc.fields.daten.stringValue); } catch { raw = null; }
        /* Der Browser ersetzt Unlesbares durch seinen eigenen Stand. Hier gibt es keinen, also lieber nichts anfassen. */
        if (!raw || typeof raw !== 'object') bad('The saved data of this account can’t be read. Open the dashboard once while signed in, then try again.');
      }
      out[name] = { raw, stamp: doc ? { updateTime: doc.updateTime } : { exists: false } };
    });
    names.forEach((n) => { if (!out[n]) throw new Error('Firestore did not return ' + n); });
    return out;
  }
  const lists = (d) => W.withOwned(W.sanitize({ lists: (d.raw || {}).lists }));
  const filters = (d) => F.sanitize({ filters: (d.raw || {}).filters });
  const trades = (d) => T.sanitize(d.raw);

  function write(name, raw, stamp) {
    const text = JSON.stringify(raw);
    if (text.length > ACC.MAX_TEXT) bad('There is not enough room in this account for that change.');
    return { update: { name: path(name), fields: { v: { integerValue: '1' }, daten: { stringValue: text } } }, updateMask: { fieldPaths: ['v', 'daten', 'stand'] },
      updateTransforms: [{ fieldPath: 'stand', setToServerValue: 'REQUEST_TIME' }], currentDocument: stamp };
  }
  /* Liest, ändert und schreibt in einem Zug. Hat inzwischen ein anderes Gerät gespeichert, beginnt es mit dem neuen Stand von vorn.
     fn(docs) liefert { result, writes: { nutzer: neuer Inhalt, trades: … } } und kann mit bad(…) abbrechen. */
  async function change(names, fn) {
    for (let i = 1; ; i++) {
      const docs = await read(names), out = fn(docs), todo = Object.keys(out.writes || {});
      if (!todo.length) return out.result;
      try {
        await call('commit', { writes: todo.map((n) => write(n, out.writes[n], docs[n].stamp)) });
        return out.result;
      } catch (e) {
        if (!/^(FAILED_PRECONDITION|ABORTED|ALREADY_EXISTS|NOT_FOUND)$/.test(e.status) || i >= TRIES) throw e;
        await new Promise((r) => setTimeout(r, 80 * i * (1 + Math.random())));
      }
    }
  }
  /* Nur der geänderte Teil wird ersetzt. Der Rest des Dokuments bleibt wörtlich stehen, auch wenn eine neuere Fassung der Seite dort mehr kennt. */
  const withLists = (d, data) => ({ v: 1, filters: [], state: null, ...(d.raw || {}), lists: data.lists });
  function withFilters(d, data) {
    const old = (d.raw && Array.isArray(d.raw.filters) ? d.raw.filters : []), out = { v: 1, lists: [], state: null, ...(d.raw || {}) };
    const before = filters(d).filters;
    out.filters = data.filters.map((f) => (before.some((b) => b.id === f.id && b.name === f.name && b.state === f.state) && old.find((x) => x && x.id === f.id)) || f);
    if (out.filters.some((f) => F.extended(f.state))) out.ext = 1;              /* siehe docs/account.js, merge */
    return out;
  }

  return {
    lists: async () => lists((await read(['nutzer'])).nutzer).lists,
    filters: async () => filters((await read(['nutzer'])).nutzer).filters,
    trades: async () => trades((await read(['trades'])).trades).trades,
    /* fn(data) arbeitet wie die Funktionen in watchlists.js: { data, … } oder { data, error } */
    changeLists: (fn) => change(['nutzer'], (docs) => {
      const r = fn(lists(docs.nutzer));
      if (r.error) bad(r.error);
      return { result: r, writes: { nutzer: withLists(docs.nutzer, r.data) } };
    }),
    changeFilters: (fn) => change(['nutzer'], (docs) => {
      const r = fn(filters(docs.nutzer));
      if (r.error) bad(r.error);
      return { result: r, writes: { nutzer: withFilters(docs.nutzer, r.data) } };
    }),
    /* Kauf und Verkauf führen wie auf der Seite die Liste „Owned“ mit. Beide Dokumente werden zusammen geschrieben oder gar nicht. */
    changeTrades: (fn) => change(['nutzer', 'trades'], (docs) => {
      const before = trades(docs.trades), r = fn(before);
      if (r.error) bad(r.error);
      const mine = lists(docs.nutzer), next = T.applyOwned(mine, before.trades, r.data.trades).data, writes = { trades: { ...(docs.trades.raw || {}), ...r.data } };
      if (JSON.stringify(next) !== JSON.stringify(mine)) writes.nutzer = withLists(docs.nutzer, next);
      return { result: r, writes };
    })
  };
}

module.exports = { createKonto };
