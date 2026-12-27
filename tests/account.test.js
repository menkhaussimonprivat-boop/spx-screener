/* Tests des Kontos: Zusammenführen dreier Stände und der Ablauf der Sitzung mit einem nachgebauten Server.
   Aufruf: node --test tests/account.test.js */
const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../docs/account.js');

const list = (id, name, ...tickers) => ({ id, name, tickers });
const fil = (id, name, state) => ({ id, name, state });
const data = (lists, filters, state) => A.sanitize({ lists: lists || [], filters: filters || [], state: state === undefined ? null : state });
const clone = (x) => JSON.parse(JSON.stringify(x));

/* ── Zusammenführen ── */
test('erster Abgleich: alles wird vereinigt, gleiche Namen werden eine Liste', () => {
  const m = A.merge(null, data([list('a', 'Tech', 'NVDA'), list('b', 'Nur hier', 'SAP.DE')]), data([list('x', 'tech', 'AMD'), list('y', 'Nur dort', 'TSM')]));
  assert.deepEqual(m.lists, [list('x', 'tech', 'AMD', 'NVDA'), list('y', 'Nur dort', 'TSM'), list('b', 'Nur hier', 'SAP.DE')]);
});

test('gelöschte Listen und Aktien kommen nicht zurück, egal auf welcher Seite gelöscht wurde', () => {
  const base = data([list('a', 'A', 'X1', 'X2', 'X3'), list('b', 'B', 'Y')]);
  assert.deepEqual(A.merge(base, data([list('a', 'A', 'X1', 'X3')]), base).lists, [list('a', 'A', 'X1', 'X3')]);
  assert.deepEqual(A.merge(base, base, data([list('a', 'A', 'X1', 'X3')])).lists, [list('a', 'A', 'X1', 'X3')]);
});

test('Änderungen auf beiden Geräten bleiben beide erhalten', () => {
  const base = data([list('a', 'A', 'X1', 'X2')]);
  const m = A.merge(base, data([list('a', 'Neuer Name', 'X1', 'X2', 'L')]), data([list('a', 'A', 'X2', 'R')]));
  assert.deepEqual(m.lists, [list('a', 'Neuer Name', 'X2', 'R', 'L')]);
});

test('hier gelöscht, dort inzwischen ergänzt: die Liste bleibt', () => {
  const base = data([list('a', 'A', 'X')]), more = data([list('a', 'A', 'X', 'Y')]);
  assert.deepEqual(A.merge(base, data([]), more).lists, more.lists);
  assert.deepEqual(A.merge(base, more, data([])).lists, more.lists);
});

test('Filter: Umbenennen und Ändern gehen zusammen, der letzte Filterstand folgt der Seite, die ihn geändert hat', () => {
  const base = data([], [fil('f', 'F', 'minQuality=5')], 'q=alt');
  const m = A.merge(base, data([], [fil('f', 'G', 'minQuality=5')], 'q=alt'), data([], [fil('f', 'F', 'minQuality=8')], 'q=neu'));
  assert.deepEqual(m.filters, [fil('f', 'G', 'minQuality=8')]);
  assert.equal(m.state, 'q=neu');
  assert.equal(A.merge(base, data([], [], ''), base).state, '');              // bewusst zurückgesetzt
  assert.equal(A.merge(null, data([], [], 'q=hier'), data()).state, 'q=hier');
  assert.equal(A.merge(null, data([], [], 'q=hier'), data([], [], 'q=konto')).state, 'q=konto');
});

test('Zusammenführen ist stabil: ein zweites Mal ändert nichts', () => {
  const l = data([list('a', 'A', 'X'), list('b', 'B')]), r = data([list('c', 'a', 'Y')]);
  const m = A.merge(null, l, r);
  assert.deepEqual(A.merge(m, m, m), m);
  assert.deepEqual(A.merge(null, l, m).lists, m.lists);
});

test('zu viele Listen: Abbruch statt stillem Verlust', () => {
  const many = (p) => data(Array.from({ length: 30 }, (_, i) => list(p + i, p + i)));
  assert.throws(() => A.merge(null, many('a'), many('b')), (e) => e.code === 'konto/zu-viele');
});

