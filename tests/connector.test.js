/* Tests des Connectors für Claude: Werkzeuge, Konto, Anmeldung und Protokoll, alles ohne Netz und ohne Firebase.
   Aufruf: node --test tests/connector.test.js */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const A = require('../docs/account.js');
const T = require('../docs/trades.js');
const F = require('../docs/savedfilters.js');
const { build } = require('../connector/market.js');
const { createKonto } = require('../connector/konto.js');
const { createServer } = require('../connector/server.js');
const { createIdentity, memoryStore } = require('../connector/oauth.js');
const { TOOLS, CRITERIA } = require('../connector/tools.js');
const { describeTool } = require('../connector/mcp.js');
const { toFilter, fromFilter } = require('../connector/filters.js');
const { check } = require('../connector/schema.js');

/* ── Nachgebaute Welt ── */
const row = (ticker, name, more) => ({ ticker, name, sector: 'Technology', country: 'United States', ctry: 'US', cur: 'USD', idx: 'SW', price: 100, date: '2026-12-22', quality: 5, upside: 10, signals: [], new_sig: [], mcap_usd: 1e11, ...more });
const ROWS = [row('AAA', 'Alpha Corp', { quality: 9, upside: 30, rsi_w: 28, signals: ['s1'], new_sig: ['s1'] }), row('BBB', 'Beta Inc', { quality: 7, sector: 'Energy' }), row('SAP.DE', 'SAP SE', { ctry: 'DE', cur: 'EUR', country: 'Germany', quality: 6 }), row('BRK.B', 'Berkshire', { quality: 8 }), row('SHEL.L', 'Shell plc', { ctry: 'GB', cur: 'GBp', country: 'United Kingdom', price: 2700 })];
const cols = [...new Set(ROWS.flatMap(Object.keys))];
const LATEST = { meta: { data_date: '2026-12-22', signals: [{ code: 's1', label: 'Signal one', group: 'RSI' }] }, cols, rows: ROWS.map((r) => cols.map((c) => (r[c] === undefined ? null : r[c]))) };
const HITS = { v: 1, date: '2026-12-22', window: 30, rules: [{ key: 'r1', name: 'Rule one', rule: 'x' }], hits: { BBB: [[0, 0, '2026-12-22', 0]] } };
const FUNDS = { usd: { USD: 1, EUR: 1.1, GBP: 1.3 }, rows: [{ ticker: 'WORLD.DE', kind: 'etf', name: 'World ETF', price: 90, cur: 'EUR', region: 'World', date: '2026-12-22' }] };
const db = build(LATEST, FUNDS, HITS);
const market = { load: async () => db, detail: async () => null, bars: async () => null, fx: async () => null, macro: async () => null };

