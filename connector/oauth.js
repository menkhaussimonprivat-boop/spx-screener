/* Anmeldung für Claude: ein kleiner OAuth-2.1-Server. Wer jemand ist, entscheidet weiter Google über Firebase. Hier entsteht nur die Verbindung
   zwischen Claude und dem Konto, das sich im Browser angemeldet und zugestimmt hat.

   Eine Verbindung ist ein Dokument in „verbindungen“, das nur der Server lesen kann (firestore.rules sperrt alles, was dort nicht steht). Darin liegt
   der Firebase-Schlüssel des Nutzers, verschlüsselt mit CONNECTOR_KEY. Codes und Token stehen nie im Klartext in der Datenbank: Vom Code liegt dort
   nur ein Hash, die Token tragen eine Unterschrift und nennen die Verbindung und deren laufende Nummer n.

   Bei jeder Erneuerung zählt n hoch, der alte Schlüssel verfällt. Taucht er danach noch einmal auf, hat ihn womöglich jemand gestohlen: Die Verbindung
   wird gelöscht. Ausnahme: Solange der neue noch nie benutzt wurde, ging vielleicht nur die Antwort verloren, dann gibt es denselben noch einmal. */
'use strict';
const crypto = require('node:crypto');

const CODE_MS = 5 * 60 * 1000, ACCESS_S = 3600, IDLE_MS = 180 * 864e5, GRACE_MS = 60 * 1000;
const READ = 'read', WRITE = 'write';

/* Nur hierhin darf ein Code gehen: zu Claude selbst oder zu einem Programm auf dem eigenen Rechner wie Claude Code. Der Port wechselt dort bei jedem Start. */
const HOSTED = ['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback'];
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?(\/[\w\-./]*)?$/;
const allowed = (uri) => typeof uri === 'string' && uri.length < 300 && (HOSTED.includes(uri) || LOCAL.test(uri));
const portless = (uri) => (LOCAL.test(uri) ? uri.replace(LOCAL, 'http://$1$3') : uri);
const clientName = (uri) => (LOCAL.test(uri) ? 'A program on this computer' : 'Claude');

class OAuthError extends Error {
  constructor(code, text, status) { super(text); this.code = code; this.status = status || 400; }
}
const fail = (code, text, status) => { throw new OAuthError(code, text, status); };

const b64 = (x) => Buffer.from(x).toString('base64url');
const sha = (x) => crypto.createHash('sha256').update(x).digest('base64url');
const equal = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

