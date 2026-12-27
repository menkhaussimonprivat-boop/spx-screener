/* Reiter »Trading Journal«: offene Positionen, Ergebnisse und alle Trades mit ihren Gründen, dazu das Formular zum Eintragen.
   Oben reine Textbausteine (in tests/diary.test.js geprüft), unten Formular und Knöpfe im Browser. Gerechnet wird in trades.js. */
(function (root, factory) {
  var node = typeof module === 'object' && module.exports;
  var api = factory(node ? require('./logic.js') : root.ScreenerLogic, node ? require('./trades.js') : root.ScreenerTrades);
  if (node) module.exports = api;
  else root.ScreenerDiary = api;
})(typeof self !== 'undefined' ? self : this, function (L, T) {
  'use strict';

  /* Kurse in kleiner Stückelung: London notiert in Pence, 100 davon sind ein Pfund. */
  var UNIT = { GBp: ['GBP', 100], GBX: ['GBP', 100], ZAc: ['ZAR', 100], ZAC: ['ZAR', 100], ILA: ['ILS', 100], KWF: ['KWD', 1000] };
  function unit(c) { return UNIT[c] || [c, 1]; }
  function esc(s) { return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function nf(v, min, max) { return v.toLocaleString('de-DE', { minimumFractionDigits: min, maximumFractionDigits: max }); }
  function qty(v) { return nf(v, 0, 8); }
  function price(v) { return nf(v, 2, 6); }
  function calc(v) { return Math.abs(v) >= 1 ? nf(v, 2, 2) : nf(v, 2, 4); }                /* berechnete Werte gerundet, eingegebene Preise bleiben genau */
  function signed(v, d) { d = d === undefined ? 2 : d; return (Number(v.toFixed(d)) === 0 ? '' : v > 0 ? '+' : '−') + nf(Math.abs(v), d, d); }
  function pct(v) { return L.fmtPct(v, 1, true); }
  function tone(v) { return v >= 0.005 ? 'pos' : v <= -0.005 ? 'neg' : ''; }
  function date(t) { return t.datum.split('-').reverse().join('.') + (t.zeit ? ', ' + t.zeit + ' Uhr' : ''); }

  /* Wechselkurse zum Dollar stecken in den Daten: Der Börsenwert steht je Aktie in ihrer Währung und in Dollar. */
  function rates(rows) {
    var usd = { USD: 1 };
    rows.forEach(function (r) { if (r.cur_m && !usd[r.cur_m] && r.mcap > 0 && r.mcap_usd > 0) usd[r.cur_m] = r.mcap_usd / r.mcap; });
    return usd;
  }
  /* Schlusskurs in der Währung, in der gekauft wurde, oder null. */
  function priceIn(row, cur, usd) {
    var own = row && (row.cur || (L.ctryOf(row) === 'US' ? 'USD' : ''));
    if (!own || !(row.price > 0)) return null;
    var a = unit(own), b = unit(cur), rate = a[0] === b[0] ? 1 : usd[a[0]] && usd[b[0]] ? usd[a[0]] / usd[b[0]] : null;
    return rate === null ? null : { price: row.price / a[1] * rate * b[1], from: a[0] === b[0] ? '' : a[0] };
  }

  /* Offene Positionen mit Kurs und Ergebnis, dazu Summen je Währung. */
  function summary(ev, ctx) {
    var sums = Object.create(null), open = [];
    ev.positions.forEach(function (p) {
      var s = sums[p.waehrung] = sums[p.waehrung] || { cur: p.waehrung, value: 0, gain: 0, real: 0, open: 0, blind: 0, sold: false };
      s.real += p.realisiert;
      if (p.verkauft) s.sold = true;
      if (!(p.menge > 0)) return;
      var q = priceIn(ctx.rowOf(p.symbol), p.waehrung, ctx.usd), o = { p: p, q: q, value: q && p.menge * q.price, gain: q && p.menge * (q.price - p.schnitt) };
      s.open++;
      if (q) { s.value += o.value; s.gain += o.gain; } else s.blind++;
      open.push(o);
    });
    return { open: open, sums: Object.keys(sums).sort().map(function (k) { return sums[k]; }) };
  }

  function sumsHtml(sums) {
    return sums.map(function (s) {
      var h = '', c = '\u00a0' + esc(s.cur);
      if (s.open > s.blind) {
        h += '<div><dt>Wert offen</dt><dd>' + nf(s.value, 0, 0) + c + '</dd><small>' + (s.blind ? s.blind + ' ohne Kurs nicht enthalten' : s.open + (s.open === 1 ? ' Position' : ' Positionen')) + '</small></div>' +
          '<div><dt>Ergebnis offen</dt><dd class="' + tone(s.gain) + '">' + signed(s.gain, 0) + c + '</dd><small>' + (s.value - s.gain > 0 ? pct(s.gain / (s.value - s.gain) * 100) + ' zum Einstand' : '') + '</small></div>';
      }
      if (s.sold) h += '<div><dt>Ergebnis verkauft</dt><dd class="' + tone(s.real) + '">' + signed(s.real, 0) + c + '</dd><small>nach Durchschnittskosten</small></div>';
      return h ? '<dl class="stat">' + h + '</dl>' : '';
    }).join('');
  }
  /* Eine offene Position als Zeile: links die Aktie, rechts ihr Wert und das Ergebnis in Prozent. */
  function openHtml(open, ctx) {
    return '<h2 class="gh">Offene Positionen</h2><div class="group">' + open.map(function (o) {
      var p = o.p, c = '\u00a0' + esc(p.waehrung), r = ctx.rowOf(p.symbol), rate = o.q ? (o.q.price / p.schnitt - 1) * 100 : null;
      var body = '<span class="who"><b>' + esc(p.symbol) + '</b><span>' + esc(p.name || (r || {}).name || '') + '</span></span><span class="val">' +
        (o.q ? '<span class="num">' + nf(o.value, 2, 2) + c + '</span><span class="pill' + (rate >= 0.05 ? ' up' : rate <= -0.05 ? ' down' : '') + '">' + pct(rate) + '</span>' : '<span class="pill soft">kein Kurs</span>') + '</span>' +
        '<span class="more facts"><span><em>Stück</em> ' + qty(p.menge) + '</span><span><em>Kaufpreis im Schnitt</em> ' + calc(p.schnitt) + c + '</span>' +
        (o.q ? '<span><em>Kurs</em> ' + calc(o.q.price) + c + (o.q.from ? ' <em>aus ' + esc(o.q.from) + '</em>' : '') + '</span><span><em>Ergebnis</em> <b class="num ' + tone(o.gain) + '">' + signed(o.gain) + c + '</b></span>' : '') + '</span>';
      return r ? '<button type="button" class="srow slim" data-t="' + esc(r.ticker) + '">' + body + '</button>' : '<div class="srow slim">' + body + '</div>';
    }).join('') + '</div>';
  }
  function stockLink(symbol, ctx) {
    var r = ctx.rowOf(symbol);
    return r ? '<button type="button" class="mklink" data-t="' + esc(r.ticker) + '">' + esc(r.name || symbol) + '</button>' : '';
  }

  /* Ein Trade zum Aufklappen: links was, rechts Betrag und Datum, darunter stehen Ergebnis, Gründe und die Knöpfe. */
  function tradeHtml(t, ctx, onStock) {
    var c = '\u00a0' + esc(t.waehrung), why = T.TEXTS.filter(function (x) { return t[x[0]]; }), link = onStock ? '' : stockLink(t.symbol, ctx), gain = typeof t.ergebnis === 'number';
    var kind = '<span class="trtag ' + esc(t.seite) + '">' + (t.art === 'gutschrift' ? 'Gutschrift' : t.seite === 'kauf' ? 'Kauf' : 'Verkauf') + '</span>';
    var h = '<details class="trade" data-k="' + esc(t.kennung) + '"><summary><span class="im">' + (onStock ? kind + ' ' + qty(t.menge) + ' Stück' : '<b>' + esc(t.symbol) + '</b> ' + kind) +
      '<small>' + (onStock ? '' : qty(t.menge) + ' Stück ') + 'zu ' + price(t.preis) + c + '</small></span>' +
      '<span class="iv"><span class="num' + (gain ? ' ' + tone(t.ergebnis) : '') + '">' + (gain ? signed(t.ergebnis) : calc(t.menge * t.preis)) + c + '</span><small><time datetime="' + esc(t.datum) + '">' + esc(date(t)) + '</time></small></span>' +
      '<svg class="ic chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m5.6 9 6.4 6.4L18.4 9"/></svg></summary><div class="trbody">';
    if (link) h += '<p>' + link + '</p>';
    h += '<p class="num">' + qty(t.menge) + ' Stück zu ' + price(t.preis) + c + ' = ' + calc(t.menge * t.preis) + c + (t.gebuehr ? ', Gebühr ' + price(t.gebuehr) + c : '') + '</p>';
    if (t.hinweis) h += '<p class="note">' + esc(t.hinweis) + '</p>';
    if (typeof t.ergebnis === 'number') h += '<p class="num ' + tone(t.ergebnis) + '">Ergebnis ' + signed(t.ergebnis) + c + (t.einstand ? ' (' + pct(t.ergebnis / t.einstand * 100) + ')' : '') + '</p>';
    if (t.ohneKauf) h += '<p class="note">Für ' + qty(t.ohneKauf) + ' Stück ist kein Kauf in ' + esc(t.waehrung) + ' eingetragen, deshalb ohne Ergebnis.</p>';
    if (why.length) h += '<dl>' + why.map(function (x) { return '<dt>' + x[1] + '</dt><dd>' + esc(t[x[0]]) + '</dd>'; }).join('') + '</dl>';
    else if (t.art !== 'gutschrift') h += '<p class="note">Keine Gründe eingetragen.</p>';
    return h + '<div class="tracts"><button class="btn" type="button" data-act="trEdit" data-k="' + esc(t.kennung) + '">Bearbeiten</button><button class="btn danger" type="button" data-act="trDelete" data-k="' + esc(t.kennung) + '">Löschen</button></div></div></details>';
  }

  /* Leeres Journal. Wer angemeldet ist, soll sehen, ob sein Konto wirklich leer ist oder nur noch nicht abgeglichen. */
  function emptyHtml(ctx) {
    if (ctx.signed && ctx.sync !== 'ok' && ctx.sync !== 'fehler') return '<div class="group"><div class="wait" role="status"><i class="spin"></i>Dein Konto wird abgeglichen</div></div>';
    return '<div class="group"><div class="empty"><b>' + (ctx.signed && ctx.sync === 'ok' ? 'In deinem Konto sind noch keine Trades' : 'Noch keine Trades') + '</b><p>Trag deinen ersten Kauf ein: Aktie, Stückzahl, Preis und Datum genügen. Die Aktie kommt damit von selbst auf die Liste „Owned“.</p>' +
      '<button type="button" class="btn primary" data-act="trNew">Trade eintragen</button></div></div>' +
      '<h2 class="gh">Schon Trades vorhanden?</h2><div class="group"><button type="button" class="item blue" data-act="trImport"><span class="im">Trades aus Datei laden<small>Eine Sicherung aus diesem Journal oder die Datei trades.json aus dem Charting-Tool, dort im Ordner „daten“</small></span></button></div>';
  }
  function shown(ev, ctx) {
    var known = ev.trades.some(function (t) { return t.symbol === ctx.filter; });
    return ev.trades.filter(function (t) { return !known || t.symbol === ctx.filter; }).reverse();
  }

  /* ctx = { rowOf, usd, signed, sync, message, canSign, filter, lazy }; date = Tag der Kurse. lazy: Die Trades zeichnet die Seite selbst in [data-trades], Stück für Stück. */
  function html(data, ctx) {
    var ev = T.evaluate(data.trades), s = summary(ev, ctx), h = '<div class="trpage">';
    if (!ctx.signed) h += '<div class="hint"><div>Ohne Anmeldung bleiben deine Trades nur in diesem Browser auf diesem Gerät.' + (ctx.canSign ? ' <button type="button" class="mklink" data-act="konto">Anmelden</button>' : '') + '</div></div>';
    else if (ctx.sync === 'fehler') h += '<div class="hint" role="alert"><div><b>Dein Konto ist nicht abgeglichen.</b> ' + esc(ctx.message) + ' <button type="button" class="mklink" data-act="kontoSync">Noch einmal versuchen</button></div></div>';
    if (!ev.trades.length) return h + emptyHtml(ctx) + '</div>';
    else {
      h += sumsHtml(s.sums);
      if (s.open.length) h += openHtml(s.open, ctx);
      var names = Object.create(null);
      ev.trades.forEach(function (t) { names[t.symbol] = t.name || names[t.symbol] || ''; });
      var f = names[ctx.filter] === undefined ? '' : ctx.filter;
      h += '<h2 class="gh">Alle Trades' + (Object.keys(names).length > 1 ? '<button type="button" class="textbtn" data-act="trFilter" aria-haspopup="menu" aria-expanded="false">' + (f ? esc(f) : 'Alle Aktien') + '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="m5.6 9 6.4 6.4L18.4 9"/></svg></button>' : '') + '</h2><div class="group" data-trades>' + (ctx.lazy ? '' : shown(ev, ctx).map(function (t) { return tradeHtml(t, ctx); }).join('')) + '</div>';
      h += '<p class="gf">Ergebnisse nach Durchschnittskosten mit eingetragenen Gebühren, ohne Steuern und Dividenden. Kurse' + (ctx.date ? ' vom ' + esc(ctx.date) : '') + ' aus dem täglichen Lauf, fremde Währungen zum Wechselkurs dieses Laufs. Nach einem Aktiensplit musst du Stückzahl und Preis älterer Trades anpassen.</p>';
    }
    h += '<h2 class="gh">Als Datei</h2><div class="group"><button type="button" class="item blue" data-act="trExport"><span class="im">Trading Journal sichern</span></button><button type="button" class="item blue" data-act="trImport"><span class="im">Trades aus Datei laden<small>Fehlende Trades kommen dazu, vorhandene bleiben unverändert</small></span></button></div>';
    return h + '</div>';
  }

  /* Abschnitt auf der Aktienseite, leer ohne Trades */
  function stockHtml(data, symbol, ctx) {
    var fam = T.family(symbol), list = T.evaluate(data.trades).trades.filter(function (t) { return fam.indexOf(t.symbol) >= 0; });
    return list.length ? '<h4>Deine Trades</h4><div class="trstock">' + list.reverse().map(function (t) { return tradeHtml(t, ctx, true); }).join('') + '</div>' : '';
  }

  /* Formular zum Eintragen. Überschrift und Knöpfe gehören zum Bogen, in dem es steht. */
  function formHtml(t, o) {
    function v(k) { return esc(t[k] === undefined || t[k] === null ? '' : typeof t[k] === 'number' ? t[k].toLocaleString('de-DE', { useGrouping: false, maximumFractionDigits: 12 }) : t[k]); }
    function field(k, label, attrs) { return '<label class="item"><span class="im">' + label + '</span><input name="' + k + '" value="' + v(k) + '" ' + attrs + '></label>'; }
    return '<form id="tradeForm" novalidate autocomplete="off"><div class="seg" role="radiogroup" aria-label="Kauf oder Verkauf">' + [['kauf', 'Kauf'], ['verkauf', 'Verkauf']].map(function (s) {
      return '<label><input type="radio" name="seite" value="' + s[0] + '"' + (t.seite === s[0] ? ' checked' : '') + '><span>' + s[1] + '</span></label>'; }).join('') + '</div>' +
      '<div class="group form">' + field('symbol', 'Aktie', 'placeholder="Kürzel, z. B. SAP.DE" autocapitalize="characters" spellcheck="false" maxlength="24"') + '</div><p class="gf" id="trName"></p>' +
      '<div class="group form">' + field('menge', 'Stück', 'inputmode="decimal" placeholder="z. B. 10"') + field('preis', 'Preis je Stück', 'inputmode="decimal" placeholder="z. B. 187,50"') +
      field('waehrung', 'Währung', 'maxlength="3" list="trCur" autocapitalize="characters" spellcheck="false"') + field('gebuehr', 'Gebühr', 'inputmode="decimal" placeholder="freiwillig"') + '</div>' +
      '<div class="group form">' + field('datum', 'Datum', 'type="date" max="' + esc(o.today) + '"') + field('zeit', 'Uhrzeit', 'type="time" title="Deutsche Zeit"') + '</div>' +
      '<datalist id="trCur"><option value="EUR"><option value="USD"><option value="GBP"><option value="CHF"><option value="JPY"></datalist><p class="gf bad" id="trErr" role="alert"></p>' +
      '<p class="gl">Gründe, freiwillig</p><div class="group form">' + T.TEXTS.map(function (x) {
        return '<label class="item col"><span class="im">' + x[1] + '</span><textarea name="' + x[0] + '" rows="2" maxlength="20000" placeholder="' + ({ hypothese: 'Was soll passieren?', invalidation: 'Wann ist die Idee hinfällig?' }[x[0]] || '') + '">' + v(x[0]) + '</textarea></label>'; }).join('') +
      '</div><button type="submit" hidden></button></form>';
  }

  /* Punkte für das Kursdiagramm: an der letzten Kerze bis zum Handelstag. days = Tage seit 1970 */
  function pins(data, symbol, days) {
    var fam = T.family(symbol), by = Object.create(null), out = [];
    T.evaluate(data.trades).trades.forEach(function (t) {
      if (fam.indexOf(t.symbol) < 0 || t.art === 'gutschrift') return;
      var d = Date.parse(t.datum + 'T00:00:00Z') / 864e5, i = -1;
      if (!days.length || d < days[0]) return;
      while (i + 1 < days.length && days[i + 1] <= d) i++;
      var k = i + t.seite;
      if (!by[k]) out.push(by[k] = { i: i, up: t.seite === 'kauf', label: t.seite === 'kauf' ? 'K' : 'V', text: [] });
      by[k].text.push((t.seite === 'kauf' ? 'Kauf ' : 'Verkauf ') + qty(t.menge) + ' zu ' + price(t.preis) + ' ' + t.waehrung);
    });
    return out;
  }

  /* ── Nur im Browser ──
     o = { ui, store, rows, rowOf, account, canSign, dateText, touch, lists, changed, pick }. ui sind die Bausteine aus ui.js, lists(fn) ändert die Watchlists. */
  function create(o) {
    var filter = '', edit = null, usd = null, UI = o.ui, sheet = null;
    function $(id) { return document.getElementById(id); }
    function ctx() { var a = o.account(); return { rowOf: o.rowOf, usd: usd || (usd = rates(o.rows())), signed: a.signed, sync: a.sync, message: a.message, canSign: o.canSign, filter: filter, date: o.dateText(), lazy: true }; }
    function change(fn) {
      var before, res = o.store.update(function (d) { before = d; return fn(d); });
      if (res.error) return res;
      o.lists(function (l) { return T.applyOwned(l, before.trades, res.data.trades); });
      o.touch();
      o.changed();
      return res;
    }
    function nameHint() {
      var f = $('tradeForm'), s = f.symbol.value.trim().toUpperCase(), r = s && o.rowOf(s);
      $('trName').textContent = !s ? 'Börsen außerhalb der USA haben eine Endung wie .DE oder .L.' : r ? r.name : 'Nicht im Screener. Eintragen geht trotzdem, nur ohne aktuellen Kurs. Börsen außerhalb der USA haben eine Endung wie .DE oder .L.';
      if (r && !edit && !f.dataset.cur) f.waehrung.value = curFor(r.ticker, r);
    }
    /* Wer im Ausland notierte Aktien in Euro kauft, tut das meist immer: Der letzte Trade gibt die Währung vor. */
    function curFor(symbol, row) {
      var d = o.store.get().trades, y = symbol && L.yahooSymbol(symbol), mine = d.filter(function (t) { return t.symbol === y; }), last = mine[mine.length - 1] || d[d.length - 1];
      return last ? last.waehrung : row ? row.cur || (L.ctryOf(row) === 'US' ? 'USD' : '') : 'EUR';
    }
    var FIELDS = ['symbol', 'menge', 'preis', 'waehrung', 'gebuehr', 'datum', 'zeit'].concat(T.TEXTS.map(function (x) { return x[0]; }));
    function values(f) { var v = { seite: f.querySelector('[name=seite]:checked').value }; FIELDS.forEach(function (k) { v[k] = f[k].value; }); return v; }
    function shape(f) { return JSON.stringify(values(f)); }
    /* was: Eingaben, bei denen es weitergeht, weil die Zurück-Geste das Formular geschlossen hatte */
    function openForm(symbol, key, was) {
      var t = key ? T.find(o.store.get(), key) : null, day = T.today(), first;
      if (key && !t) return;
      edit = t;
      sheet = UI.sheet({ k: 'trade', cls: 'tall', title: t ? 'Trade bearbeiten' : 'Trade eintragen', left: 'Abbrechen', right: 'Sichern',
        html: formHtml(t || { seite: 'kauf', symbol: symbol ? L.yahooSymbol(symbol) : '', waehrung: curFor(symbol, symbol && o.rowOf(symbol)), datum: day }, { edit: !!t, today: day }),
        onRight: function () { save($('tradeForm')); }, onClose: function () { sheet = null; },
        onLost: function () { if (shape(f) !== first) UI.toast('Dieser Trade ist noch nicht gesichert.', { icon: 'info', act: 'Weiter eintragen', run: function () { openForm(symbol, key, values(f)); } }); },
        onDismiss: function () {
          if (shape(f) === first) { sheet.close(); return; }
          UI.ask({ title: 'Eingaben verwerfen?', text: 'Dieser Trade ist noch nicht gesichert.', ok: 'Verwerfen', cancel: 'Weiter eintragen', danger: true }).then(function (yes) { if (yes && sheet) sheet.close(); });
        } });
      var f = $('tradeForm');
      f.symbol.addEventListener('input', nameHint);
      f.waehrung.addEventListener('input', function () { f.dataset.cur = 1; });
      f.addEventListener('submit', function (ev) { ev.preventDefault(); save(f); });
      nameHint();
      first = shape(f);
      if (was) { FIELDS.forEach(function (k) { f[k].value = was[k]; }); f.querySelector('[name=seite][value=' + was.seite + ']').checked = true; f.dataset.cur = 1; nameHint(); }
      f[symbol || t ? 'menge' : 'symbol'].focus();
    }
    function save(f) {
      var raw = Object.assign(values(f), { frei: !!edit && edit.art === 'gutschrift' });
      if (f.datum.validity.badInput) raw.datum = '';
      var p = T.parse(raw);
      if (p.error) { $('trErr').textContent = p.error; if (f[p.field] && f[p.field].focus) f[p.field].focus(); return; }
      var row = o.rowOf(p.values.symbol), key = edit && edit.kennung;
      p.values.name = row ? row.name : edit && edit.symbol === p.values.symbol ? edit.name : '';
      var res = change(function (d) { return key ? T.edit(d, key, p.values) : T.add(d, p.values); });
      if (res.error) { $('trErr').textContent = res.error; return; }
      if (sheet) sheet.close();
      var t = T.evaluate(res.data.trades).trades.filter(function (x) { return x.kennung === res.kennung; })[0], warn = !!t.ohneKauf || !res.saved;
      UI.toast((t.seite === 'kauf' ? 'Kauf ' : 'Verkauf ') + t.symbol + ' gesichert' + (t.ohneKauf ? '. Für ' + qty(t.ohneKauf) + ' Stück fehlt der Kauf in ' + t.waehrung + '.' : '') + (res.saved ? '' : '. Dieser Browser behält ihn aber nur bis zum Schließen der Seite.'), { bad: warn });
    }
    function backup() { UI.save('trading-journal-' + T.today() + '.json', JSON.stringify(o.store.get(), null, 1), 'application/json'); UI.toast('Trading Journal als Datei gesichert'); }
    function load(file) {
      file.text().then(function (text) {
        var raw = JSON.parse(text), list = Array.isArray(raw) ? raw : raw.trades, d = T.sanitize({ trades: Array.isArray(list) ? T.withKeys(list) : [] }), old = o.store.get().trades.length;
        if (!Array.isArray(list) || !d.trades.length) throw new Error('leer');
        var res = change(function (cur) { return { data: T.merge(null, d, cur) }; }), bad = list.length - d.trades.length;
        UI.toast((res.data.trades.length - old) + ' Trades geladen' + (bad ? '. ' + bad + ' waren nicht lesbar.' : ''), { bad: !!bad });
      }).catch(function () { UI.toast('In dieser Datei stehen keine lesbaren Trades.', { bad: true }); });
    }
    function choose() {
      var inp = UI.node('<input type="file" id="trFile" accept="application/json,.json" hidden>');
      document.body.appendChild(inp);
      inp.addEventListener('change', function () { if (inp.files[0]) load(inp.files[0]); inp.remove(); });
      inp.click();
    }
    function pickFilter(b) {
      var names = Object.create(null);
      o.store.get().trades.forEach(function (t) { names[t.symbol] = t.name || names[t.symbol] || ''; });
      UI.menu(b, [{ label: 'Alle Aktien', on: !names[filter] && filter === '', value: '' }, '-'].concat(Object.keys(names).sort().map(function (k) { return { label: k, detail: names[k], on: k === filter, value: k }; })), { right: true, pick: function (it) { filter = it.value; o.changed(); } });
    }
    return {
      html: function () { return html(o.store.get(), ctx()); },
      list: function () { return shown(T.evaluate(o.store.get().trades), ctx()); },
      row: function (t) { return tradeHtml(t, ctx()); },
      stockHtml: function (symbol) { return stockHtml(o.store.get(), symbol, ctx()); },
      pins: function (symbol, days) { return pins(o.store.get(), symbol, days); },
      open: openForm,
      load: load,
      act: function (a, el) {
        var k = el.dataset.k;
        if (a === 'trNew') openForm(el.dataset.s || '');
        else if (a === 'trEdit') openForm('', k);
        else if (a === 'trFilter') pickFilter(el);
        else if (a === 'trExport') backup();
        else if (a === 'trImport') choose();
        else if (a === 'trDelete') {
          var t = T.find(o.store.get(), k);
          if (t) UI.ask({ title: 'Trade löschen?', text: (t.seite === 'kauf' ? 'Kauf' : 'Verkauf') + ' von ' + qty(t.menge) + ' ' + t.symbol + ' am ' + date(t) + '. Das lässt sich nicht rückgängig machen.', ok: 'Löschen', danger: true }).then(function (yes) {
            if (yes) { change(function (d) { return T.remove(d, k); }); UI.toast('Trade gelöscht', { icon: 'loeschen' }); }
          });
        }
      }
    };
  }

  return { rates: rates, priceIn: priceIn, summary: summary, html: html, stockHtml: stockHtml, formHtml: formHtml, pins: pins, create: create };
});