/* Firestore im Kleinen: Bedingungen beim Schreiben und Rechte wie in firestore.rules. before() läuft vor jedem Schreiben, etwa als zweites Gerät. */
function firestore() {
  const docs = new Map(), log = [];
  let clock = 0;
  const api = {
    docs, log, before: null,
    data: (name) => { const d = docs.get(name); return d ? JSON.parse(d.daten) : null; },
    put: (name, data) => docs.set(name, { daten: typeof data === 'string' ? data : JSON.stringify(data), time: 't' + ++clock }),
    fetch: async (url, o) => {
      const body = JSON.parse(o.body), uid = o.headers.Authorization.replace('Bearer id-', ''), method = url.split(':').pop(), short = (n) => n.split('/documents/')[1];
      const res = (status, data) => new Response(JSON.stringify(data), { status });
      const names = method === 'batchGet' ? body.documents.map(short) : body.writes.map((w) => short(w.update.name));
      if (names.some((n) => n.split('/')[1] !== uid)) return res(403, { error: { status: 'PERMISSION_DENIED' } });
      if (method === 'batchGet') return res(200, body.documents.map((n) => { const d = docs.get(short(n)); return d ? { found: { name: n, updateTime: d.time, fields: { daten: { stringValue: d.daten } } } } : { missing: n }; }));
      if (api.before) { const b = api.before; api.before = null; b(); }
      for (const w of body.writes) { const d = docs.get(short(w.update.name)), c = w.currentDocument; if (c.exists === false ? d : !d || d.time !== c.updateTime) return res(400, { error: { status: 'FAILED_PRECONDITION' } }); }
      body.writes.forEach((w) => { assert.deepEqual(w.updateMask.fieldPaths.sort(), ['daten', 'stand', 'v']); assert.equal(w.updateTransforms[0].setToServerValue, 'REQUEST_TIME'); api.put(short(w.update.name), w.update.fields.daten.stringValue); });
      log.push(names);
      return res(200, {});
    }
  };
  return api;
}
const kontoOf = (fire, uid) => createKonto({ project: 'p', uid, token: async () => 'id-' + uid, fetch: fire.fetch });
const run = (name, args, x) => { const t = TOOLS.find((q) => q.name === name), wrong = check(t.input, args, ''); if (wrong) throw new Error(wrong); return t.run(args, x); };
function world(uid) { const fire = firestore(), x = { db, market, konto: kontoOf(fire, uid || 'u1'), site: 'https://site/' }; return { fire, x, run: (name, args) => run(name, args || {}, x) }; }
const BUY = { side: 'buy', ticker: 'AAA', shares: 4, price: 50, currency: 'USD', date: '2026-12-01' };

/* ── Werkzeuge ── */
test('jedes Werkzeug ist vollständig beschrieben, und keines löscht Listen, Suchen oder Trades', () => {
  assert.equal(new Set(TOOLS.map((t) => t.name)).size, TOOLS.length);
  TOOLS.forEach((t) => {
    const d = describeTool(t);
    assert.match(t.name, /^[a-z_]{3,64}$/);
    assert.ok(d.title && d.description.length > 30 && d.inputSchema.type === 'object' && d.inputSchema.additionalProperties === false, t.name);
    assert.equal(typeof d.annotations.readOnlyHint, 'boolean');
    assert.doesNotMatch(t.name, /delete/);
  });
  assert.deepEqual(TOOLS.filter((t) => !t.read).map((t) => t.name), ['create_watchlist', 'add_to_watchlist', 'remove_from_watchlist', 'save_search', 'add_trade', 'update_trade']);
});

test('die zehn Kriterien heißen wie auf der Aktienseite', () => {
  const src = fs.readFileSync(path.join(__dirname, '../docs/stock.js'), 'utf8'), part = /var CRITERIA = (\[[\s\S]*?\n {2}\]);/.exec(src);
  assert.deepEqual(CRITERIA, [...vm.runInNewContext(part[1])].map((c) => c[0]));
});

test('Aktien finden: Unbekanntes wird genannt, nicht geraten', async () => {
  const w = world();
  assert.deepEqual((await w.run('search_stocks', { query: 'alpha' })).results.map((r) => r.ticker), ['AAA']);
  assert.equal((await w.run('get_stock', { tickers: ['brk-b'] })).stocks[0].ticker, 'BRK.B');
  assert.equal((await w.run('get_stock', { tickers: ['WORLD.DE'] })).stocks[0].type, 'ETF');
  await assert.rejects(w.run('get_stock', { tickers: ['Alpha'] }), /not a ticker.*Did you mean: AAA/);
  await assert.rejects(async () => w.run('get_stock', { tickers: [] }), /at least 1/);
});

