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
  function nf(v, min, max) { return v.toLocaleString('en-US', { minimumFractionDigits: min, maximumFractionDigits: max }); }
  function qty(v) { return nf(v, 0, 8); }
  function price(v) { return nf(v, 2, 6); }
  function calc(v) { return Math.abs(v) >= 1 ? nf(v, 2, 2) : nf(v, 2, 4); }                /* berechnete Werte gerundet, eingegebene Preise bleiben genau */
  function signed(v, d) { d = d === undefined ? 2 : d; return (Number(v.toFixed(d)) === 0 ? '' : v > 0 ? '+' : '−') + nf(Math.abs(v), d, d); }
  function pct(v) { return L.fmtPct(v, 1, true); }
  function tone(v) { return v >= 0.005 ? 'pos' : v <= -0.005 ? 'neg' : ''; }
  function date(t) { return L.fmtDate(t.datum) + (t.zeit ? ', ' + t.zeit : ''); }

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
        h += '<div><dt>Open value</dt><dd>' + nf(s.value, 0, 0) + c + '</dd><small>' + (s.blind ? s.blind + ' without a price not included' : s.open + (s.open === 1 ? ' position' : ' positions')) + '</small></div>' +
          '<div><dt>Open result</dt><dd class="' + tone(s.gain) + '">' + signed(s.gain, 0) + c + '</dd><small>' + (s.value - s.gain > 0 ? pct(s.gain / (s.value - s.gain) * 100) + ' on cost' : '') + '</small></div>';
      }
      if (s.sold) h += '<div><dt>Realized result</dt><dd class="' + tone(s.real) + '">' + signed(s.real, 0) + c + '</dd><small>at average cost</small></div>';
      return h ? '<dl class="stat">' + h + '</dl>' : '';
    }).join('');
  }
  /* Eine offene Position als Zeile: links die Aktie, rechts ihr Wert und das Ergebnis in Prozent. */
  function openHtml(open, ctx) {
    return '<h2 class="gh">Open positions</h2><div class="group">' + open.map(function (o) {
      var p = o.p, c = '\u00a0' + esc(p.waehrung), r = ctx.rowOf(p.symbol), rate = o.q ? (o.q.price / p.schnitt - 1) * 100 : null;
      var body = '<span class="who"><b>' + esc(p.symbol) + '</b><span>' + esc(p.name || (r || {}).name || '') + '</span></span><span class="val">' +
        (o.q ? '<span class="num">' + nf(o.value, 2, 2) + c + '</span><span class="pill' + (rate >= 0.05 ? ' up' : rate <= -0.05 ? ' down' : '') + '">' + pct(rate) + '</span>' : '<span class="pill soft">no price</span>') + '</span>' +
        '<span class="more facts"><span><em>Shares</em> ' + qty(p.menge) + '</span><span><em>Average cost</em> ' + calc(p.schnitt) + c + '</span>' +
        (o.q ? '<span><em>Price</em> ' + calc(o.q.price) + c + (o.q.from ? ' <em>from ' + esc(o.q.from) + '</em>' : '') + '</span><span><em>Result</em> <b class="num ' + tone(o.gain) + '">' + signed(o.gain) + c + '</b></span>' : '') + '</span>';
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
    var kind = '<span class="trtag ' + esc(t.seite) + '">' + (t.art === 'gutschrift' ? 'Credit' : t.seite === 'kauf' ? 'Buy' : 'Sell') + '</span>';
    var h = '<details class="trade" data-k="' + esc(t.kennung) + '"><summary><span class="im">' + (onStock ? kind + ' ' + qty(t.menge) + ' shares' : '<b>' + esc(t.symbol) + '</b> ' + kind) +
      '<small>' + (onStock ? '' : qty(t.menge) + ' shares ') + 'at ' + price(t.preis) + c + '</small></span>' +
      '<span class="iv"><span class="num' + (gain ? ' ' + tone(t.ergebnis) : '') + '">' + (gain ? signed(t.ergebnis) : calc(t.menge * t.preis)) + c + '</span><small><time datetime="' + esc(t.datum) + '">' + esc(date(t)) + '</time></small></span>' +
      '<svg class="ic chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m5.6 9 6.4 6.4L18.4 9"/></svg></summary><div class="trbody">';
    if (link) h += '<p>' + link + '</p>';
    h += '<p class="num">' + qty(t.menge) + ' shares at ' + price(t.preis) + c + ' = ' + calc(t.menge * t.preis) + c + (t.gebuehr ? ', fee ' + price(t.gebuehr) + c : '') + '</p>';
    if (t.hinweis) h += '<p class="note">' + esc(t.hinweis) + '</p>';
    if (typeof t.ergebnis === 'number') h += '<p class="num ' + tone(t.ergebnis) + '">Result ' + signed(t.ergebnis) + c + (t.einstand ? ' (' + pct(t.ergebnis / t.einstand * 100) + ')' : '') + '</p>';
    if (t.ohneKauf) h += '<p class="note">For ' + qty(t.ohneKauf) + ' shares no purchase in ' + esc(t.waehrung) + ' is recorded, so there is no result.</p>';
    if (why.length) h += '<dl>' + why.map(function (x) { return '<dt>' + x[1] + '</dt><dd>' + esc(t[x[0]]) + '</dd>'; }).join('') + '</dl>';
    else if (t.art !== 'gutschrift') h += '<p class="note">No reasons recorded.</p>';
    if (ctx.example) return h + '</div></details>';
    return h + '<div class="tracts"><button class="btn" type="button" data-act="trEdit" data-k="' + esc(t.kennung) + '">Edit</button><button class="btn danger" type="button" data-act="trDelete" data-k="' + esc(t.kennung) + '">Delete</button></div></div></details>';
  }

  /* Leeres Journal. Wer angemeldet ist, soll sehen, ob sein Konto wirklich leer ist oder nur noch nicht abgeglichen. */
  function emptyHtml(ctx) {
    if (ctx.signed && ctx.sync !== 'ok' && ctx.sync !== 'fehler') return '<div class="group"><div class="wait" role="status"><i class="spin"></i>Syncing your account</div></div>';
    return '<div class="group"><div class="empty"><b>' + (ctx.signed && ctx.sync === 'ok' ? 'There are no trades in your account yet' : 'No trades yet') + '</b><p>Add your first purchase: stock, number of shares, price and date are enough. The stock is then added to the “Owned” list automatically.</p>' +
      '<button type="button" class="btn primary" data-act="trNew">Add trade</button></div></div>' +
      '<h2 class="gh">Already have trades?</h2><div class="group"><button type="button" class="item blue" data-act="trImport"><span class="im">Load trades from a file<small>A backup of this journal, or the file trades.json from the charting tool (in its “daten” folder)</small></span></button></div>';
  }
  function shown(ev, ctx) {
    var known = ev.trades.some(function (t) { return t.symbol === ctx.filter; });
    return ev.trades.filter(function (t) { return !known || t.symbol === ctx.filter; }).reverse();
  }

  /* Hinweis über dem Journal: nicht angemeldet oder nicht abgeglichen */
  function hintHtml(ctx) {
    if (ctx.example) return '<div class="hint demo"><div><b>Example portfolio</b><p>These trades are made up to show you what the journal, the portfolio and the performance view can do. They are not a recommendation. Your own trades replace them.</p><div class="tracts"><button type="button" class="btn primary" data-act="trNew">Add trade</button>' +
      (ctx.canSign ? '<button type="button" class="btn" data-act="konto">Sign in</button>' : '') + '<button type="button" class="btn" data-act="trImport">Load file</button></div></div></div>';
    if (!ctx.signed) return '<div class="hint"><div>Without signing in, your trades stay only in this browser on this device.' + (ctx.canSign ? ' <button type="button" class="mklink" data-act="konto">Sign in</button>' : '') + '</div></div>';
    if (ctx.sync === 'fehler') return '<div class="hint" role="alert"><div><b>Your account is not synced.</b> ' + esc(ctx.message) + ' <button type="button" class="mklink" data-act="kontoSync">Try again</button></div></div>';
    return '';
  }

  /* ctx = { rowOf, usd, signed, sync, message, canSign, filter, lazy }; date = Tag der Kurse. lazy: Die Trades zeichnet die Seite selbst in [data-trades], Stück für Stück. */
  function html(data, ctx) {
    var ev = T.evaluate(data.trades), s = summary(ev, ctx), h = '<div class="trpage">';
    h += hintHtml(ctx);
    if (!ev.trades.length) return h + emptyHtml(ctx) + '</div>';
    else {
      h += sumsHtml(s.sums);
      if (s.open.length) h += openHtml(s.open, ctx);
      var names = Object.create(null);
      ev.trades.forEach(function (t) { names[t.symbol] = t.name || names[t.symbol] || ''; });
      var f = names[ctx.filter] === undefined ? '' : ctx.filter;
      h += '<h2 class="gh">All trades' + (Object.keys(names).length > 1 ? '<button type="button" class="textbtn" data-act="trFilter" aria-haspopup="menu" aria-expanded="false">' + (f ? esc(f) : 'All stocks') + '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="m5.6 9 6.4 6.4L18.4 9"/></svg></button>' : '') + '</h2><div class="group" data-trades>' + (ctx.lazy ? '' : shown(ev, ctx).map(function (t) { return tradeHtml(t, ctx); }).join('')) + '</div>';
      h += '<p class="gf">Results at average cost including recorded fees, without taxes and dividends. Prices' + (ctx.date ? ' as of ' + esc(ctx.date) : '') + ' from the daily run, foreign currencies at that run’s exchange rate. After a stock split you need to adjust shares and price of older trades.</p>';
    }
    if (ctx.example) return h + '</div>';                                          /* Ein Beispiel gibt es nicht zu sichern, laden steht schon oben */
    h += '<h2 class="gh">As a file</h2><div class="group"><button type="button" class="item blue" data-act="trExport"><span class="im">Back up trading journal</span></button><button type="button" class="item blue" data-act="trImport"><span class="im">Load trades from a file<small>Adds missing trades, leaves existing ones unchanged</small></span></button></div>';
    return h + '</div>';
  }

  /* Abschnitt auf der Aktienseite, leer ohne Trades */
  function stockHtml(data, symbol, ctx) {
    var fam = T.family(symbol), list = T.evaluate(data.trades).trades.filter(function (t) { return fam.indexOf(t.symbol) >= 0; });
    return list.length ? '<h4>Your trades</h4><div class="trstock">' + list.reverse().map(function (t) { return tradeHtml(t, ctx, true); }).join('') + '</div>' : '';
  }

  /* Währungen zum Auswählen: die geläufigen zuerst, dahinter jede weitere, in der eine Aktie der Liste gehandelt wird. */
  var COMMON = ['EUR', 'USD', 'GBP', 'CHF', 'JPY'], CENTS = { GBp: 'Pence (London)', ZAC: 'South African Cents', ILA: 'Israeli Agorot', KWF: 'Kuwaiti Fils' };
  function currencies(rows) {
    var seen = Object.create(null);
    rows.forEach(function (r) { [r.cur, r.cur_m].forEach(function (c) { if (/^[A-Za-z]{3}$/.test(c || '')) seen[c === 'GBp' || c === 'GBX' ? 'GBp' : c.toUpperCase()] = 1; }); });
    return COMMON.concat(Object.keys(seen).filter(function (c) { return COMMON.indexOf(c) < 0; }).sort());
  }
  function currencyName(c) {
    if (CENTS[c]) return CENTS[c];
    try { var n = new Intl.DisplayNames(['en'], { type: 'currency' }).of(c); return n === c ? '' : n; } catch (e) { return ''; }
  }
  function currencyOption(c, now) { var n = currencyName(c); return '<option value="' + esc(c) + '"' + (c === now ? ' selected' : '') + '>' + esc(c + (n ? ' – ' + n : '')) + '</option>'; }
  /* Steht im Trade eine Währung, die es in der Liste nicht gibt, bleibt sie trotzdem wählbar. */
  function currencyOptions(list, now) {
    list = list || COMMON;
    return (now && list.indexOf(now) < 0 ? [now] : []).concat(list).map(function (c) { return currencyOption(c, now); }).join('');
  }

  /* ── Verkaufen ── Verkaufen lässt sich nur, was laut Journal da ist: eine Zeile je Aktie und Währung, wie die Positionen gerechnet werden.
     Wird ein Verkauf bearbeitet (edit), zählt er selbst nicht mit, und seine Aktie bleibt auch dann wählbar, wenn ihr Kauf im Journal fehlt. */
  function holdings(trades, rowOf, edit) {
    var list = T.evaluate(edit ? trades.filter(function (t) { return t.kennung !== edit.kennung; }) : trades).positions.filter(function (p) { return p.menge > 0; });
    if (edit && edit.seite === 'verkauf' && !holding(list, edit.symbol, edit.waehrung)) list.push({ symbol: edit.symbol, name: edit.name, waehrung: edit.waehrung, menge: 0 });
    return list.map(function (p) { var r = rowOf(p.symbol); return { symbol: p.symbol, name: (r && r.name) || p.name || '', waehrung: p.waehrung, menge: p.menge }; })
      .sort(function (a, b) { return a.symbol < b.symbol ? -1 : a.symbol > b.symbol ? 1 : a.waehrung < b.waehrung ? -1 : 1; });
  }
  /* Die Position zu einem Kürzel, am liebsten in dieser Währung. Eine Zweitnotierung führt zur selben Aktie. */
  function holding(list, symbol, cur) {
    var same = list.filter(function (p) { return p.symbol === symbol; });
    if (!same.length) same = list.filter(function (p) { return T.family(symbol).indexOf(p.symbol) >= 0; });
    return same.filter(function (p) { return p.waehrung === cur; })[0] || same[0] || null;
  }
  function sellOptions(list) {
    if (!list.length) return '<option value="">Nothing to sell yet</option>';
    return '<option value="">Choose a stock</option>' + list.map(function (p, i) {
      var twice = list.some(function (x) { return x !== p && x.symbol === p.symbol; });
      return '<option value="' + i + '">' + esc(p.symbol + (p.name && p.name !== p.symbol ? ' – ' + p.name : '') + (twice ? ' (' + p.waehrung + ')' : '')) + '</option>';
    }).join('');
  }
  /* Mehr verkaufen, als da ist, geht nicht. alt: der bearbeitete Trade, dessen eigene Menge erlaubt bleibt. */
  function sellError(p, menge, alt) {
    var most = Math.max(p.menge, alt && alt.seite === 'verkauf' && alt.symbol === p.symbol && alt.waehrung === p.waehrung ? alt.menge : 0);
    return menge > most * (1 + 1e-9) ? 'You own ' + qty(p.menge) + ' ' + (p.menge === 1 ? 'share' : 'shares') + ' of ' + p.symbol + (most > p.menge ? '' : ', bought in ' + p.waehrung) + '. You can’t sell more than that.' : '';
  }

  /* Stückzahl zum Auswählen: alles, eine freie Eingabe (x, etwa für Bruchstücke) und die ganzen Anteile. Bei großen Beständen in
     Schritten von 2, 5, 10 …, damit die Liste unter hundert Einträgen bleibt. Die freie Eingabe steht oben, sonst fände sie dort niemand. */
  function plain(v, digits) { return v.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: digits === undefined ? 12 : digits }); }
  function shareSteps(menge) {
    var step = 1, i = 0, out = [];
    while (menge / step > 100) step = [2, 5, 10][i % 3] * Math.pow(10, Math.floor(i++ / 3));
    for (var n = step; n < menge * (1 - 1e-9); n += step) out.push(n);
    return out;
  }
  function shareOptions(p) {
    if (!p) return '<option value="">Choose a stock first</option>';
    return '<option value="">Choose</option>' + (p.menge > 0 ? '<option value="' + plain(p.menge) + '">All (' + qty(p.menge) + ')</option>' : '') + '<option value="x">Other number, e.g. 2.5</option>' +
      shareSteps(p.menge).map(function (n) { return '<option value="' + n + '">' + qty(n) + '</option>'; }).join('');
  }

  /* ── Kurs, Stückzahl und Betrag ── */
  /* Der letzte Schlusskurs als Vorschlag, gerundet wie überall. Für einen früheren Handelstag gibt es keinen: Der heutige Kurs wäre dort
     fast immer falsch und fiele niemandem auf. */
  function suggest(row, cur, usd, day) {
    var q = priceIn(row, cur, usd);
    if (!q) return { text: '', hint: row ? 'No current price in ' + cur + ' for this stock. Enter the price you paid or received.' : '' };
    if (row.date && day && day < row.date) return { text: '', hint: 'This date is in the past, so enter the price of that day.' };
    return { text: plain(q.price, q.price >= 1 ? 2 : 6), hint: 'Suggested price: latest close' + (row.date ? ', ' + L.fmtDate(row.date) : '') + (q.from ? ', converted from ' + q.from : '') + '. Overwrite it with your actual price.' };
  }
  /* Stückzahl × Kurs = Betrag. by sagt, welches der beiden Felder eingegeben wurde, das andere wird gerechnet (leer, solange etwas fehlt). */
  function link(by, f) {
    function n(k) { var x = String(f[k] || '').trim() ? T.number(f[k]) : {}; return x.value > 0 ? x.value : null; }
    var p = n('preis'), a = n(by), v = p && a ? (by === 'wert' ? a / p : a * p) : null;
    return v === null ? '' : by === 'wert' ? plain(v, v >= 1 ? 6 : 8) : plain(v, 2);
  }
  /* Was am eingegebenen Betrag nicht stimmt. Ohne diese Prüfung hieße es, die Stückzahl fehle, obwohl sie niemand eingeben wollte. */
  function amountError(f) {
    var n = T.number(f.wert), p = String(f.preis || '').trim() ? T.number(f.preis) : null;
    if (n.error || !n.value) return { field: 'wert', error: 'Total amount' + (n.error ? ': ' + n.error : ' has to be greater than 0.') };
    if (!p || p.error || !p.value) return { field: 'preis', error: !p ? 'Price is missing.' : p.error ? 'Price: ' + p.error : 'Price has to be greater than 0.' };
    return link('wert', f) > 0 ? null : { field: 'wert', error: 'This amount is too small for the price.' };
  }

  /* Formular zum Eintragen. Überschrift und Knöpfe gehören zum Bogen, in dem es steht. */
  function formHtml(t, o) {
    function v(k) { return esc(t[k] === undefined || t[k] === null ? '' : typeof t[k] === 'number' ? plain(t[k]) : t[k]); }
    function field(k, label, attrs) { return '<label class="item"><span class="im">' + label + '</span><input name="' + k + '" value="' + v(k) + '" ' + attrs + '></label>'; }
    return '<form id="tradeForm" novalidate autocomplete="off"><div class="seg" role="radiogroup" aria-label="Buy or sell">' + [['kauf', 'Buy'], ['verkauf', 'Sell']].map(function (s) {
      return '<label><input type="radio" name="seite" value="' + s[0] + '"' + (t.seite === s[0] ? ' checked' : '') + '><span>' + s[1] + '</span></label>'; }).join('') + '</div>' +
      '<div class="group form">' + field('symbol', 'Stock', 'placeholder="Ticker, e.g. SAP.DE" autocapitalize="characters" spellcheck="false" maxlength="24"') +
      '<label class="item" hidden><span class="im">Stock</span><select name="bestand">' + sellOptions(o.holdings || []) + '</select></label></div><p class="gf" id="trName"></p>' +
      '<div class="group form"><label class="item" hidden><span class="im">Shares</span><select name="anteile">' + shareOptions(null) + '</select></label>' +
      field('menge', 'Shares', 'inputmode="decimal" placeholder="e.g. 10 or 2.5"') + field('preis', 'Price per share', 'inputmode="decimal" placeholder="e.g. 187.50"') +
      '<label class="item"><span class="im">Total amount<small>Fills in the shares</small></span><input name="wert" value="" inputmode="decimal" placeholder="e.g. 500"></label>' +
      '<label class="item"><span class="im">Currency</span><select name="waehrung">' + currencyOptions(o.currencies, t.waehrung) + '</select></label>' + field('gebuehr', 'Fee', 'inputmode="decimal" placeholder="optional"') + '</div><p class="gf" id="trPrice"></p>' +
      '<div class="group form">' + field('datum', 'Date', 'type="date" max="' + esc(o.today) + '"') + field('zeit', 'Time', 'type="time" title="German time"') + '</div>' +
      '<p class="gf bad" id="trErr" role="alert"></p>' +
      '<p class="gl">Reasons, optional</p><div class="group form">' + T.TEXTS.map(function (x) {
        return '<label class="item col"><span class="im">' + x[1] + '</span><textarea name="' + x[0] + '" rows="2" maxlength="20000" placeholder="' + ({ hypothese: 'What should happen?', invalidation: 'When is the idea wrong?' }[x[0]] || '') + '">' + v(x[0]) + '</textarea></label>'; }).join('') +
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
      if (!by[k]) out.push(by[k] = { i: i, up: t.seite === 'kauf', label: t.seite === 'kauf' ? 'B' : 'S', text: [] });
      by[k].text.push((t.seite === 'kauf' ? 'Buy ' : 'Sell ') + qty(t.menge) + ' at ' + price(t.preis) + ' ' + t.waehrung);
    });
    return out;
  }

  /* ── Nur im Browser ──
     o = { ui, store, rows, rowOf, account, canSign, dateText, touch, lists, changed, pick, example }. example(rowOf) liefert das Beispielportfolio oder null. ui sind die Bausteine aus ui.js, lists(fn) ändert die Watchlists. */
  function create(o) {
    var filter = '', HELD = [], edit = null, usd = null, UI = o.ui, sheet = null;
    function $(id) { return document.getElementById(id); }
    /* Wer nicht angemeldet ist und nichts eingetragen hat, sieht das Beispiel. Wer hier schon angemeldet war (known), nicht: Dessen Trades fehlen nur gerade. */
    function example() { var a = o.account(); return o.example && !a.signed && !a.known && !o.store.get().trades.length ? o.example(o.rowOf) : null; }
    function data() { return example() || o.store.get(); }
    function ctx() { var a = o.account(); return { example: !!example(), rowOf: o.rowOf, usd: usd || (usd = rates(o.rows())), signed: a.signed, sync: a.sync, message: a.message, canSign: o.canSign, filter: filter, date: o.dateText(), lazy: true }; }
    function change(fn) {
      var before, res = o.store.update(function (d) { before = d; return fn(d); });
      if (res.error) return res;
      o.lists(function (l) { return T.applyOwned(l, before.trades, res.data.trades); });
      o.touch();
      o.changed();
      return res;
    }
    /* Beim Kauf ein Feld für jedes Kürzel, beim Verkauf die Auswahl aus dem Bestand */
    function selling(f) { return f.querySelector('[name=seite]:checked').value === 'verkauf'; }
    function chosen(f) { return f.bestand.value === '' ? null : HELD[+f.bestand.value]; }
    function side(f) {
      var sell = selling(f), p;
      f.symbol.closest('.item').hidden = sell;
      f.bestand.closest('.item').hidden = !sell;
      f.wert.closest('.item').hidden = sell;
      f.anteile.closest('.item').hidden = !sell;
      if (sell) f.dataset.by = 'menge';                              /* den Betrag gibt es nur beim Kauf */
      if (sell && f.bestand.value === '' && (p = holding(HELD, L.yahooSymbol(f.symbol.value.trim().toUpperCase()), f.waehrung.value))) { f.bestand.value = HELD.indexOf(p); setCur(f, p.waehrung); }
      nameHint();
      shares(f);
      quote(f);
    }
    /* Die Auswahl der Stückzahl folgt dem Feld »menge«, in dem der Wert steht. Das Feld selbst zeigt sich beim Verkauf nur für eine freie Eingabe. */
    function shares(f, free) {
      var p = chosen(f), sell = selling(f), s = f.anteile, now = f.menge.value.trim();
      s.innerHTML = shareOptions(p);
      s.disabled = !p;
      s.value = !p ? '' : free ? 'x' : now;
      if (p && (free || s.selectedIndex < 0)) s.value = 'x';
      f.menge.closest('.item').hidden = sell && s.value !== 'x';
      f.menge.closest('.item').querySelector('.im').textContent = sell ? 'Number of shares' : 'Shares';
    }
    /* Kurs vorschlagen, solange dort nichts Eigenes steht. Beim Bearbeiten nie: Der eingetragene Kurs ist der wahre. */
    function quote(f) {
      if (edit) { relate(f); return; }
      var symbol = selling(f) ? (chosen(f) || {}).symbol : f.symbol.value.trim().toUpperCase(), row = symbol && o.rowOf(symbol), mine = f.preis.value && f.preis.value !== f.dataset.auto;
      var q = suggest(row || null, f.waehrung.value, usd || (usd = rates(o.rows())), f.datum.value);
      if (!mine) f.preis.value = f.dataset.auto = q.text;
      $('trPrice').textContent = mine ? '' : q.hint;
      f.wert.closest('.item').querySelector('small').textContent = (CENTS[f.waehrung.value] ? 'In ' + CENTS[f.waehrung.value] + ', fills' : 'Fills') + ' in the shares';
      relate(f);
    }
    function relate(f) {
      if (f.dataset.by === 'wert') f.menge.value = link('wert', f0(f)); else f.wert.value = link('menge', f0(f));
    }
    function f0(f) { return { menge: f.menge.value, preis: f.preis.value, wert: f.wert.value }; }
    function sellHint(f) {
      var p = chosen(f), out = $('trName');
      out.textContent = p ? 'You own ' + qty(p.menge) + (p.menge === 1 ? ' share' : ' shares') + ', bought in ' + p.waehrung + '. ' : HELD.length ? 'All stocks you own according to your journal.' : 'Your journal has no open positions. Record the purchase first.';
    }
    function nameHint() {
      if (selling($('tradeForm'))) { sellHint($('tradeForm')); return; }
      var f = $('tradeForm'), s = f.symbol.value.trim().toUpperCase(), r = s && o.rowOf(s);
      $('trName').textContent = !s ? 'Exchanges outside the US have a suffix such as .DE or .L.' : r ? r.name : 'Not in the screener. You can still record it, just without a current price. Exchanges outside the US have a suffix such as .DE or .L.';
      if (r && !edit && !f.dataset.cur) setCur(f, curFor(r.ticker, r));
    }
    function setCur(f, c) {
      f.waehrung.value = c;
      if (c && f.waehrung.value !== c) { f.waehrung.insertAdjacentHTML('afterbegin', currencyOption(c, c)); f.waehrung.value = c; }
    }
    /* Wer im Ausland notierte Aktien in Euro kauft, tut das meist immer: Der letzte Trade gibt die Währung vor. */
    function curFor(symbol, row) {
      var d = o.store.get().trades, y = symbol && L.yahooSymbol(symbol), mine = d.filter(function (t) { return t.symbol === y; }), last = mine[mine.length - 1] || d[d.length - 1];
      return last ? last.waehrung : row && row.cur ? row.cur : row && L.ctryOf(row) === 'US' ? 'USD' : 'EUR';
    }
    var FIELDS = ['symbol', 'menge', 'preis', 'waehrung', 'gebuehr', 'datum', 'zeit'].concat(T.TEXTS.map(function (x) { return x[0]; }));
    function values(f) { var v = { seite: f.querySelector('[name=seite]:checked').value }; FIELDS.forEach(function (k) { v[k] = f[k].value; }); if (selling(f)) v.symbol = chosen(f) ? chosen(f).symbol : ''; return v; }
    function shape(f) { return JSON.stringify([values(f), f.wert.value]); }
    /* was: Eingaben, bei denen es weitergeht, weil die Zurück-Geste das Formular geschlossen hatte */
    function openForm(symbol, key, was) {
      var t = key ? T.find(o.store.get(), key) : null, day = T.today(), first;
      if (key && !t) return;
      edit = t;
      HELD = holdings(o.store.get().trades, o.rowOf, t);
      sheet = UI.sheet({ k: 'trade', cls: 'tall', title: t ? 'Edit trade' : 'Add trade', left: 'Cancel', right: 'Save',
        html: formHtml(t || { seite: 'kauf', symbol: symbol ? L.yahooSymbol(symbol) : '', waehrung: curFor(symbol, symbol && o.rowOf(symbol)), datum: day }, { edit: !!t, today: day, currencies: currencies(o.rows()), holdings: HELD }),
        onRight: function () { save($('tradeForm')); }, onClose: function () { sheet = null; },
        onLost: function () { if (shape(f) !== first) UI.toast('This trade is not saved yet.', { icon: 'info', act: 'Keep editing', run: function () { openForm(symbol, key, Object.assign(values(f), { wert: f.wert.value, auto: f.dataset.auto || '', by: f.dataset.by })); } }); },
        onDismiss: function () {
          if (shape(f) === first) { sheet.close(); return; }
          UI.ask({ title: 'Discard your input?', text: 'This trade is not saved yet.', ok: 'Discard', cancel: 'Keep editing', danger: true }).then(function (yes) { if (yes && sheet) sheet.close(); });
        } });
      var f = $('tradeForm');
      f.dataset.by = 'menge';
      f.addEventListener('input', function () { $('trErr').textContent = ''; });       /* die Meldung galt der alten Eingabe */
      f.symbol.addEventListener('input', function () { nameHint(); quote(f); });
      f.waehrung.addEventListener('input', function () { f.dataset.cur = 1; quote(f); });
      f.datum.addEventListener('input', function () { quote(f); });
      f.preis.addEventListener('input', function () { if (f.preis.value !== f.dataset.auto) $('trPrice').textContent = ''; relate(f); });
      ['menge', 'wert'].forEach(function (k) { f[k].addEventListener('input', function () { f.dataset.by = k; relate(f); }); });
      f.anteile.addEventListener('change', function () {
        var free = f.anteile.value === 'x';
        f.menge.value = free ? '' : f.anteile.value;
        $('trErr').textContent = '';
        shares(f, free);
        if (free) f.menge.focus();
      });
      f.addEventListener('submit', function (ev) { ev.preventDefault(); save(f); });
      Array.prototype.forEach.call(f.querySelectorAll('[name=seite]'), function (r) { r.addEventListener('change', function () { $('trErr').textContent = ''; side(f); }); });
      f.bestand.addEventListener('change', function () { var p = chosen(f); if (p) { setCur(f, p.waehrung); f.dataset.cur = 1; } $('trErr').textContent = ''; f.menge.value = ''; nameHint(); shares(f); quote(f); });
      side(f);
      first = shape(f);
      if (was) { FIELDS.forEach(function (k) { if (k === 'waehrung') setCur(f, was[k]); else f[k].value = was[k]; }); f.querySelector('[name=seite][value=' + was.seite + ']').checked = true; f.wert.value = was.wert; f.dataset.auto = was.auto; f.dataset.by = was.by; f.dataset.cur = 1; f.bestand.value = ''; side(f); setCur(f, was.waehrung); quote(f); }
      f[selling(f) ? (!chosen(f) ? 'bestand' : f.anteile.value === 'x' ? 'menge' : 'anteile') : symbol || t ? 'menge' : 'symbol'].focus();
    }
    function save(f) {
      var raw = Object.assign(values(f), { frei: !!edit && edit.art === 'gutschrift' });
      if (f.datum.validity.badInput) raw.datum = '';
      var sell = selling(f), pos = sell && chosen(f), p = sell && !pos ? { field: 'symbol', error: HELD.length ? 'Choose the stock you sold.' : 'You can only sell what your journal lists as owned. Record the purchase first.' } : T.parse(raw), much = '';
      if (pos && !p.error && (much = p.values.waehrung === pos.waehrung ? sellError(pos, p.values.menge, edit) : 'You bought ' + pos.symbol + ' in ' + pos.waehrung + '. Enter the sale in the same currency.')) p = { field: p.values.waehrung === pos.waehrung ? 'menge' : 'waehrung', error: much };
      if (p.error && !sell && p.field === 'menge' && f.dataset.by === 'wert' && f.wert.value.trim()) p = amountError(f0(f)) || p;
      if (p.error && sell && p.field === 'symbol') p.field = 'bestand';
      if (p.error && sell && p.field === 'menge' && f.anteile.value !== 'x') p.field = 'anteile';
      if (p.error) { $('trErr').textContent = p.error; if (f[p.field] && f[p.field].focus) f[p.field].focus(); return; }
      var row = o.rowOf(p.values.symbol), key = edit && edit.kennung;
      p.values.name = row ? row.name : edit && edit.symbol === p.values.symbol ? edit.name : '';
      var res = change(function (d) { return key ? T.edit(d, key, p.values) : T.add(d, p.values); });
      if (res.error) { $('trErr').textContent = res.error; return; }
      if (sheet) sheet.close();
      var t = T.evaluate(res.data.trades).trades.filter(function (x) { return x.kennung === res.kennung; })[0], warn = !!t.ohneKauf || !res.saved;
      UI.toast((t.seite === 'kauf' ? 'Buy ' : 'Sell ') + t.symbol + ' saved' + (t.ohneKauf ? '. For ' + qty(t.ohneKauf) + ' shares the purchase is missing in ' + t.waehrung + '.' : '') + (res.saved ? '' : '. This browser only keeps it until you close the page.'), { bad: warn });
    }
    function backup() { UI.save('trading-journal-' + T.today() + '.json', JSON.stringify(o.store.get(), null, 1), 'application/json'); UI.toast('Trading journal saved as a file'); }
    function load(file) {
      file.text().then(function (text) {
        var raw = JSON.parse(text), list = Array.isArray(raw) ? raw : raw.trades, d = T.sanitize({ trades: Array.isArray(list) ? T.withKeys(list) : [] }), old = o.store.get().trades.length;
        if (!Array.isArray(list) || !d.trades.length) throw new Error('leer');
        var res = change(function (cur) { return { data: T.merge(null, d, cur) }; }), bad = list.length - d.trades.length;
        UI.toast((res.data.trades.length - old) + ' trades loaded' + (bad ? '. ' + bad + ' could not be read.' : ''), { bad: !!bad });
      }).catch(function () { UI.toast('This file contains no readable trades.', { bad: true }); });
    }
    function choose() {
      var inp = UI.node('<input type="file" id="trFile" accept="application/json,.json" hidden>');
      document.body.appendChild(inp);
      inp.addEventListener('change', function () { if (inp.files[0]) load(inp.files[0]); inp.remove(); });
      inp.click();
    }
    function pickFilter(b) {
      var names = Object.create(null);
      data().trades.forEach(function (t) { names[t.symbol] = t.name || names[t.symbol] || ''; });
      UI.menu(b, [{ label: 'All stocks', on: !names[filter] && filter === '', value: '' }, '-'].concat(Object.keys(names).sort().map(function (k) { return { label: k, detail: names[k], on: k === filter, value: k }; })), { right: true, pick: function (it) { filter = it.value; o.changed(); } });
    }
    return {
      data: data,
      html: function () { return html(data(), ctx()); },
      hint: function () { return hintHtml(ctx()); },
      ctx: ctx,
      list: function () { return shown(T.evaluate(data().trades), ctx()); },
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
          if (t) UI.ask({ title: 'Delete trade?', text: (t.seite === 'kauf' ? 'Buy' : 'Sell') + ' of ' + qty(t.menge) + ' ' + t.symbol + ' on ' + date(t) + '. This cannot be undone.', ok: 'Delete', danger: true }).then(function (yes) {
            if (yes) { change(function (d) { return T.remove(d, k); }); UI.toast('Trade deleted', { icon: 'loeschen' }); }
          });
        }
      }
    };
  }

  return { unit: unit, rates: rates, priceIn: priceIn, summary: summary, html: html, stockHtml: stockHtml, formHtml: formHtml, holdings: holdings, holding: holding, sellError: sellError, shareSteps: shareSteps, shareOptions: shareOptions, suggest: suggest, link: link, amountError: amountError, pins: pins, currencies: currencies, create: create };
});
