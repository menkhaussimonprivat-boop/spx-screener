/* Filter in lesbarer Form: übersetzt zwischen dem, was Claude schickt und bekommt, und dem Filter des Dashboards (docs/logic.js).
   Unbekanntes wird nie still weggelassen, sondern mit den gültigen Werten gemeldet. Sonst liefe eine Suche mit weniger Bedingungen, als gewünscht waren. */
'use strict';
const { L, S } = require('./shared.js');

const UNIVERSE = { sp500: 'S', ftse_all_world: 'W', ftse_global_all_cap: 'A' };
const AXIS = ['valuation', 'expected_growth', 'past_growth', 'profitability', 'balance_sheet', 'payout'];      /* Reihenfolge wie L.AXES */
const METRIC_KEYS = L.METRICS.map((m) => m.key);

class InputError extends Error {}
const bad = (text) => { throw new InputError(text); };

const SCHEMA = {
  type: 'object', additionalProperties: false,
  description: 'Conditions a stock has to meet. All of them apply together. Call list_filter_options for metric keys, signals, rules and sectors.',
  properties: {
    text: { type: 'string', maxLength: 60, description: 'Part of the ticker or company name' },
    universe: { type: 'string', enum: Object.keys(UNIVERSE) },
    region: { type: 'string', enum: L.REGIONS.map((r) => r[0]) },
    country: { type: 'string', description: 'ISO code of the country of the exchange, e.g. DE' },
    sector: { type: 'string', description: 'Sector as given by list_filter_options' },
    metrics: {
      type: 'array', maxItems: METRIC_KEYS.length,
      description: 'Limits for single metrics. Percentages are plain numbers (20 means 20%), market cap (mcap_usd) is in billions of dollars. Distances are negative below the reference: sma200w_dist with max -20 means at least 20% below the 200-week average.',
      items: { type: 'object', additionalProperties: false, required: ['metric'], properties: { metric: { type: 'string', enum: METRIC_KEYS }, min: { type: 'number' }, max: { type: 'number' } } }
    },
    forward_pe_year: { type: 'integer', minimum: 1, maximum: 5, description: 'Year used by the metric fpe_sel, 1 = next fiscal year (default)' },
    fair_value_method: { type: 'string', enum: L.FV_METHODS.map((m) => m[0]), description: 'Method used by the metric upside. Default fv = median of all methods' },
    signals: { type: 'array', items: { type: 'string' }, description: 'Technical signals active now, by code' },
    signals_match: { type: 'string', enum: ['any', 'all'] },
    min_signals: { type: 'integer', minimum: 1, maximum: 16 },
    only_new_signals: { type: 'boolean' },
    rules: { type: 'array', items: { type: 'string' }, description: 'Buy rules triggered recently, by key' },
    rules_match: { type: 'string', enum: ['any', 'all'] },
    within_days: { type: 'integer', minimum: 1, maximum: 30, description: 'Trading days since the rule was triggered. Default 10' },
    forecast_growth: { type: 'boolean', description: 'Analysts expect revenue and earnings per share to rise in each of the next two years' },
    complete_data: { type: 'boolean', description: 'Only stocks with all ten quality criteria and at least three fair value methods' },
    spider: {
      type: 'object', additionalProperties: false, description: 'Percentile ranks from 0 to 100 on the six axes of the spider chart. 100 is best.',
      properties: { ...Object.fromEntries(AXIS.map((a) => [a, { type: 'integer', minimum: 0, maximum: 100 }])),
        mode: { type: 'string', enum: ['min', 'like'], description: 'min: at least these ranks (default). like: a similar profile' }, similarity: { type: 'integer', minimum: 50, maximum: 99, description: 'Only for like, default 85' } }
    }
  }
};

function pickAll(list, valid, what) {
  const out = [...new Set((list || []).map(String))], wrong = out.filter((x) => !valid.includes(x));
  if (wrong.length) bad('Unknown ' + what + ': ' + wrong.join(', ') + '. Valid are: ' + valid.join(', ') + '.');
  return out;
}
/* Groß- und Kleinschreibung verzeihen, mehr nicht. Die genaue Schreibweise geht vor: GBP sind Pfund, GBp sind Pence. */
function one(value, valid, what) {
  const hit = valid.includes(value) ? value : valid.find((v) => v.toLowerCase() === String(value).trim().toLowerCase());
  return hit || bad('Unknown ' + what + ' “' + value + '”. Valid are: ' + valid.join(', ') + '.');
}

