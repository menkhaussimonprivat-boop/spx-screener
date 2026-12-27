/* Konto: gleicht Watchlists, gespeicherte Filter und die zuletzt benutzten Filter zwischen diesem Browser und dem Konto ab,
   auf Wunsch weitere Teile wie das Trading Journal, jeden in einem eigenen Dokument.
   Ohne DOM und ohne Firebase: Der Zugang zum Server (cloud.js) wird übergeben, damit sich der Abgleich allein testen lässt.
   Der Browser bleibt der Arbeitsspeicher der Seite. Neben ihm liegt der Stand des letzten Abgleichs („base“). Erst der Vergleich
   mit ihm zeigt, ob etwas hier gelöscht oder auf einem anderen Gerät neu angelegt wurde. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./watchlists.js'), require('./savedfilters.js'));
  else root.ScreenerAccount = factory(root.ScreenerWatchlists, root.ScreenerSavedFilters);
})(typeof self !== 'undefined' ? self : this, function (W, F) {
  'use strict';

  var KEY = 'screener-konto', MAX_TEXT = 900000, WAIT = 1500;      /* MAX_TEXT wie in firestore.rules */

  function sanitize(raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    var out = {
      v: 1, lists: W.sanitize({ lists: raw.lists }).lists, filters: F.sanitize({ filters: raw.filters }).filters,
      state: typeof raw.state === 'string' && raw.state.length <= 4000 ? raw.state : null            /* null = nie gespeichert, '' = bewusst kein Filter */
    };
    if (raw.ext === 1) out.ext = 1;                          /* zuletzt von einer Fassung geschrieben, die auch die neueren Bedingungen kennt (siehe merge) */
    return out;
  }
  /* Der Vermerk gehört zum Konto, nicht zum Inhalt der Seite. */
  function bare(x) { var c = JSON.parse(JSON.stringify(x)); delete c.ext; return c; }
  function empty() { return sanitize(null); }
  function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  function byId(items, id) { return items.filter(function (x) { return x.id === id; })[0] || null; }
  function byName(items, name) { var low = name.toLowerCase(); return items.filter(function (x) { return x.name.toLowerCase() === low; })[0] || null; }

  /* Ein einzelner Wert: Hat dieser Browser ihn seit dem letzten Abgleich geändert, gilt er, sonst der des Kontos. */
  function pick(base, local, remote) { return local !== base ? local : remote; }
  /* Aktien einer Liste: Was eine Seite herausgenommen hat, bleibt draußen; was eine Seite dazugenommen hat, kommt hinein. */
  function mergeTickers(base, local, remote) {
    var out = remote.filter(function (t) { return local.indexOf(t) >= 0 || base.indexOf(t) < 0; });
    local.forEach(function (t) { if (out.indexOf(t) < 0 && base.indexOf(t) < 0) out.push(t); });
    return out;
  }
  function mergeItems(base, local, remote, join) {
    /* Gleicher Name, aber auf zwei Geräten getrennt angelegt: Das ist für den Nutzer dieselbe Liste, also gilt die Kennung des Kontos. */
    var loc = local.map(function (l) {
      if (byId(remote, l.id) || byId(base, l.id)) return l;
      var twin = byName(remote, l.name);
      if (!twin || byId(local, twin.id) || byId(base, twin.id)) return l;
      var c = JSON.parse(JSON.stringify(l)); c.id = twin.id; return c;
    });
    var out = [];
    remote.forEach(function (r) {
      var l = byId(loc, r.id), b = byId(base, r.id);
      if (l) out.push(join(b, l, r));
      else if (!b || !same(b, r)) out.push(r);         /* hier gelöscht, dort inzwischen geändert: lieber behalten */
    });
    loc.forEach(function (l) {
      if (byId(remote, l.id)) return;
      var b = byId(base, l.id);
      if (!b || !same(b, l)) out.push(l);              /* hier neu, oder dort gelöscht und hier inzwischen geändert */
    });
    return out;
  }
  /* base = Stand des letzten Abgleichs, null beim ersten Mal: Dann wird alles vereinigt und nichts gelöscht. */
  function merge(base, local, remote) {
    var b = base || empty();
    /* Eine ältere Fassung wirft beim Speichern die Bedingungen weg, die sie nicht kennt, und mit ihnen den Vermerk ext. Fehlt er, obwohl er beim letzten
       Abgleich da war, hat niemand diese Bedingungen gelöscht: Sie kommen aus dem Stand von damals zurück. */
    var stripped = b.ext && !remote.ext, there = !stripped ? remote.filters : remote.filters.map(function (r) {
      var x = byId(b.filters, r.id);
      return x ? { id: r.id, name: r.name, state: F.restore(r.state, x.state) } : r;
    });
    var all = {
      lists: mergeItems(b.lists, local.lists, remote.lists, function (x, l, r) {
        return { id: r.id, name: x ? pick(x.name, l.name, r.name) : r.name, tickers: mergeTickers(x ? x.tickers : [], l.tickers, r.tickers) };
      }),
      filters: mergeItems(b.filters, local.filters, there, function (x, l, r) {
        return x ? { id: r.id, name: pick(x.name, l.name, r.name), state: pick(x.state, l.state, r.state) } : r;
      }),
      state: base ? pick(b.state, local.state, remote.state) : remote.state === null ? local.state : remote.state
    };
    /* sanitize würde alles über der Obergrenze still weglassen. Vorher abbrechen, damit beim Vereinigen nichts verloren geht. */
    if (W.countOwn(all) > W.MAX_LISTS || all.filters.length > F.MAX_FILTERS || all.lists.some(function (l) { return l.tickers.length > W.MAX_TICKERS; })) throw { code: 'konto/zu-viele' };
    if (b.ext || remote.ext || all.filters.some(function (f) { return F.extended(f.state); })) all.ext = 1;
    return sanitize(all);
  }

  var TEXTS = {
    'auth/popup-blocked': 'Der Browser hat das Anmeldefenster blockiert. Erlaube Pop-ups für diese Seite und versuche es noch einmal.',
    'auth/popup-closed-by-user': 'Die Anmeldung wurde abgebrochen.',
    'auth/cancelled-popup-request': 'Die Anmeldung wurde abgebrochen.',
    'auth/user-cancelled': 'Die Anmeldung wurde abgebrochen.',
    'auth/user-mismatch': 'Das war ein anderes Google-Konto. Es wurde nichts gelöscht.',
    'auth/unauthorized-domain': 'Diese Adresse ist in Firebase nicht als Domain für die Anmeldung freigegeben.',
    'auth/operation-not-allowed': 'Die Anmeldung mit Google ist in Firebase nicht eingeschaltet.',
    'auth/network-request-failed': 'Keine Verbindung zum Konto.',
    'unavailable': 'Keine Verbindung zum Konto. Deine Änderungen sind in diesem Browser gespeichert und folgen später.',
    'permission-denied': 'Das Konto hat den Zugriff abgelehnt. Vermutlich fehlen die Regeln aus firestore.rules.',
    'resource-exhausted': 'Der Speicherdienst ist für heute ausgelastet. Deine Änderungen sind in diesem Browser gespeichert und folgen später.',
    'konto/laden': 'Die Anmeldung ließ sich nicht laden. Prüfe die Verbindung und ob ein Werbeblocker gstatic.com sperrt.',
    'konto/zu-gross': 'Deine Listen sind zu groß für das Konto. Lösche einige Aktien oder Listen.',
    'konto/zu-viele': 'Browser und Konto haben zusammen zu viele Einträge (höchstens ' + W.MAX_LISTS + ' Listen mit je ' + W.MAX_TICKERS + ' Aktien und ' + F.MAX_FILTERS + ' Suchen). Lösche hier einige und gleiche noch einmal ab.',
    'konto/trades-zu-gross': 'Das Trading Journal ist zu groß für das Konto. Kürze Texte oder lösche alte Trades.',
    'konto/chart-zu-gross': 'Zeichnungen und Skripte sind zusammen zu groß für das Konto. Lösche im Chart einige davon.',
    'konto/weg': 'Dieses Konto wurde gelöscht. Deine Listen und Suchen bleiben in diesem Browser.'
  };
  function errorText(e) { var c = e && e.code; return TEXTS[c] || 'Das hat nicht geklappt' + (c ? ' (' + c + ')' : '') + '. Versuche es später noch einmal.'; }

  /* Sitzung: o = { cloud, storage, read, write, changed, setTimer, clearTimer, parts }.
     read liefert den Stand der Seite, write übernimmt einen neuen, changed meldet, dass sich status() geändert hat.
     parts sind weitere Teile { key, doc, label, tooBig, sanitize, merge, empty, read, write }. Sie liegen getrennt von den Watchlists,
     damit eine ältere Fassung der Seite, die sie nicht kennt, sie beim Speichern nicht wegwirft, und haben jeder den vollen Platz. */
  function createSession(o) {
    var later = o.setTimer || function (f, ms) { return setTimeout(f, ms); }, cancel = o.clearTimer || function (t) { clearTimeout(t); };
    var main = { key: KEY, sanitize: sanitize, merge: merge, empty: empty, read: o.read, write: o.write }, parts = [main].concat(o.parts || []);
    /* Je Teil: Wem der Inhalt dieses Browsers gehört und was zuletzt abgeglichen war. */
    parts.forEach(function (p) {
      p.own = W.createStore(o.storage, { key: p.key, sanitize: function (x) {
        return x && typeof x.uid === 'string' && x.uid ? { uid: x.uid, base: x.base || p === main ? p.sanitize(x.base) : null } : { uid: '', base: null };
      } });
    });
    var user = null, ready = null, loaded = false, timer = null, running = null, again = false, closing = false, sync = '', message = '';

    function tell() { if (o.changed) o.changed(); }
    function setOwn(p, uid, base) { p.own.update(function () { return { data: { uid: uid, base: base } }; }); }
    function disown() { parts.forEach(function (p) { setOwn(p, '', null); }); }
    function stopTimer() { if (timer !== null) { cancel(timer); timer = null; } }

    function load() {
      if (!ready) {
        ready = o.cloud.load().then(function () {
          loaded = true;
          o.cloud.onUser(function (u) {
            user = u;
            if (!u) { sync = ''; stopTimer(); }
            tell();
            if (u) run();
          });
          tell();
        }, function (e) { ready = null; message = errorText({ code: 'konto/laden' }); tell(); throw e; });
      }
      return ready;
    }
    function once(p) {
      if (!user) return Promise.resolve();
      function snapshot() { return p.sanitize(p.read()); }
      var uid = user.uid, mine = p.own.get(), known = mine.uid === uid, before = snapshot(), merged;
      /* Weitere Teile gehören ab dem ersten Versuch zum Konto. Klappt er nicht, bekommt sie trotzdem nicht der nächste Nutzer dieses Geräts. */
      if (p !== main && !mine.uid) setOwn(p, uid, null);
      /* Hier liegen noch Daten eines anderen Kontos: Sie dürfen nicht in dieses wandern. */
      var local = mine.uid && !known ? p.empty() : before, base = known ? mine.base : null;
      return o.cloud.transact(uid, function (text) {
        if (text === null && base) throw { code: 'konto/weg' };
        var remote = null;
        try { remote = text === null ? null : JSON.parse(text); } catch (e) { /* unlesbar: wie leer behandeln, der Stand des Browsers ersetzt ihn */ }
        merged = p.merge(base, local, p.sanitize(remote));
        var out = JSON.stringify(merged);
        if (out.length > MAX_TEXT) throw { code: p.tooBig || 'konto/zu-gross' };
        return out === text ? null : out;
      }, p.doc).then(function () {
        if (!user || user.uid !== uid) return;               /* inzwischen abgemeldet, z. B. in einem anderen Tab */
        var now = snapshot(), next = merged;
        if (!same(now, before)) { next = p.merge(before, now, merged); again = true; }      /* während der Übertragung weitergearbeitet */
        setOwn(p, uid, merged);
        if (!same(bare(now), bare(next))) p.write(next);
      });
    }
    /* Alle Teile nacheinander. Scheitert einer, laufen die anderen trotzdem; gemeldet wird der erste Fehler. */
    function all() {
      var first = null;
      return parts.reduce(function (chain, p) {
        return chain.then(function () { return once(p); }).catch(function (e) {
          if (e && e.code === 'konto/weg') throw e;
          if (!first) first = { e: e, label: p.label };
        });
      }, Promise.resolve()).then(function () { if (first) throw first; });
    }
    /* Ein Abgleich nach dem anderen. Kommt währenddessen eine Änderung, folgt gleich noch einer. */
    function run() {
      if (!user || closing) return Promise.resolve(false);
      if (running) { again = true; return running; }
      stopTimer(); again = false; sync = 'läuft'; tell();
      running = all().then(function () { sync = 'ok'; message = ''; return true; }, function (x) {
        var e = x && 'label' in x ? x.e : x;
        again = false; sync = 'fehler'; message = (x && x.label ? x.label + ': ' : '') + errorText(e);
        if (e && e.code === 'konto/weg') { disown(); return o.cloud.signOut().then(function () { return false; }, function () { return false; }); }
        return false;
      }).then(function (ok) { running = null; tell(); return again ? run() : ok; });
      return running;
    }
    function guard(p) { return p.catch(function (e) { message = errorText(e); tell(); return false; }); }

    return {
      load: load,
      /* War dieser Browser zuletzt angemeldet? Nur dann lädt die Seite Firebase von sich aus. */
      remembered: function () { return !!main.own.get().uid; },
      status: function () { return { loaded: loaded, user: user, sync: sync, message: message }; },
      signIn: function () { message = ''; return guard(o.cloud.signIn().then(function () { return true; })); },
      /* Nach jeder Änderung auf der Seite: kurz warten, damit schnelles Tippen nicht jedes Mal überträgt. */
      touch: function () { if (!user) return; stopTimer(); timer = later(function () { timer = null; run(); }, WAIT); },
      sync: run,
      /* Abmelden räumt den Browser auf, damit der Nächste an diesem Gerät nichts sieht. Fehlt noch etwas im Konto, geht das nur mit force. */
      signOut: function (force) {
        message = '';
        return guard(run().then(function (ok) {
          /* Nie abgeglichen oder Konto gelöscht: Der Inhalt gehört nur diesem Browser und bleibt hier. */
          var mine = parts.filter(function (p) { return !!p.own.get().uid; });
          if (mine.length && !ok && !force) return 'offen';
          closing = true;
          return o.cloud.signOut().then(function () { mine.forEach(function (p) { setOwn(p, '', null); p.write(p.empty()); }); return true; });
        }).then(function (r) { closing = false; tell(); return r; }, function (e) { closing = false; throw e; }));
      },
      /* Löscht Daten und Anmeldung. Google fragt vorher noch einmal nach dem Konto. Der Stand im Browser bleibt. */
      remove: function () {
        var uid = user && user.uid;
        if (!uid) return Promise.resolve(false);
        message = '';
        return guard(o.cloud.reauth().then(function () { closing = true; stopTimer(); return running; }).then(function () { return o.cloud.remove(uid); })
          .then(function () { return o.cloud.deleteUser(); }).then(function () { closing = false; disown(); tell(); return true; },
            function (e) { closing = false; throw e; }));
      }
    };
  }

  return { KEY: KEY, MAX_TEXT: MAX_TEXT, sanitize: sanitize, empty: empty, merge: merge, errorText: errorText, createSession: createSession };
});