/* ── Sitzung ── */
function memStorage() { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }; }
function server() { return { docs: new Map(), fail: null, failData: null, writes: 0 }; }
/* Ein Gerät: eigener Speicher, eigene Anmeldung, gemeinsamer Server. */
function device(srv) {
  const d = { page: data(), timers: [], user: null, listener: null, calls: [] };
  const set = (u) => { d.user = u; d.listener(u); };
  const cloud = {
    load: async () => {}, onUser: (fn) => { d.listener = fn; fn(d.user); },
    signIn: async () => { if (srv.fail) throw srv.fail; set({ uid: d.next || 'u1', name: 'Test', email: '' }); },
    signOut: async () => { d.calls.push('signOut'); set(null); }, reauth: async () => { if (d.reauthFail) throw d.reauthFail; }, deleteUser: async () => { d.calls.push('deleteUser'); set(null); },
    transact: async (uid, fn) => {
      if (srv.fail || srv.failData) throw srv.fail || srv.failData;
      const out = fn(srv.docs.has(uid) ? srv.docs.get(uid) : null);
      if (d.during) { const f = d.during; d.during = null; f(); }
      if (out !== null) { srv.docs.set(uid, out); srv.writes++; }
    },
    remove: async (uid) => { srv.docs.delete(uid); },
  };
  d.s = A.createSession({ cloud, storage: memStorage(), read: () => clone(d.page), write: (x) => { d.page = clone(x); },
    setTimer: (f) => { d.timers.push(f); return d.timers.length - 1; }, clearTimer: (i) => { d.timers[i] = null; } });
  d.login = async (uid) => { d.next = uid; await d.s.load(); await d.s.signIn(); await d.s.sync(); };
  return d;
}
const names = (d) => d.page.lists.map((l) => l.name);
const offline = { code: 'unavailable' };

test('Anmelden nimmt die Listen des Browsers mit, das zweite Gerät bekommt sie, Löschen wirkt auf beiden', async () => {
  const srv = server(), pc = device(srv), handy = device(srv);
  pc.page = data([list('a', 'Tech', 'NVDA')], [fil('f', 'Billig', 'maxPe=15')], 'maxPe=15');
  await pc.login(); await handy.login();
  assert.deepEqual(handy.page, pc.page);
  handy.page.lists = []; await handy.s.sync(); await pc.s.sync();
  assert.deepEqual(names(pc), []);
  assert.equal(pc.page.filters.length, 1);
  const n = srv.writes; await pc.s.sync(); await handy.s.sync();
  assert.equal(srv.writes, n);                                                // ohne Änderung wird nichts geschrieben
});

test('zwei Konten sehen einander nicht, auch nicht nacheinander im selben Browser', async () => {
  const srv = server(), d = device(srv);
  d.page = data([list('a', 'Von Anna', 'NVDA')]);
  await d.login('anna');
  await d.s.signOut();
  assert.deepEqual(d.page, A.empty());
  await d.login('ben');
  assert.deepEqual(names(d), []);
  assert.doesNotMatch(srv.docs.get('ben'), /Anna/);
  /* Sitzung abgelaufen, ohne dass jemand auf „Abmelden“ geklickt hat: Annas Daten liegen noch im Browser. */
  const e = device(srv);
  await e.login('anna'); e.listener(null);
  assert.deepEqual(names(e), ['Von Anna']);
  await e.login('ben');
  assert.deepEqual(names(e), []);
  assert.doesNotMatch(srv.docs.get('ben'), /Anna/);
});

test('offline geändert: bleibt im Browser, meldet es und folgt später', async () => {
  const srv = server(), d = device(srv);
  await d.login();
  srv.fail = offline;
  d.page.lists.push(list('a', 'Unterwegs', 'AMD'));
  assert.equal(await d.s.sync(), false);
  assert.equal(d.s.status().sync, 'fehler');
  assert.match(d.s.status().message, /Keine Verbindung/);
  assert.equal(await d.s.signOut(), 'offen');                                 // erst nachfragen
  assert.deepEqual(names(d), ['Unterwegs']);
  srv.fail = null;
  assert.equal(await d.s.sync(), true);
  assert.match(srv.docs.get('u1'), /Unterwegs/);
  srv.fail = offline;
  assert.equal(await d.s.signOut(true), true);
  assert.deepEqual(names(d), []);
});