test('Suchen: Bedingungen, Regeln und Watchlist greifen zusammen, Unbekanntes bricht ab', async () => {
  const w = world(), tick = (r) => r.stocks.map((s) => s.ticker);
  assert.deepEqual(tick(await w.run('screen_stocks', { filter: { metrics: [{ metric: 'quality', min: 8 }] } })).sort(), ['AAA', 'BRK.B']);
  assert.deepEqual(tick(await w.run('screen_stocks', { filter: { rules: ['r1'] } })), ['BBB']);
  await w.run('create_watchlist', { name: 'Mine', tickers: ['AAA', 'BBB'] });
  assert.deepEqual(tick(await w.run('screen_stocks', { filter: { metrics: [{ metric: 'quality', min: 8 }] }, watchlist: 'mine' })), ['AAA']);
  await assert.rejects(w.run('screen_stocks', { filter: { rules: ['weg'] } }), /Unknown rule/);
  await assert.rejects(w.run('screen_stocks', { filter: { sector: 'Banking' } }), /Unknown sector/);
  await assert.rejects(w.run('screen_stocks', {}), /at least one condition/);
});

test('Filter übersteht den Weg in die Kurzschrift der Seite und zurück', () => {
  const x = { universe: 'ftse_all_world', sector: 'Energy', metrics: [{ metric: 'quality', min: 7 }, { metric: 'rsi_w', max: 35 }, { metric: 'mcap_usd', min: 10 }], signals: ['s1'], rules: ['r1'], within_days: 5, forecast_growth: true, spider: { valuation: 60, payout: 40 } };
  assert.deepEqual(fromFilter(F.decode(F.save(F.sanitize({}), 'X', toFilter(x, db)).data.filters[0].state)), x);
});

test('Suche speichern: gleicher Name nur mit ausdrücklichem Ersetzen', async () => {
  const w = world(), filter = { metrics: [{ metric: 'quality', min: 8 }] };
  const r = await w.run('save_search', { name: 'Good', filter });
  assert.deepEqual([r.replaced, r.matches_now], [false, 2]);
  await assert.rejects(w.run('save_search', { name: 'good', filter: { forecast_growth: true } }), /already a search “Good”/);
  assert.equal((await w.run('save_search', { name: 'good', filter: { metrics: [{ metric: 'quality', min: 9 }] }, replace: true })).replaced, true);
  const all = (await w.run('get_saved_searches')).searches;
  assert.deepEqual(all.map((s) => s.filter), [{ metrics: [{ metric: 'quality', min: 9 }] }]);
  assert.equal((await w.run('screen_stocks', { saved_search: 'Good' })).matches, 1);
});

/* ── Trades ── */
test('Kauf und Verkauf: Bestand, „Owned“ und Grenzen wie auf der Seite', async () => {
  const w = world();
  await assert.rejects(w.run('add_trade', { ...BUY, side: 'sell' }), /no shares of AAA/);
  assert.equal(w.fire.log.length, 0);
  assert.equal((await w.run('add_trade', BUY)).shares_owned_now, 4);
  assert.deepEqual((await w.run('get_watchlists', { watchlist: 'Owned' })).watchlists[0].count, 1);
  assert.deepEqual(w.fire.log[0].sort(), ['nutzer/u1', 'trades/u1']);                        // beides in einem Zug
  await assert.rejects(w.run('add_trade', { ...BUY, side: 'sell', shares: 5, date: '2026-12-02' }), /4 shares/);
  await assert.rejects(w.run('add_trade', { ...BUY, side: 'sell', currency: 'EUR', date: '2026-12-02' }), /bought in USD/);
  await assert.rejects(w.run('add_trade', BUY), /already in the journal/);
  assert.equal((await w.run('add_trade', { ...BUY, allow_duplicate: true })).shares_owned_now, 8);
  const s = await w.run('add_trade', { ...BUY, side: 'sell', shares: 8, price: 60, date: '2026-12-02' });
  assert.deepEqual([s.shares_owned_now, s.saved.result], [0, 80]);
  assert.equal((await w.run('get_watchlists', { watchlist: 'Owned' })).watchlists[0].count, 0);
});

