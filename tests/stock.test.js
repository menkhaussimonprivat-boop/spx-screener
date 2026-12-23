/* Aktienseite: das Gerüst als Text. Die Diagramme selbst entstehen erst im Browser. Aufruf: node --test tests/stock.test.js */
const test = require('node:test');
const assert = require('node:assert');
const L = require('../docs/logic.js');

global.self = global;                                             // die Seite hängt ihre Bausteine wie im Browser an »self«
global.ScreenerCharts = require('../docs/charts.js');
global.ScreenerInfo = require('../docs/info.js');
require('../docs/stock.js');
const S = global.ScreenerStock;

const esc = (s) => String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const base = { sector: 'Information Technology', peer: 'Software & Computer Services', ctry: 'US', cur: 'USD', idx: 'SW', hist_years: 10, signals: [], new_sig: [],
  price: 91.11, chg_1d: -1.8, chg_1y: -43, mcap: 95.7e9, pe_ttm: 65.5, pe_med: 40, fpe1: 23, fpe2: 19, fpe3: 15.6, fpe4: 12.9, fpe5: 10.6, eps1: 3.96, eps2: 4.81, eps3: 5.84, eps4: 7.09, eps5: 8.61,
  eps_g: 21.5, eps_g_src: 'Wachstum von Jahr +1 auf +2', ev_ebit: 54.5, ev_ebit_med: 35, p_ocf: 17.6, p_ocf_med: 40, p_fcf: 20.9, p_fcf_med: 50,
  fv: 103.79, fv_n: 5, fv_pe: 55.6, fv_ebit: 57.18, fv_ocf: 207.41, fv_fcf: 217.93, fv_dcf: 103.79, upside: 13.9, quality: 9, q_n: 10,
  q1: 1, q2: 1, q3: 1, q4: 1, q5: 1, q6: 0, q7: 1, q8: 1, q9: 1, q10: 1, rev_cagr: 29.4, rev_fc: 20.4, ebit_cagr: null, eps_fc: 17, nd_ebit: 2.1, ebit_pos: '7/11', ebit_maxdd: 0,
  roe: 15.5, roce: 15.2, roic: 11.4, roa: 7.5, m_ebit: 13.7, m_ni: 13.2, m_fcf: 34.5, fcf_yield: 4.8, exp_ret: 21.8, net_debt: 3.8e9, eq_ratio: 50, debt_eq: 12,
  div_yield: 0, payout: null, div_cagr5: null, div_streak: null, bb_yield: 1.9, pay_yield: 1.9, sh_chg5: 3.4,
  tgt_mean: 154.88, tgt_low: 72, tgt_high: 266, tgt_n: 46, tgt_upside: 70, rec_key: 'strong_buy', rec_mean: 1.4,
  rk_val: 73, rk_grf: 68, rk_gr: 96, rk_roce: 42, rk_roe: 45, rk_bal: 56, rk_pay: 23, rk_q: 83, rk_mom: 3, industry: 'Software - Application', employees: 29187, country: 'United States' };
const row = Object.assign({ ticker: 'NOW', name: 'ServiceNow', w: 0.2 }, base);
const peers = Array.from({ length: 10 }, (_, i) => Object.assign({}, base, { ticker: 'P' + i, name: 'Peer <' + i + '>', w: 1 - i * 0.05, fpe1: 15 + i, roce: 20 + i, roic: 12 + i, rk_val: 40 + i }));
const f = { signals: '<p class="note">Kein Signal aktiv.</p>', notes: '' };
const ctxFor = (rows) => ({ L, META: { n_rows: rows.length }, esc, deDate: (s) => s, rows });

