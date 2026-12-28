/* Einstieg in der Cloud: eine Funktion hinter Firebase Hosting (firebase.json leitet alles, was keine Datei in public/ ist, hierher).
   Hier steht nur, was die Cloud braucht. Alles andere ist in server.js und lässt sich ohne sie testen. */
'use strict';
const { onRequest } = require('firebase-functions/v2/https');
const { defineSecret } = require('firebase-functions/params');
const logger = require('firebase-functions/logger');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, Timestamp } = require('firebase-admin/firestore');
const { firebaseConfig } = require('./shared.js');
const { createServer } = require('./server.js');
const { createIdentity } = require('./oauth.js');
const { createMarket } = require('./market.js');
const { createKonto } = require('./konto.js');

const SITE = 'https://menkhaussimonprivat-boop.github.io/spx-screener/';
const KEY = defineSecret('CONNECTOR_KEY');                 /* legt deploy.sh einmal an, 32 zufällige Bytes */
const web = firebaseConfig(), project = web.projectId;
const env = process.env, emulated = env.FUNCTIONS_EMULATOR === 'true';
const http = (host) => (emulated && host ? 'http://' + host : '');

/* Verbindungen in Firestore. Der Server darf dort alles, die Regeln sperren die Sammlung für jeden Browser. ttl räumt ab, was lange niemand benutzt hat. */
function firestoreStore() {
  const col = getFirestore().collection('verbindungen'), out = (d) => ({ ...d, ttl: Timestamp.fromMillis(d.ablauf) }), read = (s) => { if (!s.exists) return null; const d = s.data(); delete d.ttl; return d; };
  return {
    get: async (id) => read(await col.doc(id).get()),
    create: async (id, doc) => { await col.doc(id).create(out(doc)); },
    change: (id, fn) => getFirestore().runTransaction(async (tx) => {
      const ref = col.doc(id), r = fn(read(await tx.get(ref))) || {};
      if (r.drop) tx.delete(ref); else if (r.set) tx.set(ref, out(r.set));
      return r.result;
    }),
    list: async (uid) => (await col.where('uid', '==', uid).get()).docs.map((s) => ({ id: s.id, ...read(s) }))
  };
}

let server = null;
function start() {
  initializeApp();
  const auth = http(env.FIREBASE_AUTH_EMULATOR_HOST);
  return createServer({
    base: (emulated && env.CONNECTOR_BASE) || 'https://' + web.authDomain, secret: KEY.value(), store: firestoreStore(),
    identity: createIdentity({ project, apiKey: web.apiKey, host: auth && auth + '/securetoken.googleapis.com' }),
    market: createMarket({ base: (emulated && env.CONNECTOR_SITE) || SITE }),
    konto: (session) => createKonto({ project, uid: session.uid, token: session.token, host: http(env.FIRESTORE_EMULATOR_HOST) }),
    web: { apiKey: web.apiKey, authDomain: web.authDomain, projectId: project, appId: web.appId, ...(auth ? { emulator: auth } : {}) }, site: SITE, privacy: web.datenschutz,
    log: (entry, bad) => (bad ? logger.error('connector', entry) : logger.info('connector', entry))
  });
}

/* Höchstens drei Kopien: genug für viele Nutzer, und ein Ansturm bleibt bezahlbar. invoker public, weil Claude sich mit eigenem Token ausweist. */
exports.connector = onRequest({ region: 'europe-west1', memory: '1GiB', cpu: 1, concurrency: 40, maxInstances: 3, minInstances: 0, timeoutSeconds: 60, secrets: [KEY], invoker: 'public' }, async (req, res) => {
  server = server || start();
  const url = new URL(req.originalUrl || req.url, 'http://x');
  const r = await server.handle({ method: req.method, path: url.pathname, query: url.searchParams, headers: req.headers, body: req.rawBody });
  res.status(r.status).set(r.headers).send(r.body);
});
