/* Die Werkzeuge, die Claude im Connector sieht. Jedes hat eine Beschreibung, ein Eingabeschema und eine Funktion run(args, x).
   x = { db, market, konto, site }: Daten des letzten Laufs, Einzeldateien, Konto des angemeldeten Nutzers, Adresse des Dashboards.
   Gerechnet wird mit den Modulen der Seite, damit Claude dieselben Zahlen nennt, die dort stehen. Texte sind englisch wie überall auf der Seite.
   Gelöscht wird bewusst nichts: weder Listen noch Suchen noch Trades. Das bleibt Handarbeit auf der Seite. */
'use strict';
const { L, W, F, S, T, D, P, PERF, TL } = require('./shared.js');
const { SCHEMA: FILTER, AXIS, METRIC_KEYS, bad, one, toFilter, fromFilter, describe } = require('./filters.js');

/* Kriterien des Qualitätsscores in der Reihenfolge q1 bis q10, wie auf der Aktienseite (docs/stock.js, CRITERIA) */
const CRITERIA = ['Revenue growth above 5% per year (10 years)', 'Estimated revenue growth above 5% per year', 'EBIT growth above 5% per year (10 years)',
  'Estimated earnings growth above 5% per year', 'Net debt below four times EBIT', 'No year with an operating loss', 'EBIT never fell by more than half',
  'Return on equity above 15%', 'Return on capital (ROCE) above 15%', 'Expected return above 10% per year'];
const NOTES = { technicals: 'technicals', fundamentals: 'fundamentals', hypothesis: 'hypothese', invalidation: 'invalidation' };

/* ── Kleinkram ── */
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const num = (v, p) => (isNum(v) ? Number(v.toPrecision(p || 5)) : null);
const money = (v) => (isNum(v) ? Number(v.toFixed(Math.abs(v) >= 1 ? 2 : 6)) : null);
const pct = (v) => (isNum(v) ? Number((v * 100).toFixed(1)) : null);
const plain = (s) => String(s).replace(/\u00a0/g, ' ').replace(/&(amp|lt|gt|quot|#39);/g, (_, k) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" })[k]);
/* Leere Felder weglassen: weniger Text für Claude, und „kein Wert“ ist an der fehlenden Angabe zu erkennen */
const tidy = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== '' && !(Array.isArray(v) && !v.length) && !(typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length)));
const pick = (r, map) => tidy(Object.fromEntries(Object.entries(map).map(([name, key]) => [name, typeof r[key] === 'number' ? num(r[key]) : r[key]])));
const link = (x, r) => x.site + '#aktie=' + encodeURIComponent(L.yahooSymbol(r.ticker));
const curOf = (r) => r.cur || (L.ctryOf(r) === 'US' ? 'USD' : '');
const metric = (r, key, f) => { const v = L.value(r, key, f); return isNum(v) ? num(v / L.METRIC[key].scale) : null; };

/* Ein Titel oder eine Meldung mit Vorschlägen. Geraten wird nicht. */
function stock(db, t) {
  const r = db.get(t);
  if (r) return r;
  const near = db.lookup(t, 5).map((x) => x.ticker + ' (' + x.name + ')');
  return bad('“' + t + '” is not a ticker of the screener.' + (near.length ? ' Did you mean: ' + near.join(', ') + '?' : ' Use search_stocks to find it by name.'));
}
/* Tickerliste wie beim Import auf der Seite: versteht auch die Schreibweisen von TradingView und Google Finance */
function tickers(db, list) {
  const r = TL.read(list.join('\n'), db.resolve, db.known);
  return { found: r.tickers.map((t) => db.get(t).ticker), missing: r.missing };
}
function listByName(all, name) {
  const low = W.cleanName(name).toLowerCase(), hit = all.find((l) => l.id === name || l.name.toLowerCase() === low);
  return hit || bad('There is no watchlist “' + name + '”. Existing: ' + all.map((l) => l.name).join(', ') + '.');
}
const shortRow = (x, r) => tidy({ ticker: r.ticker, name: r.name, sector: r.sector, country: r.country || L.countryName(L.ctryOf(r)), price: money(r.price), currency: curOf(r), change_1d_pct: num(r.chg_1d, 3), quality: r.quality, fair_value_distance_pct: num(r.upside, 3), link: link(x, r) });

