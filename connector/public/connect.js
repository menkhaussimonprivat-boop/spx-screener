/* Seiten des Connectors: Anmelden mit Google, Zustimmen und bestehende Verbindungen trennen.
   Angemeldet wird mit einer Weiterleitung statt mit einem eigenen Fenster: Claude öffnet diese Seite am Handy in einem Browser, der oft keine Fenster erlaubt.
   Das klappt nur, weil die Seite auf derselben Adresse liegt wie die Anmeldung von Firebase (authDomain). */
const BASE = 'https://www.gstatic.com/firebasejs/13.5.1/';                 /* dieselbe Fassung wie docs/cloud.js */
const CFG = JSON.parse(document.querySelector('script[data-config]').dataset.config);
const $ = (id) => document.getElementById(id);
const go = $('go'), consent = CFG.page === 'authorize';
let A, auth, user = null;

/* Der Weg über Google lädt die Seite neu. Wer Änderungen abgewählt hat, soll den Haken danach nicht wieder gesetzt finden. */
const box = $('write'), KEEP = 'connect-readonly';
if (box) {
  try { box.checked = sessionStorage.getItem(KEEP) !== location.search; } catch { /* ohne Speicher bleibt die Vorgabe */ }
  box.addEventListener('change', () => { try { if (box.checked) sessionStorage.removeItem(KEEP); else sessionStorage.setItem(KEEP, location.search); } catch { /* siehe oben */ } });
}

function say(text, bad) { const o = $('out'); o.textContent = text; o.hidden = !text; o.classList.toggle('bad', !!bad); }
function busy(text) { go.disabled = true; go.textContent = text; }

async function send(path, data) {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login: user.refreshToken, ...data }) });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(d.error_description || 'That didn’t work. Please try again.'), { code: d.error });
  return d;
}
function signIn() {
  const p = new A.GoogleAuthProvider();
  p.setCustomParameters({ prompt: 'select_account' });
  busy('Opening Google');
  return A.signInWithRedirect(auth, p);
}
async function signOut() { await A.signOut(auth); user = null; if ($('list')) $('list').replaceChildren(); }

function draw() {
  go.disabled = false;
  go.textContent = !user ? 'Sign in with Google' : consent ? 'Connect' : 'Sign out';
  const me = $('me');
  me.hidden = !user;
  me.textContent = user ? 'Signed in as ' + (user.email || 'your Google account') + '. ' : '';
  if (user && consent) {
    const b = document.createElement('a');
    b.href = '#'; b.textContent = 'Use a different account';
    b.addEventListener('click', (e) => { e.preventDefault(); say(''); signOut().then(signIn).catch(trouble); });
    me.append(b);
  }
}
function trouble(e) {
  say(e.code === 'auth/network-request-failed' ? 'No connection. Check your network and try again.' : e.code && String(e.code).startsWith('auth/') ? 'Google sign-in didn’t work (' + e.code + '). Please try again.' : e.message, true);
  if (e.code === 'access_denied') signOut().then(draw, draw); else draw();
}

async function approve() {
  busy('Connecting');
  const d = await send('/approve', { query: location.search.slice(1), write: !!(box && box.checked) });
  await A.signOut(auth).catch(() => {});                                  /* Am geteilten Gerät soll hier niemand angemeldet bleiben. Die Verbindung gilt trotzdem. */
  location.replace(d.redirect);
}
function day(ms) { return new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); }
async function list(remove) {
  const d = await send('/connections', remove ? { remove } : {}), box = $('list');
  box.replaceChildren(...d.connections.map((c) => {
    const row = document.createElement('div'), text = document.createElement('div'), name = document.createElement('b'), small = document.createElement('small'), b = document.createElement('button');
    row.className = 'conn'; name.textContent = c.name;
    small.textContent = (c.write ? 'Can read and change' : 'Can only read') + ', connected ' + day(c.created) + ', last used ' + day(c.used);
    b.type = 'button'; b.className = 'btn'; b.textContent = 'Disconnect'; b.setAttribute('aria-label', 'Disconnect ' + c.name + ', connected ' + day(c.created));
    b.addEventListener('click', () => { b.disabled = true; list(c.id).then(() => say(c.name + ' is disconnected.')).catch(trouble); });
    text.append(name, small); row.append(text, b);
    return row;
  }));
  if (!d.connections.length && !remove) say('Nothing is connected to this account.');
}

if ($('copy')) $('copy').addEventListener('click', async (e) => {
  try { await navigator.clipboard.writeText($('address').textContent); e.target.textContent = 'Copied'; } catch { getSelection().selectAllChildren($('address')); }
});
go.addEventListener('click', () => {
  say('');
  (!user ? signIn() : consent ? approve() : signOut().then(draw)).catch(trouble);
});

(async () => {
  if (!CFG.web.emulator && location.hostname !== CFG.web.authDomain) { location.replace('https://' + CFG.web.authDomain + location.pathname + location.search); return; }
  const [app, authLib] = await Promise.all([import(BASE + 'firebase-app.js'), import(BASE + 'firebase-auth.js')]);
  A = authLib;
  auth = A.initializeAuth(app.initializeApp({ apiKey: CFG.web.apiKey, authDomain: CFG.web.authDomain, projectId: CFG.web.projectId, appId: CFG.web.appId }),
    { persistence: A.browserSessionPersistence, popupRedirectResolver: A.browserPopupRedirectResolver });
  if (CFG.web.emulator) A.connectAuthEmulator(auth, CFG.web.emulator, { disableWarnings: true });
  const back = await A.getRedirectResult(auth);
  user = back ? back.user : auth.currentUser;
  draw();
  if (user && !consent) await list();
})().catch((e) => { if (A && auth) trouble(e); else { go.textContent = 'Not available'; say('Sign-in could not be loaded. Check your connection and whether an ad blocker blocks gstatic.com.', true); } });
