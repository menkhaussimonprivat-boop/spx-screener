/* Tickerlisten einlesen: aus eingefügtem Text, einer Text- oder CSV-Datei oder dem Export einer Watchlist aus TradingView oder Yahoo Finance.
   Kein Anbieter schreibt Kürzel wie der andere, deshalb sucht read zu jedem Eintrag das passende Kürzel des Screeners.
   Was nicht passt, wird genannt statt geraten: Eine falsche Aktie in der Liste fiele später kaum auf. Ohne DOM, geprüft in tests/tickerlist.test.js. */
(function (root, factory) {
  var api = factory(typeof module === 'object' && module.exports ? require('./logic.js') : root.ScreenerLogic);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ScreenerTickerList = api;
})(typeof self !== 'undefined' ? self : this, function (L) {
  'use strict';
  var MAX = 1000000;
  var HEAD = /^(ticker|symbol|tickers|symbols|ticker ?symbol|symbol ?ticker|yahoo ?(symbol|ticker)|stock ?symbol|k\u00fcrzel|kuerzel)$/;

  /* Börse vor dem Doppelpunkt: Die Schreibweise von TradingView kennt logic.js (tvSymbol), hier stehen nur die von Google Finance und die der USA ('' = ohne Endung). */
  var SUFFIX = { ETR: 'DE', FRA: 'DE', FWB: 'DE', EPA: 'PA', AMS: 'AS', EBR: 'BR', ELI: 'LS', BIT: 'MI', LON: 'L', SWX: 'SW', STO: 'ST', CPH: 'CO', HEL: 'HE', TYO: 'T', HKG: 'HK', SHA: 'SS', SHE: 'SZ', TPE: 'TW', KOSDAQ: 'KQ', BOM: 'BO', TSE: 'TO',
    NASDAQ: '', NYSE: '', AMEX: '', NYSEARCA: '', NYSEAMERICAN: '', ARCA: '', BATS: '', CBOE: '', OTC: '', OTCMKTS: '' };

  /* find(Eintrag) → Kürzel im Screener oder ''. resolve kennt die Schreibweisen ohne Börse, known sind alle Kürzel des Screeners. */
  function finder(resolve, known) {
    var tv = Object.create(null);
    known.forEach(function (t) { var k = L.tvSymbol(t); if (k !== t && !tv[k]) tv[k] = t; });
    return function (raw) {
      var t = raw.replace(/^\$/, '').toUpperCase(), at = t.indexOf(':');
      if (at < 0) return resolve(t) || resolve(t.replace('/', '.'));
      var ex = t.slice(0, at), code = t.slice(at + 1).replace(/\.$/, ''), s = Object.prototype.hasOwnProperty.call(SUFFIX, ex) ? SUFFIX[ex] : null;   /* TradingView schreibt BP in London als „BP.“ */
      if (tv[ex + ':' + code]) return tv[ex + ':' + code];
      if (s === null) return '';                                                    /* unbekannte Börse: Dasselbe Kürzel wäre womöglich eine andere Aktie */
      return s ? resolve(code.replace(/[._\/]/g, '-') + '.' + s) : resolve(code) || resolve(code.replace('/', '.'));
    };
  }

  /* Eine Zeile in Zellen, Anführungszeichen wie bei CSV */
  function cells(line, sep) {
    var out = [], cur = '', q = false;
    for (var i = 0; i < line.length; i++) {
      var c = line.charAt(i);
      if (c === '"') { if (q && line.charAt(i + 1) === '"') { cur += '"'; i++; } else q = !q; } else if (c === sep && !q) { out.push(cur.trim()); cur = ''; } else cur += c;
    }
    out.push(cur.trim());
    return out;
  }
  function separator(lines) {
    var best = '', n = 0;
    ['\t', ';', ','].forEach(function (s) { var k = lines.filter(function (l) { return cells(l, s).length > 1; }).length; if (k > n) { n = k; best = s; } });
    return best;
  }
  /* Steht in einer Tabelle eine Spalte mit Kürzeln? Entweder nennt eine Kopfzeile sie, oder nur in einer Spalte sind die meisten Zellen bekannte Kürzel.
     Ohne beides ist es eine Aufzählung, in der jede Zelle zählt. */
  function column(lines, sep, find) {
    if (!sep) return null;
    var rows = lines.map(function (l) { return cells(l, sep); });
    for (var i = 0; i < Math.min(rows.length, 20); i++) {
      for (var c = 0; c < rows[i].length; c++) if (rows[i].length > 1 && HEAD.test(rows[i][c].toLowerCase())) return pick(rows.slice(i + 1), c);
    }
    var width = rows[0].length;
    if (rows.length < 2 || width < 2 || rows.some(function (r) { return r.length !== width; })) return null;
    var share = rows[0].map(function (x, k) { return rows.filter(function (r) { return r[k] && find(r[k]); }).length / rows.length; });
    var top = share.indexOf(Math.max.apply(null, share));
    return share[top] >= 0.5 && share.every(function (s, k) { return k === top || s < 0.5; }) ? pick(rows, top) : null;
  }
  function pick(rows, c) { return rows.map(function (r) { return r[c] || ''; }).filter(Boolean); }

  /* Zahlen mit Nachkommastellen und Prozente sind Kurse oder Gewichte, keine Kürzel. */
  function noise(t) { return !/[A-Za-z0-9]/.test(t) || /^[+\-]?[\d.,]*[.,]\d+$/.test(t) || /%$/.test(t); }
  function tokens(line, find) {
    var out = [];
    line.replace(/^\s*(?:[-*•–]|\d+[.)])\s+/, '').split(/[,;\t|]+/).forEach(function (cell) {
      var words = cell.trim().split(/\s+/).filter(function (w) { return w && !noise(w); });
      /* „AAPL Apple Inc.“: Nur das Kürzel zählt, der Name dahinter nicht. Erkennbar an Kleinbuchstaben in Wörtern, die selbst kein Kürzel sind. */
      if (words.length > 1 && words[0] === words[0].toUpperCase() && find(words[0]) && words.slice(1).some(function (w) { return /[a-z]/.test(w) && !find(w); })) words = words.slice(0, 1);
      out = out.concat(words);
    });
    return out;
  }

  /* text → { tickers (Schreibweise des Screeners, ohne Doppelte, in der Reihenfolge der Datei), missing (nicht gefunden, wie geschrieben) } */
  function read(text, resolve, known) {
    var find = finder(resolve, known);
    var lines = String(text || '').slice(0, MAX).replace(/^\uFEFF/, '').replace(/###[^,\r\n]*/g, '').split(/[\r\n]+/).filter(function (l) { return l.trim(); });   /* ### = Überschrift in TradingView */
    var out = { tickers: [], missing: [] }, seen = Object.create(null), sep = separator(lines), list = lines.length ? column(lines, sep, find) : null;
    (list || lines.reduce(function (all, l, i) { return i === 0 && HEAD.test(l.trim().toLowerCase()) ? all : all.concat(tokens(l.replace(/"/g, ''), find)); }, [])).forEach(function (raw) {
      var t = find(raw), k = t ? 't' + t : 'm' + raw.toUpperCase();
      if (seen[k]) return;
      seen[k] = 1;
      if (t) out.tickers.push(t); else out.missing.push(raw.slice(0, 32));
    });
    return out;
  }

  /* Inhalt einer Datei → { text } oder { error }. Excel speichert „Unicode-Text“ in UTF-16, eine Arbeitsmappe ist ein ZIP und nicht lesbar. */
  function decode(buffer) {
    var b = new Uint8Array(buffer);
    if (b.length > MAX) return { error: 'The file is too large for a list of tickers.' };
    if (b[0] === 0x50 && b[1] === 0x4B) return { error: 'Excel workbooks can’t be read. Save the sheet as CSV and load that file.' };
    var text = new TextDecoder(b[0] === 0xFF && b[1] === 0xFE ? 'utf-16le' : b[0] === 0xFE && b[1] === 0xFF ? 'utf-16be' : 'utf-8').decode(b);
    if (text.indexOf('\u0000') >= 0) return { error: 'This is not a text or CSV file.' };
    return text.trim() ? { text: text } : { error: 'The file is empty.' };
  }
  function nameOf(file) { return String(file || '').replace(/\.[A-Za-z0-9]{1,5}$/, '').replace(/[_\s]+/g, ' ').trim(); }

  return { read: read, decode: decode, nameOf: nameOf, MAX: MAX };
});