/* ── Aktien ── */
function stockReport(x, r, det) {
  const main = r.main ? x.db.get(r.main) || r : r, peer = L.peersOf(main, x.db.rows), med = {};
  ['pe_ttm', 'fpe1', 'ev_ebit', 'roce', 'roe', 'm_ebit', 'eps_fc', 'nd_ebit', 'div_yield'].forEach((k) => { med[k] = L.medianOf(peer.rows, k, 5); });
  const base = { ...shortRow(x, r), as_of: r.date, industry: r.industry || r.sub, change_pct: pick(r, { '1_day': 'chg_1d', '5_days': 'chg_5d', '1_month': 'chg_1m', '1_year': 'chg_1y', from_52_week_high: 'hi52_dist', from_52_week_low: 'lo52_dist' }) };
  delete base.change_1d_pct;
  if (r.kind === 'etf') return tidy({ ...base, type: 'ETF', invests_in: r.region, note: 'The screener has prices but no fundamentals for ETFs.' });
  const take = L.takeaways(r, med), fy = det && det.fy;
  const out = {
    ...base, main_listing: r.main, market_cap_bn_usd: num(r.mcap_usd / 1e9), strengths: take.plus.map(plain), risks: take.minus.map(plain),
    quality: { score: isNum(r.quality) ? r.quality + ' of 10' : null, criteria_with_data: r.q_n, met: CRITERIA.filter((_, i) => r['q' + (i + 1)] === 1), not_met: CRITERIA.filter((_, i) => r['q' + (i + 1)] === 0), not_computable: CRITERIA.filter((_, i) => !isNum(r['q' + (i + 1)])) },
    fair_value: tidy({ median: money(r.fv), distance_pct: num(r.upside, 3), methods: r.fv_n, ...pick(r, { by_net_income: 'fv_pe', by_ebit: 'fv_ebit', by_operating_cash_flow: 'fv_ocf', by_free_cash_flow: 'fv_fcf', by_dcf: 'fv_dcf', dcf_discount_rate_pct: 'dcf_r', dcf_beta: 'dcf_beta', dcf_start_free_cash_flow: 'dcf_fcf', dcf_growth_year1_pct: 'dcf_g1', dcf_growth_year2_pct: 'dcf_g2', dcf_growth_year3_pct: 'dcf_g3' }) }),
    valuation: pick(r, { trailing_pe: 'pe_ttm', forward_pe_year_1: 'fpe1', forward_pe_year_2: 'fpe2', usual_pe: 'pe_med', peg: 'peg', ev_ebit: 'ev_ebit', usual_ev_ebit: 'ev_ebit_med', price_to_operating_cash_flow: 'p_ocf', price_to_free_cash_flow: 'p_fcf', free_cash_flow_yield_pct: 'fcf_yield' }),
    growth_pct_per_year: pick(r, { revenue_past: 'rev_cagr', ebit_past: 'ebit_cagr', revenue_expected: 'rev_fc', eps_expected: 'eps_fc', weakest_expected_year: 'fc_min' }),
    profitability_pct: pick(r, { roce: 'roce', return_on_equity: 'roe', roic: 'roic', return_on_assets: 'roa', ebit_margin: 'm_ebit', net_margin: 'm_ni', free_cash_flow_margin: 'm_fcf' }),
    balance_sheet: pick(r, { net_debt_to_ebit: 'nd_ebit', debt_to_equity_pct: 'debt_eq', equity_ratio_pct: 'eq_ratio' }),
    payout: pick(r, { dividend_yield_pct: 'div_yield', payout_ratio_pct: 'payout', dividend_growth_5y_pct: 'div_cagr5', consecutive_increases_years: 'div_streak', buyback_yield_pct: 'bb_yield', change_in_share_count_5y_pct: 'sh_chg5' }),
    analysts: pick(r, { target_mean: 'tgt_mean', target_low: 'tgt_low', target_high: 'tgt_high', number: 'tgt_n', distance_to_target_pct: 'tgt_upside', recommendation: 'rec_key' }),
    technicals: { ...pick(r, { rsi_daily: 'rsi_d', rsi_weekly: 'rsi_w', distance_to_100_day_average_pct: 'sma100d_dist', distance_to_50_week_average_pct: 'sma50w_dist', distance_to_200_week_average_pct: 'sma200w_dist' }), active_signals: (r.signals || []).map(x.db.names.signal) },
    triggered_rules: (r.hits || []).map((h) => ({ rule: x.db.names.rule(h.key), date: h.date, change_since_pct: h.since })),
    percentile_ranks: tidy(Object.fromEntries(L.radarValues(r).map((v, i) => [AXIS[i], v]))),
    peer_median: tidy({ group: peer.name, stocks: peer.rows.length, ...pick(med, { trailing_pe: 'pe_ttm', forward_pe_year_1: 'fpe1', ev_ebit: 'ev_ebit', roce: 'roce', return_on_equity: 'roe', ebit_margin: 'm_ebit', eps_expected: 'eps_fc', net_debt_to_ebit: 'nd_ebit', dividend_yield_pct: 'div_yield' }) }),
    data_notes: r.notes
  };
  if (fy && fy.end) {
    const m = (v) => (isNum(v) ? Math.round(v / 1e6) : null), from = Math.max(0, fy.end.length - 10);
    out.fiscal_years = { unit: 'millions of ' + (r.cur_m || 'the reporting currency') + ', earnings per share (eps) per share', years: fy.end.slice(from).map((end, i) => tidy({ end, revenue: m(fy.rev[from + i]), ebit: m(fy.ebit[from + i]), net_income: m(fy.ni[from + i]), free_cash_flow: m(fy.fcf[from + i]), eps: num((fy.eps || [])[from + i], 4) })) };
    const est = fy.est || {};
    if (est.eps && est.rev) out.fiscal_years.estimates = est.eps.slice(0, 2).map((e, i) => tidy({ year: '+' + (i + 1), revenue: m(est.rev[i]), eps: num(e, 4) }));
  }
  return tidy(out);
}

