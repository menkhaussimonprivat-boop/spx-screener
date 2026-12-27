/* Konto in der Oberfläche: Bild mit Anfangsbuchstaben, Kontobogen, Anmelden, Abmelden, Löschen. Den Abgleich selbst rechnet account.js,
   mit Firebase spricht cloud.js. Ohne firebase-config.js gibt es keine Anmeldung, der Bogen zeigt dann nur Sichern und Laden. */
(function (root) {
  'use strict';
  var A = root.ScreenerApp, L = root.ScreenerLogic, F = root.ScreenerSavedFilters, W = root.ScreenerWatchlists, T = root.ScreenerTrades, C = root.ScreenerChartData, UI = root.ScreenerUI, esc = UI.esc, icon = UI.icon, $ = A.$, doc = root.document;
  var SHEET = null, SEEN = '';

  function user() { return A.KONTO ? A.KONTO.status().user : null; }
  A.signedIn = function () { return !!user(); };
  function letters(u) {
    var n = String(u.name || u.email || '').trim().split(/[\s@.]+/).filter(Boolean);
    return ((n[0] || '').charAt(0) + (n.length > 1 && u.name ? n[n.length - 1].charAt(0) : '')).toUpperCase();
  }
  function face(big) { var u = user(); return '<span class="avatar' + (big ? ' big' : '') + (u ? ' me' : '') + '">' + (u ? esc(letters(u)) : icon('person')) + '</span>'; }
  function trouble() { var s = A.KONTO && A.KONTO.status(); return !!(s && s.user && s.sync === 'fehler'); }
  A.avatar = function () { return '<button type="button" class="face' + (trouble() ? ' bad' : '') + '" data-act="konto" aria-label="' + (user() ? 'Dein Konto' : A.KONTO ? 'Anmelden' : 'Sichern und Laden') + '">' + face() + '</button>'; };
  function side() {
    var u = user(), el = $('sideFoot');
    if (el) el.innerHTML = '<button type="button" class="sitem acc' + (trouble() ? ' bad' : '') + '" data-act="konto">' + face() + '<span>' + esc(u ? u.name || u.email : A.KONTO ? 'Anmelden' : 'Sichern und Laden') + (u ? '<small>' + syncText() + '</small>' : A.KONTO ? '<small>Suchen und Listen auf allen Geräten</small>' : '') + '</span></button>';
  }
  function syncText() { var s = A.KONTO.status(); return s.sync === 'läuft' ? 'Wird abgeglichen' : s.sync === 'ok' ? 'Alles gespeichert' : 'Noch nicht alles gespeichert'; }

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
    return '<p class="gl">Als Datei</p><div class="group">' + row('wlExport', 'sichern', 'gray', 'Listen sichern', 'Eine Datei zum Aufheben oder für einen anderen Browser') + row('wlImport', 'laden', 'gray', 'Listen laden', 'Führt zusammen, löscht nichts') + '</div>';
  }
  function body() {
    if (!A.KONTO) return '<p class="gf lead">Suchen, Listen und Trading Journal liegen nur in diesem Browser auf diesem Gerät.</p>' + filesHtml();
    var s = A.KONTO.status(), u = s.user, link = String(root.SCREENER_FIREBASE.datenschutz || ''), bad = s.message ? '<div class="hint" role="alert">' + icon('achtung') + '<div>' + esc(s.message) + '</div></div>' : '';
    if (u) return '<div class="me">' + face(true) + '<b>' + esc(u.name || u.email) + '</b>' + (u.name && u.email ? '<span>' + esc(u.email) + '</span>' : '') + '</div>' + bad +
      '<div class="group"><button type="button" class="item" data-act="kontoSync"><span class="tile blue">' + icon('abgleich') + '</span><span class="im">Jetzt abgleichen<small role="status">' + syncText() + '</small></span></button></div>' +
      '<p class="gf">Suchen, Listen, Trading Journal und alles aus dem Chart sind auf jedem Gerät da, auf dem du dich anmeldest. Andere Nutzer sehen nichts davon.</p>' + filesHtml() +
      '<div class="group"><button type="button" class="item blue mid" data-act="kontoLogout"><span class="im">Abmelden</span></button></div><p class="gf">Beim Abmelden verschwindet alles aus diesem Browser. Im Konto bleibt es.</p>' +
      '<div class="group"><button type="button" class="item red mid" data-act="kontoDelete"><span class="im">Konto löschen</span></button></div>';
    return '<div class="me">' + face(true) + '<b>Auf jedem Gerät dasselbe</b><p>Mit einem Google-Konto hast du deine Suchen, Listen, Trades und Zeichnungen überall. Was in diesem Browser schon liegt, kommt mit.</p>' +
      '<button type="button" class="btn primary big" data-act="kontoLogin"' + (s.loaded ? '' : ' disabled') + '>' + (s.loaded || s.message ? 'Mit Google anmelden' : 'Wird geladen') + '</button></div>' + bad +
      '<p class="gf">Gespeichert werden Name, E-Mail-Adresse und Profilbild deines Google-Kontos sowie deine Watchlists, die Liste deiner Aktien im Besitz (Owned), deine Suchen und Filter, dein Trading Journal und Zeichnungen, Pine-Skripte und Layout aus dem Chart. Das liegt bei Firebase, einem Dienst von Google. Andere Besucher sehen nichts davon, der Betreiber dieser Seite kann es einsehen. Du kannst das Konto jederzeit hier löschen.' +
      (/^https?:\/\//.test(link) ? ' <a href="' + esc(link) + '" target="_blank" rel="noopener">Datenschutzerklärung</a>' : '') + '</p>' + filesHtml();
  }
  function draw() {
    if (!SHEET) return;
    /* Neuzeichnen darf den Tastaturfokus nicht aus dem Fenster werfen. */
    var a = doc.activeElement, act = a && SHEET.body.contains(a) ? a.dataset.act : '', y = SHEET.body.scrollTop;
    SHEET.title(user() ? 'Dein Konto' : A.KONTO ? 'Anmelden' : 'Sichern und Laden');
    SHEET.body.innerHTML = body();
    SHEET.body.scrollTop = y;
    var again = act && SHEET.body.querySelector('[data-act=' + act + ']');
    if (again) again.focus({ preventScroll: true });
  }
  A.acts.konto = function () {
    SHEET = UI.sheet({ k: 'konto', title: '', right: 'Fertig', onClose: function () { SHEET = null; } });
    draw();
    /* Jetzt schon laden: Der Browser öffnet das Google-Fenster nur, wenn es unmittelbar auf den Klick folgt. */
    if (A.KONTO) A.KONTO.load().catch(function () { /* die Meldung steht im Bogen */ });
  };
  A.acts.kontoLogin = function () { A.KONTO.signIn(); };
  A.acts.kontoSync = function () { A.KONTO.sync(); };
  A.acts.kontoLogout = function () {
    A.KONTO.signOut().then(function (r) {
      if (r !== 'offen') return r;
      return UI.ask({ title: 'Trotzdem abmelden?', text: 'Die letzten Änderungen sind noch nicht im Konto gespeichert. Sie gehen dann verloren.', ok: 'Abmelden', danger: true }).then(function (yes) { return yes ? A.KONTO.signOut(true) : false; });
    }).then(function (r) { if (r === true) { if (SHEET) SHEET.close(); UI.toast('Du bist abgemeldet'); } });
  };
  A.acts.kontoDelete = function () {
    UI.ask({ title: 'Konto löschen?', text: 'Suchen, Listen, Trades, Zeichnungen und Skripte werden aus dem Konto gelöscht. Google fragt dich gleich noch einmal nach deinem Konto. In diesem Browser bleibt alles erhalten.', ok: 'Konto löschen', danger: true })
      .then(function (yes) { return yes && A.KONTO.remove(); }).then(function (r) { if (r === true) { if (SHEET) SHEET.close(); UI.toast('Dein Konto ist gelöscht'); } });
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
