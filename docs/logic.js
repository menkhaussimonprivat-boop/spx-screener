/* Filter-, Sortier- und Formatlogik des Dashboards. Ohne DOM, damit sie sich separat testen lässt. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ScreenerLogic = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DEFAULT_FILTER = {
    q: '', sector: '', signals: [], sigMode: 'any', onlyNew: false, minSig: null,
    fvMethod: 'fv', minUpside: null, minQuality: null, peYear: 1, maxPe: null,
    maxRsiW: null, below200: null, below50: null, below100: null, completeOnly: false
  };

  var FV_METHODS = [
    ['fv', 'Median aller Methoden'], ['fv_pe', 'Gewinn'], ['fv_ebit', 'EBIT'],
    ['fv_ocf', 'Operativer Cashflow'], ['fv_fcf', 'Free Cashflow'], ['fv_dcf', 'DCF']
  ];

  function num(x) { return typeof x === 'number' && isFinite(x) ? x : null; }

  /* Abstand zum Fair Value in Prozent für die gewählte Methode (positiv = Kurs liegt darunter). */
  function upsideFor(row, method) {
    var fv = num(row[method || 'fv']), p = num(row.price);
    if (fv === null || p === null || p <= 0 || fv <= 0) return null;
    return (fv / p - 1) * 100;
  }

  function value(row, key, f) {
    if (key === 'upside') return upsideFor(row, f && f.fvMethod);
    if (key === 'fpe_sel') return num(row['fpe' + ((f && f.peYear) || 1)]);
    if (key === 'new_n') return (row.new_sig || []).length;
    var v = row[key];
    return v === undefined ? null : v;
  }

  function matches(row, f) {
    if (f.q) {
      var q = f.q.trim().toLowerCase();
      if (q && String(row.ticker).toLowerCase().indexOf(q) < 0 && String(row.name || '').toLowerCase().indexOf(q) < 0) return false;
    }
    if (f.sector && row.sector !== f.sector) return false;
    var sig = row.signals || [];
    if (f.signals && f.signals.length) {
      var hit = 0;
      for (var i = 0; i < f.signals.length; i++) if (sig.indexOf(f.signals[i]) >= 0) hit++;
      if (f.sigMode === 'all' ? hit < f.signals.length : hit === 0) return false;
    }
    if (f.onlyNew && !(row.new_sig && row.new_sig.length)) return false;
    if (f.minSig !== null && sig.length < f.minSig) return false;
    if (f.minUpside !== null) {
      var up = upsideFor(row, f.fvMethod);
      if (up === null || up < f.minUpside) return false;
    }
    if (f.minQuality !== null && (num(row.quality) === null || row.quality < f.minQuality)) return false;
    if (f.maxPe !== null) {
      var pe = num(row['fpe' + (f.peYear || 1)]);
      if (pe === null || pe <= 0 || pe > f.maxPe) return false;
    }
    if (f.maxRsiW !== null && (num(row.rsi_w) === null || row.rsi_w > f.maxRsiW)) return false;
    if (f.below200 !== null && (num(row.sma200w_dist) === null || row.sma200w_dist > -f.below200)) return false;
    if (f.below50 !== null && (num(row.sma50w_dist) === null || row.sma50w_dist > -f.below50)) return false;
    if (f.below100 !== null && (num(row.sma100d_dist) === null || row.sma100d_dist > -f.below100)) return false;
    if (f.completeOnly && !(row.q_n === 10 && (row.fv_n || 0) >= 3)) return false;
    return true;
  }

  /* Sortiert eine Kopie. Fehlende Werte stehen immer am Ende, egal in welcher Richtung. */
  function sortRows(rows, key, dir, f) {
    var sign = dir === 'asc' ? 1 : -1;
    return rows.slice().sort(function (a, b) {
      var x = value(a, key, f), y = value(b, key, f);
      var xn = x === null || x === undefined, yn = y === null || y === undefined;
      if (xn && yn) return String(a.ticker).localeCompare(String(b.ticker));
      if (xn) return 1;
      if (yn) return -1;
      if (typeof x === 'string' || typeof y === 'string') {
        var c = String(x).localeCompare(String(y), 'de');
        return c !== 0 ? sign * c : String(a.ticker).localeCompare(String(b.ticker));
      }
      return x === y ? String(a.ticker).localeCompare(String(b.ticker)) : sign * (x - y);
    });
  }

  function activeCount(f) {
    var n = 0;
    Object.keys(DEFAULT_FILTER).forEach(function (k) {
      if (k === 'sigMode' || k === 'fvMethod' || k === 'peYear') return;
      var v = f[k], d = DEFAULT_FILTER[k];
      if (Array.isArray(d) ? v.length > 0 : v !== d) n++;
    });
    return n;
  }

  /* Zustand in der Adresszeile, damit sich eine Filterung als Lesezeichen speichern lässt. */
  var NUM_KEYS = ['minSig', 'minUpside', 'minQuality', 'maxPe', 'maxRsiW', 'below200', 'below50', 'below100'];

  function encodeState(s) {
    var f = s.filter, out = [];
    function add(k, v) { out.push(k + '=' + encodeURIComponent(v)); }
    if (f.q) add('q', f.q);
    if (f.sector) add('sector', f.sector);
    if (f.signals.length) add('sig', f.signals.join(','));
    if (f.sigMode !== 'any') add('mode', f.sigMode);
    if (f.onlyNew) add('neu', 1);
    if (f.completeOnly) add('voll', 1);
    if (f.fvMethod !== 'fv') add('fvm', f.fvMethod);
    if (f.peYear !== 1) add('jahr', f.peYear);
    NUM_KEYS.forEach(function (k) { if (f[k] !== null) add(k, f[k]); });
    if (s.view && s.view !== 'signale') add('ansicht', s.view);
    if (s.sortKey) add('sort', s.sortKey + ':' + (s.sortDir || 'desc'));
    return out.join('&');
  }

  function decodeState(hash) {
    var f = JSON.parse(JSON.stringify(DEFAULT_FILTER));
    var s = { filter: f, view: 'signale', sortKey: null, sortDir: 'desc' };
    String(hash || '').replace(/^#/, '').split('&').forEach(function (part) {
      if (!part) return;
      var i = part.indexOf('='), k = i < 0 ? part : part.slice(0, i), v = '';
      try { v = decodeURIComponent(i < 0 ? '' : part.slice(i + 1)); } catch (e) { return; }
      if (k === 'q') f.q = v;
      else if (k === 'sector') f.sector = v;
      else if (k === 'sig') f.signals = v.split(',').filter(Boolean);
      else if (k === 'mode') f.sigMode = v === 'all' ? 'all' : 'any';
      else if (k === 'neu') f.onlyNew = true;
      else if (k === 'voll') f.completeOnly = true;
      else if (k === 'fvm') { if (FV_METHODS.some(function (m) { return m[0] === v; })) f.fvMethod = v; }
      else if (k === 'jahr') { var y = parseInt(v, 10); if (y >= 1 && y <= 5) f.peYear = y; }
      else if (NUM_KEYS.indexOf(k) >= 0) { var n = parseFloat(v); if (isFinite(n)) f[k] = n; }
      else if (k === 'ansicht') s.view = v;
      else if (k === 'sort') { var p = v.split(':'); s.sortKey = p[0] || null; s.sortDir = p[1] === 'asc' ? 'asc' : 'desc'; }
    });
    return s;
  }

  /* Zahlen im deutschen Format. Fehlende Werte als Halbgeviertstrich. */
  function fmt(x, digits) {
    var v = num(x);
    if (v === null) return '–';
    var d = digits === undefined ? 1 : digits;
    return v.toLocaleString('de-AT', { minimumFractionDigits: d, maximumFractionDigits: d });
  }
  function fmtPct(x, digits, signed) {
    var v = num(x);
    if (v === null) return '–';
    var s = fmt(v, digits === undefined ? 1 : digits);
    return (signed && v > 0 ? '+' : '') + s + ' %';
  }
  function fmtPrice(x) {
    var v = num(x);
    if (v === null) return '–';
    return fmt(v, v >= 1000 ? 0 : 2);
  }
  function fmtBig(x) {
    var v = num(x);
    if (v === null) return '–';
    var a = Math.abs(v);
    if (a >= 1e12) return fmt(v / 1e12, 2) + ' Bio.';
    if (a >= 1e9) return fmt(v / 1e9, 1) + ' Mrd.';
    if (a >= 1e6) return fmt(v / 1e6, 0) + ' Mio.';
    return fmt(v, 0);
  }
  function ageText(age, weekly) {
    if (age === null || age === undefined) return '';
    if (weekly) return age === 0 ? 'in der laufenden Woche' : age === 1 ? 'in der Vorwoche' : 'vor ' + age + ' Wochen';
    return age === 0 ? 'am letzten Handelstag' : age === 1 ? 'vor 1 Handelstag' : 'vor ' + age + ' Handelstagen';
  }

  function toCsv(rows, columns) {
    function cell(v) {
      if (v === null || v === undefined) return '';
      if (Array.isArray(v)) v = v.join(';');
      else if (typeof v === 'object') v = JSON.stringify(v);
      v = String(v);
      return /[",\n;]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
    }
    var lines = [columns.join(',')];
    rows.forEach(function (r) { lines.push(columns.map(function (c) { return cell(r[c]); }).join(',')); });
    return lines.join('\n');
  }

  return {
    DEFAULT_FILTER: DEFAULT_FILTER, FV_METHODS: FV_METHODS, upsideFor: upsideFor, value: value, matches: matches,
    sortRows: sortRows, activeCount: activeCount, encodeState: encodeState, decodeState: decodeState,
    fmt: fmt, fmtPct: fmtPct, fmtPrice: fmtPrice, fmtBig: fmtBig, ageText: ageText, toCsv: toCsv
  };
});