/* ── Trades ── */
const sideOf = { buy: 'kauf', sell: 'verkauf' };
const tradeOut = (t, notes) => tidy({ trade_id: t.kennung, side: t.seite === 'kauf' ? 'buy' : 'sell', ticker: t.symbol, name: t.name, shares: t.menge, price: t.preis, currency: t.waehrung, fee: t.gebuehr, date: t.datum, time: t.zeit,
  result: money(t.ergebnis), result_pct: isNum(t.ergebnis) && t.einstand > 0 ? pct(t.ergebnis / t.einstand) : null, shares_without_purchase: t.ohneKauf || null,
  ...(notes ? Object.fromEntries(Object.entries(NOTES).map(([en, de]) => [en, t[de]])) : { has_notes: Object.values(NOTES).some((k) => t[k]) || null }) });
const NOTE_FIELDS = Object.fromEntries(Object.keys(NOTES).map((k) => [k, { type: 'string', maxLength: 5000, description: { technicals: 'Technical reasons for the trade', fundamentals: 'Fundamental reasons', hypothesis: 'What the user expects to happen', invalidation: 'What would prove the idea wrong' }[k] }]));
/* Zahl als Text für T.parse, ohne die Schreibweise 1e-7 */
const digits = (v) => (v === undefined || v === null || v === '' ? '' : v.toFixed(10).replace(/\.?0+$/, ''));

/* Passt der Preis zum Schlusskurs des Tages? Ein Komma an der falschen Stelle fällt so gleich auf. Nur ein Hinweis, denn Kurse können fehlen oder falsch sein. */
async function priceHint(x, r, v) {
  if (!r || !v.preis) return '';
  const s = await x.market.bars(L.yahooSymbol(r.ticker)).catch(() => null), day = PERF.dayOf(v.datum);
  if (!s) return '';
  let i = s.days.length - 1;
  while (i >= 0 && s.days[i] > day) i--;
  if (i < 0 || day - s.days[i] > 10) return '';
  const own = D.unit(curOf(r)), cur = D.unit(v.waehrung), rate = own[0] === cur[0] ? 1 : x.db.usd[own[0]] / x.db.usd[cur[0]];
  if (!isNum(rate)) return '';
  const close = s.c[i] / own[1] * rate * cur[1], split = s.sp.reduce((p, e) => (e[0] > day && e[1] > 0 ? p * e[1] : p), 1), off = (f) => Math.abs(Math.log(v.preis / f / close));
  return Math.min(off(1), off(split)) < Math.log(own[0] === cur[0] ? 1.25 : 1.5) ? '' : 'Please check the price: ' + r.ticker + ' closed at about ' + money(close * split) + ' ' + v.waehrung + ' on ' + PERF.isoOf(s.days[i]) + '.';
}
/* Angaben prüfen wie das Formular der Seite. old = der Trade, der geändert wird. → values für T.add und T.edit */
function tradeValues(x, d, a, old) {
  const db = x.db, was = old || {}, take = (key, field) => (a[key] === undefined ? was[field] : a[key]);
  const side = a.side ? sideOf[a.side] : was.seite;
  let symbol = was.symbol, row;
  if (a.ticker !== undefined) {
    row = db.get(a.ticker);
    if (!row && !a.allow_unknown_ticker) { try { stock(db, a.ticker); } catch (e) { bad(e.message + ' For something the screener does not cover, such as crypto or a certificate, set allow_unknown_ticker to true.'); } }
    symbol = row ? row.ticker : a.ticker;
  } else row = db.get(symbol);
  const cur = a.currency === undefined ? was.waehrung : one(a.currency, D.currencies(db.rows), 'currency');
  const parsed = T.parse({ seite: side, symbol, menge: digits(take('shares', 'menge')), preis: digits(take('price', 'preis')), waehrung: cur, gebuehr: digits(take('fee', 'gebuehr')), datum: take('date', 'datum'), zeit: take('time', 'zeit'),
    frei: was.preis === 0, ...Object.fromEntries(Object.entries(NOTES).map(([en, de]) => [de, take(en, de)])) });
  if (parsed.error) bad(parsed.error);
  const v = parsed.values;
  if (v.seite === 'verkauf') {
    const held = D.holdings(d.trades, db.get, old), pos = D.holding(held, v.symbol, v.waehrung);
    if (!pos) bad('The journal lists no shares of ' + v.symbol + ' as owned, so none can be sold.' + (held.length ? ' Owned: ' + [...new Set(held.map((p) => p.symbol))].join(', ') + '.' : '') + ' Record the purchase first.');
    if (pos.waehrung !== v.waehrung) bad(pos.symbol + ' was bought in ' + pos.waehrung + '. Record the sale in the same currency.');
    const much = D.sellError(pos, v.menge, old);
    if (much) bad(much);
    v.symbol = pos.symbol;
  }
  v.name = row ? row.name : was.symbol === v.symbol ? was.name : '';
  return { values: v, row };
}
/* Ergebnis nach dem Speichern, mit Hinweisen auf Lücken im Bestand */
function saved(r, hint) {
  const t = T.evaluate(r.data.trades).trades.find((q) => q.kennung === r.kennung), warnings = [];
  if (hint) warnings.push(hint);
  if (t.ohneKauf) warnings.push('On that date only ' + money(t.menge - t.ohneKauf) + ' shares were owned. For ' + money(t.ohneKauf) + ' shares the purchase is missing or dated later.');
  const p = T.evaluate(r.data.trades).positions.find((q) => q.symbol === t.symbol && q.waehrung === t.waehrung);
  return tidy({ saved: tradeOut(t, true), shares_owned_now: p.menge, average_cost: money(p.schnitt), warnings });
}