test('Änderung während der Übertragung geht nicht verloren', async () => {
  const srv = server(), d = device(srv);
  await d.login();
  d.page.lists.push(list('a', 'Eins'));
  d.during = () => { d.page.lists.push(list('b', 'Zwei')); };
  await d.s.sync();
  assert.deepEqual(names(d), ['Eins', 'Zwei']);
  assert.match(srv.docs.get('u1'), /Zwei/);
});

test('touch überträgt erst nach der Pause und nur einmal; ohne Anmeldung passiert nichts', async () => {
  const srv = server(), d = device(srv);
  d.s.touch();
  assert.equal(d.timers.length, 0);
  await d.login();
  const n = srv.writes;
  d.page.lists.push(list('a', 'A')); d.s.touch(); d.s.touch();
  assert.equal(srv.writes, n);
  const open = d.timers.filter(Boolean);
  assert.equal(open.length, 1);
  open[0](); await d.s.sync();
  assert.equal(srv.writes, n + 1);
});

test('Konto löschen: Daten und Anmeldung weg, Browser behält alles; andere Geräte legen es nicht wieder an', async () => {
  const srv = server(), pc = device(srv), handy = device(srv);
  pc.page = data([list('a', 'Tech', 'NVDA')]);
  await pc.login(); await handy.login();
  pc.reauthFail = { code: 'auth/popup-closed-by-user' };
  assert.equal(await pc.s.remove(), false);
  assert.ok(srv.docs.has('u1'));
  pc.reauthFail = null;
  assert.equal(await pc.s.remove(), true);
  assert.ok(pc.calls.includes('deleteUser'));
  assert.deepEqual(names(pc), ['Tech']);
  assert.equal(pc.s.remembered(), false);
  await handy.s.sync();
  assert.equal(srv.docs.has('u1'), false);
  assert.equal(handy.s.status().user, null);
  assert.match(handy.s.status().message, /gelöscht/);
  assert.deepEqual(names(handy), ['Tech']);
});

test('Anmeldung scheitert: verständliche Meldung, der Browser bleibt unberührt', async () => {
  const srv = server(), d = device(srv);
  d.page = data([list('a', 'A')]);
  await d.s.load();
  srv.fail = { code: 'auth/popup-blocked' };
  assert.equal(await d.s.signIn(), false);
  assert.match(d.s.status().message, /Pop-ups/);
  srv.fail = { code: 'permission-denied' };
  assert.match(A.errorText(srv.fail), /firestore\.rules/);
  assert.match(A.errorText(new Error('x')), /nicht geklappt/);
  assert.deepEqual(names(d), ['A']);
});

test('erster Abgleich scheitert: Abmelden lässt die Listen im Browser', async () => {
  const srv = server(), d = device(srv);
  d.page = data([list('a', 'A')]);
  srv.failData = offline;
  await d.login();
  assert.equal(d.s.status().sync, 'fehler');
  assert.equal(d.s.remembered(), false);
  assert.equal(await d.s.signOut(), true);
  assert.deepEqual(names(d), ['A']);
});

test('Owned aus zwei Tools wird eine Liste, auch wenn beide sie getrennt angelegt haben', () => {
  const m = A.merge(null, data([list('owned', 'Owned', 'SAP.DE')]), data([list('x', 'Tech', 'AMD'), list('owned', 'Owned', 'NVDA', '^GDAXI')]));
  assert.deepEqual(m.lists, [list('owned', 'Owned', 'NVDA', '^GDAXI', 'SAP.DE'), list('x', 'Tech', 'AMD')]);
  const full = data([list('owned', 'Owned', 'SAP.DE'), ...Array.from({ length: 50 }, (_, i) => list('l' + i, 'L' + i))]);
  assert.equal(A.merge(null, full, data()).lists.length, 51);
});