test('Trade: falsche Angaben werden abgelehnt, kleine Zahlen bleiben genau', async () => {
  const w = world();
  for (const [wrong, say] of [[{ shares: 0 }, /./], [{ price: -1 }, /./], [{ date: '2026-02-30' }, /./], [{ date: '2999-01-01' }, /./], [{ currency: 'XXX' }, /Unknown currency/], [{ ticker: 'NIX' }, /not a ticker/]]) await assert.rejects(w.run('add_trade', { ...BUY, ...wrong }), say, JSON.stringify(wrong));
  assert.equal(w.fire.docs.size, 0);
  const r = await w.run('add_trade', { ...BUY, ticker: 'BTC-USD', shares: 0.0000004, allow_unknown_ticker: true });
  assert.equal(r.saved.shares, 4e-7);
  assert.equal((await w.run('add_trade', { ...BUY, ticker: 'SHEL.L', currency: 'GBp', price: 2700 })).saved.currency, 'GBp');
});

test('Trade ändern: nur die genannten Felder, Notizen erst auf Nachfrage', async () => {
  const w = world(), id = (await w.run('add_trade', { ...BUY, hypothesis: 'grows' })).saved.trade_id;
  const r = await w.run('update_trade', { trade_id: id, price: 55 });
  assert.deepEqual([r.saved.price, r.saved.shares, r.saved.hypothesis, r.saved.trade_id], [55, 4, 'grows', id]);
  const plain = (await w.run('get_trades')).trades[0];
  assert.deepEqual([plain.hypothesis, plain.has_notes], [undefined, true]);
  assert.equal((await w.run('get_trades', { include_notes: true })).trades[0].hypothesis, 'grows');
  await assert.rejects(w.run('update_trade', { trade_id: 'x', price: 1 }), /no trade/);
  await assert.rejects(w.run('update_trade', { trade_id: id }), /at least one field/);
});

test('Hinweis, wenn der Preis nicht zum Schlusskurs passt', async () => {
  const w = world(), day = Math.round(Date.UTC(2026, 11, 1) / 864e5);
  w.x.market = { ...market, bars: async () => ({ days: [day], c: [51], dv: [], sp: [] }) };
  assert.equal((await w.run('add_trade', BUY)).warnings, undefined);
  assert.match((await w.run('add_trade', { ...BUY, price: 5 })).warnings[0], /closed at about 51 USD on 2026-12-01/);
});

/* ── Konto ── */
test('ein anderes Gerät speichert dazwischen: Beide Änderungen bleiben', async () => {
  const w = world();
  await w.run('create_watchlist', { name: 'One', tickers: ['AAA'] });
  w.fire.before = () => { const d = w.fire.data('nutzer/u1'); d.lists[1].tickers.push('SAP.DE'); w.fire.put('nutzer/u1', d); };
  await w.run('add_to_watchlist', { watchlist: 'One', tickers: ['BBB'] });
  assert.deepEqual(w.fire.data('nutzer/u1').lists[1].tickers, ['AAA', 'SAP.DE', 'BBB']);
});

test('was der Connector nicht kennt, bleibt stehen. Unlesbares wird nicht überschrieben.', async () => {
  const w = world();
  w.fire.put('nutzer/u1', { v: 1, lists: [], filters: [{ id: 'f', name: 'F', state: 'minQuality=5', neu: 1 }], state: 'q=x', spaeter: { a: 1 } });
  await w.run('create_watchlist', { name: 'One' });
  await w.run('save_search', { name: 'New', filter: { forecast_growth: true } });
  const d = w.fire.data('nutzer/u1');
  assert.deepEqual([d.state, d.spaeter, d.filters[0].neu, d.ext], ['q=x', { a: 1 }, 1, 1]);
  w.fire.put('nutzer/u1', 'kaputt');
  await assert.rejects(w.run('create_watchlist', { name: 'Two' }), /can’t be read/);
  assert.equal(w.fire.docs.get('nutzer/u1').daten, 'kaputt');
});

