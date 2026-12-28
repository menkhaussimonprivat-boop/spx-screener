/* Konto in der Oberfläche: Bild mit Anfangsbuchstaben, Kontobogen, Anmelden, Abmelden, Löschen. Den Abgleich selbst rechnet account.js,
   mit Firebase spricht cloud.js. Ohne firebase-config.js gibt es keine Anmeldung, der Bogen zeigt dann nur Sichern und Laden. */
(function (root) {
  'use strict';
  var A = root.ScreenerApp, L = root.ScreenerLogic, F = root.ScreenerSavedFilters, W = root.ScreenerWatchlists, T = root.ScreenerTrades, C = root.ScreenerChartData, UI = root.ScreenerUI, esc = UI.esc, icon = UI.icon, $ = A.$, doc = root.document;
  var SHEET = null, SEEN = '';
  /* Seite des Connectors für Claude (Ordner connector/). Leer = der Eintrag im Kontobogen fehlt. Erst eintragen, wenn der Connector online ist:
     var CLAUDE = 'https://stock-screener-7373e.firebaseapp.com/'; */
  var CLAUDE = '';

  function user() { return A.KONTO ? A.KONTO.status().user : null; }
  A.signedIn = function () { return !!user(); };
  function letters(u) {
    var n = String(u.name || u.email || '').trim().split(/[\s@.]+/).filter(Boolean);
    return ((n[0] || '').charAt(0) + (n.length > 1 && u.name ? n[n.length - 1].charAt(0) : '')).toUpperCase();
  }
  function face(big) { var u = user(); return '<span class="avatar' + (big ? ' big' : '') + (u ? ' me' : '') + '">' + (u ? esc(letters(u)) : icon('person')) + '</span>'; }
  function trouble() { var s = A.KONTO && A.KONTO.status(); return !!(s && s.user && s.sync === 'fehler'); }
  A.avatar = function () { return '<button type="button" class="face' + (trouble() ? ' bad' : '') + '" data-act="konto" aria-label="' + (user() ? 'Your account' : A.KONTO ? 'Sign in' : 'Back up and restore') + '">' + face() + '</button>'; };
  function side() {
    var u = user(), el = $('sideFoot');
    if (el) el.innerHTML = '<button type="button" class="sitem acc' + (trouble() ? ' bad' : '') + '" data-act="konto">' + face() + '<span>' + esc(u ? u.name || u.email : A.KONTO ? 'Sign in' : 'Back up and restore') + (u ? '<small>' + syncText() + '</small>' : A.KONTO ? '<small>Searches and lists on all devices</small>' : '') + '</span></button>';
  }
  function syncText() { var s = A.KONTO.status(); return s.sync === 'läuft' ? 'Syncing' : s.sync === 'ok' ? 'Everything saved' : 'Not everything saved yet'; }

  /* ── Stand der Seite für den Abgleich und zurück ── */
  function read() { return { lists: A.WS.get().lists, filters: A.FS.get().filters, state: A.read('screener-state') }; }
  function write(d) {
    var active = A.META && A.wlActive(), twin;
    A.wlReplace(d.lists);
    A.FS.update(function () { return { data: { v: 1, filters: d.filters } }; });
    try { if (d.state === null) A.STORAGE.removeItem('screener-state'); else A.STORAGE.setItem('screener-state', d.state); } catch (e) { /* Speicher nicht verfügbar */ }
    if (!A.META) return;                                        /* Kurse noch nicht geladen: Der Start liest den neuen Stand */
    if (!A.TOUCHED && d.state && !UI.depth()) { var s = L.decodeState(d.state); s.view = A.STATE.view; if (s.view !== 'netz') { A.setState(s); A.syncUrl(); A.rebuild(); } }
    A.wlAlign();
    /* Eine hier und auf einem anderen Gerät angelegte Liste gleichen Namens bekommt die Kennung des Kontos: Sie bleibt trotzdem gewählt. */
    twin = active && !W.find(A.wlData(), active.id) && A.wlData().lists.filter(function (l) { return l.name.toLowerCase() === active.name.toLowerCase(); })[0];
    if (twin && A.STATE.watch === active.id) A.STATE.watch = twin.id;
    A.listsChanged();
    A.searchesChanged();
  }

  /* ── Kontobogen ── */
  function row(act, ic, color, text, small, cls) { return '<button type="button" class="item' + (cls ? ' ' + cls : '') + '" data-act="' + act + '"><span class="tile ' + color + '">' + icon(ic) + '</span><span class="im">' + text + (small ? '<small>' + small + '</small>' : '') + '</span></button>'; }
  function filesHtml() {
    return '<p class="gl">As a file</p><div class="group">' + row('wlExport', 'sichern', 'gray', 'Back up lists', 'A file to keep or to use in another browser') + row('wlImport', 'laden', 'gray', 'Load lists', 'A backup, or tickers as a text or CSV file. Nothing is deleted') + '</div>';
  }
  function claudeHtml() {
    if (!CLAUDE) return '';
    return '<div class="group"><a class="item" href="' + esc(CLAUDE) + '" target="_blank" rel="noopener"><span class="tile">' + icon('raus') + '</span><span class="im">Connect Claude<small>Let Claude evaluate stocks, build searches and record trades</small></span></a></div>';
  }
  function body() {
    if (!A.KONTO) return '<p class="gf lead">Searches, lists and trading journal are only in this browser on this device.</p>' + filesHtml();
    var s = A.KONTO.status(), u = s.user, link = String(root.SCREENER_FIREBASE.datenschutz || ''), bad = s.message ? '<div class="hint" role="alert">' + icon('achtung') + '<div>' + esc(s.message) + '</div></div>' : '';
    if (u) return '<div class="me">' + face(true) + '<b>' + esc(u.name || u.email) + '</b>' + (u.name && u.email ? '<span>' + esc(u.email) + '</span>' : '') + '</div>' + bad +
      '<div class="group"><button type="button" class="item" data-act="kontoSync"><span class="tile blue">' + icon('abgleich') + '</span><span class="im">Sync now<small role="status">' + syncText() + '</small></span></button></div>' +
      '<p class="gf">Searches, lists, trading journal and everything from the chart are available on every device you sign in on. Other users can’t see any of it.</p>' + claudeHtml() + filesHtml() +
      '<div class="group"><button type="button" class="item blue mid" data-act="kontoLogout"><span class="im">Sign out</span></button></div><p class="gf">When you sign out, everything disappears from this browser. It stays in your account.</p>' +
      '<div class="group"><button type="button" class="item red mid" data-act="kontoDelete"><span class="im">Delete account</span></button></div>';
    return '<div class="me">' + face(true) + '<b>The same on every device</b><p>With a Google account you have your searches, lists, trades and drawings everywhere. What is already in this browser comes along.</p>' +
      '<button type="button" class="btn primary big" data-act="kontoLogin"' + (s.loaded ? '' : ' disabled') + '>' + (s.loaded || s.message ? 'Sign in with Google' : 'Loading') + '</button></div>' + bad +
      '<p class="gf">Stored are the name, email address and profile picture of your Google account as well as your watchlists, the list of stocks you own (Owned), your searches and filters, your trading journal, and drawings, Pine scripts and layout from the chart. This is kept with Firebase, a Google service. Other visitors can’t see any of it, the operator of this site can. You can delete the account here at any time.' +
      (/^https?:\/\//.test(link) ? ' <a href="' + esc(link) + '" target="_blank" rel="noopener">Privacy policy</a>' : '') + '</p>' + filesHtml();
  }
  function draw() {
    if (!SHEET) return;
    /* Neuzeichnen darf den Tastaturfokus nicht aus dem Fenster werfen. */
    var a = doc.activeElement, act = a && SHEET.body.contains(a) ? a.dataset.act : '', y = SHEET.body.scrollTop;
    SHEET.title(user() ? 'Your account' : A.KONTO ? 'Sign in' : 'Back up and restore');
    SHEET.body.innerHTML = body();
    SHEET.body.scrollTop = y;
    var again = act && SHEET.body.querySelector('[data-act=' + act + ']');
    if (again) again.focus({ preventScroll: true });
  }
  A.acts.konto = function () {
    SHEET = UI.sheet({ k: 'konto', title: '', right: 'Done', onClose: function () { SHEET = null; } });
    draw();
    /* Jetzt schon laden: Der Browser öffnet das Google-Fenster nur, wenn es unmittelbar auf den Klick folgt. */
    if (A.KONTO) A.KONTO.load().catch(function () { /* die Meldung steht im Bogen */ });
  };
  A.acts.kontoLogin = function () { A.KONTO.signIn(); };
  A.acts.kontoSync = function () { A.KONTO.sync(); };
  A.acts.kontoLogout = function () {
    A.KONTO.signOut().then(function (r) {
      if (r !== 'offen') return r;
      return UI.ask({ title: 'Sign out anyway?', text: 'Your latest changes are not saved in the account yet. They would be lost.', ok: 'Sign out', danger: true }).then(function (yes) { return yes ? A.KONTO.signOut(true) : false; });
    }).then(function (r) { if (r === true) { A.forgetSeq(); if (SHEET) SHEET.close(); UI.toast('You are signed out'); } });
  };
  A.acts.kontoDelete = function () {
    UI.ask({ title: 'Delete account?', text: 'Searches, lists, trades, drawings and scripts will be deleted from the account. Google will ask you for your account once more. Everything stays in this browser.', ok: 'Delete account', danger: true })
      .then(function (yes) { return yes && A.KONTO.remove(); }).then(function (r) { if (r === true) { if (SHEET) SHEET.close(); UI.toast('Your account is deleted'); } });
  };

  A.kontoChanged = function () {
    side();
    draw();
    var f = doc.querySelector('.bar .face');
    if (f) f.outerHTML = A.avatar();
    /* Das Trading Journal nennt den Stand des Abgleichs, solange es leer ist oder etwas klemmt. Sonst würde Neuzeichnen nur beim Lesen stören. */
    var s = A.KONTO ? A.KONTO.status() : {}, seen = [!!s.user, !!s.loaded, A.TS.get().trades.length ? '' : s.sync, s.sync === 'fehler' ? s.message : ''].join('|');
    if (A.META && A.area() === 'tagebuch' && seen !== SEEN) A.diaryChanged();
    SEEN = seen;
  };
  A.kontoStart = function () {
    if (root.SCREENER_FIREBASE && root.ScreenerCloud) {
      A.KONTO = root.ScreenerAccount.createSession({ cloud: root.ScreenerCloud.create(root.SCREENER_FIREBASE), storage: A.STORAGE, read: read, write: write, changed: A.kontoChanged, parts: [{
        key: 'screener-konto-trades', doc: 'trades', label: 'Trading Journal', tooBig: 'konto/trades-zu-gross', sanitize: T.sanitize, merge: T.merge, empty: T.empty, read: A.TS.get,
        write: function (d) { A.TS.update(function () { return { data: d }; }); A.diaryChanged(); }
      }, C.part(A.CS, function (d) { A.CS.update(function () { return { data: d }; }); })] });                 /* Den Chart selbst zeigt chart/, hier wird nur mit abgeglichen */
      if (A.KONTO.remembered()) A.KONTO.load().catch(function () { /* offline: Die Seite arbeitet mit dem Stand des Browsers weiter */ });
      /* Beim Zurückkehren holen, was ein anderes Gerät geändert hat; beim Verlassen sofort sichern statt erst nach der Wartezeit. */
      doc.addEventListener('visibilitychange', function () { A.KONTO.sync(); });
      root.addEventListener('online', function () { if (A.KONTO.remembered()) A.KONTO.load().then(A.KONTO.sync, function () { /* bleibt offline */ }); });
    }
    side();
  };
})(window);