test('die Aktienseite hat alle Abschnitte, und die Sprungleiste kennt sie', () => {
  const html = S.page(row, f, ctxFor([row].concat(peers)));
  S.SECTIONS.forEach((s) => assert.ok(html.includes('<section id="' + s[0] + '"'), 'Abschnitt ' + s[0] + ' fehlt'));
  assert.deepStrictEqual(S.SECTIONS.map((s) => s[1]), ['Überblick', 'Kurs', 'Bewertung', 'Wachstum', 'Rentabilität', 'Bilanz', 'Ausschüttung', 'Vergleich', 'Qualität']);
  const nav = S.nav();
  S.SECTIONS.forEach((s) => assert.ok(nav.includes('data-go="' + s[0] + '"')));
  assert.ok(!/undefined|NaN|\[object/.test(html), 'Platzhalter im Text');
});

test('jede Kennzahl trägt ihren Info-Knopf, keiner ohne Erklärung', () => {
  const html = S.page(row, f, ctxFor([row].concat(peers)));
  const keys = [...html.matchAll(/data-info="([^"]*)"/g)].map((m) => m[1]);
  assert.ok(keys.length >= 85, 'nur ' + keys.length + ' Knöpfe');       // weitere kommen im Browser dazu (Vergleichszeilen aus den Jahresreihen)
  keys.forEach((k) => assert.ok(k && global.ScreenerInfo.TEXT[k], 'Knopf ohne Erklärung: ' + k));
  ['roic', 'roce', 'roe', 'roa', 'fv', 'fpe', 'radar', 'peer', 'takeaways', 'pe_ttm', 'g_rev', 'g_ebit', 'g_ni', 'g_fcf', 'g_eps', 'dps', 'tgt', 'quality', 'm_ebit', 'nd_ebit', 'pay_yield']
    .forEach((k) => assert.ok(keys.indexOf(k) >= 0, 'kein Knopf für ' + k));
  const dts = [...html.matchAll(/<dt>(.*?)<\/dt>/g)].map((m) => m[1]);
  const bare = dts.filter((d) => !d.includes('data-info') && !/^(Spanne|Analysten|Sektor|Branche|Beschäftigte|Land)$/.test(d));
  assert.deepStrictEqual(bare, []);                                // jede Kachel mit einer Kennzahl hat ihren Knopf
});

test('Vergleich mit der Branche: Mediane neben den eigenen Werten, Karten der größten Aktien', () => {
  const html = S.page(row, f, ctxFor([row].concat(peers)));
  assert.ok(html.includes('Vergleich: Branche Software &amp; Computer Services'));
  assert.ok(/KGV aktuell.*?Branche 65,5/s.test(html));               // Kachel im Überblick: eigener Wert, darunter die Branche
  assert.ok(html.includes('class="tracks"') && html.includes('Branche (Median)') && html.includes('Alle Aktien (Median)'));
  const cards = [...html.matchAll(/class="pcard" data-t="([^"]+)"/g)].map((m) => m[1]);
  assert.deepStrictEqual(cards, ['P0', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7']);           // die acht größten nach Gewicht
  assert.ok(html.includes('class="pcard self"') && html.includes('Peer &lt;0&gt;') && (html.match(/class="rmini"/g) || []).length === 9);
  assert.ok(html.includes('data-chart="radar"') && html.includes('data-tracks="rent"') && html.includes('data-chart="r_roic"') && html.includes('data-chart="r_roce"'));
  assert.ok(html.includes('data-chart="tgtline"') && html.includes('data-chart="g_fcf"') && html.includes('data-chart="peerpe"'));
  assert.ok(html.includes('data-chart="pedist"') && html.includes('Kursentwicklung im Vergleich'));
  assert.ok(/1 Jahr.*?-43,0\u00a0%.*?Branche -43,0\u00a0%/s.test(html.replace(/−/g, '-')));          // Kurs über ein Jahr gegen die Branche
});

test('Kapitalrenditen: Überschrift mit Erklärung der Hochrechnung, Platz für den Hinweis zur Ausschüttung', () => {
  const html = S.page(row, f, ctxFor([row].concat(peers)));
  assert.ok(html.includes('data-info="ret_fc"') && html.includes('<span data-retnote></span>'));
  assert.ok(/blass|Blass/.test(global.ScreenerInfo.TEXT.ret_fc[1]) && /Hochrechnung/.test(global.ScreenerInfo.TEXT.payout_fcf[1]) && /blassen Balken/.test(global.ScreenerInfo.TEXT.nd_ebit[1]));
});

test('Qualität: EBIT-Wachstum ohne Rate nennt den Grund statt eines Strichs', () => {
  const html = (r) => S.page(r, f, ctxFor([r].concat(peers)));
  assert.ok(html(row).includes('<span class="num">aus Verlust</span>'));                              // erfüllt, weil vom Verlust in den Gewinn gedreht
  assert.ok(html(Object.assign({}, row, { q3: 0 })).includes('<span class="num">Verlust</span>'));     // verfehlt, weil zuletzt Verlust
  assert.ok(!html(Object.assign({}, row, { q3: null })).includes('aus Verlust'));                     // nicht berechenbar: Strich bleibt
  assert.ok(html(Object.assign({}, row, { ebit_cagr: 12.3 })).includes('<span class="num">12,3\u00a0%</span>'));
});

test('ohne Vergleichsgruppe und ohne Bilanzdaten bleibt die Seite lesbar', () => {
  const bare = { ticker: 'NEU', name: 'Neu & Co', price: 12.5, ctry: 'JP', cur: 'JPY', signals: [], new_sig: [], hist_years: 0 };
  const html = S.page(bare, f, ctxFor([bare]));
  assert.ok(html.includes('Für diese Aktie lässt sich kein Fair Value berechnen'));
  assert.ok(html.includes('Für diese Aktie gibt es keine Vergleichsgruppe'));
  assert.ok(html.includes('Yahoo liefert für diese Aktie keine Gewinnschätzungen') && html.includes('Für diese Aktie liegen keine Kursziele vor'));
  assert.ok(html.includes('Qualität: <nw-x>nicht berechenbar') || html.includes('nicht <nw-x>berechenbar'));
  assert.ok(!/undefined|NaN|\[object/.test(html));
  assert.ok(!html.includes('Vergleich: '));                         // kein Verweis auf eine Gruppe, die es nicht gibt
});

test('Banken: Eigenkapitalrendite statt ROCE auf den Karten der Vergleichsgruppe', () => {
  const bank = (t, w) => Object.assign({}, base, { ticker: t, name: t, w, sector: 'Financials', peer: 'Banks', roce: null, roic: null, roe: 12, rk_roce: null });
  const rows = Array.from({ length: 10 }, (_, i) => bank('B' + i, 1 - i * 0.05));
  const html = S.page(rows[0], f, ctxFor(rows));
  const card = html.slice(html.indexOf('class="pcard self"'), html.indexOf('</div>', html.indexOf('class="pcard self"')));
  assert.ok(card.includes('Eigenkapitalrendite') && !card.includes('ROIC'));
  assert.ok(/Rentabilität.*?Eigenkapitalrendite 12/s.test(html));    // auch die Rangliste nennt die passende Rendite
});

test('Klassen für die Verteilung: zehn gleich breite bis zum Zweieinhalbfachen des Medians, darüber eine offene', () => {
  const b = S.bins([3, 8, 12, 19.9, 20, 49.9, 50, 400], 20);
  assert.strictEqual(b.cap, 50);
  assert.strictEqual(b.width, 5);
  assert.deepStrictEqual(b.counts, [1, 1, 1, 1, 1, 0, 0, 0, 0, 1, 2]);
  assert.strictEqual(b.index(23), 4);
  assert.strictEqual(b.index(50), 10);
  assert.strictEqual(S.bins([1, 2], 2).cap, 10);                     // nie schmaler als eine Einheit je Klasse
  assert.strictEqual(S.bins([30], 13).cap, 40);                      // Obergrenze auf Zehner gerundet
});

test('Bewertung: PEG mit Median der Vergleichsgruppe, Info-Knopf und dem verwendeten Wachstum', () => {
  const group = peers.map((p, i) => Object.assign({}, p, { peg: 1 + i / 10, peg_ttm: 2 + i / 10 }));      // Median 1,45 und 2,45
  const r = Object.assign({}, row, { peg: 0.8, peg_ttm: 2.28, peg_g: 61.3, notes: [] });
  const bew = (x) => S.page(x, f, ctxFor([x].concat(group))).split('<section id="s-bew">')[1].split('</section>')[0];
  const html = bew(r);
  assert.ok(html.includes('PEG, Jahr +1: ' + L.fmt(0.8, 2)) && html.includes('PEG, KGV aktuell: ' + L.fmt(2.28, 2)));
  assert.ok(html.includes(L.fmt(1.45, 2)) && html.includes(L.fmt(2.45, 2)), 'Median der Vergleichsgruppe fehlt');
  assert.ok(html.includes('data-info="peg"') && html.includes(L.fmtPct(61.3) + ' Gewinnwachstum'));
  const none = bew(Object.assign({}, r, { peg: null, peg_ttm: null, peg_g: -3, notes: ['PEG: erwartetes Gewinnwachstum null oder negativ'] }));
  assert.ok(none.includes('nicht berechenbar. Hinweis: erwartetes Gewinnwachstum null oder negativ.') && none.includes('data-info="peg"'));
  assert.ok(!/undefined|NaN/.test(none));
});


test('Diagramm „Kurs und Gewinn-Fair-Value“: bei einem KGV unter 1 nur der Hinweis', () => {
  /* mount() zeichnet im Browser. Hier stehen Attrappen für die Elemente und die Zeichenfunktionen. */
  const C = global.ScreenerCharts, orig = Object.assign({}, C), titles = [];
  Object.keys(C).forEach((k) => { if (typeof C[k] === 'function' && k !== 'isNum') C[k] = () => ''; });          // die Zahlenprüfung bleibt echt
  C.xy = (el, opt) => { titles.push(opt.title); };
  const draw = (pe) => {
    const found = {};
    const el = () => ({ innerHTML: '', textContent: '', hidden: false, dataset: {}, classList: { toggle() {}, add() {}, remove() {} },
      addEventListener() {}, setAttribute() {}, querySelector: (q) => (found[q] = found[q] || el()), querySelectorAll: () => [] });
    const rootEl = el(), r = Object.assign({}, row, { pe_ttm: pe });
    const known = { end: ['2024-12-31', '2025-12-31'], eps: [3, 53], med: { pe: 10 }, est: {} };
    const det = { w: { t: [20000, 20007], c: [10, 11] }, fy: new Proxy(known, { get: (o, k) => (k in o ? o[k] : [null, null]) }) };   // übrige Jahresreihen leer
    titles.length = 0;
    S.mount(rootEl, r, det, ctxFor([r]));
    return rootEl.querySelector('[data-chart="fvline"]').innerHTML;
  };
  try {
    assert.ok(draw(0.1).includes('Ohne Fair Value'));
    assert.ok(!titles.includes('Kurs und Fair Value nach Gewinn'));
    assert.ok(!draw(12).includes('Ohne Fair Value'));
    assert.ok(titles.includes('Kurs und Fair Value nach Gewinn'));
  } finally {
    Object.assign(C, orig);
  }
});

test('Aktienseite ohne die Abschnitte VH-System und Technik, die Signale bleiben', () => {
  const html = S.page(row, f, ctxFor([row].concat(peers)));
  assert.ok(!html.includes('id="s-vh"') && !html.includes('<h4>Technik</h4>') && !html.includes('Kauf-Leiter'));
  assert.ok(html.includes('Kein Signal aktiv.') && html.includes('data-chart="pxw"'));
});

test('Faustregeln: Summe, Bestandteile und Urteil, ohne Wert steht der Grund dabei', () => {
  const qual = (over) => { const h = S.page(Object.assign({}, row, over), f, ctxFor([row].concat(peers))); return h.slice(h.indexOf('id="s-qual"')).replace(/\u00a0/g, ' '); };
  const yes = qual({ rule40: 54.9, rev_g1: 20.4, m_fcf: 34.5, magic12: 12, div_yield: 3.2, div_cagr5: 8.8 });
  assert.ok(yes.includes('>54,9<') && yes.includes('erfüllt (ab 40): Umsatz +20,4 %, Free-Cashflow-Marge 34,5 %'));
  assert.ok(yes.includes('>12,0<') && yes.includes('<small>erfüllt (ab 12): Dividendenrendite 3,2 %, Dividendenwachstum +8,8 %'));
  assert.ok(yes.includes('data-info="rule40"') && yes.includes('data-info="magic12"') && yes.includes('Qualität: 9 von 10'));
  assert.ok(qual({ rule40: 39.9, rev_g1: 5.4, magic12: null }).includes('nicht erfüllt (ab 40)'));
  assert.ok(qual({ rule40: null, magic12: null, div_yield: 0 }).includes('zahlt keine Dividende'));
  assert.ok(qual({ rule40: null, magic12: null, div_yield: 1.2 }).includes('keine Dividende vor fünf Jahren'));
  assert.ok(qual({ rule40: null, magic12: null, sector: 'Financials', roce: null }).includes('bei Banken und Versicherern nicht aussagekräftig'));
  assert.ok(qual({}).includes('kommt mit dem nächsten Lauf'));                 // ältere Ergebnisdatei ohne die Felder
});