test('das Dashboard übernimmt, was Claude geschrieben hat, und behält seine eigenen Änderungen', async () => {
  const w = world();
  w.fire.put('nutzer/u1', A.sanitize({ lists: [{ id: 'a', name: 'Mine', tickers: ['AAA'] }], filters: [], state: null }));
  const base = A.sanitize(w.fire.data('nutzer/u1')), here = A.sanitize({ ...base, lists: [{ id: 'a', name: 'Mine', tickers: ['AAA', 'SAP.DE'] }] });
  await w.run('add_to_watchlist', { watchlist: 'Mine', tickers: ['BBB'] });
  await w.run('save_search', { name: 'New', filter: { rules: ['r1'] } });
  await w.run('add_trade', BUY);
  const there = A.sanitize(w.fire.data('nutzer/u1')), m = A.merge(base, here, there);
  assert.deepEqual(m.lists.find((l) => l.id === 'a').tickers, ['AAA', 'BBB', 'SAP.DE']);
  assert.deepEqual(m.filters.map((f) => [f.name, F.decode(f.state).rules]), [['New', ['r1']]]);
  assert.deepEqual(T.sanitize(w.fire.data('trades/u1')).trades.map((t) => [t.symbol, t.menge, t.preis]), [['AAA', 4, 50]]);
});

/* ── Anmeldung und Protokoll ── */
const BASE = 'https://c.example', CLAUDE = 'https://claude.ai/api/mcp/auth_callback', VERIFIER = 'a'.repeat(50);
function service() {
  const s = { now: Date.UTC(2026, 11, 28), users: { loginA: 'uA', loginB: 'uB' }, fire: firestore(), store: memoryStore(), log: [] };
  const server = createServer({
    base: BASE, secret: 'k'.repeat(64), store: s.store, now: () => s.now, market, site: 'https://site/', web: { authDomain: 'c.example' }, log: (e) => s.log.push(e),
    identity: async (login) => (s.users[login] ? { uid: s.users[login], idToken: 'id-' + s.users[login], refreshToken: login, expires: s.now + 36e5 } : null),
    konto: (session) => createKonto({ project: 'p', uid: session.uid, token: session.token, fetch: s.fire.fetch })
  });
  s.send = async (method, url, body, headers) => {
    const u = new URL(url, BASE), form = body instanceof URLSearchParams, r = await server.handle({ method, path: u.pathname, query: u.searchParams, headers: { ...(body ? { 'content-type': form ? 'application/x-www-form-urlencoded' : 'application/json' } : {}), ...headers }, body: Buffer.from(body ? (form ? body.toString() : typeof body === 'string' ? body : JSON.stringify(body)) : '') });
    let data = null; try { data = JSON.parse(r.body); } catch { /* Seite oder leer */ }
    return { ...r, data };
  };
  s.query = async (more) => { const c = (await s.send('POST', '/register', { redirect_uris: [CLAUDE], client_name: 'Claude' })).data; s.client = c.client_id;
    return new URLSearchParams({ response_type: 'code', client_id: c.client_id, redirect_uri: CLAUDE, code_challenge: crypto.createHash('sha256').update(VERIFIER).digest('base64url'), code_challenge_method: 'S256', state: 'zz', scope: 'read write', resource: BASE + '/mcp', ...more }); };
  s.code = async (login, write, more) => { const r = await s.send('POST', '/approve', { query: (await s.query(more)).toString(), login, write }); return new URL(r.data.redirect).searchParams.get('code'); };
  s.token = (p) => s.send('POST', '/token', new URLSearchParams(p));
  s.exchange = (code, more) => s.token({ grant_type: 'authorization_code', code, client_id: s.client, code_verifier: VERIFIER, redirect_uri: CLAUDE, ...more });
  s.connect = async (login, write = true) => (await s.exchange(await s.code(login, write))).data;
  s.renew = (refresh_token) => s.token({ grant_type: 'refresh_token', refresh_token, client_id: s.client });
  s.rpc = (tok, method, params, more) => s.send('POST', '/mcp', { jsonrpc: '2.0', id: 1, method, params }, { authorization: 'Bearer ' + tok.access_token, ...more });
  s.call = async (tok, name, args) => { const r = (await s.rpc(tok, 'tools/call', { name, arguments: args })).data.result, t = r.content[0].text; return r.isError ? { error: t } : JSON.parse(t); };
  return s;
}

