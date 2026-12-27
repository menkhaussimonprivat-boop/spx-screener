/* Geprüfte Regeln und Backtest: zwei Seiten des Dashboards.
   Oben reine Textbausteine (in tests/strategies.test.js geprüft), unten das Zeichnen der Kurven im Browser. */
(function (root, factory) {
  var node = typeof module === 'object' && module.exports;
  var api = factory(node ? require('./info.js') : root.ScreenerInfo, node ? require('./logic.js') : root.ScreenerLogic);
  if (node) module.exports = api;
  else root.ScreenerStrategies = api;
})(typeof self !== 'undefined' ? self : this, function (I, L) {
  'use strict';
  function lab(html, key) { return I ? I.label(html, key) : html; }       /* Bezeichnung mit Info-Knopf */

  var KIND_HEAD = { swing: 'Swing: weeks to three months', lang: 'Long term: six months and longer', kontrolle: 'Check of the calculation engine' };
  var VERDICT_TEXT = {
    gestuetzt: 'Better than the average stock in every period and statistically notable, also after market risk.',
    hinweis: 'Better than the average stock in every period. An edge remains after market risk, but it is not statistically confirmed.',
    marktrisiko: 'Ahead of the average stock, but only because these stocks move more with the market. Take that out and nothing is left.',
    kein_vorteil: 'Indistinguishable from the average.',
    schadet: 'Measurably worse than the average stock.',
    zu_wenig: 'Too few purchases for a verdict.'
  };
  var VERDICT_ORDER = [['gestuetzt', 'Supported'], ['hinweis', 'Indication'], ['marktrisiko', 'Market risk only'], ['kein_vorteil', 'No edge'], ['schadet', 'Worse'], ['zu_wenig', 'Too few cases']];
  var LIMITS = [
    ['Current index members only.', 'Companies that left the index or failed are missing. That mainly flatters rules that buy fallen stocks: the test doesn’t see the bankruptcies after the crash.'],
    ['More risk rather than more skill.', 'Stocks that have fallen a lot swing more than the market, and most purchases fell into sell-offs after which the market recovered. A large part of the gap is therefore the reward for more risk. What remains after that is shown for each rule.'],
    ['Many attempts.', 'This backtest looked at about 150 variants, the combination study at more than a thousand more. With so many attempts, some look good by chance. A t-value around 2 is therefore an indication and not proof.'],
    ['A few crises carry the result.', 'Deep discounts occur almost only in sell-offs such as 2008, 2020 and 2022. The number of independent experiences is much smaller than the number of purchases.'],
    ['The VH signals are a rebuild.', 'The original indicator is not public. The result applies to the version in this screener.'],
    ['Elliott waves are a matter of interpretation.', 'Tested was the indicator’s mechanical count with its default values, week by week as it was displayed at the time: confirmed turning points plus the provisional end. Counting by hand leads to other waves. The test says nothing about those.'],
    ['Fundamentals only since 2013.', 'Rules with quality or fair value therefore cover a shorter period. Analyst estimates are not available for the past, so the P/E of the next years is missing in the test.'],
    ['The past.', 'No result here tells you what will happen next. Not investment advice.']
  ];

  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function esc(s) { return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function de(x, d) {
    if (!isNum(x)) return '–';
    var p = Math.abs(x).toFixed(d === undefined ? 1 : d).split('.'), s = p[0].replace(/\B(?=(\d{3})+$)/g, ',') + (p[1] ? '.' + p[1] : '');
    return (x < 0 && Number(s.replace(/[.,]/g, '')) !== 0 ? '−' : '') + s;
  }
  function signed(x, d) { return !isNum(x) ? '–' : (x > 0 ? '+' : '') + de(x, d); }
  function pct(x, d, sign) { return !isNum(x) ? '–' : (sign ? signed(x, d === undefined ? 0 : d) : de(Math.abs(x), d === undefined ? 0 : d)) + '%'; }
  function dateText(iso, short) { return L.fmtDate(iso, short) || '–'; }
  function daysText(n) { return n === 0 ? 'today' : n === 1 ? '1 trading day ago' : n + ' trading days ago'; }
  function marketWord(m) { return !m || !isNum(m.dd_avg) ? '–' : m.panic ? 'Panic' : m.dd_avg > -12 ? 'Calm' : 'Tense'; }
  /* „held for 6 months“, aber „held until the sell signal“ und „held up to 24 months“ */
  function held(hold) { return 'held ' + (/^\d/.test(hold) ? 'for ' : '') + hold; }
  function tag(code, label) { return '<span class="tag v-' + esc(code) + '">' + esc(label) + '</span>'; }
  function list(names) { return names.length < 2 ? names.join('') : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1]; }

  /* Ein Satz je Regel: Was hat der Backtest ergeben? */
  function ruleSentence(s) {
    if (!s || !s.n_trades || !isNum(s.avg)) return '';
    var x = isNum(s.excess) ? s.excess : 0;
    var versus = Math.abs(x) < 0.5 ? 'about the same as the average stock over the same period'
      : 'which is ' + de(Math.abs(x), Math.abs(x) >= 2 ? 0 : 1) + ' percentage points ' + (x > 0 ? 'more' : 'less') + ' than the average stock over the same period';
    var t = s.n_trades + ' purchases from ' + s.from + ' to ' + s.to + ', ' + held(s.hold) + ': ' + pct(s.avg, 0, true) + ' on average, ' + versus + '.';
    if (x >= 0.5 && isNum(s.alpha) && isNum(s.beta)) {
      t += ' Part of this is higher market risk: these stocks swing about ' + de(s.beta, 1) + ' times as much as the market. After accounting for that, ' + de(s.alpha, 0) +
        ' points remain, ' + (isNum(s.alpha_t) && s.alpha_t >= 2 ? 'which is also statistically significant.' : 'which is not statistically confirmed.');
    }
    if (isNum(s.win) && isNum(s.p10)) t += ' ' + pct(100 - s.win) + ' of the purchases ended in a loss, and one in ten lost more than ' + pct(s.p10) + '.';
    return t;
  }
  function survivorSentence(share) {
    return isNum(share) ? 'The edge would be gone if ' + pct(share) + ' of all cases had been a total loss that the test cannot see.' : '';
  }

  /* ── Kandidaten ── */
  var CUR_SYM = { USD: '$', EUR: '€', GBP: '£', GBp: 'p', GBX: 'p', JPY: '¥' };
  function curSym(it) { var c = it.cur || (!it.ctry || it.ctry === 'US' ? 'USD' : ''); return CUR_SYM[c] || c; }
  function ccTag(it) { return it.ctry && it.ctry !== 'US' ? '<span class="cc">' + esc(it.ctry) + '</span>' : ''; }
  /* Wann eine Regel ausgelöst hat, und was der Kurs seither gemacht hat. */
  function whenText(ago, date, since) {
    return ago ? daysText(ago) + (isNum(since) ? ', ' + pct(since, 0, true) + ' since' : '') : 'on ' + dateText(date, true);
  }
  /* Warum eine Aktie auf der Liste steht: jede ausgelöste Regel, und jede weitere, deren Bedingung heute gilt.
     Bei einer Regel über mehrere Durchschnitte steht jeder dabei, unter dessen Schwelle der Kurs liegt. Bei einem genügt der Name der Regel. */
  function reasons(it, setups) {
    var out = (it.setups || []).map(function (s) {
      var rule = setups[s.key] || {}, hits = (s.hits || []).filter(function (h) { return isNum(h[1]); });
      return { name: hits.length >= 2 ? list(hits.map(function (h) { return pct(h[1], 0) + ' below the ' + h[0]; })) : rule.name || s.key, verdict: rule.verdict, label: rule.verdict_label,
        when: whenText(isNum(s.days_ago) ? s.days_ago : it.days_ago, s.date || it.date, isNum(s.since) ? s.since : it.since) };
    });
    (it.also || []).forEach(function (a) { var rule = setups[a.key] || {}; out.push({ name: rule.name || a.key, verdict: rule.verdict, label: rule.verdict_label, when: 'met for a while' }); });
    return out;
  }
  /* Qualitätsschwelle: derselbe Satz wie in der E-Mail (notify.quality_text). */
  function qualityNote(c) {
    if (!c || !c.min_quality) return '';
    var b = c.below_quality || {}, n = b.n || 0, none = b.no_score || 0, rest = n - none, one = n === 1;
    var t = 'Only stocks with a quality score of at least ' + c.min_quality + ' are listed.';
    if (!n) return t;
    t += ' ' + de(n, 0) + ' more ' + (one ? 'meets a rule but is left out' : 'meet a rule but are left out');
    /* Nur ein Grund: gleich im Satz nennen. Die Klammer mit der Aufteilung braucht es erst bei zwei Gründen. */
    if (!none) return t + ' because ' + (one ? 'its score is' : 'their scores are') + ' lower.';
    if (!rest) return t + ' because ' + (one ? 'it has' : 'they have') + ' no score (financial statements are missing).';
    return t + ' (' + de(rest, 0) + ' with a lower score, ' + de(none, 0) + ' without a score because financial statements are missing).';
  }
  /* Nachsatz: Wie viele Aktien scheitern allein an dieser Bedingung, und bei wie vielen fehlt nur die Angabe dazu? */
  function onlyHere(b, what) {
    var n = (b || {}).n || 0, unknown = (b || {}).unknown || 0;
    if (!n) return '';
    return ' ' + de(n, 0) + (n === 1 ? ' more stock fails' : ' more stocks fail') + ' on this alone' +
      (!unknown ? '' : unknown === n ? ' because ' + what : ', ' + de(unknown, 0) + ' of them because ' + what) + '.';
  }
  /* Mindest-Börsenwert: derselbe Satz wie in der E-Mail (notify.mcap_text). */
  function mcapNote(c) {
    var m = c && c.min_mcap_musd;
    if (!m) return '';
    return 'The market cap has to be at least ' + (m >= 1000 ? '$' + de(m / 1000, m % 1000 ? 1 : 0) + 'bn' : '$' + de(m, 0) + 'm') + '.' + onlyHere(c.below_mcap, 'the market cap is unknown');
  }
  /* Wachstum laut Prognose: derselbe Satz wie in der E-Mail (notify.growth_text). */
  function growthNote(c) {
    var least = c && c.min_growth, up = c && c.forecast_growth;
    if (!least && !up) return '';
    return 'Revenue and EPS are expected to grow ' + (least
      ? 'by at least ' + de(least, least % 1 ? 1 : 0) + '% in each of the next two fiscal years (analyst estimates)' + (up ? ' and to keep growing in the third (projected).' : '.')
      : 'in each of the next three fiscal years (two years of analyst estimates, the third projected).') + onlyHere(c.below_growth, 'estimates are missing');
  }
  function won(v) { return v === 'gestuetzt' || v === 'hinweis'; }                             /* Urteile, mit denen eine Regel von sich aus Kandidaten liefert */
  /* Zusatz unter der Aktie: die Gründe, darunter die Zahlen, auf die es bei diesen Regeln ankommt. */
  function candMore(it, setups) {
    var first = (it.setups || [])[0] || {}, h = '<span class="why">' + (it['new'] ? '<span class="new">New</span>' : '') + reasons(it, setups).map(function (r) {
      return esc(r.name) + (won(r.verdict) ? ' ' + tag(r.verdict, r.label) : '') + ' <em>' + esc(r.when) + '</em>';
    }).join('<br>') + '</span><span class="facts">';
    function fact(k, v) { if (v) h += '<span><em>' + esc(k) + '</em> ' + esc(v) + '</span>'; }
    fact(first.what || '200-week average', isNum(first.dist) ? pct(first.dist, 0, true) : isNum(it.dist200) ? pct(it.dist200, 0, true) : '');
    /* Regeln ohne Abstand zu einem Durchschnitt (etwa die RSI-Divergenz): den Wochen-RSI dazuschreiben */
    if ((it.setups || []).some(function (s) { return !isNum(s.dist); })) fact('Weekly RSI', isNum(it.rsi_w) ? de(it.rsi_w, 0) : '');
    fact('Quality score', it.quality !== null && it.quality !== undefined && it.q_n ? it.quality + '/' + it.q_n : '');
    fact('Forward P/E', isNum(it.fpe1) && it.fpe1 > 0 ? de(it.fpe1, 1) : '');
    fact('Distance to fair value', isNum(it.upside) ? pct(it.upside, 0, true) : '');
    return h + '</span>';
  }
  function nearMore(it, setups) {
    return '<span class="why">' + pct(it.dist, 1) + ' below the ' + esc(it.what) + ', trigger at ' + pct(it.trigger) + '</span>' + (setups[it.key] ? '<span class="facts"><span><em>Rule</em> ' + esc(setups[it.key].name) + '</span></span>' : '');
  }
  /* Zeile ohne die Daten der Aktienliste: wenn eine Aktie der Kandidaten dort (noch) fehlt */
  function bareRow(it, more) {
    return '<button type="button" class="srow bare" data-t="' + esc(it.ticker) + '"><span class="who"><b>' + esc(it.ticker) + ccTag(it) + '</b><span>' + esc(it.name) + '</span></span><span class="val"><span class="num">' +
      (isNum(it.price) ? de(it.price, 2) + '\u00a0' + esc(curSym(it)) : '') + '</span></span><span class="more">' + more + '</span></button>';
  }

  /* Seite »Geprüfte Regeln«. draw(eintrag, zusatz) zeichnet die Zeile einer Aktie wie überall sonst, oder gibt null zurück, wenn es sie nicht kennt.
     noBacktest: Die Seite „Backtest“ ist ausgeblendet, dann gibt es auch keinen Knopf dorthin. */
  function candidatesHtml(c, dataDate, draw, noBacktest) {
    if (!c) return '<div class="empty"><b>No candidates yet</b><p>They are created with the next daily run.</p></div>';
    var setups = {}, rules = c.setups || [], items = c.items || [], near = c.near || [], h = '<div class="page">';
    rules.forEach(function (s) { setups[s.key] = s; });
    function rows(arr, more) { return '<div class="group">' + arr.map(function (it) { var m = more(it, setups); return (draw && draw(it, m)) || bareRow(it, m); }).join('') + '</div>'; }
    function group(title, key, arr, more) { return arr.length ? '<h2 class="gh"><span>' + lab(title, key) + '</span><span class="many">' + de(arr.length, 0) + '</span></h2>' + rows(arr, more) : ''; }
    var own = rules.some(function (s) { return s.chosen; }), good = rules.filter(function (s) { return won(s.verdict); })[0];
    h += '<p class="lead">Stocks for which ' + (rules.length > 1 ? 'one of the ' : 'the ') + (rules.length > 1 ? rules.length + ' rules' : 'rule') + ' has triggered. After the trigger they stay ' + esc(c.window) + ' trading days on the list.</p>';
    if (own && good) h += '<p class="note">Rules marked ' + tag(good.verdict, good.verdict_label) + ' were ahead of the average stock in the backtest. The others were added in addition, regardless of the test result. What each rule achieved is shown below the list.</p>';
    if (dataDate && c.date && c.date !== dataDate) h += '<p class="callout">The candidates are from ' + esc(dateText(c.date)) + ', the prices from ' + esc(dateText(dataDate)) + '. The next daily run evens this out.</p>';
    if (c.note) h += '<p class="callout">' + esc(c.note) + '</p>';
    h += group('New', 'cand_new', items.filter(function (i) { return i['new']; }), candMore) + group('Still active', 'cand_active', items.filter(function (i) { return !i['new']; }), candMore);
    if (!items.length && !c.note) h += '<div class="group"><div class="empty"><b>No rule triggers today</b><p>This is normal: deep discounts are rare.</p></div></div>';
    h += group('Close to triggering', 'cand_near', near, nearMore);

    if (rules.length) {
      h += '<h2 class="gh">The rules</h2><div class="stlist">' + rules.map(function (s) {
        var n = items.filter(function (i) { return (i.setups || []).concat(i.also || []).some(function (x) { return x.key === s.key; }); }).length;
        return '<details class="st"><summary><span class="st-name">' + esc(s.name) + '</span>' + tag(s.verdict, s.verdict_label) + '<span class="st-num"><b class="num">' + n + '</b><small>Results</small></span></summary><div class="st-body"><p>' +
          esc(s.rule) + '</p><p class="dim">' + esc(ruleSentence(s)) + ' ' + esc(survivorSentence(s.breakeven)) + (s.chosen ? ' Added in addition, regardless of the backtest’s verdict.' : '') + '</p></div></details>';
      }).join('') + '</div>' + (noBacktest ? '' : '<p class="under"><button class="btn" type="button" data-view="backtest">View the backtest of all rules</button></p>');
    }
    var must = [[qualityNote(c), 'cand_quality'], [mcapNote(c), 'cand_mcap'], [growthNote(c), 'cand_growth']].filter(function (x) { return x[0]; });
    if (must.length) h += '<h2 class="gh">What every stock has to meet</h2><ul class="limits">' + must.map(function (x) { return '<li>' + lab(esc(x[0]), x[1]) + '</li>'; }).join('') + '</ul>';
    var bt = c.backtest || {}, wide = isNum(c.n_stocks) && isNum(bt.n_tickers) && c.n_stocks > bt.n_tickers * 1.5;
    h += '<p class="note">' + (wide ? 'The search covers ' + de(c.n_stocks, 0) + ' stocks worldwide, the rules were tested on ' + de(bt.n_tickers, 0) + ' stocks of the S&amp;P 500. The backtest did not examine whether they work equally well on other exchanges. ' +
      'Rules with quality criteria only apply to companies with ten years of financial history, i.e. US stocks. ' : '') + 'The backtest only knows companies that are in the index today, so the measured edge is too high. Not investment advice.' +
      (c.mail && !/^(nicht eingerichtet|not set up)/.test(c.mail) ? ' Email for this run: ' + esc(c.mail) + '.' : '') + '</p>';
    return h + '</div>';
  }

  /* ── Backtest ── */
  function verdictGroups(strategies) {
    var out = { gestuetzt: [], hinweis: [], marktrisiko: [], kein_vorteil: [], schadet: [], zu_wenig: [] };
    (strategies || []).forEach(function (s) { if (s.kind !== 'kontrolle' && out[s.verdict.code]) out[s.verdict.code].push(s.name); });
    return out;
  }

  function strategyHtml(s, bench, chosen) {
    var t = s.trades || {}, st = s.stats || {}, b = bench || {}, ew = b.ew_stats || {};
    var h = '<details class="st" data-key="' + esc(s.key) + '"><summary><span class="st-name">' + esc(s.name) + '</span>' + tag(s.verdict.code, s.verdict.label) +
      '<span class="st-num"><b class="num">' + signed(t.excess, 1) + '</b></span></summary><div class="st-body">';
    h += '<p>' + esc(s.rule) + '</p><p class="dim">' + esc(VERDICT_TEXT[s.verdict.code] || '') + (s.verdict.feeds ? ' This rule supplies candidates.' : '') +
      (chosen && !s.verdict.feeds ? ' It supplies candidates anyway: added in addition, regardless of the verdict.' : '') +
      (s.note ? ' ' + esc(s.note) : '') + '</p>';
    h += '<dl class="kpis">' +
      '<div><dt>' + lab('Edge per purchase', 'bt_excess') + '</dt><dd>' + signed(t.excess, 1) + ' points</dd><small>t-value ' + de(t.t, 1) + ', better than the average in ' + pct(t.beat) + ' of cases</small></div>' +
      (isNum(t.alpha) ? '<div><dt>' + lab('After market risk', 'bt_alpha') + '</dt><dd>' + signed(t.alpha, 1) + ' points</dd><small>t-value ' + de(t.alpha_t, 1) + ', moves ' + de(t.beta, 1) + ' times as much as the market</small></div>' : '') +
      '<div><dt>' + lab('Purchases', 'bt_trades') + '</dt><dd>' + de(s.n_trades, 0) + '</dd><small>' + pct(t.win) + ' with a profit, held for ' + de(t.days, 0) + ' days on average</small></div>' +
      '<div><dt>' + lab('Return per purchase', 'bt_avg') + '</dt><dd>' + pct(t.avg, 1, true) + '</dd><small>worst tenth ' + pct(t.p10, 0, true) + ', worst purchase ' + pct(t.worst, 0, true) + '</small></div>' +
      '<div><dt>' + lab('Portfolio per year', 'bt_cagr') + '</dt><dd>' + pct(st.cagr, 1, true) + '</dd><small>Average stock ' + pct(ew.cagr, 1, true) + ', invested ' + pct(s.exposure) + ' of the time</small></div>' +
      '<div><dt>' + lab('Largest drawdown', 'bt_maxdd') + '</dt><dd>' + pct(st.maxdd, 0, true) + '</dd><small>Average stock ' + pct(ew.maxdd, 0, true) + '</small></div></dl>';
    if (isNum(t.excess) && t.excess > 0 && isNum(st.cagr) && isNum(ew.cagr) && st.cagr < ew.cagr && s.exposure < 70) {
      h += '<p class="dim">As a portfolio of its own the rule trails the average stock: it was only invested ' + pct(s.exposure) + ' of the time, the rest earned no interest. It is useful as a source of individual purchases, not as a complete investment strategy.</p>';
    }
    var per = (t.periods || []).filter(function (p) { return p.n > 0; });
    if (per.length) {
      h += '<table class="mini"><thead><tr><th class="left">Period</th><th>Purchases</th><th>Edge per purchase</th></tr></thead><tbody>' + per.map(function (p) {
        return '<tr><td class="left">' + esc(p.name) + '</td><td class="num">' + p.n + '</td><td class="num">' + (isNum(p.excess) ? signed(p.excess, 1) : 'too few') + '</td></tr>';
      }).join('') + '</tbody></table>';
    }
    if (s.stress) {
      var late = (s.stress.delay || []).map(function (d) { return 'after ' + d.days + ' days ' + signed(d.excess, 1); });
      h += '<p class="dim">' + (late.length ? 'Later entry: ' + late.join(', ') + ' points. ' : '') + esc(survivorSentence(s.stress.breakeven_loss_share)) + '</p>';
    }
    h += '<figure class="fig"><figcaption><b>Performance since ' + esc(String(s.start).slice(0, 4)) + '</b><span>1 became ' + de(last(s.curve), 1) + ' with this rule, ' + de(last(b.ew), 1) +
      ' with the average stock and ' + de(last(b.spy), 1) + ' with the SPY. Logarithmic scale.</span></figcaption><div data-curve="' + esc(s.key) + '"></div></figure>';
    return h + '</div></details>';
  }
  function last(a) { return a && a.length ? a[a.length - 1] : null; }

  function studyCell(x) {
    if (!x) return '<td class="dim">–</td>';
    var strong = isNum(x.t) && Math.abs(x.t) >= 2;
    return '<td class="num' + (strong ? ' strong' : '') + '" title="t-value ' + de(x.t, 1) + ', ' + de(x.win, 0) + '% positive">' + signed(x.excess, 1) + '</td>';
  }

  function backtestHtml(r, chosenKeys) {
    if (!r) return '<div class="empty"><p>The backtest report is missing.</p><p>It is created in the repository under “Actions” by the “Backtest” workflow.</p></div>';
    var m = r.meta || {}, S = r.strategies || [], g = verdictGroups(S), H = m.horizons || [];
    var y0 = String(m.start || m.from || '').slice(0, 4), y1 = String(m.to || '').slice(0, 4);
    var feeds = S.filter(function (s) { return s.verdict.feeds; });
    var h = '<div class="page"><h2>Backtest of the strategies</h2>';
    h += '<p class="lead">' + m.n_strategies + ' rules from this screener, tested on ' + m.n_tickers + ' stocks of today’s S&amp;P 500 from ' + y0 + ' to ' + y1 +
      '. The benchmark is the average stock over the same period.</p>';
    h += '<h3>Results in brief</h3><ul class="findings">';
    VERDICT_ORDER.forEach(function (v) {
      var names = g[v[0]];
      /* Bei vielen Regeln hilft die Aufzählung nicht: Dann steht hier die Zahl, das Urteil trägt unten jede Regel selbst. */
      if (names.length) h += '<li>' + tag(v[0], v[1]) + ' ' + (names.length > 6 ? names.length + ' rules. ' + esc(VERDICT_TEXT[v[0]]) : esc(list(names)) + '.') + '</li>';
    });
    var ownKeys = chosenKeys || [], own = S.filter(function (s) { return ownKeys.indexOf(s.key) >= 0 && !s.verdict.feeds; });
    h += '</ul><p>' + (feeds.length ? 'These supply candidates: ' + esc(list(feeds.map(function (s) { return s.name; }))) + '.' : 'No rule has passed.') +
      (own.length ? ' Added in addition, regardless of the verdict: ' + esc(list(own.map(function (s) { return s.name; }))) + '.' : '') + '</p>';
    if (feeds.some(function (s) { return s.group === 'Averages'; })) {
      h += '<p class="callout">Rules that buy fallen stocks are exactly those the test flatters most: it only knows companies that are still in the index today. ' +
        'Companies that went bankrupt after a crash are missing. The true edge is smaller than the measured one.</p>';
    }

    h += '<h3>All rules in the portfolio test</h3><p class="note">Portfolio with at most ' + m.max_pos + ' equal positions. A signal counts at the close, the purchase is made at the open of the next trading day. ' +
      'Returns with dividends, ' + de(m.cost_pct, 2) + '% costs per purchase and sale. “Points per purchase” is the return of a purchase minus the return of the average stock over the same days. ' +
      'The t-value measures the distance from chance; from about 2 a result counts as notable.</p>';
    ['lang', 'swing', 'kontrolle'].forEach(function (kind) {
      var part = S.filter(function (s) { return s.kind === kind; }).sort(function (a, b) { return ((b.trades || {}).excess || 0) - ((a.trades || {}).excess || 0); });
      if (!part.length) return;
      h += '<h4 class="ends"><span>' + KIND_HEAD[kind] + '</span><small>Points per purchase</small></h4><div class="stlist">' + part.map(function (s) { return strategyHtml(s, (r.bench || {})[s.start], ownKeys.indexOf(s.key) >= 0); }).join('') + '</div>';
    });

    if ((r.levels || []).length && H.length) {
      var hz = H[H.length - 1], avgs = [], pcts = [];
      r.levels.forEach(function (l) { if (avgs.indexOf(l.avg) < 0) avgs.push(l.avg); if (pcts.indexOf(l.pct) < 0) pcts.push(l.pct); });
      h += '<h3>The deeper the discount, the larger the gap</h3><p class="note">Excess return over the average stock after ' + esc(hz) + ' in percentage points, number of cases in brackets. Columns: distance of the price to its average over 200 weeks, 50 weeks and 100 days. ' +
        'The first day on which the price is this far below its average counts. A large part of this gap is higher market risk and survivorship bias, see limits.</p><div class="tablewrap"><table class="study"><thead><tr><th class="name plain">Discount</th>' +
        avgs.map(function (a) { return '<th class="plain">' + esc(a.replace(' average', 's').replace('-', ' ')) + '</th>'; }).join('') + '</tr></thead><tbody>';
      pcts.forEach(function (p) {
        h += '<tr><td class="name">from ' + p + '%</td>' + avgs.map(function (a) {
          var l = r.levels.filter(function (x) { return x.avg === a && x.pct === p; })[0], x = l && l.h ? l.h[hz] : null;
          return x ? '<td class="num' + (isNum(x.t) && Math.abs(x.t) >= 2 ? ' strong' : '') + '">' + signed(x.excess, 1) + ' <span class="dim">(' + x.n + ')</span></td>' : '<td class="dim">–</td>';
        }).join('') + '</tr>';
      });
      h += '</tbody></table></div>';
    }

    if ((r.signals || []).length) {
      h += '<h3>What happened after the ' + r.signals.length + ' signals</h3><p class="note">Excess return over the average stock in percentage points, each signal bought on its own and held for a fixed time. ' +
        'Bold: statistically notable (t-value from 2). With more than 100 fields, some bold values are to be expected by chance alone.</p><div class="tablewrap"><table class="study"><thead><tr><th class="name plain">Signal</th><th class="plain">Cases</th>' +
        H.map(function (x) { return '<th class="plain">' + esc(x) + '</th>'; }).join('') + '</tr></thead><tbody>';
      r.signals.forEach(function (s) {
        h += '<tr><td class="name">' + esc(s.label) + '</td><td class="num">' + de(s.n, 0) + '</td>' + H.map(function (x) { return studyCell((s.h || {})[x]); }).join('') + '</tr>';
      });
      h += '</tbody></table></div>';
    }

    if ((r.vh_modes || []).length) {
      var cols = r.vh_modes[0].strategies;
      h += '<h3>Cross-check: other hole detection</h3><p class="note">The indicator knows three ways to detect a hole. Points per purchase for the VH rules with each of the three.</p>' +
        '<div class="tablewrap"><table class="study"><thead><tr><th class="name plain">Detection</th>' + cols.map(function (c) { return '<th class="plain">' + esc(c.name) + '</th>'; }).join('') + '</tr></thead><tbody>';
      r.vh_modes.forEach(function (row) {
        h += '<tr><td class="name">' + esc(row.mode) + (row.used ? ' (in use)' : '') + '</td>' + row.strategies.map(function (c) {
          return '<td class="num' + (isNum(c.t) && Math.abs(c.t) >= 2 ? ' strong' : '') + '">' + signed(c.excess, 1) + '</td>';
        }).join('') + '</tr>';
      });
      h += '</tbody></table></div>';
    }

    h += '<h3>Limits of this test</h3><ul class="limits">' + LIMITS.map(function (l) { return '<li><b>' + l[0] + '</b> ' + l[1] + '</li>'; }).join('') + '</ul>';
    return h + '<p class="note">Calculated on: ' + esc(m.generated_at || '–') + '.</p></div>';
  }

  /* ── Zeichnen ── */
  function curveConfig(s, bench) {
    var x = bench.t.map(function (d) { return d * 864e5; });
    function lg(a) { return a.map(function (v) { return isNum(v) && v > 0 ? Math.log(v) / Math.LN10 : null; }); }
    var all = s.curve.concat(bench.ew, bench.spy).filter(function (v) { return isNum(v) && v > 0; });
    var lo = Math.min.apply(null, all), hi = Math.max.apply(null, all);
    var steps = [0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200];
    var i0 = 0, i1 = steps.length - 1;
    while (i0 < steps.length - 2 && steps[i0 + 1] <= lo) i0++;
    while (i1 > i0 + 1 && steps[i1 - 1] >= hi) i1--;
    var ticks = steps.slice(i0, i1 + 1);
    return {
      title: 'Performance: ' + s.name, h: 250, x: x, minPoints: 2,
      ymin: Math.log(ticks[0]) / Math.LN10, ymax: Math.log(ticks[ticks.length - 1]) / Math.LN10,
      yticks: ticks.map(function (v) { return Math.log(v) / Math.LN10; }),
      yfmt: function (v) { var raw = Math.pow(10, v); return de(raw, raw < 1 ? 1 : 0); },
      vfmt: function (v) { return de(Math.pow(10, v), 2); },
      series: [
        { name: 'This rule', type: 'line', y: lg(s.curve), color: 'var(--s1)', end: true },
        { name: 'Average stock', type: 'line', y: lg(bench.ew), color: 'var(--ctx)', ctx: 1 },
        { name: 'SPY', type: 'line', y: lg(bench.spy), color: 'var(--ctx2)', ctx: 2 }
      ]
    };
  }

  /* Kurven erst zeichnen, wenn eine Regel aufgeklappt wird: Erst dann hat das Diagramm eine Breite. */
  function mountBacktest(rootEl, r, C) {
    if (!r || !C) return;
    var byKey = {};
    (r.strategies || []).forEach(function (s) { byKey[s.key] = s; });
    Array.prototype.forEach.call(rootEl.querySelectorAll('details.st'), function (d) {
      d.addEventListener('toggle', function () {
        var slot = d.querySelector('[data-curve]'), s = byKey[d.dataset.key];
        if (!d.open || !slot || slot.dataset.done || !s) return;
        slot.dataset.done = '1';
        var bench = (r.bench || {})[s.start];
        if (bench) C.xy(slot, curveConfig(s, bench));
      });
    });
  }

  return {
    de: de, signed: signed, pct: pct, dateText: dateText, daysText: daysText, whenText: whenText, marketWord: marketWord, list: list, ruleSentence: ruleSentence,
    esc: esc, survivorSentence: survivorSentence, reasons: reasons, qualityNote: qualityNote, mcapNote: mcapNote, growthNote: growthNote, candidatesHtml: candidatesHtml, backtestHtml: backtestHtml, verdictGroups: verdictGroups,
    curveConfig: curveConfig, mountBacktest: mountBacktest
  };
});
