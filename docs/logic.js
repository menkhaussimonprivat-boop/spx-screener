/* Filter-, Sortier- und Formatlogik des Dashboards. Ohne DOM, damit sie sich separat testen lässt. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ScreenerLogic = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DEFAULT_FILTER = {
    q: '', liste: '', region: '', land: '', sector: '', signals: [], sigMode: 'any', onlyNew: false, minSig: null,
    fvMethod: 'fv', minUpside: null, minQuality: null, peYear: 1, maxPe: null, minPeg: null, maxPeg: null, minRule40: null, minMagic12: null,
    maxRsiW: null, below200: null, below50: null, below100: null, completeOnly: false
  };

  var FV_METHODS = [
    ['fv', 'Median aller Methoden'], ['fv_pe', 'Gewinn'], ['fv_ebit', 'EBIT'],
    ['fv_ocf', 'Operativer Cashflow'], ['fv_fcf', 'Free Cashflow'], ['fv_dcf', 'DCF']
  ];

  /* Regionen und Länder der Börse (ISO-Kürzel), wie sie die Aktienliste führt. */
  var REGIONS = [
    ['Nordamerika', ['US', 'CA']],
    ['Europa', ['GB', 'FR', 'DE', 'CH', 'NL', 'SE', 'DK', 'ES', 'IT', 'FI', 'NO', 'BE', 'AT', 'IE', 'PT', 'PL', 'GR', 'HU', 'CZ', 'RO', 'IS', 'LU']],
    ['Japan', ['JP']],
    ['China und Hongkong', ['CN', 'HK']],
    ['Asien-Pazifik', ['IN', 'KR', 'TW', 'AU', 'SG', 'MY', 'TH', 'ID', 'PH', 'NZ', 'VN', 'PK']],
    ['Lateinamerika', ['BR', 'MX', 'CL', 'CO']],
    ['Naher Osten und Afrika', ['SA', 'AE', 'QA', 'KW', 'IL', 'TR', 'ZA', 'EG']]
  ];
  var COUNTRY = {
    US: 'USA', CA: 'Kanada', GB: 'Großbritannien', FR: 'Frankreich', DE: 'Deutschland', CH: 'Schweiz', NL: 'Niederlande', SE: 'Schweden',
    DK: 'Dänemark', ES: 'Spanien', IT: 'Italien', FI: 'Finnland', NO: 'Norwegen', BE: 'Belgien', AT: 'Österreich', IE: 'Irland', PT: 'Portugal',
    PL: 'Polen', GR: 'Griechenland', HU: 'Ungarn', CZ: 'Tschechien', RO: 'Rumänien', IS: 'Island', LU: 'Luxemburg', JP: 'Japan', CN: 'China',
    HK: 'Hongkong', IN: 'Indien', KR: 'Südkorea', TW: 'Taiwan', AU: 'Australien', SG: 'Singapur', MY: 'Malaysia', TH: 'Thailand', ID: 'Indonesien',
    PH: 'Philippinen', NZ: 'Neuseeland', VN: 'Vietnam', PK: 'Pakistan', BR: 'Brasilien', MX: 'Mexiko', CL: 'Chile', CO: 'Kolumbien',
    SA: 'Saudi-Arabien', AE: 'Vereinigte Arabische Emirate', QA: 'Katar', KW: 'Kuwait', IL: 'Israel', TR: 'Türkei', ZA: 'Südafrika', EG: 'Ägypten'
  };
  var REGION_OF = {};
  REGIONS.forEach(function (r) { r[1].forEach(function (c) { REGION_OF[c] = r[0]; }); });
  function ctryOf(row) { return row.ctry || 'US'; }
  function regionOf(row) { return REGION_OF[ctryOf(row)] || 'Übrige'; }
  function countryName(code) { return COUNTRY[code] || code || ''; }

  /* Währung: Zeichen für die geläufigen, sonst das Kürzel. Londoner Kurse stehen in Pence. */
  var CUR_SYM = { USD: '$', EUR: '€', GBP: '£', GBp: 'p', GBX: 'p', JPY: '¥' };
  function curSym(code) { return code ? (CUR_SYM[code] || code) : ''; }
  function curOf(row, big) {
    var code = big ? (row.cur_m || row.cur) : row.cur;
    if (!code && ctryOf(row) === 'US') code = 'USD';
    return curSym(code);
  }
  /* Ausgeschrieben für Bildunterschriften: »in Pence« liest sich besser als »in p«. */
  var CUR_WORD = { GBp: 'Pence', GBX: 'Pence', ZAc: 'Rand-Cent', ZAC: 'Rand-Cent', ILA: 'Agorot', KWF: 'Fils' };
  function curWord(row) { return CUR_WORD[row.cur] || curOf(row) || 'Kurswährung'; }

  /* latest.json führt die Zeilen als Tabelle (Spaltennamen einmal, dann Werte); ältere Stände als Liste von Objekten. */
  function unpack(data) {
    var rows = (data && data.rows) || [], cols = data && data.cols;
    if (!cols) return rows;
    return rows.map(function (vals) {
      var o = {};
      for (var i = 0; i < cols.length; i++) o[cols[i]] = vals[i] === undefined ? null : vals[i];
      return o;
    });
  }
  /* Dateiname der Zeitreihen einer Aktie: wie symbols.file_key im Python-Teil. */
  function fileKey(ticker) { return String(ticker).replace(/[^A-Za-z0-9.\-]/g, '_').slice(0, 24); }

  /* Kürzel bei Yahoo und bei TradingView. Yahoo hängt die Börse als Endung an, TradingView stellt sie voran. */
  var TV_EXCHANGE = {
    T: 'TSE', DE: 'XETR', PA: 'EURONEXT', AS: 'EURONEXT', BR: 'EURONEXT', LS: 'EURONEXT', IR: 'EURONEXT', MI: 'MIL', MC: 'BME', L: 'LSE', SW: 'SIX',
    ST: 'OMXSTO', CO: 'OMXCOP', HE: 'OMXHEX', IC: 'OMXICE', OL: 'OSL', VI: 'VIE', HK: 'HKEX', SS: 'SSE', SZ: 'SZSE', TW: 'TWSE', TWO: 'TPEX',
    KS: 'KRX', KQ: 'KRX', NS: 'NSE', BO: 'BSE', AX: 'ASX', NZ: 'NZX', SI: 'SGX', KL: 'MYX', BK: 'SET', JK: 'IDX', TO: 'TSX', SA: 'BMFBOVESPA',
    MX: 'BMV', SN: 'BCS', JO: 'JSE', SR: 'TADAWUL', AE: 'DFM', AD: 'ADX', QA: 'QSE', KW: 'KSE', TA: 'TASE', IS: 'BIST', WA: 'GPW', AT: 'ATHEX',
    BD: 'BET', PR: 'PSECZ', RO: 'BVB', VN: 'HOSE', PS: 'PSE', CA: 'EGX'
  };
  function yahooSymbol(ticker) {
    var t = String(ticker), m = /\.([A-Z]{1,3})$/.exec(t);
    return m && TV_EXCHANGE[m[1]] ? t : t.replace('.', '-');        /* US-Aktienklassen: BRK.B heißt bei Yahoo BRK-B */
  }
  function tvSymbol(ticker) {
    var t = String(ticker), m = /^(.*)\.([A-Z]{1,3})$/.exec(t);
    if (!m || !TV_EXCHANGE[m[2]]) return t;
    var code = m[1];
    if (m[2] === 'HK') code = code.replace(/^0+/, '');
    return TV_EXCHANGE[m[2]] + ':' + code.replace(/-/g, '_').replace(/&/g, '_');
  }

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
    if (f.liste && String(row.idx || 'S').indexOf(f.liste) < 0) return false;
    if (f.region && regionOf(row) !== f.region) return false;
    if (f.land && ctryOf(row) !== f.land) return false;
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
    if (f.minRule40 !== null && (num(row.rule40) === null || row.rule40 < f.minRule40)) return false;
    if (f.minMagic12 !== null && (num(row.magic12) === null || row.magic12 < f.minMagic12)) return false;
    if (f.maxPe !== null) {
      var pe = num(row['fpe' + (f.peYear || 1)]);
      if (pe === null || pe <= 0 || pe > f.maxPe) return false;
    }
    if (f.minPeg !== null || f.maxPeg !== null) {       /* ohne PEG erfüllt eine Aktie keine der beiden Grenzen */
      var peg = num(row.peg);
      if (peg === null || (f.minPeg !== null && peg < f.minPeg) || (f.maxPeg !== null && peg > f.maxPeg)) return false;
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
  var NUM_KEYS = ['minSig', 'minUpside', 'minQuality', 'maxPe', 'minPeg', 'maxPeg', 'minRule40', 'minMagic12', 'maxRsiW', 'below200', 'below50', 'below100'];

  function encodeState(s) {
    var f = s.filter, out = [];
    function add(k, v) { out.push(k + '=' + encodeURIComponent(v)); }
    if (f.q) add('q', f.q);
    if (f.liste) add('liste', f.liste);
    if (f.region) add('region', f.region);
    if (f.land) add('land', f.land);
    if (f.sector) add('sector', f.sector);
    if (f.signals.length) add('sig', f.signals.join(','));
    if (f.sigMode !== 'any') add('mode', f.sigMode);
    if (f.onlyNew) add('neu', 1);
    if (f.completeOnly) add('voll', 1);
    if (f.fvMethod !== 'fv') add('fvm', f.fvMethod);
    if (f.peYear !== 1) add('jahr', f.peYear);
    NUM_KEYS.forEach(function (k) { if (f[k] !== null) add(k, f[k]); });
    if (s.watch) add('wl', s.watch);          /* gewählte Watchlist (ihre Kennung gilt nur in diesem Browser) */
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
      else if (k === 'liste') { if (v === 'S' || v === 'W' || v === 'A') f.liste = v; }
      else if (k === 'region') f.region = v;
      else if (k === 'land') f.land = v;
      else if (k === 'sector') f.sector = v;
      else if (k === 'sig') f.signals = v.split(',').filter(Boolean);
      else if (k === 'mode') f.sigMode = v === 'all' ? 'all' : 'any';
      else if (k === 'neu') f.onlyNew = true;
      else if (k === 'voll') f.completeOnly = true;
      else if (k === 'fvm') { if (FV_METHODS.some(function (m) { return m[0] === v; })) f.fvMethod = v; }
      else if (k === 'jahr') { var y = parseInt(v, 10); if (y >= 1 && y <= 5) f.peYear = y; }
      else if (NUM_KEYS.indexOf(k) >= 0) { var n = parseFloat(v); if (isFinite(n)) f[k] = n; }
      else if (k === 'wl') { if (/^[a-z0-9]{1,24}$/.test(v)) s.watch = v; }     /* fehlt der Schlüssel, bleibt der Zustand ohne watch */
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
    return (signed && v > 0 ? '+' : '') + s + '\u00a0%';        // geschütztes Leerzeichen: das Prozentzeichen rutscht nie allein in die nächste Zeile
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

  /* ── Vergleichsgruppe: Aktien derselben Branche, bei zu wenigen der Sektor ── */
  function median(values) {
    var v = values.filter(function (x) { return num(x) !== null; }).sort(function (a, b) { return a - b; }), m = v.length;
    return m ? (m % 2 ? v[(m - 1) / 2] : (v[m / 2 - 1] + v[m / 2]) / 2) : null;
  }
  /* Median einer Kennzahl über Zeilen; null, wenn weniger als `min` Werte vorliegen (ein Median aus zwei Aktien sagt nichts). */
  function medianOf(rows, key, min) {
    var v = [];
    rows.forEach(function (r) { var x = typeof key === 'function' ? key(r) : r[key]; if (num(x) !== null) v.push(x); });
    return v.length >= (min === undefined ? 3 : min) ? median(v) : null;
  }
  var PEER_MIN = 8;
  function peersOf(row, rows) {
    function withData(list) { return list.filter(function (r) { return r.hist_years > 0; }).length; }
    var own = row.peer ? rows.filter(function (r) { return r !== row && r.peer === row.peer; }) : [];
    if (withData(own) >= PEER_MIN) return { basis: 'Branche', name: row.peer, rows: own };
    var sec = row.sector ? rows.filter(function (r) { return r !== row && r.sector === row.sector; }) : [];
    if (withData(sec) >= PEER_MIN) return { basis: 'Sektor', name: row.sector, rows: sec };
    return { basis: null, name: '', rows: [] };
  }
  /* Die größten Aktien der Gruppe nach Gewicht im ETF; ohne Gewicht (nur im S&P 500) nach Börsenwert hintenan. */
  function largest(rows, count) {
    return rows.slice().sort(function (a, b) {
      var wa = num(a.w), wb = num(b.w);
      if (wa !== null || wb !== null) return (wb === null ? -1 : wb) - (wa === null ? -1 : wa);
      return (num(b.mcap) || 0) - (num(a.mcap) || 0);
    }).slice(0, count);
  }
  /* Rang der Rentabilität: ROCE, ersatzweise Eigenkapitalrendite (Banken haben kein ROCE). */
  function profitRank(r) { return num(r.rk_roce) !== null ? r.rk_roce : num(r.rk_roe); }
  var AXES = [
    { key: 'ax_val', name: 'Bewertung', rank: function (r) { return num(r.rk_val); } },
    { key: 'ax_grf', name: 'Wachstum erwartet', lines: ['Wachstum', 'erwartet'], rank: function (r) { return num(r.rk_grf); } },
    { key: 'ax_gr', name: 'Wachstum bisher', lines: ['Wachstum', 'bisher'], rank: function (r) { return num(r.rk_gr); } },
    { key: 'ax_prof', name: 'Rentabilität', rank: profitRank },
    { key: 'ax_bal', name: 'Bilanz', rank: function (r) { return num(r.rk_bal); } },
    { key: 'ax_pay', name: 'Ausschüttung', lines: ['Aus-', 'schüttung'], rank: function (r) { return num(r.rk_pay); } }
  ];
  function radarValues(row) { return AXES.map(function (a) { return a.rank(row); }); }
  function radarMedian(rows) { return AXES.map(function (a) { var m = medianOf(rows, a.rank, 5); return m === null ? null : Math.round(m); }); }

  /* Stärken und Risiken nach festen Schwellen. Rückgabe: { plus: [Text], minus: [Text] }, je höchstens fünf. */
  function takeaways(r, peer) {
    var plus = [], minus = [], fin = r.sector === 'Financials';
    function p(v, d) { return fmtPct(v, d === undefined ? 0 : d); }
    var up = num(r.upside), g = num(r.eps_fc), nd = num(r.nd_ebit), q = num(r.quality), ret = fin ? num(r.roe) : (num(r.roce) !== null ? num(r.roce) : num(r.roe));
    var retName = fin || num(r.roce) === null ? 'Eigenkapitalrendite' : 'ROCE', pm = peer || {};
    if (up !== null && (r.fv_n || 0) >= 2) {
      if (up >= 20) plus.push('Kurs ' + p(up) + ' unter dem Fair Value (Median aus ' + r.fv_n + ' Methoden)');
      else if (up <= -20) minus.push('Kurs ' + p(-up) + ' über dem Fair Value (Median aus ' + r.fv_n + ' Methoden)');
    }
    if (g !== null) {
      if (g >= 10) plus.push('Gewinn je Aktie soll laut Schätzungen um ' + p(g) + ' pro Jahr wachsen');
      else if (g < 0) minus.push('Gewinn je Aktie soll laut Schätzungen sinken (' + fmtPct(g, 0, true) + ' pro Jahr)');
    }
    if (ret !== null) {
      var branch = num(pm[retName === 'ROCE' ? 'roce' : 'roe']) !== null ? ', Branche ' + p(pm[retName === 'ROCE' ? 'roce' : 'roe']) : '';
      if (ret >= 15) plus.push(retName + ' ' + p(ret) + branch);
      else if (ret < 8) minus.push('Niedrige Kapitalrendite: ' + retName + ' ' + p(ret) + branch);
    }
    if (nd !== null && !fin) {
      if (nd <= 0) plus.push('Mehr Liquidität als Schulden');
      else if (nd <= 1) plus.push('Kaum Schulden: Nettoschulden beim ' + fmt(nd) + '-Fachen des EBIT');
      else if (nd > 4) minus.push('Hohe Schulden: Nettoschulden beim ' + fmt(nd) + '-Fachen des EBIT');
    }
    if (q !== null) {
      if (q >= 7) plus.push('Qualitätsscore ' + q + ' von 10');
      else if (q <= 3 && (r.q_n || 0) >= 8) minus.push('Qualitätsscore nur ' + q + ' von 10');
    }
    if (num(r.div_streak) !== null && r.div_streak >= 5) plus.push('Dividende ' + r.div_streak + ' Jahre in Folge erhöht');
    if (num(r.payout) !== null && r.payout > 100) minus.push('Dividende höher als der Gewinn (Ausschüttungsquote ' + p(r.payout) + ')');
    var pe = num(r.fpe1), ppe = num(pm.fpe1);
    if (pe !== null && pe > 0 && ppe !== null && ppe > 0) {
      if (pe <= ppe * 0.8) plus.push('Erwartetes KGV ' + fmt(pe) + ', Branche ' + fmt(ppe));
      else if (pe >= ppe * 1.5) minus.push('Erwartetes KGV ' + fmt(pe) + ', Branche ' + fmt(ppe));
    }
    if (num(r.sh_chg5) !== null && r.sh_chg5 >= 5) minus.push('Aktienzahl in fünf Jahren um ' + p(r.sh_chg5) + ' gestiegen (Verwässerung)');
    return { plus: plus.slice(0, 5), minus: minus.slice(0, 5) };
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
    fmt: fmt, fmtPct: fmtPct, fmtPrice: fmtPrice, fmtBig: fmtBig, ageText: ageText, toCsv: toCsv,
    REGIONS: REGIONS, regionOf: regionOf, ctryOf: ctryOf, countryName: countryName, curSym: curSym, curOf: curOf, curWord: curWord,
    unpack: unpack, fileKey: fileKey, yahooSymbol: yahooSymbol, tvSymbol: tvSymbol,
    median: median, medianOf: medianOf, peersOf: peersOf, largest: largest, AXES: AXES, radarValues: radarValues, radarMedian: radarMedian,
    takeaways: takeaways, PEER_MIN: PEER_MIN
  };
});
