/* Daten des Dashboards für den Connector: holt die Ergebnisse des letzten Laufs von der veröffentlichten Seite, hält sie im Arbeitsspeicher
   und findet Aktien darin. Dieselben Dateien wie im Browser, also auch dieselben Zahlen.
   Alles hier ist öffentlich und für jeden Nutzer gleich. Daten eines Kontos kommen nie in diesen Speicher. */
'use strict';
const zlib = require('node:zlib');
const { L, W, S, T, D, PERF } = require('./shared.js');

const FRESH = 10 * 60 * 1000;                 /* so lange gilt der Stand ohne Nachfrage; ein Lauf am Tag, mehr braucht es nicht */
const KEEP = 300;                             /* so viele Dateien je Aktie bleiben im Speicher */

/* Kennzahlen, die ein Preis in der Währung der Heimatbörse sind: Für eine Zweitnotierung gelten sie nicht (wie in docs/app.js). */
const PRICED = /^(fv($|_)|eps\d|hole_(bot|top)_|poc_[dw]$|liq_|ladder_res_|tgt_(mean|low|high)$|dps_)/;

/* Baut aus latest.json, funds.json und hits.json das Verzeichnis aller Titel. */
function build(latest, funds, hits) {
  const rows = L.unpack(latest), by = Object.create(null), more = Object.create(null);
  rows.forEach((r) => { by[W.normTicker(r.ticker)] = r; });
  const index = S.attach(rows, hits);
  ((funds && funds.rows) || []).forEach((r) => {
    const k = W.normTicker(r.ticker), main = r.main && by[W.normTicker(r.main)];
    if (!k || by[k] || (r.main && !main)) return;
    if (!main) { more[k] = { idx: '-', ctry: 'ETF', country: r.region, ...r }; return; }
    const o = { ...main, hits: [] };
    Object.keys(o).forEach((x) => { if (PRICED.test(x)) o[x] = null; });
    Object.keys(r).forEach((x) => { if (r[x] !== null && r[x] !== undefined) o[x] = r[x]; });
    more[k] = { ...o, idx: '-' };
  });
  T.addTwins(Object.keys(more).filter((k) => more[k].main).map((k) => [L.yahooSymbol(more[k].main), more[k].ticker]));

  const known = rows.map((r) => r.ticker).concat(Object.keys(more).map((k) => more[k].ticker));
  /* Kürzel, wie jemand es schreibt, zum Kürzel der Daten: BRK-B findet BRK.B. */
  function resolve(t) {
    const k = W.normTicker(t);
    if (!k) return '';
    if (by[k] || more[k]) return k;
    return [k.replace(/-/g, '.'), L.yahooSymbol(k)].find((x) => by[x]) || '';
  }
  const get = (t) => { const k = resolve(t); return by[k] || more[k] || null; };
  /* Suche wie im Dashboard, das Naheliegende zuerst: genaues Kürzel, Anfang des Kürzels, Anfang des Namens, Anfang eines Worts. */
  function lookup(text, max) {
    const q = String(text || '').trim().toLowerCase(), out = [];
    if (!q) return out;
    const add = (r) => {
      const t = r.ticker.toLowerCase(), n = String(r.name || '').toLowerCase(), i = n.indexOf(q);
      const rank = t === q ? 0 : t.split('.')[0] === q ? 1 : i === 0 ? 2 : t.startsWith(q) ? 3 : i > 0 ? (/[\s\-.&(]/.test(n.charAt(i - 1)) ? 4 : 6) : t.indexOf(q) > 0 ? 5 : -1;
      if (rank >= 0) out.push([rank, -(r.mcap_usd || 0), r]);
    };
    rows.forEach(add);
    Object.keys(more).forEach((k) => { if (!more[k].main || k.toLowerCase() === q) add(more[k]); });
    return out.sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, max || 10).map((x) => x[2]);
  }
  const signals = (latest.meta && latest.meta.signals) || [];
  return {
    meta: latest.meta || {}, date: (latest.meta || {}).data_date || '', rows, known, signals, rules: index.list, names: S.names(signals, index),
    sectors: [...new Set(rows.map((r) => r.sector).filter(Boolean))].sort(), countries: [...new Set(rows.map(L.ctryOf))].sort(),
    usd: D.rates(rows), resolve, get, lookup
  };
}

/* o = { base: Adresse des Dashboards mit Schrägstrich am Ende, fetch, now } */
function createMarket(o) {
  const get = o.fetch || fetch, now = o.now || Date.now, files = new Map();
  let db = null, at = 0, running = null, tags = {};

  async function request(name, tag) {
    const res = await get(o.base + 'data/' + name, { headers: tag ? { 'If-None-Match': tag } : {}, signal: AbortSignal.timeout(20000) });
    if (res.status === 304) return { same: true };
    if (res.status === 404) return { data: null };
    if (!res.ok) throw new Error('Dashboard data ' + name + ': HTTP ' + res.status);
    return { data: Buffer.from(await res.arrayBuffer()), tag: res.headers.get('etag') || '' };
  }
  async function refresh() {
    const head = await request('latest.json', db && tags.latest);
    if (head.same) { at = now(); return db; }
    if (!head.data) throw new Error('Dashboard data latest.json is missing');
    let whole = true;
    const [funds, hits] = await Promise.all(['funds.json', 'hits.json'].map((n) => request(n).then((x) => x.data && JSON.parse(x.data)).catch(() => { whole = false; return null; })));
    db = build(JSON.parse(head.data), funds, hits);
    tags = whole ? { latest: head.tag } : {};                      /* fehlt etwas, wird beim nächsten Mal alles neu geholt */
    at = now();
    files.clear();
    return db;
  }
  /* Der Stand des letzten Laufs. Ist er nur alt, bekommt der Fragende ihn sofort, und der neue kommt im Hintergrund. */
  async function load() {
    if (db && now() - at < FRESH) return db;
    if (!running) running = refresh().finally(() => { running = null; });
    if (!db) return running;
    running.catch(() => { at = now() - FRESH + 60000; });          /* Seite nicht erreichbar: mit dem alten Stand weiter, in einer Minute neu versuchen */
    return db;
  }
  /* Einzelne Datei, höchstens einmal je Stand geholt. Fehlt sie, ist das Ergebnis null. */
  function file(name, read) {
    if (!files.has(name)) {
      if (files.size >= KEEP) files.delete(files.keys().next().value);
      const p = request(name).then((x) => (x.data ? read(x.data) : null));
      p.catch(() => files.delete(name));
      files.set(name, p);
    }
    return files.get(name);
  }
  const json = (b) => JSON.parse(b), part = (t) => encodeURIComponent(L.fileKey(t));
  return {
    load,
    detail: (ticker) => file('detail/' + part(ticker) + '.json', json),
    bars: (symbol) => file('bars/' + part(symbol) + '.bin', (b) => PERF.series(JSON.parse(b[0] === 0x1f && b[1] === 0x8b ? zlib.gunzipSync(b) : b))),
    fx: (cur) => file('fx/' + part(cur) + '.json', (b) => PERF.series(JSON.parse(b))),
    macro: () => file('macro.json', json)
  };
}

module.exports = { createMarket, build };
