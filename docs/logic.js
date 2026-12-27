/* Filter-, Sortier- und Formatlogik des Dashboards. Ohne DOM, damit sie sich separat testen lässt. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ScreenerLogic = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DEFAULT_FILTER = {
    q: '', liste: '', region: '', land: '', sector: '', signals: [], sigMode: 'any', onlyNew: false, minSig: null,
    fvMethod: 'fv', minUpside: null, minQuality: null, peYear: 1, maxPe: null, minPeg: null, maxPeg: null, minRule40: null, minMagic12: null,
    maxRsiW: null, below200: null, below50: null, below100: null, completeOnly: false,
    rules: [], ruleMode: 'any', days: 10, growth: false, ranges: {}, net: null, netMode: 'min', netCut: 85
  };

  /* Kennzahlen, die sich eingrenzen lassen: [Schlüssel, Name, Gruppe, Einheit, Schrittweite, Vorschlag von, Vorschlag bis, Besonderheiten].
     lo und hi nennen das ältere Feld des Filters, das diese Grenze schon immer führt; alle anderen Grenzen stehen in filter.ranges. So bleiben alte
     Lesezeichen und gespeicherte Filter gültig. pos: Ein negativer Wert ist hier nicht günstig, sondern ein Verlust, und erfüllt keine Grenze.
     under: Name des Durchschnitts für „30 % unter …“, scale: Die Daten führen den Wert in dieser Größenordnung. */
  var METRICS = [
    ['quality', 'Quality score', 'Quality', '', 1, 7, null, { lo: 'minQuality' }],
    ['exp_ret', 'Expected return', 'Quality', '%', 1, 10, null],
    ['upside', 'Distance to fair value', 'Valuation', '%', 5, 20, null, { lo: 'minUpside' }],
    ['fpe_sel', 'Forward P/E', 'Valuation', '', 1, null, 15, { hi: 'maxPe', pos: 1 }],
    ['pe_ttm', 'Trailing P/E', 'Valuation', '', 1, null, 15, { pos: 1 }],
    ['peg', 'PEG ratio', 'Valuation', '', 0.1, null, 1, { lo: 'minPeg', hi: 'maxPeg' }],
    ['ev_ebit', 'EV/EBIT', 'Valuation', '', 1, null, 12, { pos: 1 }],
    ['p_ocf', 'Price to operating cash flow', 'Valuation', '', 1, null, 10, { pos: 1 }],
    ['p_fcf', 'Price to free cash flow', 'Valuation', '', 1, null, 15, { pos: 1 }],
    ['fcf_yield', 'Cash flow yield', 'Valuation', '%', 0.5, 6, null],
    ['tgt_upside', 'Distance to price target', 'Valuation', '%', 5, 20, null],
    ['rev_fc', 'Expected revenue growth', 'Growth', '%', 1, 8, null],
    ['eps_fc', 'Expected EPS growth', 'Growth', '%', 1, 10, null],
    ['fc_min', 'Expected growth, weakest year', 'Growth', '%', 1, 10, null],
    ['rev_cagr', 'Past revenue growth', 'Growth', '%', 1, 8, null],
    ['ebit_cagr', 'Past EBIT growth', 'Growth', '%', 1, 8, null],
    ['rule40', 'Rule of 40', 'Growth', '', 5, 40, null, { lo: 'minRule40' }],
    ['roce', 'ROCE', 'Profitability', '%', 1, 15, null],
    ['roe', 'Return on equity', 'Profitability', '%', 1, 15, null],
    ['roic', 'ROIC', 'Profitability', '%', 1, 12, null],
    ['roa', 'Return on assets', 'Profitability', '%', 1, 6, null],
    ['m_ebit', 'EBIT margin', 'Profitability', '%', 1, 15, null],
    ['m_ni', 'Net margin', 'Profitability', '%', 1, 10, null],
    ['m_fcf', 'Free cash flow margin', 'Profitability', '%', 1, 10, null],
    ['nd_ebit', 'Net debt to EBIT', 'Balance sheet', '', 0.5, null, 2],
    ['debt_eq', 'Debt-to-equity ratio', 'Balance sheet', '%', 10, null, 100],
    ['eq_ratio', 'Equity ratio', 'Balance sheet', '%', 5, 40, null],
    ['div_yield', 'Dividend yield', 'Payout', '%', 0.5, 3, null],
    ['payout', 'Payout ratio', 'Payout', '%', 5, null, 70],
    ['div_cagr5', 'Dividend growth', 'Payout', '%', 1, 5, null],
    ['div_streak', 'Consecutive increases', 'Payout', 'years', 1, 5, null],
    ['bb_yield', 'Buyback yield', 'Payout', '%', 0.5, 2, null],
    ['pay_yield', 'Shareholder yield', 'Payout', '%', 0.5, 4, null],
    ['magic12', 'Magic Number 12', 'Payout', '', 1, 12, null, { lo: 'minMagic12' }],
    ['sh_chg5', 'Change in share count', 'Payout', '%', 1, null, 0],
    ['rsi_w', 'Weekly RSI', 'Price and technicals', '', 1, null, 30, { hi: 'maxRsiW' }],
    ['rsi_d', 'Daily RSI', 'Price and technicals', '', 1, null, 30],
    ['sma200w_dist', 'Distance to the 200-week average', 'Price and technicals', '%', 5, null, -20, { hi: 'below200', under: '200-week average' }],
    ['sma50w_dist', 'Distance to the 50-week average', 'Price and technicals', '%', 5, null, -20, { hi: 'below50', under: '50-week average' }],
    ['sma100d_dist', 'Distance to the 100-day average', 'Price and technicals', '%', 5, null, -20, { hi: 'below100', under: '100-day average' }],
    ['hi52_dist', 'Distance to the 52-week high', 'Price and technicals', '%', 5, null, -30, { under: '52-week high' }],
    ['lo52_dist', 'Distance to the 52-week low', 'Price and technicals', '%', 5, null, 10],
    ['chg_1d', 'Change from the previous day', 'Price and technicals', '%', 1, null, -5],
    ['chg_1m', 'Change over one month', 'Price and technicals', '%', 5, null, -15],
    ['chg_1y', 'Change over one year', 'Price and technicals', '%', 5, null, -30],
    ['mcap_usd', 'Market cap', 'Size', '$bn', 1, 1, null, { scale: 1e9 }],
    ['rec_mean', 'Analyst recommendation', 'Size', '', 0.1, null, 2]
  ].map(function (m) {
    var x = m[7] || {};
    return { key: m[0], name: m[1], group: m[2], unit: m[3], step: m[4], start: [m[5], m[6]], lo: x.lo || '', hi: x.hi || '', pos: !!x.pos, under: x.under || '', scale: x.scale || 1 };
  });
  var METRIC = Object.create(null);
  METRICS.forEach(function (m) { METRIC[m.key] = m; });

  var FV_METHODS = [
    ['fv', 'Median of all methods'], ['fv_pe', 'Net income'], ['fv_ebit', 'EBIT'],
    ['fv_ocf', 'Operating cash flow'], ['fv_fcf', 'Free cash flow'], ['fv_dcf', 'DCF']
  ];

  /* Regionen und Länder der Börse (ISO-Kürzel), wie sie die Aktienliste führt. */
  var REGIONS = [
    ['North America', ['US', 'CA']],
    ['Europe', ['GB', 'FR', 'DE', 'CH', 'NL', 'SE', 'DK', 'ES', 'IT', 'FI', 'NO', 'BE', 'AT', 'IE', 'PT', 'PL', 'GR', 'HU', 'CZ', 'RO', 'IS', 'LU']],
    ['Japan', ['JP']],
    ['China and Hong Kong', ['CN', 'HK']],
    ['Asia-Pacific', ['IN', 'KR', 'TW', 'AU', 'SG', 'MY', 'TH', 'ID', 'PH', 'NZ', 'VN', 'PK']],
    ['Latin America', ['BR', 'MX', 'CL', 'CO']],
    ['Middle East and Africa', ['SA', 'AE', 'QA', 'KW', 'IL', 'TR', 'ZA', 'EG']]
  ];
  var COUNTRY = {
    US: 'USA', CA: 'Canada', GB: 'United Kingdom', FR: 'France', DE: 'Germany', CH: 'Switzerland', NL: 'Netherlands', SE: 'Sweden',
    DK: 'Denmark', ES: 'Spain', IT: 'Italy', FI: 'Finland', NO: 'Norway', BE: 'Belgium', AT: 'Austria', IE: 'Ireland', PT: 'Portugal',
    PL: 'Poland', GR: 'Greece', HU: 'Hungary', CZ: 'Czechia', RO: 'Romania', IS: 'Iceland', LU: 'Luxembourg', JP: 'Japan', CN: 'China',
    HK: 'Hong Kong', IN: 'India', KR: 'South Korea', TW: 'Taiwan', AU: 'Australia', SG: 'Singapore', MY: 'Malaysia', TH: 'Thailand', ID: 'Indonesia',
    PH: 'Philippines', NZ: 'New Zealand', VN: 'Vietnam', PK: 'Pakistan', BR: 'Brazil', MX: 'Mexico', CL: 'Chile', CO: 'Colombia',
    SA: 'Saudi Arabia', AE: 'United Arab Emirates', QA: 'Qatar', KW: 'Kuwait', IL: 'Israel', TR: 'Turkey', ZA: 'South Africa', EG: 'Egypt'
  };
  /* So hießen die Regionen, bevor das Dashboard englisch wurde: Alte Links und gespeicherte Suchen gelten weiter. */
  var OLD_REGION = { Nordamerika: 'North America', Europa: 'Europe', 'China und Hongkong': 'China and Hong Kong', 'Asien-Pazifik': 'Asia-Pacific',
    Lateinamerika: 'Latin America', 'Naher Osten und Afrika': 'Middle East and Africa', 'Übrige': 'Other' };
  var REGION_OF = {};
  REGIONS.forEach(function (r) { r[1].forEach(function (c) { REGION_OF[c] = r[0]; }); });
  function ctryOf(row) { return row.ctry || 'US'; }
  function regionOf(row) { return REGION_OF[ctryOf(row)] || 'Other'; }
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
  var CUR_WORD = { GBp: 'pence', GBX: 'pence', ZAc: 'rand cents', ZAC: 'rand cents', ILA: 'agorot', KWF: 'fils' };
  function curWord(row) { return CUR_WORD[row.cur] || curOf(row) || 'price currency'; }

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

  /* Grenzen einer Kennzahl lesen und setzen, gleich in welchem Feld sie stehen: [von, bis], null = offen.
     Die älteren Felder below200, below50 und below100 zählen in die andere Richtung: 30 heißt mindestens 30 % darunter, also höchstens −30 %. */
  function rangeOf(f, key) {
    var m = METRIC[key], r = f.ranges[key] || [null, null], lo = m.lo ? f[m.lo] : null, hi = m.hi ? f[m.hi] : null;
    if (hi !== null && m.under) hi = -hi || 0;                                     /* aus −0 wird 0 */
    return [lo === null ? r[0] : lo, hi === null ? r[1] : hi];
  }
  function setRange(f, key, lo, hi) {
    var m = METRIC[key], r = [num(lo), num(hi)];
    if (m.lo) { f[m.lo] = r[0]; r[0] = null; }
    if (m.hi) {
      var old = r[1] !== null && m.under ? (r[1] <= 0 ? -r[1] || 0 : null) : r[1];   /* „höchstens 10 % darüber“ kennt das alte Feld nicht */
      f[m.hi] = old;
      if (old !== null) r[1] = null;
    }
    if (r[0] === null && r[1] === null) delete f.ranges[key]; else f.ranges[key] = r;
    return f;
  }
  /* Alle Kennzahlen mit mindestens einer Grenze, in der Reihenfolge der Tabelle. */
  function rangesOf(f) {
    return METRICS.map(function (m) { var r = rangeOf(f, m.key); return { key: m.key, lo: r[0], hi: r[1] }; }).filter(function (r) { return r.lo !== null || r.hi !== null; });
  }
  function inRange(row, key, r, f) {
    var m = METRIC[key], v = m ? num(value(row, key, f)) : null;
    if (v === null || (m.pos && v <= 0)) return false;
    v /= m.scale;
    return (r[0] === null || v >= r[0]) && (r[1] === null || v <= r[1]);
  }

  /* ── Spinnennetz als Filter ──
     net: je Achse (AXES) ein Prozentrang oder null = diese Achse ist egal. „min“: auf jeder gesetzten Achse mindestens dieser Rang.
     „like“: Aktien mit ähnlichem Profil. Die Übereinstimmung ist 100 minus der mittlere (quadratische) Abstand der Ränge. */
  function netSet(net) { return !!net && net.some(function (v) { return v !== null; }); }
  function netScore(row, net) {
    var sum = 0, n = 0;
    for (var i = 0; i < AXES.length; i++) {
      if (net[i] === null) continue;
      var v = AXES[i].rank(row);
      if (v === null) return null;                                                 /* ohne Wert auf einer gefragten Achse ist kein Vergleich möglich */
      sum += (v - net[i]) * (v - net[i]); n++;
    }
    return n ? 100 - Math.sqrt(sum / n) : null;
  }
  function netMatches(row, net, mode, cut) {
    if (mode === 'like') { var s = netScore(row, net); return s !== null && s >= cut; }
    for (var i = 0; i < AXES.length; i++) {
      if (net[i] === null) continue;
      var v = AXES[i].rank(row);
      if (v === null || v < net[i]) return false;
    }
    return true;
  }
  /* Auslöser der gewählten Regeln innerhalb des Zeitfensters. row.hits hängt die Seite aus hits.json an: [{ key, ago, date, since }]. */
  function ruleHits(row, f) {
    return (row.hits || []).filter(function (h) { return h.ago < f.days && f.rules.indexOf(h.key) >= 0; });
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
    if (f.growth && row.fc_up !== 1) return false;                                 /* fehlt eine Schätzung, ist das Wachstum nicht belegt */
    for (var key in f.ranges) if (!inRange(row, key, f.ranges[key], f)) return false;
    if (netSet(f.net) && !netMatches(row, f.net, f.netMode, f.netCut)) return false;
    if (f.rules.length) {
      var got = Object.create(null), count = 0;
      ruleHits(row, f).forEach(function (h) { if (!got[h.key]) { got[h.key] = 1; count++; } });
      if (f.ruleMode === 'all' ? count < f.rules.length : count === 0) return false;
    }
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
      if (k === 'sigMode' || k === 'fvMethod' || k === 'peYear' || k === 'ruleMode' || k === 'days' || k === 'netMode' || k === 'netCut') return;
      var v = f[k], d = DEFAULT_FILTER[k];
      if (k === 'ranges') { n += Object.keys(v).length; return; }
      if (k === 'net') { if (netSet(v)) n++; return; }
      if (Array.isArray(d) ? v.length > 0 : v !== d) n++;
    });
    return n;
  }

  /* Zustand in der Adresszeile, damit sich eine Filterung als Lesezeichen speichern lässt. */
  var NUM_KEYS = ['minSig', 'minUpside', 'minQuality', 'maxPe', 'minPeg', 'maxPeg', 'minRule40', 'minMagic12', 'maxRsiW', 'below200', 'below50', 'below100'];

  /* Schlüssel, die ältere Fassungen dieses Programms nicht kennen und beim Speichern wegwerfen (siehe account.js). */
  var NEW_KEYS = ['regeln', 'regelart', 'tage', 'prognose', 'werte', 'netz', 'netzart', 'netzab'];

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
    if (f.rules.length) {
      add('regeln', f.rules.join(','));
      if (f.ruleMode !== 'any') add('regelart', 'alle');
      if (f.days !== DEFAULT_FILTER.days) add('tage', f.days);
    }
    if (f.growth) add('prognose', 1);
    var limits = METRICS.filter(function (m) { return f.ranges[m.key]; });
    if (limits.length) add('werte', limits.map(function (m) { return m.key + ':' + f.ranges[m.key].map(function (x) { return x === null ? '' : x; }).join(':'); }).join(','));
    if (netSet(f.net)) {
      add('netz', f.net.map(function (v) { return v === null ? '' : v; }).join(','));
      if (f.netMode === 'like') { add('netzart', 'aehnlich'); if (f.netCut !== DEFAULT_FILTER.netCut) add('netzab', f.netCut); }
    }
    if (s.search) add('suche', s.search);     /* gewählte Kandidaten-Suche */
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
      else if (k === 'region') f.region = OLD_REGION[v] || v;
      else if (k === 'land') f.land = v;
      else if (k === 'sector') f.sector = v;
      else if (k === 'sig') f.signals = v.split(',').filter(Boolean);
      else if (k === 'mode') f.sigMode = v === 'all' ? 'all' : 'any';
      else if (k === 'neu') f.onlyNew = true;
      else if (k === 'voll') f.completeOnly = true;
      else if (k === 'fvm') { if (FV_METHODS.some(function (m) { return m[0] === v; })) f.fvMethod = v; }
      else if (k === 'jahr') { var y = parseInt(v, 10); if (y >= 1 && y <= 5) f.peYear = y; }
      else if (NUM_KEYS.indexOf(k) >= 0) { var n = parseFloat(v); if (isFinite(n)) f[k] = n; }
      else if (k === 'regeln') f.rules = v.split(',').filter(function (r, j, all) { return /^[a-z0-9_]{1,40}$/.test(r) && all.indexOf(r) === j; }).slice(0, 60);
      else if (k === 'regelart') f.ruleMode = v === 'alle' ? 'all' : 'any';
      else if (k === 'tage') { var t = parseInt(v, 10); if (t >= 1 && t <= 30) f.days = t; }
      else if (k === 'prognose') f.growth = true;
      else if (k === 'werte') v.split(',').forEach(function (part) {
        var p = part.split(':'), lo = parseFloat(p[1]), hi = parseFloat(p[2]);
        if (METRIC[p[0]] && (isFinite(lo) || isFinite(hi))) f.ranges[p[0]] = [isFinite(lo) ? lo : null, isFinite(hi) ? hi : null];
      });
      else if (k === 'netz') {
        var net = v.split(',').slice(0, AXES.length).map(function (x) { var y = parseInt(x, 10); return y >= 0 && y <= 100 ? y : null; });
        while (net.length < AXES.length) net.push(null);
        f.net = netSet(net) ? net : null;
      }
      else if (k === 'netzart') f.netMode = v === 'aehnlich' ? 'like' : 'min';
      else if (k === 'netzab') { var cut = parseInt(v, 10); if (cut >= 50 && cut <= 99) f.netCut = cut; }
      else if (k === 'suche') { if (/^[a-z0-9]{1,24}$/.test(v)) s.search = v; }
      else if (k === 'wl') { if (/^[a-z0-9]{1,24}$/.test(v)) s.watch = v; }     /* fehlt der Schlüssel, bleibt der Zustand ohne watch */
      else if (k === 'ansicht') s.view = v;
      else if (k === 'sort') { var p = v.split(':'); s.sortKey = p[0] || null; s.sortDir = p[1] === 'asc' ? 'asc' : 'desc'; }
    });
    return s;
  }

  /* Teilt die Kurzschrift in das, was ältere Fassungen verstehen, und das, was sie wegwerfen: { old, ext }. */
  function splitState(text) {
    var old = [], ext = [];
    String(text || '').split('&').forEach(function (p) { if (p) (NEW_KEYS.indexOf(p.split('=')[0]) >= 0 ? ext : old).push(p); });
    return { old: old.join('&'), ext: ext.join('&') };
  }

  /* Zahlen im englischen Format. Fehlende Werte als Halbgeviertstrich. */
  function fmt(x, digits) {
    var v = num(x);
    if (v === null) return '–';
    var d = digits === undefined ? 1 : digits;
    return v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  }
  function fmtPct(x, digits, signed) {
    var v = num(x);
    if (v === null) return '–';
    var s = fmt(v, digits === undefined ? 1 : digits);
    return (signed && v > 0 ? '+' : '') + s + '%';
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
    if (a >= 1e12) return fmt(v / 1e12, 2) + 'tn';
    if (a >= 1e9) return fmt(v / 1e9, 1) + 'bn';
    if (a >= 1e6) return fmt(v / 1e6, 0) + 'm';
    return fmt(v, 0);
  }
  /* Betrag mit Währung: Zeichen stehen davor ($187.50), Kürzel und Pence dahinter (1,250 CHF, 843 p). */
  function money(text, cur) {
    if (!cur || text === '–') return text;
    return /^[$€£¥]$/.test(cur) ? text.replace(/^[-−]?/, function (sign) { return sign + cur; }) : text + '\u00a0' + cur;
  }
  /* Einheit einer Achse: „$bn“, „bn CHF“ */
  function moneyUnit(name, cur) { return /^[$€£¥]$/.test(cur) ? cur + name : name + (name && cur ? ' ' : '') + cur; }
  /* 2026-12-27 → 27 Dec 2026: Der ausgeschriebene Monat ist in jedem Land eindeutig. */
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function fmtDate(iso, short) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
    return m && MONTHS[m[2] - 1] ? Number(m[3]) + ' ' + MONTHS[m[2] - 1] + (short ? '' : ' ' + m[1]) : '';
  }
  function ageText(age, weekly) {
    if (age === null || age === undefined) return '';
    if (weekly) return age === 0 ? 'in the current week' : age === 1 ? 'in the previous week' : age + ' weeks ago';
    return age === 0 ? 'on the last trading day' : age === 1 ? '1 trading day ago' : age + ' trading days ago';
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
    if (withData(own) >= PEER_MIN) return { basis: 'Industry', name: row.peer, rows: own };
    var sec = row.sector ? rows.filter(function (r) { return r !== row && r.sector === row.sector; }) : [];
    if (withData(sec) >= PEER_MIN) return { basis: 'Sector', name: row.sector, rows: sec };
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
    { key: 'ax_val', name: 'Valuation', rank: function (r) { return num(r.rk_val); } },
    { key: 'ax_grf', name: 'Expected growth', lines: ['Expected', 'growth'], rank: function (r) { return num(r.rk_grf); } },
    { key: 'ax_gr', name: 'Past growth', lines: ['Past', 'growth'], rank: function (r) { return num(r.rk_gr); } },
    { key: 'ax_prof', name: 'Profitability', rank: profitRank },
    { key: 'ax_bal', name: 'Balance sheet', lines: ['Balance', 'sheet'], rank: function (r) { return num(r.rk_bal); } },
    { key: 'ax_pay', name: 'Payout', rank: function (r) { return num(r.rk_pay); } }
  ];
  function radarValues(row) { return AXES.map(function (a) { return a.rank(row); }); }
  function radarMedian(rows) { return AXES.map(function (a) { var m = medianOf(rows, a.rank, 5); return m === null ? null : Math.round(m); }); }

  /* Stärken und Risiken nach festen Schwellen. Rückgabe: { plus: [Text], minus: [Text] }, je höchstens fünf. */
  function takeaways(r, peer) {
    var plus = [], minus = [], fin = r.sector === 'Financials';
    function p(v, d) { return fmtPct(v, d === undefined ? 0 : d); }
    var up = num(r.upside), g = num(r.eps_fc), nd = num(r.nd_ebit), q = num(r.quality), ret = fin ? num(r.roe) : (num(r.roce) !== null ? num(r.roce) : num(r.roe));
    var retName = fin || num(r.roce) === null ? 'Return on equity' : 'ROCE', pm = peer || {};
    if (up !== null && (r.fv_n || 0) >= 2) {
      if (up >= 20) plus.push('Fair value ' + p(up) + ' above the price (median of ' + r.fv_n + ' methods)');
      else if (up <= -20) minus.push('Fair value ' + p(-up) + ' below the price (median of ' + r.fv_n + ' methods)');
    }
    if (g !== null) {
      if (g >= 10) plus.push('Earnings per share expected to grow by ' + p(g) + ' per year');
      else if (g < 0) minus.push('Earnings per share expected to shrink (' + fmtPct(g, 0, true) + ' per year)');
    }
    if (ret !== null) {
      var branch = num(pm[retName === 'ROCE' ? 'roce' : 'roe']) !== null ? ', industry ' + p(pm[retName === 'ROCE' ? 'roce' : 'roe']) : '';
      if (ret >= 15) plus.push(retName + ' ' + p(ret) + branch);
      else if (ret < 8) minus.push('Low return on capital: ' + retName + ' ' + p(ret) + branch);
    }
    if (nd !== null && !fin) {
      if (nd <= 0) plus.push('More cash than debt');
      else if (nd <= 1) plus.push('Hardly any debt: net debt is ' + fmt(nd) + ' times EBIT');
      else if (nd > 4) minus.push('High debt: net debt is ' + fmt(nd) + ' times EBIT');
    }
    if (q !== null) {
      if (q >= 7) plus.push('Quality score ' + q + ' of 10');
      else if (q <= 3 && (r.q_n || 0) >= 8) minus.push('Quality score only ' + q + ' of 10');
    }
    if (num(r.div_streak) !== null && r.div_streak >= 5) plus.push('Dividend raised ' + r.div_streak + ' years in a row');
    if (num(r.payout) !== null && r.payout > 100) minus.push('Dividend higher than earnings (payout ratio ' + p(r.payout) + ')');
    var pe = num(r.fpe1), ppe = num(pm.fpe1);
    if (pe !== null && pe > 0 && ppe !== null && ppe > 0) {
      if (pe <= ppe * 0.8) plus.push('Forward P/E ' + fmt(pe) + ', industry ' + fmt(ppe));
      else if (pe >= ppe * 1.5) minus.push('Forward P/E ' + fmt(pe) + ', industry ' + fmt(ppe));
    }
    if (num(r.sh_chg5) !== null && r.sh_chg5 >= 5) minus.push('Share count up ' + p(r.sh_chg5) + ' in five years (dilution)');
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
    fmt: fmt, fmtPct: fmtPct, fmtPrice: fmtPrice, fmtBig: fmtBig, money: money, moneyUnit: moneyUnit, fmtDate: fmtDate, ageText: ageText, toCsv: toCsv,
    REGIONS: REGIONS, regionOf: regionOf, ctryOf: ctryOf, countryName: countryName, curSym: curSym, curOf: curOf, curWord: curWord,
    unpack: unpack, fileKey: fileKey, yahooSymbol: yahooSymbol, tvSymbol: tvSymbol,
    median: median, medianOf: medianOf, peersOf: peersOf, largest: largest, AXES: AXES, radarValues: radarValues, radarMedian: radarMedian,
    takeaways: takeaways, PEER_MIN: PEER_MIN,
    METRICS: METRICS, METRIC: METRIC, rangeOf: rangeOf, setRange: setRange, rangesOf: rangesOf,
    netSet: netSet, netScore: netScore, ruleHits: ruleHits, splitState: splitState
  };
});