test('ohne Anmeldung: 401 nennt den Weg, die Angaben zum Server passen zusammen', async () => {
  const s = service(), r = await s.send('POST', '/mcp', {}), url = /resource_metadata="([^"]+)"/.exec(r.headers['WWW-Authenticate'])[1];
  assert.equal(r.status, 401);
  const meta = (await s.send('GET', url)).data, as = (await s.send('GET', '/.well-known/oauth-authorization-server')).data;
  assert.deepEqual([meta.resource, meta.authorization_servers, as.issuer, as.code_challenge_methods_supported], [BASE + '/mcp', [BASE], BASE, ['S256']]);
  assert.equal((await s.send('POST', '/mcp', {}, { authorization: 'Bearer a.b.c' })).status, 401);
});

test('nur Claude und Programme auf dem eigenen Rechner dürfen sich verbinden', async () => {
  const s = service(), reg = async (u) => (await s.send('POST', '/register', { redirect_uris: [u] })).status;
  for (const u of [CLAUDE, 'https://claude.com/api/mcp/auth_callback', 'http://localhost:53211/callback', 'http://127.0.0.1/callback']) assert.equal(await reg(u), 201, u);
  for (const u of ['https://evil.example/', 'https://claude.ai.evil.example/api/mcp/auth_callback', 'http://localhost.evil.example/', 'http://localhost:80@evil.example/', 'https://claude.ai/api/mcp/auth_callback?x=1', 'javascript:alert(1)', 'http://localhost:1/\nx']) assert.equal(await reg(u), 400, u);
  // fremdes Ziel bei gültiger Kennung: eigene Fehlerseite, keine Weiterleitung
  const r = await s.send('GET', '/authorize?' + await s.query({ redirect_uri: 'https://evil.example/' }));
  assert.deepEqual([r.status, r.headers.Location], [400, undefined]);
});

test('Zustimmungsseite: nicht einbettbar, Eingaben landen nicht als HTML, falsche Anfragen gehen mit Fehler zurück', async () => {
  const s = service(), r = await s.send('GET', '/authorize?' + await s.query({ state: '"><script>x</script>' }));
  assert.equal(r.status, 200);
  assert.match(r.headers['Content-Security-Policy'], /frame-ancestors 'none'/);
  assert.doesNotMatch(r.body, /<script>x/);
  const back = await s.send('GET', '/authorize?' + await s.query({ code_challenge_method: 'plain' }));
  assert.deepEqual([back.status, new URL(back.headers.Location).searchParams.get('error')], [302, 'invalid_request']);
  assert.equal((await s.send('POST', '/approve', { query: '', login: 'loginA' }, { origin: 'https://evil.example' })).status, 403);
});

test('Code: einmal, für dieses Programm, mit passendem Beweis und nur kurz', async () => {
  const s = service();
  assert.equal((await s.exchange(await s.code('loginA', true), { code_verifier: 'b'.repeat(50) })).data.error, 'invalid_grant');
  const old = await s.code('loginA', true); s.now += 6 * 60 * 1000;
  assert.equal((await s.exchange(old)).data.error, 'invalid_grant');
  const code = await s.code('loginA', true), tok = (await s.exchange(code)).data;
  assert.equal((await s.rpc(tok, 'ping')).status, 200);
  assert.equal((await s.exchange(code)).data.error, 'invalid_grant');                     // zweites Mal: Verbindung endet ganz
  assert.equal((await s.rpc(tok, 'ping')).status, 401);
  assert.equal((await s.send('POST', '/approve', { query: (await s.query()).toString(), login: 'fremd', write: true })).status, 401);
});