/* Lesbare Form → Filter des Dashboards */
function toFilter(x, db) {
  const f = S.filter({});
  x = x || {};
  if (x.text) f.q = String(x.text).trim();
  if (x.universe) f.liste = UNIVERSE[x.universe];
  if (x.region) f.region = x.region;
  if (x.country) f.land = one(x.country, db.countries, 'country');
  if (x.sector) f.sector = one(x.sector, db.sectors, 'sector');
  (x.metrics || []).forEach((m) => {
    const lo = m.min === undefined ? null : m.min, hi = m.max === undefined ? null : m.max;
    if (lo === null && hi === null) bad('The metric ' + m.metric + ' needs min, max or both.');
    if (lo !== null && hi !== null && lo > hi) bad('The metric ' + m.metric + ' has a min above its max.');
    L.setRange(f, m.metric, lo, hi);
  });
  if (x.forward_pe_year) f.peYear = x.forward_pe_year;
  if (x.fair_value_method) f.fvMethod = x.fair_value_method;
  f.signals = pickAll(x.signals, db.signals.map((s) => s.code), 'signal');
  if (x.signals_match) f.sigMode = x.signals_match;
  if (x.min_signals) f.minSig = x.min_signals;
  f.onlyNew = !!x.only_new_signals;
  f.rules = pickAll(x.rules, db.rules.map((r) => r.key), 'rule');
  if (x.rules_match) f.ruleMode = x.rules_match;
  if (x.within_days) f.days = x.within_days;
  f.growth = !!x.forecast_growth;
  f.completeOnly = !!x.complete_data;
  if (x.spider) {
    const net = AXIS.map((a) => (x.spider[a] === undefined ? null : x.spider[a]));
    if (!L.netSet(net)) bad('The spider filter needs a rank on at least one axis: ' + AXIS.join(', ') + '.');
    f.net = net;
    if (x.spider.mode) f.netMode = x.spider.mode;
    if (x.spider.similarity) f.netCut = x.spider.similarity;
  }
  return f;
}

/* Filter des Dashboards → lesbare Form. So kann Claude eine gespeicherte Suche ansehen, ändern und wieder speichern. */
function fromFilter(f) {
  const x = {};
  if (f.q) x.text = f.q;
  if (f.liste) x.universe = Object.keys(UNIVERSE).find((k) => UNIVERSE[k] === f.liste);
  if (f.region) x.region = f.region;
  if (f.land) x.country = f.land;
  if (f.sector) x.sector = f.sector;
  const m = L.rangesOf(f).map((r) => ({ metric: r.key, ...(r.lo === null ? {} : { min: r.lo }), ...(r.hi === null ? {} : { max: r.hi }) }));
  if (m.length) x.metrics = m;
  if (f.peYear !== 1) x.forward_pe_year = f.peYear;
  if (f.fvMethod !== 'fv') x.fair_value_method = f.fvMethod;
  if (f.signals.length) x.signals = f.signals.slice();
  if (f.sigMode !== 'any') x.signals_match = f.sigMode;
  if (f.minSig !== null) x.min_signals = f.minSig;
  if (f.onlyNew) x.only_new_signals = true;
  if (f.rules.length) { x.rules = f.rules.slice(); x.within_days = f.days; if (f.ruleMode !== 'any') x.rules_match = f.ruleMode; }
  if (f.growth) x.forecast_growth = true;
  if (f.completeOnly) x.complete_data = true;
  if (L.netSet(f.net)) {
    x.spider = {};
    f.net.forEach((v, i) => { if (v !== null) x.spider[AXIS[i]] = v; });
    if (f.netMode === 'like') { x.spider.mode = 'like'; x.spider.similarity = f.netCut; }
  }
  return x;
}
const describe = (f, db) => S.conditions(f, db.names).map((c) => c.text.replace(/\u00a0/g, ' '));

module.exports = { SCHEMA, AXIS, METRIC_KEYS, InputError, bad, one, toFilter, fromFilter, describe };