const context = (x) => ({ rowOf: x.db.get, usd: x.db.usd });
async function returnsOf(x, ticker) { return P.weekly(await x.market.detail(ticker).catch(() => null)); }
async function book(x, etfs) {
  const trades = await x.konto.trades(), b = P.build(trades, context(x), etfs === false);
  return { trades, b };
}
const groupOut = (b, dim) => P.groups(b, dim).map((g) => tidy({ [dim === 'holdings' ? 'ticker' : dim]: g.label, weight_pct: pct(g.w), value: Math.round(g.value), stocks: dim === 'holdings' ? null : g.sub }));

const TICKER = { type: 'string', minLength: 1, maxLength: 32, description: 'Ticker of the screener, e.g. AAPL, SAP.DE or 7203.T' };
const LIST = { type: 'string', minLength: 1, maxLength: 60, description: 'Name of the watchlist' };
const TICKERS = { type: 'array', minItems: 1, maxItems: W.MAX_TICKERS, items: { type: 'string', maxLength: 40 }, description: 'Tickers. Notations of Yahoo Finance and TradingView (XETR:SAP) are understood. Anything unknown is reported, not guessed.' };
const obj = (properties, required) => ({ type: 'object', properties: properties || {}, required: required || [], additionalProperties: false });
const SORT = ['best_match', 'market_cap', ...METRIC_KEYS];