test('Erneuern: verlorene Antwort wird wiederholt, ein alter Schlüssel beendet die Verbindung', async () => {
  const s = service(), t0 = await s.connect('loginA');
  s.now += 3601e3;
  assert.equal((await s.rpc(t0, 'ping')).status, 401);
  const t1 = (await s.renew(t0.refresh_token)).data;
  s.now += 10 * 60 * 1000;
  assert.equal((await s.renew(t0.refresh_token)).data.refresh_token, t1.refresh_token);     // der neue wurde noch nie benutzt
  assert.equal((await s.rpc(t1, 'ping')).status, 200);
  s.now += 10 * 60 * 1000;
  assert.equal((await s.renew(t0.refresh_token)).data.error, 'invalid_grant');
  assert.equal((await s.rpc(t1, 'ping')).status, 401);
  assert.equal(s.store.docs.size, 0);
  assert.equal((await s.renew(t1.access_token)).data.error, 'invalid_grant');
});

test('nach 180 Tagen ohne Benutzung endet die Verbindung', async () => {
  const s = service(), t = await s.connect('loginA');
  s.now += 181 * 864e5;
  assert.equal((await s.renew(t.refresh_token)).data.error, 'invalid_grant');
});

test('Datenbank: weder Code noch Token noch Google-Anmeldung stehen im Klartext', async () => {
  const s = service(), code = await s.code('loginA', true), before = JSON.stringify([...s.store.docs]);
  assert.ok(!before.includes('loginA') && !before.includes(code.split('.')[1]));
  const tok = (await s.exchange(code)).data, after = JSON.stringify([...s.store.docs]);
  assert.ok(!after.includes(tok.refresh_token) && !after.includes(tok.access_token) && !after.includes('loginA'));
});

test('jedes Konto sieht nur sich selbst', async () => {
  const s = service(), a = await s.connect('loginA'), b = await s.connect('loginB');
  await s.call(a, 'create_watchlist', { name: 'Secret', tickers: ['AAA'] });
  await s.call(a, 'add_trade', BUY);
  assert.deepEqual((await s.call(b, 'get_watchlists')).watchlists.map((l) => l.name), ['Owned']);
  assert.equal((await s.call(b, 'get_trades')).total, 0);
  assert.equal((await s.call(a, 'get_trades')).total, 1);
  assert.deepEqual([...s.fire.docs.keys()].sort(), ['nutzer/uA', 'trades/uA']);
  assert.ok(!JSON.stringify(s.log).includes('Secret'));                                    // Protokoll ohne Inhalte
});

test('nur lesen heißt nur lesen', async () => {
  const s = service(), t = await s.connect('loginA', false);
  assert.equal(t.scope, 'read');
  assert.ok((await s.rpc(t, 'tools/list')).data.result.tools.every((x) => x.annotations.readOnlyHint));
  assert.match((await s.call(t, 'create_watchlist', { name: 'X' })).error, /may only read/);
  assert.equal(s.fire.docs.size, 0);
});

test('Trennen gilt sofort, fremde Verbindungen lassen sich nicht trennen', async () => {
  const s = service(), a = await s.connect('loginA'), list = (login, remove) => s.send('POST', '/connections', { login, remove });
  const id = (await list('loginA')).data.connections[0].id;
  await list('loginB', id);
  assert.equal((await s.rpc(a, 'ping')).status, 200);
  assert.deepEqual((await list('loginA', id)).data.connections, []);
  assert.equal((await s.rpc(a, 'ping')).status, 401);
  const b = await s.connect('loginB');
  await s.send('POST', '/revoke', new URLSearchParams({ token: b.refresh_token }));
  assert.equal((await s.rpc(b, 'ping')).status, 401);
});