function createKeys(secret) {
  if (typeof secret !== 'string' || secret.length < 32) throw new Error('CONNECTOR_KEY fehlt oder ist zu kurz');
  const derive = (use) => Buffer.from(crypto.hkdfSync('sha256', secret, '', 'screener-connector/' + use, 32)), sign = derive('sign'), enc = derive('encrypt');
  const mac = (kind, body) => crypto.createHmac('sha256', sign).update(kind + '.' + body).digest('base64url');
  return {
    /* kind trennt die Arten: Ein Zugriffstoken lässt sich nicht als Erneuerungstoken ausgeben. */
    seal: (kind, data) => { const body = b64(JSON.stringify(data)); return kind + '.' + body + '.' + mac(kind, body); },
    open: (kind, token) => {
      const p = String(token || '').split('.');
      if (p.length !== 3 || p[0] !== kind || !equal(p[2], mac(kind, p[1]))) return null;
      try { return JSON.parse(Buffer.from(p[1], 'base64url')); } catch { return null; }
    },
    encrypt: (text, about) => { const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', enc, iv).setAAD(Buffer.from(about)), out = Buffer.concat([c.update(text, 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), out]).toString('base64url'); },
    decrypt: (text, about) => { const b = Buffer.from(text, 'base64url'), d = crypto.createDecipheriv('aes-256-gcm', enc, b.subarray(0, 12)).setAAD(Buffer.from(about)).setAuthTag(b.subarray(12, 28)); return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'); }
  };
}

/* o = { base, secret, store, identity, now }
   store: { get(id), create(id, doc), change(id, fn), list(uid) }, fn(doc) liefert { set } (neuer Stand), { drop: true } oder nichts, dazu result.
   identity(refreshToken) → { uid, email, idToken, expires, refreshToken } oder null, wenn die Anmeldung nicht mehr gilt. */
function createOAuth(o) {
  const keys = createKeys(o.secret), now = o.now || Date.now, base = o.base, resource = base + '/mcp', sessions = new Map();

  /* Die Weiterleitung trägt zwar iss, angekündigt wird das hier aber nicht: Programme, die nur den Code weiterreichen, brächen sonst die Anmeldung ab. */
  const metadata = {
    issuer: base, authorization_endpoint: base + '/authorize', token_endpoint: base + '/token', registration_endpoint: base + '/register', revocation_endpoint: base + '/revoke',
    response_types_supported: ['code'], response_modes_supported: ['query'], grant_types_supported: ['authorization_code', 'refresh_token'], code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'], revocation_endpoint_auth_methods_supported: ['none'], scopes_supported: [READ, WRITE]
  };
  const resourceMetadata = { resource, authorization_servers: [base], scopes_supported: [READ, WRITE], bearer_methods_supported: ['header'], resource_name: 'Stock Screener' };

  /* Anmelden eines Programms. Gespeichert wird nichts: Die Kennung enthält die erlaubten Adressen selbst, unterschrieben. So kann niemand die Datenbank füllen. */
  function register(body) {
    const uris = body && body.redirect_uris;
    if (!Array.isArray(uris) || !uris.length || uris.length > 5 || !uris.every(allowed)) fail('invalid_redirect_uri', 'This connector only accepts Claude and programs on your own computer.');
    return { client_id: keys.seal('c', { r: uris }), client_id_issued_at: Math.floor(now() / 1000), redirect_uris: uris, token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], client_name: clientName(uris[0]) };
  }
  /* Anfrage aus der Adresszeile prüfen. Stimmt schon das Programm oder sein Ziel nicht, darf es keine Weiterleitung geben (page: true). */
  function request(q) {
    const client = keys.open('c', q.client_id), uri = q.redirect_uri || (client && client.r.length === 1 ? client.r[0] : '');
    if (!client || !allowed(uri) || !client.r.some((r) => portless(r) === portless(uri))) { const e = new OAuthError('invalid_client', 'This sign-in link is not valid. Go back to Claude and connect again.'); e.page = true; throw e; }
    const back = (params) => { const u = new URL(uri); Object.entries({ ...params, ...(q.state ? { state: q.state } : {}), iss: base }).forEach(([k, v]) => u.searchParams.set(k, v)); return u.href; };
    let error = '';
    if (q.response_type !== 'code') error = 'unsupported_response_type';
    else if (q.code_challenge_method !== 'S256' || !/^[\w-]{43}$/.test(q.code_challenge || '')) error = 'invalid_request';
    else if (q.resource && q.resource.replace(/\/$/, '') !== resource) error = 'invalid_target';
    const asked = String(q.scope || '').split(' ').filter(Boolean);
    return { client, uri, back, error, name: clientName(uri), local: LOCAL.test(uri), write: !asked.length || asked.includes(WRITE), challenge: q.code_challenge, clientHash: sha(String(q.client_id)) };
  }
  /* Der Nutzer hat zugestimmt. login ist der Firebase-Schlüssel aus seinem Browser: Nur wer dort angemeldet ist, hat ihn. */
  async function approve(q, login, write) {
    const r = request(q);
    if (r.error) return { redirect: r.back({ error: r.error }) };
    const who = await o.identity(login);
    if (!who) fail('access_denied', 'Your Google sign-in has expired. Please sign in again.', 401);
    const id = crypto.randomBytes(16).toString('hex'), secret = crypto.randomBytes(32).toString('base64url');
    await o.store.create(id, { uid: who.uid, name: r.name, scope: write && r.write ? READ + ' ' + WRITE : READ, zugang: keys.encrypt(who.refreshToken, id + who.uid), n: 0, benutzt_n: 0, seit: now(), erstellt: now(), benutzt: now(), ablauf: now() + 864e5,
      code: { hash: sha(secret), bis: now() + CODE_MS, challenge: r.challenge, uri: r.uri, client: r.clientHash } });
    return { redirect: r.back({ code: id + '.' + secret }) };
  }

  const issue = (id, doc) => ({ access_token: keys.seal('a', { g: id, n: doc.n, e: Math.floor(now() / 1000) + ACCESS_S }), token_type: 'Bearer', expires_in: ACCESS_S, refresh_token: keys.seal('r', { g: id, n: doc.n }), scope: doc.scope });
  const drop = (result) => ({ drop: true, result });

  async function exchange(p) {
    const [id, secret] = String(p.code || '').split('.'), t = now();
    if (!/^[0-9a-f]{32}$/.test(id) || !secret) fail('invalid_grant', 'The code is not valid.');
    const doc = await o.store.change(id, (d) => {
      if (!d) return { result: null };
      if (!d.code) return equal(d.verbraucht, sha(secret)) ? drop(null) : { result: null };      /* Code zum zweiten Mal: Jemand hat ihn abgefangen, also gilt gar nichts mehr */
      const c = d.code, ok = equal(c.hash, sha(secret)) && t <= c.bis && c.client === sha(String(p.client_id)) && c.uri === (p.redirect_uri || c.uri) && equal(sha(String(p.code_verifier || '')), c.challenge);
      if (!ok) return equal(c.hash, sha(secret)) ? drop(null) : { result: null };
      const next = { ...d, code: null, verbraucht: c.hash, n: 1, seit: t, benutzt: t, ablauf: t + IDLE_MS };
      return { set: next, result: next };
    });
    if (!doc) fail('invalid_grant', 'The code is not valid or has expired.');
    return issue(id, doc);
  }
  async function renew(p) {
    const r = keys.open('r', p.refresh_token), t = now();
    if (!r) fail('invalid_grant', 'The refresh token is not valid.');
    const doc = await o.store.change(r.g, (d) => {
      if (!d || d.code) return { result: null };
      if (d.ablauf < t) return drop(null);
      if (r.n === d.n) { const next = { ...d, n: d.n + 1, seit: t, benutzt_n: Math.max(d.benutzt_n, d.n), benutzt: t, ablauf: t + IDLE_MS }; return { set: next, result: next }; }
      if (r.n === d.n - 1 && (d.benutzt_n < d.n || t - d.seit < GRACE_MS)) return { result: d };
      return drop(null);
    });
    if (!doc) fail('invalid_grant', 'This connection has ended. Connect again.');
    return issue(r.g, doc);
  }
  function token(p) {
    if (p.resource && String(p.resource).replace(/\/$/, '') !== resource) fail('invalid_target', 'Unknown resource.');
    if (p.grant_type === 'authorization_code') return exchange(p);
    if (p.grant_type === 'refresh_token') return renew(p);
    return fail('unsupported_grant_type', 'Use authorization_code or refresh_token.');
  }

  /* Zugriffstoken → { id, uid, write, token() }. Die Verbindung wird jedes Mal nachgesehen: Eine getrennte gilt sofort nicht mehr. */
  async function session(bearer) {
    const a = keys.open('a', bearer);
    if (!a || a.e * 1000 < now()) return null;
    const doc = await o.store.get(a.g);
    if (!doc || doc.code || a.n > doc.n || a.n < doc.n - 1) return null;
    if (a.n > doc.benutzt_n) await o.store.change(a.g, (d) => (d && a.n > d.benutzt_n ? { set: { ...d, benutzt_n: a.n, benutzt: now() } } : {}));
    return { id: a.g, uid: doc.uid, write: doc.scope.split(' ').includes(WRITE), token: () => idToken(a.g, doc) };
  }
  /* Firebase-Ausweis des Nutzers, gilt eine Stunde. Nimmt Google den Schlüssel nicht mehr an (Konto gelöscht oder gesperrt), endet auch die Verbindung. */
  async function idToken(id, doc) {
    const had = sessions.get(id);
    if (had && had.uid === doc.uid && had.expires > now() + 60000) return had.idToken;
    const who = await o.identity(keys.decrypt(doc.zugang, id + doc.uid));
    if (!who || who.uid !== doc.uid) {
      sessions.delete(id);
      await o.store.change(id, () => ({ drop: true }));
      fail('invalid_token', 'The Google sign-in behind this connection is no longer valid.', 401);
    }
    if (sessions.size > 500) sessions.clear();
    sessions.set(id, { uid: who.uid, idToken: who.idToken, expires: who.expires });
    return who.idToken;
  }

  async function revoke(p) {
    const t = keys.open('r', p.token) || keys.open('a', p.token);
    if (t) { sessions.delete(t.g); await o.store.change(t.g, (d) => (d ? { drop: true } : {})); }
    return {};
  }
  /* Verbindungen eines Nutzers zum Ansehen und Trennen auf der Seite des Connectors */
  async function connections(login, remove) {
    const who = await o.identity(login);
    if (!who) fail('access_denied', 'Your Google sign-in has expired. Please sign in again.', 401);
    if (remove) { sessions.delete(remove); await o.store.change(String(remove), (d) => (d && d.uid === who.uid ? { drop: true } : {})); }
    return { connections: (await o.store.list(who.uid)).filter((c) => !c.code && c.ablauf > now()).sort((a, b) => b.erstellt - a.erstellt).map((c) => ({ id: c.id, name: c.name, write: c.scope.split(' ').includes(WRITE), created: c.erstellt, used: c.benutzt })) };
  }
  return { metadata, resourceMetadata, resource, register, request, approve, token, session, revoke, connections };
}

/* Zugang zu Firebase Auth: tauscht den Schlüssel aus dem Browser gegen einen Ausweis. Google prüft ihn dabei selbst. */
function createIdentity(o) {
  const get = o.fetch || fetch, url = (o.host || 'https://securetoken.googleapis.com') + '/v1/token?key=' + encodeURIComponent(o.apiKey);
  return async (login) => {
    if (typeof login !== 'string' || !login || login.length > 4000) return null;
    const res = await get(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: login }), signal: AbortSignal.timeout(10000) });
    if (res.status >= 500 || res.status === 429) throw new Error('Firebase Auth: HTTP ' + res.status);
    if (!res.ok) {
      /* Nur eine Absage zu genau diesem Schlüssel beendet eine Verbindung. Ein Fehler im Projekt (etwa beim API-Schlüssel) soll nicht alle Nutzer trennen. */
      const text = String((((await res.json().catch(() => null)) || {}).error || {}).message || '');
      if (/TOKEN_EXPIRED|USER_DISABLED|USER_NOT_FOUND|INVALID_REFRESH_TOKEN|MISSING_REFRESH_TOKEN|PROJECT_NUMBER_MISMATCH/.test(text)) return null;
      throw new Error('Firebase Auth: HTTP ' + res.status + ' ' + text.slice(0, 80));
    }
    const d = await res.json(), claims = JSON.parse(Buffer.from(d.id_token.split('.')[1], 'base64url'));
    if (claims.aud !== o.project || claims.sub !== d.user_id) return null;
    return { uid: d.user_id, email: claims.email || '', idToken: d.id_token, refreshToken: d.refresh_token, expires: claims.exp * 1000 };
  };
}

/* Ablage nur im Arbeitsspeicher, für Tests */
function memoryStore() {
  const m = new Map(), copy = (x) => (x ? structuredClone(x) : null);
  return {
    docs: m, get: async (id) => copy(m.get(id)), create: async (id, doc) => { m.set(id, copy(doc)); },
    change: async (id, fn) => { const r = fn(copy(m.get(id))) || {}; if (r.drop) m.delete(id); else if (r.set) m.set(id, copy(r.set)); return r.result; },
    list: async (uid) => [...m].filter(([, d]) => d.uid === uid).map(([id, d]) => ({ id, ...copy(d) }))
  };
}

module.exports = { createOAuth, createIdentity, memoryStore, OAuthError };