const TOOLS = [
  {
    name: 'search_stocks', title: 'Search stocks', read: true,
    description: 'Find stocks and ETFs by company name or ticker. Use this first when you only know the name.',
    input: obj({ query: { type: 'string', minLength: 1, maxLength: 60 }, limit: { type: 'integer', minimum: 1, maximum: 25 } }, ['query']),
    run: (a, x) => ({ data_date: x.db.date, results: x.db.lookup(a.query, a.limit || 8).map((r) => tidy({ ...shortRow(x, r), type: r.kind === 'etf' ? 'ETF' : null })) })
  },
  {
    name: 'get_stock', title: 'Analyze a stock', read: true,
    description: 'Full evaluation of up to five stocks: price, quality score with its criteria, fair value, valuation, growth, profitability, balance sheet, payout, analyst targets, technical signals, comparison with the industry and up to ten fiscal years.',
    input: obj({ tickers: { type: 'array', minItems: 1, maxItems: 5, items: TICKER } }, ['tickers']),
    run: async (a, x) => ({ data_date: x.db.date, stocks: await Promise.all(a.tickers.map(async (t) => { const r = stock(x.db, t); return stockReport(x, r, r.kind === 'etf' ? null : await x.market.detail(r.main || r.ticker).catch(() => null)); })) })
  },
  {
    name: 'compare_stocks', title: 'Compare stocks', read: true,
    description: 'Compare the metrics of 2 to 20 stocks side by side. Choose metrics by key (see list_filter_options) or leave them out for a standard set.',
    input: obj({ tickers: { type: 'array', minItems: 2, maxItems: 20, items: TICKER }, metrics: { type: 'array', minItems: 1, maxItems: 20, items: { type: 'string', enum: METRIC_KEYS } } }, ['tickers']),
    run: (a, x) => {
      const keys = a.metrics || ['quality', 'upside', 'fpe_sel', 'peg', 'ev_ebit', 'rev_fc', 'eps_fc', 'roce', 'm_ebit', 'nd_ebit', 'div_yield', 'rsi_w', 'chg_1y', 'mcap_usd'], f = S.filter({});
      return { data_date: x.db.date, metrics: Object.fromEntries(keys.map((k) => [k, L.METRIC[k].name + (L.METRIC[k].unit ? ', ' + L.METRIC[k].unit : '')])), stocks: a.tickers.map((t) => { const r = stock(x.db, t); return { ticker: r.ticker, name: r.name, ...Object.fromEntries(keys.map((k) => [k, metric(r, k, f)])) }; }) };
    }
  },
  {
    name: 'list_filter_options', title: 'List filter options', read: true,
    description: 'Everything a filter can use: metric keys with units, technical signals, buy rules with their backtest result, sectors and countries. Call this before building a filter.',
    input: obj(),
    run: (a, x) => ({
      metrics: L.METRICS.map((m) => tidy({ key: m.key, name: m.name, group: m.group, unit: m.key === 'mcap_usd' ? 'billions of dollars' : m.unit })), signals: x.db.signals.map((s) => ({ code: s.code, name: s.label })),
      rules: x.db.rules.map((r) => tidy({ key: r.key, name: r.name, rule: r.rule, backtest_verdict: r.verdict_label, average_excess_return_pct: num(r.excess, 3), trades: r.n_trades })),
      sectors: x.db.sectors, countries: Object.fromEntries(x.db.countries.map((c) => [c, L.countryName(c)])), templates: S.TEMPLATES.map((t) => ({ name: t.name, description: t.text, filter: fromFilter(t.filter) }))
    })
  },
  {
    name: 'screen_stocks', title: 'Screen stocks', read: true,
    description: 'Find stocks that meet all conditions of a filter, a saved search of the user, or both. Can be limited to one of the user’s watchlists. Returns the best matches with the values the filter asks for.',
    input: obj({ filter: FILTER, saved_search: { type: 'string', minLength: 1, maxLength: 60, description: 'Name of a saved search of the user. Leave out filter then' }, watchlist: { ...LIST, description: 'Only stocks on this watchlist' },
      sort_by: { type: 'string', enum: SORT }, ascending: { type: 'boolean' }, limit: { type: 'integer', minimum: 1, maximum: 50, description: 'Default 20' } }),
    run: async (a, x) => {
      if (a.filter && a.saved_search) bad('Give either a filter or a saved search. To change a saved search, get it with get_saved_searches first.');
      let f = toFilter(a.filter, x.db), rows = x.db.rows, name;
      if (a.saved_search) { const s = findSearch(await x.konto.filters(), a.saved_search); f = F.decode(s.state); name = s.name; }
      if (a.watchlist) { const l = listByName(await x.konto.lists(), a.watchlist), on = new Set(l.tickers.map(x.db.resolve)); rows = rows.filter((r) => on.has(W.normTicker(r.ticker))); }
      if (!L.activeCount(f) && !a.watchlist) bad('Set at least one condition.');
      const res = S.evaluate(rows, f), how = !a.sort_by || a.sort_by === 'best_match' ? 'standard' : (a.sort_by === 'market_cap' ? 'mcap_usd' : a.sort_by) + (a.ascending ? ':asc' : ':desc');
      const items = S.sortItems(res.items, how, f).slice(0, a.limit || 20), keys = L.rangesOf(f).map((r) => r.key).filter((k) => k !== 'quality' && !(k === 'upside' && f.fvMethod === 'fv'));
      if (how !== 'standard' && !keys.includes(how.split(':')[0])) keys.push(how.split(':')[0]);
      return tidy({ data_date: x.db.date, saved_search: name, conditions: describe(f, x.db), matches: res.items.length, new_today: res.dated ? res.nNew : null, shown: items.length,
        stocks: items.map((i) => tidy({ ...shortRow(x, i.row), is_new: i.isNew || null, profile_match_pct: num(i.score, 3), values: tidy(Object.fromEntries(keys.map((k) => [k, metric(i.row, k, f)]))), rules: i.hits.map((h) => x.db.names.rule(h.key) + ', ' + h.date), signals: i.signals.map(x.db.names.signal) })) });
    }
  },
  {
    name: 'get_market', title: 'Market overview', read: true,
    description: 'Macro indicators of the dashboard: valuation, breadth, sectors, leverage, rates, credit, sentiment and economy, each with its percentile in its own history.',
    input: obj(),
    run: async (a, x) => {
      const m = await x.market.macro();
      if (!m) bad('The macro data is not available right now.');
      const g = Object.fromEntries(m.groups);
      return { generated_at: m.generated_at, indicators: m.indicators.map((i) => tidy({ name: i.name, group: g[i.group], value: num(i.value), unit: i.unit, date: i.date, percentile: i.pctl, median: num(i.median), history_since: i.since, reading: i.word, estimated: i.estimated || null, outdated: i.stale || null, facts: (i.facts || []).map(plain), note: i.note })) };
    }
  },
  {
    name: 'get_watchlists', title: 'Show watchlists', read: true,
    description: 'The user’s watchlists with their stocks. “Owned” is the list of stocks the user holds. To see metrics for a list, use screen_stocks with watchlist.',
    input: obj({ watchlist: { ...LIST, description: 'Only this watchlist' } }),
    run: async (a, x) => { const all = await x.konto.lists(); return { watchlists: (a.watchlist ? [listByName(all, a.watchlist)] : all).map((l) => ({ name: l.name, count: l.tickers.length, stocks: l.tickers.map((t) => { const r = x.db.get(t); return r ? t + ' – ' + r.name : t; }) })) }; }
  },
  {
    name: 'create_watchlist', title: 'Create a watchlist', add: true,
    description: 'Create a new watchlist, optionally with stocks. Fails if the name is already taken.',
    input: obj({ name: { ...LIST, maxLength: W.MAX_NAME, description: 'Name of the new watchlist' }, tickers: { ...TICKERS, minItems: 0 } }, ['name']),
    run: async (a, x) => {
      const t = tickers(x.db, a.tickers || []);
      if ((a.tickers || []).length && !t.found.length) bad('None of these tickers is in the screener: ' + t.missing.join(', ') + '. Nothing was created.');
      const r = await x.konto.changeLists((d) => { const c = W.createList(d, a.name); return c.error ? c : { ...W.addTickers(c.data, c.id, t.found), id: c.id }; }), l = W.find(r.data, r.id);
      return tidy({ created: l.name, stocks: l.tickers, not_found: t.missing, too_many: r.full });
    }
  },
  {
    name: 'add_to_watchlist', title: 'Add stocks to a watchlist', add: true, idempotent: true,
    description: 'Add stocks to an existing watchlist.',
    input: obj({ watchlist: LIST, tickers: TICKERS }, ['watchlist', 'tickers']),
    run: async (a, x) => {
      const t = tickers(x.db, a.tickers);
      if (!t.found.length) bad('None of these tickers is in the screener: ' + t.missing.join(', ') + '. Nothing was added.');
      let name;
      const r = await x.konto.changeLists((d) => { const l = listByName(d.lists, a.watchlist); name = l.name; return W.addTickers(d, l.id, t.found); });
      return tidy({ watchlist: name, added: r.added, already_there: r.already, not_found: t.missing, too_many: r.full });
    }
  },
  {
    name: 'remove_from_watchlist', title: 'Remove stocks from a watchlist', idempotent: true,
    description: 'Take stocks off a watchlist. The list itself stays.',
    input: obj({ watchlist: LIST, tickers: TICKERS }, ['watchlist', 'tickers']),
    run: async (a, x) => {
      let name, gone, absent;
      await x.konto.changeLists((d) => {
        const l = listByName(d.lists, a.watchlist), all = a.tickers.map((t) => [t, l.tickers.find((k) => k === W.normTicker(t) || (x.db.resolve(t) && x.db.resolve(k) === x.db.resolve(t)))]);
        name = l.name; gone = [...new Set(all.map((p) => p[1]).filter(Boolean))]; absent = all.filter((p) => !p[1]).map((p) => p[0]);
        if (!gone.length) bad('None of these stocks is on “' + name + '”.');
        return gone.reduce((r, t) => W.removeTicker(r.data, l.id, t), { data: d });
      });
      return tidy({ watchlist: name, removed: gone, not_on_the_list: absent });
    }
  },
  {
    name: 'get_saved_searches', title: 'Show saved searches', read: true,
    description: 'The user’s own searches (screener templates) with their conditions in words and as a filter that can be changed and saved again.',
    input: obj(),
    run: async (a, x) => ({ searches: (await x.konto.filters()).map((s) => { const f = F.decode(s.state); return { name: s.name, conditions: describe(f, x.db), filter: fromFilter(f) }; }) })
  },
  {
    name: 'save_search', title: 'Save a search', idempotent: true,
    description: 'Save a filter as a search under Candidates in the dashboard. The dashboard shows its matches every day. Test the filter with screen_stocks first. Set replace to overwrite a search of the same name.',
    input: obj({ name: { type: 'string', minLength: 1, maxLength: W.MAX_NAME }, filter: FILTER, replace: { type: 'boolean' } }, ['name', 'filter']),
    run: async (a, x) => {
      const f = toFilter(a.filter, x.db), n = S.evaluate(x.db.rows, f).items.length;
      if (!L.activeCount(f)) bad('Set at least one condition.');
      let replaced = false;
      await x.konto.changeFilters((d) => {
        const old = F.findByName(d, a.name);
        if (old && !a.replace) bad('There is already a search “' + old.name + '”. Choose another name, or set replace to true to overwrite it.');
        replaced = !!old;
        return F.save(d, a.name, f);
      });
      return { saved: W.cleanName(a.name), replaced, conditions: describe(f, x.db), matches_now: n, link: x.site + '#ansicht=kandidaten' };
    }
  },
  {
    name: 'get_trades', title: 'Show trades', read: true,
    description: 'Trades from the user’s trading journal, newest first, with the result of each sale at average cost. Notes are only included on request.',
    input: obj({ ticker: { ...TICKER, description: 'Only trades of this stock' }, from: { type: 'string', maxLength: 10, description: 'Earliest date, YYYY-MM-DD' }, to: { type: 'string', maxLength: 10, description: 'Latest date, YYYY-MM-DD' }, side: { type: 'string', enum: ['buy', 'sell'] }, include_notes: { type: 'boolean' }, limit: { type: 'integer', minimum: 1, maximum: 200, description: 'Default 50' } }),
    run: async (a, x) => {
      const all = T.evaluate(await x.konto.trades()).trades.reverse(), r = a.ticker && x.db.get(a.ticker), fam = a.ticker && T.family(r ? L.yahooSymbol(r.ticker) : a.ticker.trim().toUpperCase());
      const list = all.filter((t) => (!fam || fam.includes(t.symbol)) && (!a.from || t.datum >= a.from) && (!a.to || t.datum <= a.to) && (!a.side || t.seite === sideOf[a.side]));
      return { total: list.length, trades: list.slice(0, a.limit || 50).map((t) => tradeOut(t, a.include_notes)) };
    }
  },
  {
    name: 'add_trade', title: 'Add a trade', add: true,
    description: 'Record a purchase or sale in the trading journal. Only use figures the user gave you: never invent a price, date, currency or number of shares, ask for what is missing. A sale is only possible for stocks the journal lists as owned. This does not place an order.',
    input: obj({ side: { type: 'string', enum: ['buy', 'sell'] }, ticker: { ...TICKER, description: 'Ticker of the listing that was traded, e.g. SAP.DE' }, shares: { type: 'number' }, price: { type: 'number', description: 'Price per share in the given currency' },
      currency: { type: 'string', maxLength: 3, description: 'Currency code, e.g. EUR. GBp means pence' }, date: { type: 'string', maxLength: 10, description: 'YYYY-MM-DD' }, time: { type: 'string', maxLength: 5, description: 'HH:MM' }, fee: { type: 'number', minimum: 0, description: 'Order fee in the same currency' }, ...NOTE_FIELDS,
      allow_unknown_ticker: { type: 'boolean', description: 'Record something the screener does not cover, e.g. crypto' }, allow_duplicate: { type: 'boolean', description: 'Record it even though the same trade already exists' } }, ['side', 'ticker', 'shares', 'price', 'currency', 'date']),
    run: async (a, x) => {
      let last;
      const r = await x.konto.changeTrades((d) => {
        last = tradeValues(x, d, a);
        const v = last.values, twin = d.trades.find((t) => ['seite', 'symbol', 'menge', 'preis', 'waehrung', 'datum'].every((k) => t[k] === v[k]));
        if (twin && !a.allow_duplicate) bad('The same trade is already in the journal (trade_id ' + twin.kennung + '). If the user really made it twice, set allow_duplicate to true.');
        return T.add(d, v);
      });
      return saved(r, await priceHint(x, last.row, last.values));
    }
  },
  {
    name: 'update_trade', title: 'Change a trade', idempotent: true,
    description: 'Change a trade in the journal, for example to correct a price or add notes. Fields you leave out stay as they are. Get the trade_id from get_trades. A given note replaces the old one, so read it first with include_notes.',
    input: obj({ trade_id: { type: 'string', minLength: 1, maxLength: 64 }, ticker: TICKER, shares: { type: 'number' }, price: { type: 'number' }, currency: { type: 'string', maxLength: 3 }, date: { type: 'string', maxLength: 10 }, time: { type: 'string', maxLength: 5 }, fee: { type: 'number', minimum: 0 }, ...NOTE_FIELDS, allow_unknown_ticker: { type: 'boolean' } }, ['trade_id']),
    run: async (a, x) => {
      if (Object.keys(a).filter((k) => k !== 'allow_unknown_ticker').length < 2) bad('Give at least one field to change.');
      let last;
      const r = await x.konto.changeTrades((d) => {
        const old = T.find(d, a.trade_id);
        if (!old) bad('There is no trade with this trade_id. Get it with get_trades.');
        last = tradeValues(x, d, a, old);
        return T.edit(d, a.trade_id, last.values);
      });
      return saved(r, a.price !== undefined || a.date || a.currency || a.ticker ? await priceHint(x, last.row, last.values) : '');
    }
  },
  {
    name: 'get_portfolio', title: 'Show the portfolio', read: true,
    description: 'Open positions from the trading journal with value and result, the split by holding, sector and country, and how well the portfolio is diversified (0 = everything moves together, 100 = fully offset).',
    input: obj({ include_etfs: { type: 'boolean', description: 'Default true. False counts single stocks only' } }),
    run: async (a, x) => {
      const { trades, b } = await book(x, a.include_etfs), sum = D.summary(T.evaluate(trades), context(x)), only = a.include_etfs === false;
      if (!sum.open.length) return { positions: [], note: 'The trading journal has no open positions.' };
      const open = sum.open.filter((o) => { const r = x.db.get(o.p.symbol); return !only || !(r && r.kind === 'etf'); });
      const rel = P.relate(await Promise.all(b.items.map((i) => returnsOf(x, i.ticker))), b.items.map((i) => i.inner)), out = {
        prices_as_of: x.db.date, currency: b.cur, total_value: Math.round(b.total),
        positions: open.map((o) => tidy({ ticker: o.p.symbol, name: (x.db.get(o.p.symbol) || {}).name || o.p.name, shares: o.p.menge, average_cost: money(o.p.schnitt), currency: o.p.waehrung, price: o.q && money(o.q.price), value: o.q && money(o.value), result: o.q && money(o.gain), result_pct: o.q && o.p.schnitt > 0 ? pct(o.q.price / o.p.schnitt - 1) : null })),
        realized_results: Object.fromEntries(sum.sums.filter((s) => s.sold).map((s) => [s.cur, money(s.real)])), by_holding: groupOut(b, 'holdings'), by_sector: groupOut(b, 'sector'), by_country: groupOut(b, 'country'), without_price: b.blind
      };
      if (rel.use.length > 1) {
        const k = P.risk(P.weights(b), rel), band = P.band(Math.round(k.score)), pairs = [];
        rel.use.forEach((i, n) => rel.use.slice(n + 1).forEach((j) => pairs.push({ pair: b.items[i].ticker + ' and ' + b.items[j].ticker, correlation: Number(rel.r[i][j].toFixed(2)) })));
        pairs.sort((p, q) => q.correlation - p.correlation);
        out.diversification = tidy({ score_of_100: Math.round(k.score), verdict: band[1], meaning: band[2], behaves_like_unrelated_stocks: num(k.bets, 2), average_correlation: num(k.avg, 2), most_alike: pairs.slice(0, 5), least_alike: pairs.slice(-3).reverse(),
          not_included: b.items.filter((_, i) => !rel.use.includes(i)).map((i) => i.ticker) });
      }
      return tidy(out);
    }
  },
  {
    name: 'check_stock_for_portfolio', title: 'Check a stock against the portfolio', read: true,
    description: 'Would buying this stock or ETF diversify or concentrate the user’s portfolio? Based on two years of weekly returns and the weights by holding, sector and country.',
    input: obj({ ticker: TICKER, share_pct: { type: 'number', minimum: 0.5, maximum: 50, description: 'Size of the purchase as a share of the portfolio afterwards. Default: about an average position' }, include_etfs: { type: 'boolean', description: 'Default true' } }, ['ticker']),
    run: async (a, x) => {
      const r = stock(x.db, a.ticker), { b } = await book(x, a.include_etfs);
      if (!b.items.length) bad('The trading journal has no open positions with a price, so there is nothing to compare with.');
      const share = a.share_pct || P.usualShare(b.items.length), own = await returnsOf(x, r.main || r.ticker), c = P.check(b, await Promise.all(b.items.map((i) => returnsOf(x, i.ticker))), r.main ? x.db.get(r.main) || r : r, own, share / 100);
      return tidy({ ticker: r.ticker, name: r.name, verdict: c.verdict ? P.WORD[c.verdict][0] : 'No verdict possible, too little price history', reason: c.verdict ? plain(P.reason(c)) : null, already_owned_pct: c.held ? pct(c.held) : null, share_after_purchase_pct: pct(c.share), purchase_amount: Math.round(c.amount) + ' ' + b.cur,
        diversification_score: c.after === undefined ? null : { before: Math.round(c.before), after: Math.round(c.after) }, correlation_with_the_rest: num(c.corr, 2), most_similar_holding: c.closest ? { ticker: c.closest.ticker, correlation: num(c.closest.r, 2) } : null,
        sector: { name: c.sector, share_before_pct: pct(c.sectorShare[0]), share_after_pct: pct(c.sectorShare[1]) }, country: { name: c.country, share_before_pct: pct(c.countryShare[0]), share_after_pct: pct(c.countryShare[1]) } });
    }
  },
  {
    name: 'get_performance', title: 'Performance against indices', read: true,
    description: 'Time-weighted return of the user’s single stocks (without ETFs, crypto and certificates) compared with common indices, plus what the same money in an index would have made.',
    input: obj({ period: { type: 'string', enum: PERF.SPANS.map((s) => s[0]), description: 'ytd, all, or the number of years. Default all' }, indices: { type: 'array', minItems: 1, maxItems: PERF.INDICES.length, items: { type: 'string', enum: PERF.INDICES.map((i) => i.key) }, description: 'Default: world, sp500, nasdaq' } }),
    run: async (a, x) => {
      const plan = PERF.plan(await x.konto.trades(), context(x)), keys = a.indices || PERF.INDICES.filter((i) => i.on).map((i) => i.key);
      if (!plan.stocks.length) return { note: 'The trading journal has no single stocks.' };
      const all = async (list, load) => Object.fromEntries(await Promise.all(list.map(async (k) => [k, await load(k)])));
      const [bars, fx, index] = await Promise.all([all(plan.stocks.map((s) => s.symbol).filter(Boolean), x.market.bars), all(plan.curs, x.market.fx), all(PERF.INDICES.filter((i) => keys.includes(i.key)).map((i) => i.key), (k) => x.market.bars(PERF.INDICES.find((i) => i.key === k).symbol))]);
      const run = PERF.run(plan, { bars, fx, index }), want = a.period || 'all', span = want === 'all' || PERF.startOf(run, want) > 0 ? want : 'all', from = PERF.startOf(run, span), rows = PERF.compare(run, from, keys), names = rows.map((r) => r.name);
      return tidy({ currency: run.cur, period: span, note: span === want ? null : 'The journal is shorter than the period asked for, so this covers all of it.', from: PERF.isoOf(run.days[from]), to: PERF.isoOf(run.days[run.days.length - 1]), money_invested: Math.round(PERF.paidIn(run, from)),
        comparison: rows.map((r) => tidy({ name: r.name, return_pct: pct(r.total), per_year_pct: pct(r.year), largest_drop_pct: pct(r.fall), gain: Math.round(r.gain) })),
        by_year_pct: PERF.years(run, keys).map((y) => ({ year: y.year, ...Object.fromEntries(y.v.map((v, i) => [names[i], pct(v)])) })), stocks_counted: run.n, left_out: run.left, without_price_history: run.carried,
        method: 'Including dividends and order fees, before taxes. Indices are represented by ETFs in euros.' });
    }
  }
];

function findSearch(all, name) {
  const low = W.cleanName(name).toLowerCase();
  return all.find((f) => f.name.toLowerCase() === low) || bad('There is no saved search “' + name + '”.' + (all.length ? ' Existing: ' + all.map((f) => f.name).join(', ') + '.' : ' Nothing has been saved yet.'));
}

module.exports = { TOOLS, CRITERIA };
