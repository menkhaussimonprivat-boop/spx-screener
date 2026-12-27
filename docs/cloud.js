/* Verbindung zu Firebase: Anmeldung mit Google und je Nutzer ein Dokument für Watchlists und Filter eines für das
   Trading Journal und eines für den Online-Chart in Firestore. Der Abgleich selbst steht in account.js.
   Die Bibliothek ist die einzige fremde im Dashboard. Sie kommt von Google und wird erst geladen, wenn jemand das Anmeldefenster
   öffnet oder in diesem Browser schon angemeldet ist. Wer sich nicht anmeldet, lädt nichts von fremden Servern. */
(function () {
  'use strict';
  var BASE = 'https://www.gstatic.com/firebasejs/13.5.1/';      /* feste Version, damit sich nichts von allein ändert */

  window.ScreenerCloud = { create: function (config) {
    var A, D, auth, db;
    function doc(uid, name) { return D.doc(db, name || 'nutzer', uid); }
    function provider() {
      var p = new A.GoogleAuthProvider();
      p.setCustomParameters({ prompt: 'select_account' });       /* immer fragen, welches Konto: am geteilten Gerät sonst leicht das falsche */
      return p;
    }
    return {
      load: function () {
        return Promise.all([import(BASE + 'firebase-app.js'), import(BASE + 'firebase-auth.js'), import(BASE + 'firebase-firestore-lite.js')]).then(function (m) {
          var app = m[0].initializeApp({ apiKey: config.apiKey, authDomain: config.authDomain, projectId: config.projectId, appId: config.appId });
          A = m[1]; D = m[2];
          auth = A.getAuth(app); auth.languageCode = 'de';
          db = D.getFirestore(app);
        });
      },
      onUser: function (fn) {
        A.onAuthStateChanged(auth, function (u) { fn(u ? { uid: u.uid, name: u.displayName || '', email: u.email || '' } : null); });
      },
      signIn: function () { return A.signInWithPopup(auth, provider()); },
      signOut: function () { return A.signOut(auth); },
      reauth: function () { return A.reauthenticateWithPopup(auth.currentUser, provider()); },
      deleteUser: function () { return A.deleteUser(auth.currentUser); },
      /* fn bekommt den Text im Konto (null = noch keiner) und liefert den neuen oder null für „unverändert“.
         Schreibt gleichzeitig ein anderes Gerät, wiederholt Firestore den Vorgang mit dem neuen Stand. */
      transact: function (uid, fn, name) {
        return D.runTransaction(db, function (tx) {
          return tx.get(doc(uid, name)).then(function (snap) {
            var out = fn(snap.exists() ? String(snap.data().daten) : null);
            if (out !== null) tx.set(doc(uid, name), { v: 1, daten: out, stand: D.serverTimestamp() });
          });
        });
      },
      /* Die Listen zuletzt: Bricht es vorher ab, bleibt das Konto sichtbar und lässt sich noch einmal löschen.
         Ohne die neueren Regeln lehnt Firestore Trading Journal und Chart ab. Dann kann dort auch nichts gespeichert sein. */
      remove: function (uid) {
        return ['trades', 'charts'].reduce(function (chain, name) {
          return chain.then(function () { return D.deleteDoc(doc(uid, name)); }).catch(function (e) { if (e.code !== 'permission-denied') throw e; });
        }, Promise.resolve()).then(function () { return D.deleteDoc(doc(uid)); });
      }
    };
  } };
})();