test('Google-Konto weg: Die Verbindung endet, der Client bekommt 401 und fragt neu', async () => {
  const s = service(), a = await s.connect('loginA');
  delete s.users.loginA;
  assert.equal((await s.rpc(a, 'tools/call', { name: 'get_watchlists', arguments: {} })).status, 401);
  assert.equal(s.store.docs.size, 0);
});

test('Störung bei Google trennt niemanden, eine Absage zu diesem Schlüssel schon', async () => {
  const id = (status, message) => createIdentity({ project: 'p', apiKey: 'k', fetch: async () => new Response(JSON.stringify({ error: { message } }), { status }) })('x');
  assert.equal(await id(400, 'USER_DISABLED'), null);
  await assert.rejects(id(400, 'API key not valid'));
  await assert.rejects(id(503, ''));
  const jwt = (aud) => 'x.' + Buffer.from(JSON.stringify({ aud, sub: 'u', exp: 9 })).toString('base64url') + '.y';
  const ok = (aud) => createIdentity({ project: 'p', apiKey: 'k', fetch: async () => new Response(JSON.stringify({ id_token: jwt(aud), user_id: 'u', refresh_token: 'r' })) })('x');
  assert.equal((await ok('p')).uid, 'u');
  assert.equal(await ok('anderes-projekt'), null);
});

test('Protokoll: Versionen, Benachrichtigungen und Fehler', async () => {
  const s = service(), t = await s.connect('loginA'), init = async (v) => (await s.rpc(t, 'initialize', { protocolVersion: v })).data.result.protocolVersion, h = { authorization: 'Bearer ' + t.access_token };
  assert.deepEqual([await init('2025-06-18'), await init('2099-01-01')], ['2025-06-18', '2025-11-25']);
  const note = await s.send('POST', '/mcp', { jsonrpc: '2.0', method: 'notifications/initialized' }, h);
  assert.deepEqual([note.status, note.body], [202, '']);
  assert.equal((await s.send('GET', '/mcp', null, h)).status, 405);
  assert.equal((await s.send('POST', '/mcp', '{kaputt', h)).data.error.code, -32700);
  assert.equal((await s.rpc(t, 'resources/list')).data.error.code, -32601);
  assert.equal((await s.rpc(t, 'tools/call', { name: 'toString' })).data.error.code, -32602);
  assert.equal((await s.rpc(t, 'ping', {}, { 'mcp-protocol-version': '1999-01-01' })).status, 400);
  assert.equal((await s.rpc(t, 'ping', {}, { origin: 'https://evil.example' })).status, 403);
  assert.match((await s.call(t, 'get_stock', { tickers: 'AAA' })).error, /tickers has to be of type array/);
  assert.match((await s.call(t, 'get_stock', { tickers: ['AAA'], x: 1 })).error, /Unknown field x/);
});

test('eine Schleife wird gebremst, ein Fehler verrät nichts', async () => {
  const s = service(), t = await s.connect('loginA');
  s.fire.fetch = async () => { throw new Error('geheim'); };
  const r = await s.call(t, 'get_watchlists');
  assert.match(r.error, /could not be reached/);
  assert.ok(!r.error.includes('geheim'));
  let last; for (let i = 0; i < 125; i++) last = await s.rpc(t, 'ping');
  assert.equal(last.status, 429);
  s.now += 61e3;
  assert.equal((await s.rpc(t, 'ping')).status, 200);
});

test('Bereitstellung: Hosting reicht auch /.well-known weiter, und die Regeln bleiben unberührt', () => {
  const f = JSON.parse(fs.readFileSync(path.join(__dirname, '../firebase.json'), 'utf8'));
  assert.deepEqual(f.hosting.rewrites.map((r) => r.source), ['/.well-known/**', '**']);
  assert.equal(f.firestore, undefined);
  assert.match(fs.readFileSync(path.join(__dirname, '../.gitignore'), 'utf8'), /connector\/shared\//);
});
