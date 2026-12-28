/* Alle Adressen des Connectors: Anmeldung, Protokoll und die zwei Seiten im Browser. Ohne Firebase, damit sich alles ohne Cloud testen lässt (index.js verbindet beides).
   handle({ method, path, query, headers, body }) → { status, headers, body } */
'use strict';
const { createOAuth, OAuthError } = require('./oauth.js');
const { createMcp, VERSIONS } = require('./mcp.js');

const MAX_BODY = 256 * 1024, PER_MINUTE = 120;
const ORIGINS = ['https://claude.ai', 'https://claude.com'];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/* Die Seiten laden nur eigene Dateien und die Firebase-Bibliothek von Google. Einbetten in fremde Seiten ist verboten, sonst ließe sich die Zustimmung erschleichen. */
const headersFor = (extra) => ({
  'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "default-src 'none'; script-src 'self' https://www.gstatic.com https://apis.google.com; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self'; connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com" + (extra ? ' ' + extra : '') +
    "; frame-src 'self'" + (extra ? ' ' + extra : '') + "; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
});
const json = (status, data, headers) => ({ status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers }, body: JSON.stringify(data) });

/* o = { base, secret, store, identity, market, konto(session), web (Firebase-Angaben für den Browser), site, privacy, log, now } */
function createServer(o) {
  const oauth = createOAuth(o), now = o.now || Date.now, hits = new Map();
  const mcp = createMcp({ log: o.log, context: async (session) => ({ db: await o.market.load(), market: o.market, konto: o.konto(session), site: o.site }) });

  function page(title, body, config) {
    return { status: 200, headers: headersFor(o.web.emulator), body: '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>' + esc(title) + '</title><link rel="icon" href="/icon.svg"><link rel="stylesheet" href="/connect.css"></head><body><main>' +
      '<p class="brand"><img src="/icon.svg" width="28" height="28" alt="">Stock Screener</p>' + body + '</main>' + (config ? '<script type="module" src="/connect.js" data-config="' + esc(JSON.stringify(config)) + '"></script>' : '') + '</body></html>' };
  }
  const privacy = () => (/^https:\/\//.test(o.privacy || '') ? ' <a href="' + esc(o.privacy) + '" target="_blank" rel="noopener">Privacy policy</a>' : '');

  function authorizePage(q) {
    let r;
    try { r = oauth.request(q); } catch (e) { if (!e.page) throw e; return { ...page('Sign-in link not valid', '<h1>This sign-in link is not valid</h1><p>' + esc(e.message) + '</p>'), status: 400 }; }
    if (r.error) return { status: 302, headers: { Location: r.back({ error: r.error }), 'Cache-Control': 'no-store' }, body: '' };
    const who = r.local ? 'a program on this computer' : 'Claude';
    return page('Connect to ' + r.name, '<h1>Connect ' + esc(who) + ' to your Stock Screener account</h1>' +
      '<p>Only continue if you just started this ' + (r.local ? 'in a program on this computer, such as Claude Code.' : 'in Claude.') + '</p>' +
      '<section><h2>It can read</h2><ul><li>Your watchlists and saved searches</li><li>Your trading journal, including your notes</li><li>Your portfolio and its performance</li></ul>' +
      (r.write ? '<label class="switch"><input type="checkbox" id="write" checked><span><b>Allow changes</b>Create and change watchlists, searches and trades. It can’t delete any of them.</span></label>' : '') + '</section>' +
      '<p class="small">What Claude reads or writes here is sent to Anthropic, the company behind Claude, and processed under your agreement with them. Your drawings and Pine scripts are not shared.' + privacy() + '</p>' +
      '<div id="out" class="out" role="status" hidden></div><div class="acts"><button type="button" class="btn primary" id="go" disabled>Loading</button><a class="btn" href="' + esc(r.back({ error: 'access_denied' })) + '">Cancel</a></div><p class="small" id="me" hidden></p>',
    { page: 'authorize', web: o.web });
  }
  function homePage() {
    return page('Connect Claude', '<h1>Connect Claude to your Stock Screener</h1><p>Ask Claude to evaluate stocks, build searches, keep your watchlists and record your trades.</p>' +
      '<section><h2>Set it up</h2><ol><li>Open the settings in Claude and choose <b>Connectors</b>.</li><li>Add a custom connector with this address:<div class="copy"><code id="address">' + esc(oauth.resource) + '</code><button type="button" class="btn" id="copy">Copy</button></div></li><li>Choose <b>Connect</b> and sign in with the Google account you use in the screener.</li></ol></section>' +
      '<section><h2>Your connections</h2><p>Sign in to see what is connected to your account and to disconnect it.</p><div id="out" class="out" role="status" hidden></div><div id="list"></div><div class="acts"><button type="button" class="btn" id="go" disabled>Loading</button></div><p class="small" id="me" hidden></p></section>' +
      '<p class="small"><a href="' + esc(o.site) + '">Open the Stock Screener</a>' + privacy() + '</p>', { page: 'home', web: o.web });
  }

  function form(req) {
    const type = String(req.headers['content-type'] || '');
    if (/^application\/json/i.test(type)) return parse(req);
    return Object.fromEntries(new URLSearchParams(req.body.toString('utf8')));
  }
  function parse(req) { try { const d = JSON.parse(req.body.toString('utf8')); return d && typeof d === 'object' ? d : {}; } catch { throw new OAuthError('invalid_request', 'The request is not valid JSON.'); } }
  /* Bremse je Verbindung, damit ein Programm in einer Schleife keine Kosten verursacht */
  function busy(id) {
    const m = Math.floor(now() / 60000), h = hits.get(id);
    if (hits.size > 1000) hits.clear();
    if (!h || h.m !== m) { hits.set(id, { m, n: 1 }); return false; }
    return ++h.n > PER_MINUTE;
  }
  const unauthorized = (sent) => json(401, { error: sent ? 'invalid_token' : 'unauthorized', error_description: 'Sign in to use this connector.' },
    { 'WWW-Authenticate': 'Bearer ' + (sent ? 'error="invalid_token", error_description="The access token is missing, expired or revoked", ' : '') + 'resource_metadata="' + o.base + '/.well-known/oauth-protected-resource/mcp", scope="read write"' });

  async function rpc(req) {
    const origin = req.headers.origin;
    if (origin && !ORIGINS.includes(origin) && origin !== o.base && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return json(403, { error: 'Origin not allowed' });
    const bearer = /^Bearer\s+(\S+)$/i.exec(String(req.headers.authorization || '')), session = bearer && await oauth.session(bearer[1]);
    if (!session) return unauthorized(!!bearer);
    if (req.method !== 'POST') return json(405, { jsonrpc: '2.0', id: null, error: { code: -32000, message: 'Use POST. This server has no event stream and no sessions.' } }, { Allow: 'POST' });
    if (busy(session.id)) return json(429, { jsonrpc: '2.0', id: null, error: { code: -32000, message: 'Too many requests. Wait a minute.' } }, { 'Retry-After': '60' });
    const version = req.headers['mcp-protocol-version'];
    if (version && !VERSIONS.includes(version)) return json(400, { jsonrpc: '2.0', id: null, error: { code: -32000, message: 'Unsupported protocol version: ' + String(version).slice(0, 20) + ' (supported versions: ' + VERSIONS.join(', ') + ')' } });
    let data;
    try { data = JSON.parse(req.body.toString('utf8')); } catch { return json(400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); }
    if (Array.isArray(data) && (!data.length || data.length > 20)) return json(400, { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } });
    const out = [];
    for (const m of Array.isArray(data) ? data : [data]) { const r = await mcp.message(m, session); if (r) out.push(r); }          /* nacheinander: Zwei Änderungen am selben Dokument kämen sich sonst in die Quere */
    return out.length ? json(200, Array.isArray(data) ? out : out[0]) : { status: 202, headers: { 'Cache-Control': 'no-store' }, body: '' };
  }

  async function route(req) {
    const get = req.method === 'GET' || req.method === 'HEAD', post = req.method === 'POST', path = req.path.replace(/(.)\/+$/, '$1');
    if (path === '/mcp') return rpc(req);
    if (get && /^\/\.well-known\/oauth-protected-resource(\/mcp)?$/.test(path)) return json(200, oauth.resourceMetadata);
    if (get && /^\/\.well-known\/(oauth-authorization-server|openid-configuration)$/.test(path)) return json(200, oauth.metadata);
    if (get && path === '/authorize') return authorizePage(Object.fromEntries(req.query));
    if (get && path === '/') return homePage();
    if (post && path === '/register') return json(201, oauth.register(parse(req)));
    if (post && path === '/token') return json(200, await oauth.token(form(req)), { Pragma: 'no-cache' });
    if (post && path === '/revoke') return json(200, await oauth.revoke(form(req)));
    /* Diese beiden ruft nur die eigene Seite auf. JSON als Inhalt verhindert, dass eine fremde Seite sie ohne Nachfrage des Browsers erreicht. */
    if (post && (path === '/approve' || path === '/connections')) {
      if (!/^application\/json/i.test(String(req.headers['content-type'] || '')) || (req.headers.origin && req.headers.origin !== o.base)) return json(403, { error: 'forbidden', error_description: 'Not allowed from here.' });
      const d = parse(req);
      return json(200, path === '/approve' ? await oauth.approve(Object.fromEntries(new URLSearchParams(String(d.query || ''))), d.login, d.write === true) : await oauth.connections(d.login, d.remove));
    }
    return json(404, { error: 'not_found', error_description: 'Nothing here. The connector’s address is ' + oauth.resource });
  }

  return {
    handle: async (req) => {
      try {
        if (req.body && req.body.length > MAX_BODY) return json(413, { error: 'invalid_request', error_description: 'The request is too large.' });
        return await route({ ...req, body: req.body || Buffer.alloc(0) });
      } catch (e) {
        if (e instanceof OAuthError) return e.code === 'invalid_token' ? unauthorized(true) : json(e.status, { error: e.code, error_description: e.message });
        if (o.log) o.log({ adresse: req.path.slice(0, 40), fehler: String(e.message).slice(0, 200) }, true);
        return json(503, { error: 'temporarily_unavailable', error_description: 'The sign-in or storage service did not answer. Please try again in a minute.' }, { 'Retry-After': '30' });
      }
    }
  };
}

module.exports = { createServer };
