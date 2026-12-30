/* Erklärungen zu den Kennzahlen: Jede sagt in zwei, drei Sätzen, wie der Wert gerechnet ist.
   TEXT ist das Glossar (in tests/info.test.js auf Vollständigkeit geprüft), btn() liefert den Info-Knopf,
   init() zeigt die Erklärung beim Antippen. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ScreenerInfo = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var FPE = 'Price divided by expected earnings per share. Year +1 is the current fiscal year, +2 the one after: both are the analyst consensus according to Yahoo. ' +
    'Years +3 to +5 are projected: with the analysts’ long-term growth estimate or, if there is none, with the growth from +1 to +2, limited to −10 to +30% per year.';

  /* Schlüssel → [Überschrift, Erklärung] */
  var TEXT = {
    /* Kurs und Technik */
    price: ['Price', 'Closing price of the last completed trading day on the home exchange, in that exchange’s currency. Adjusted for stock splits, not for dividends.'],
    chg_1d: ['Change from the previous day', 'Closing price relative to the close of the trading day before.'],
    chg_1m: ['Change over one month', 'Closing price relative to the close 21 trading days ago.'],
    chg_1y: ['Change over one year', 'Closing price relative to the close 252 trading days ago, without dividends.'],
    strip: ['Signal bar', 'One field per signal, in the order of the filter list. Lit fields are active, a line above means new since the last run. Tall fields use weekly candles, short ones daily candles.'],
    n_sig: ['Active signals', 'Number of signals that are active right now. Events such as an RSI divergence count for 5 trading days or 2 weekly candles, conditions such as “weekly RSI below 30” for as long as they hold.'],
    new_n: ['New signals', 'Signals that were not active in the last run.'],
    rsi_d: ['Daily RSI', 'Relative strength index over 14 daily candles (Wilder): the ratio of smoothed price gains to price losses, scaled from 0 to 100. Below 30 counts as oversold.'],
    rsi_w: ['Weekly RSI', 'Relative strength index over 14 weekly candles (Wilder). The current week counts as it stands. Below 30 counts as oversold.'],
    sma100d_dist: ['Distance to the 100-day average', 'Closing price relative to the average of the last 100 daily closes, minus 1.'],
    sma50w_dist: ['Distance to the 50-week average', 'Price relative to the average of the last 50 weekly closes, minus 1.'],
    sma200w_dist: ['Distance to the 200-week average', 'Price relative to the average of the last 200 weekly closes (almost four years), minus 1.'],
    hi52_dist: ['Distance to the 52-week high', 'Closing price relative to the highest daily high of the last 252 trading days, minus 1.'],
    lo52_dist: ['Distance to the 52-week low', 'Closing price relative to the lowest daily low of the last 252 trading days, minus 1.'],
    spark: ['Price trend', 'Closing prices of the last 252 trading days, reduced to 30 points. The lowest sits at the bottom, the highest at the top. The height therefore can’t be compared between two stocks.'],
    candle: ['Candle color in the VH system', 'State of the J line of the KDJ indicator (9, 3, 3): red when it has just crossed above 50, yellow when crossing below, dark blue above 50, light blue below. W, D and M stand for week, day and month.'],
    band: ['Band in the VH system', 'Two smoothed averages of (close + low) / 2. Red when the fast line is above the slow one, otherwise blue.'],
    hole: ['Volatility Hole', 'A zone of unusually narrow price range, bounded by the high and low of the candles that create it. “Open” means the price has not left the zone yet. Its lower and upper limits are shown behind it.'],
    ladder: ['Buy ladder', 'Share of the planned position that would be built up according to the steps of the VH system: S1 30%, S2 25%, S3 25%, S4 20%. “Stopped” means a close below the lower limit of the hole.'],
    whales: ['Whales and retail', 'Traded volume is distributed by price, older volume fades. Whales: the share more than 10% below today’s price, so clearly in profit, smoothed over five candles. Retail: the share more than 10% above the price.'],
    poc: ['Point of Control', 'The price at which most volume was traded in the aged volume distribution. Next to it the price’s distance to it.'],
    signals: ['Active signals', 'All signals that are active right now, with their age. Events count for 5 trading days or 2 weekly candles, conditions for as long as they hold.'],

    /* Qualität */
    quality: ['Quality score', 'Ten yes/no criteria on growth, stability, profitability and valuation, one point each. Whatever can’t be calculated for lack of data counts as not met. Outside the US only four years of fundamentals are available, so at most 6 points can be reached there.'],
    qbar: ['Criteria 1 to 10', 'The ten criteria of the quality score one by one: dark is met, light is not met, dashed can’t be calculated. The order matches the list on the stock page.'],
    rev_cagr: ['Past revenue growth', 'Average growth per year between the first and the last available fiscal year: up to ten years, at least four and a half.'],
    rev_fc: ['Expected revenue growth', 'Growth per year from last fiscal year’s revenue to the analyst estimate for year +2 or, if missing, year +1.'],
    ebit_cagr: ['Past EBIT growth', 'Average growth of operating profit (EBIT) per year over up to ten years. Only available if the first and last values are positive. If it went from a loss to a profit, the criterion in the quality score counts as met (“from a loss”); if it ends with a loss, it counts as missed.'],
    fc_min: ['Expected growth, weakest year', 'The analysts estimate revenue and EPS for the next two fiscal years. That makes four year-on-year growth rates, and this is the lowest of them. A value of 10% means that revenue and EPS each grow by at least 10% in both years. If an estimate is missing or the starting EPS is negative, there is no value.'],
    eps_fc: ['Expected EPS growth', 'Growth per year from last fiscal year’s earnings per share, as reported by the analysts, to the estimate for year +2. If missing, the growth from +1 to +2 or the long-term estimate.'],
    nd_ebit: ['Net debt to EBIT', 'Financial debt minus cash, divided by last fiscal year’s EBIT. Below 0 means more cash than debt. The metric uses today’s debt according to Yahoo (which includes lease liabilities), the chart uses the annual balance sheets, so the two can differ. The pale bars divide the net debt of the last balance sheet by the projected EBIT, as if debt stayed the same.'],
    ebit_pos: ['Years with an operating profit', 'Number of fiscal years with positive EBIT out of all available ones. The criterion needs at least five years.'],
    ebit_maxdd: ['Largest drop in EBIT', 'The largest decline in EBIT from an earlier peak across all available years.'],
    exp_ret: ['Expected return', 'Cash flow yield plus expected earnings growth per year, with growth limited to −10 to +20%. A rule of thumb, not a forecast.'],
    rule40: ['Rule of 40', 'Last fiscal year’s revenue growth plus the free cash flow margin of the same year, both in percent. Met from 40. The rule comes from software companies: if you earn little you should grow fast, and vice versa. Limits: acquisitions count as growth. Banks and insurers have no value.'],
    magic12: ['Magic Number 12', 'Dividend yield plus dividend growth per year over five years (Chowder rule). Met from 12. There is no value without a dividend now or five years ago. Limits: special dividends and a tiny dividend five years ago distort the growth. The original rule asks for 15 instead of 12 if the yield is below 3%.'],

    /* Bewertung */
    fv: ['Fair value', 'Median of the available methods: earnings, EBIT, operating cash flow, free cash flow and DCF. For banks and insurers only the earnings method counts, for real estate only operating cash flow. If the trailing P/E is below 1, there is no fair value.'],
    upside: ['Distance to fair value', 'Fair value divided by price, minus 1. Positive means the price is below the calculated value. The table uses the method selected in the filter.'],
    fv_pe: ['Fair value by earnings', 'Median price/earnings ratio at the end of up to the last ten fiscal years (limited to 5 to 40), times earnings per share of the last twelve months.'],
    fv_ebit: ['Fair value by EBIT', 'Median enterprise value to EBIT of the last fiscal years (limited to 4 to 35), times current EBIT, minus net debt, divided by the number of shares.'],
    fv_ocf: ['Fair value by operating cash flow', 'Median market cap to operating cash flow of the last fiscal years (limited to 4 to 40), times current operating cash flow per share.'],
    fv_fcf: ['Fair value by free cash flow', 'Median market cap to free cash flow of the last fiscal years (limited to 5 to 50), times current free cash flow per share. Free cash flow is operating cash flow minus capital expenditure.'],
    fv_dcf: ['Fair value by DCF', 'Discounted free cash flows per share: average of the last three years, five years of growth as expected (0 to 15%), five fading to 2.5%, then a perpetuity. Discount rate: 4% risk-free plus beta times 5%, so 9% at a beta of 1 (range 8 to 14%). Beta comes from the industry and rises with the company’s own net debt. Debt also counts through interest paid. Net debt is not subtracted, as that would count it twice. Limits: large repayments and big cash piles are not reflected.'],
    fv_line: ['Price and earnings-based fair value', 'Earnings per share of each fiscal year times the median P/E of the last years. The dotted part uses estimated earnings.'],
    pe_ttm: ['Trailing P/E', 'Price divided by earnings per share of the last twelve months according to Yahoo. If Yahoo’s figure fits neither net income nor the last annual report (off by more than a factor of five), net income per share of the last twelve months counts. If it is missing, last fiscal year’s earnings count.'],
    fpe: ['Forward P/E', FPE],
    peg: ['PEG ratio', 'P/E divided by annual earnings growth in percent. Below 1 counts as cheap, above 2 as expensive. Table and filter use the forward P/E (year +1). Growth: long-term analyst estimate, otherwise year +1 to +2, without the limits of the projection. Limits: a single year varies a lot, a recovery from a low or growth near zero distorts the value, and dividends and risk are missing. Without positive growth or P/E the field stays empty.'],
    ev_ebit: ['EV/EBIT', 'Enterprise value (market cap plus net debt) divided by last fiscal year’s EBIT. The pale bars use the projected EBIT of the next years.'],
    p_ocf: ['Price to operating cash flow', 'Market cap divided by last fiscal year’s operating cash flow. The pale bars use the projected cash flow.'],
    p_fcf: ['Price to free cash flow', 'Market cap divided by last fiscal year’s free cash flow (operating cash flow minus capital expenditure). The pale bars use the projected cash flow.'],
    pe_hist: ['P/E over time', 'Gray: closing price at the balance sheet date divided by that fiscal year’s earnings per share. Strong: today. Pale: with estimated earnings. The dashed line is the value used for the fair value.'],
    pe_dist: ['Distribution of the forward P/E', 'The stocks of the peer group, sorted into equally wide classes by forward P/E for year +1: “12–18” means from 12 to below 18. The upper limit is two and a half times the median, everything above is in the last class. The strong bar is the class this stock belongs to; it is counted there. Stocks without an earnings estimate or with an expected loss are left out.'],
    mcap: ['Market cap', 'Price times number of shares according to Yahoo, in the currency of the exchange.'],
    tgt: ['Price targets', 'Analyst price targets for the next twelve months according to Yahoo: average, lowest and highest target and the number of analysts.'],
    rec: ['Recommendation', 'Average of the analyst recommendations according to Yahoo on a scale from 1 (buy) to 5 (sell).'],

    /* Wachstum und Hochrechnungen */
    est: ['Estimates', 'Analyst consensus according to Yahoo for the current fiscal year (+1) and the next (+2). Yahoo states the currency; if necessary it is converted at the current exchange rate.'],
    g_rev: ['Revenue', 'Annual figures from the financial statements. Pale: years +1 and +2 according to the analyst consensus. Paler still: +3 to +5, continued with the growth from +1 to +2, limited to −10 to +30% per year.'],
    g_ebit: ['EBIT', 'Operating profit per fiscal year. The pale bars are a projection: the last EBIT, continued with the growth analysts expect for earnings per share.'],
    g_ni: ['Net income', 'Profit after tax per fiscal year. The pale bars are a projection: the last profit, continued with the expected growth of earnings per share. This assumes a constant number of shares.'],
    g_fcf: ['Free cash flow', 'Operating cash flow minus capital expenditure per fiscal year. The pale bars are a projection: revenue estimate times the average free cash flow margin of the last three years.'],
    g_eps: ['Earnings per share', 'Profit divided by the number of shares, adjusted for later splits. Pale: analyst consensus for +1 and +2, often calculated without one-off items and therefore not always comparable with the years before. Paler still: +3 to +5 projected.'],
    growth: ['Growth per year', 'Final value divided by initial value, to the power of 1 divided by the number of years, minus 1. Only available if both values are positive.'],

    /* Rentabilität */
    roe: ['Return on equity', 'Last fiscal year’s profit divided by equity (average of year-end and the previous year).'],
    roce: ['ROCE', 'Return on capital employed: EBIT divided by capital employed, i.e. total assets minus current liabilities minus goodwill.'],
    roic: ['ROIC', 'Return on invested capital: EBIT after a flat 25% tax, divided by invested capital, i.e. equity plus financial debt (average of year-end and the previous year). Not calculated for banks and insurers.'],
    ret_fc: ['Returns on capital over time', 'Each return per fiscal year, using the formula of the metric above. The pale bars are a projection by the screener, not an analyst estimate: profit and EBIT as in the growth charts. Equity and total assets grow by the profit that stays in the company. Deducted are dividends (growing like expected earnings per share) and buybacks (share of profit over the last three years), together at most the entire profit. Debt stays as in the last balance sheet.'],
    roa: ['Return on assets', 'Last fiscal year’s profit divided by total assets (average of year-end and the previous year).'],
    m_ebit: ['EBIT margin', 'EBIT divided by revenue in the last fiscal year.'],
    m_ni: ['Net margin', 'Profit after tax divided by revenue in the last fiscal year.'],
    m_fcf: ['Free cash flow margin', 'Free cash flow (operating cash flow minus capital expenditure) divided by revenue in the last fiscal year.'],
    fcf_yield: ['Cash flow yield', 'Last fiscal year’s free cash flow divided by market cap. For banks and insurers, profit counts instead of cash flow.'],
    past3: ['Three years ago', 'The value of the same company three fiscal years before the last annual report.'],

    /* Bilanz */
    net_debt: ['Net debt', 'Financial debt minus cash according to Yahoo or, if missing, from the last balance sheet.'],
    eq_ratio: ['Equity ratio', 'Equity divided by total assets at the end of the last fiscal year.'],
    debt_eq: ['Debt-to-equity ratio', 'Financial debt divided by equity at the end of the last fiscal year.'],
    balance: ['Equity, debt, cash', 'Equity, financial debt and cash from the annual reports, each at the end of the fiscal year.'],

    /* Ausschüttung */
    div_yield: ['Dividend yield', 'Dividends of the last twelve months divided by the price.'],
    payout: ['Payout ratio', 'Dividend of the last twelve months divided by earnings per share of the same period.'],
    div_cagr5: ['Dividend growth', 'Average growth of the dividend per share per year over the last five fiscal years. If the reports don’t go back that far (mostly outside the US), the dividends of the last twelve months are compared with the twelve months five years ago.'],
    div_streak: ['Consecutive increases', 'Number of consecutive fiscal years in which the dividend per share was higher than the year before.'],
    bb_yield: ['Buyback yield', 'Last fiscal year’s share buybacks divided by market cap.'],
    pay_yield: ['Shareholder yield', 'Dividend yield plus buyback yield: what went to shareholders in one year, relative to market cap.'],
    dps: ['Dividend per share', 'Total dividends paid in the fiscal year, from Yahoo’s price data and adjusted for splits. The pale bars are a projection with a constant payout ratio: the dividend grows like estimated earnings per share.'],
    payout_fcf: ['Payouts and free cash flow', 'Dividends paid and share buybacks according to the cash flow statement. The line is the free cash flow that pays for them. Pale and dotted: projection. Total dividends grow like the dividend per share, buybacks keep their share of profit from the last three years (together at most the entire profit), free cash flow follows the chart under growth. The company has not announced these amounts.'],
    shares: ['Shares outstanding', 'Number of shares according to the annual report (diluted, yearly average), adjusted for later splits. If it rises, the profit is spread over more shares.'],

    /* Vergleich */
    rank: ['Rank', 'Percentile rank among all stocks of this run: 100 is the best value, 50 the middle. Equal values share a rank.'],
    radar: ['Spider chart', 'Each axis is a percentile rank among all stocks of this run: the best value (100) is on the outside, the worst in the center, the stronger ring is the middle (50). The second area shows the median of the peer group.'],
    ax_val: ['Valuation', 'Rank by distance to fair value: the further the price is below the calculated value, the higher.'],
    ax_grf: ['Expected growth', 'Rank by expected growth of earnings per share per year.'],
    ax_gr: ['Past growth', 'Rank by revenue growth per year over up to ten years.'],
    ax_prof: ['Profitability', 'Rank by return on capital employed (ROCE). If it is missing, for example at banks, return on equity counts.'],
    ax_bal: ['Balance sheet', 'Rank by net debt relative to EBIT: the less debt, the higher.'],
    ax_pay: ['Payout', 'Rank by shareholder yield: dividend plus share buybacks relative to market cap.'],
    ax_q: ['Quality', 'Rank by points in the quality score.'],
    ax_mom: ['Price trend', 'Rank by price change over one year.'],
    peer: ['Peer group', 'All listed stocks from the same industry, worldwide. The classification follows the ETF’s industry scheme (ICB). If the industry has fewer than eight stocks with data, the sector is used. The comparison is with the group’s median; the stock itself is not included.'],
    all: ['All stocks', 'Median of all stocks of this run.'],
    takeaways: ['Strengths and risks', 'Fixed thresholds, not an opinion. Strength: fair value 20% above the price, expected earnings growth from 10%, return on capital from 15%, net debt at most one times EBIT, quality score from 7, dividend raised five years in a row, P/E a fifth below the industry. Risk: the opposite in each case, plus dilution and a dividend above earnings.'],
    sh_chg5: ['Change in share count', 'Last fiscal year’s number of shares relative to five years earlier, adjusted for splits.'],

    /* Kandidaten */
    cand_new: ['New', 'Stocks whose trigger was added since the last run.'],
    cand_active: ['Still active', 'Stocks that were already on the list in the last run and whose trigger is at most 10 trading days old.'],
    cand_near: ['Close to triggering', 'Stocks that are at most 5 percentage points away from a rule’s threshold.'],
    cand_quality: ['Quality threshold', 'Only stocks with at least this many points in the quality score are listed. Stocks without a score drop out. The threshold is set in config.yaml under candidates.min_quality. The backtest tested the rules without it.'],
    cand_mcap: ['Minimum market cap', 'Only stocks from this market cap are listed, converted to US dollars at the current exchange rate. An unknown market cap counts as too small. The limit is set in config.yaml under candidates.min_mcap_musd. The backtest tested the rules without it.'],
    cand_growth: ['Forecast growth', 'Revenue and earnings per share both have to rise in each of the next three fiscal years, starting with the current one, and grow by at least 10% in each of the next two. Analysts on Yahoo only estimate two years; the screener continues the third with the growth from the first to the second. If a value is missing or the base year was a loss, the stock stays out. Set in config.yaml under candidates.forecast_growth and candidates.min_growth. The backtest tested the rules without it.'],
    cand_dist: ['Distance to the average', 'Price relative to the average the rule refers to, minus 1. With several averages, the lowest value.'],
    since: ['Since then', 'Price change since the close on the day of the trigger.'],

    /* Makro */
    mk_pctl: ['Percentile and median', 'Percentile: share of past values that were at most as high as today’s. 90 means the value was lower or equal 90% of the time. Median: the middle value of the history. How to read it: values are only compared with their own history, whose length differs by indicator. Limits: series with a long trend are often near the edge, and high doesn’t mean the value will fall soon. There is no percentile with less than five years of history.'],
    mk_buffett: ['Buffett indicator', 'Market cap of US stocks (Federal Reserve Z.1, without financial companies) divided by one year of GDP. Extended since the last quarter with the Wilshire 5000, so estimated. How to read it: the higher, the more expensive the market is relative to economic output. Limits: the value has been rising for decades, US companies earn a lot abroad, unlisted companies are included, interest rates are not. Source: FRED (NCBEILQ027S, GDP), Yahoo.'],
    mk_cape: ['Shiller P/E (CAPE)', 'Price of the S&P 500 divided by the average inflation-adjusted earnings of the last ten years. How to read it: high values have often been followed by weaker returns over the next ten years. Limits: says nothing about short periods. Accounting rules and industry mix have changed since 1881. The latest months use estimated earnings and prices. Source: Robert Shiller, as CSV from the GitHub project datasets/s-and-p-500.'],
    mk_ecy: ['Equity risk premium (ECY)', 'Excess CAPE yield: earnings yield (1 divided by the Shiller P/E) minus the real interest rate, i.e. the 10-year yield minus annual inflation over the last ten years. How to read it: the extra return stocks promise over government bonds. The lower, the thinner the cushion. Limits: a valuation measure, not a guaranteed premium. Past inflation stands in for expected inflation. Source: data from Robert Shiller as for the Shiller P/E.'],
    mk_rsp: ['Equal- vs. cap-weighted', 'Price of the equal-weighted S&P 500 ETF RSP divided by the cap-weighted SPY, both with dividends, start 2003 = 100. How to read it: if the line falls, a few large stocks carry the market. If it rises, the broad market keeps up. Limits: the value mixes concentration with industry and size effects, includes ETF costs, and the history starts in 2003. Source: Yahoo Finance.'],
    mk_breadth: ['Stocks above the 200-day average', 'Share of stocks whose close is above the average of their last 200 trading days, for the S&P 500 and for all stocks of the screener, including the small caps of the all-cap fund. How to read it: well above half means a broad uptrend, a low share means many stocks are falling. Limits: calculated with today’s members. Companies that dropped out are missing, which flatters the past. The history only goes back about nine years. Source: prices from Yahoo Finance.'],
    mk_top10: ['Weight of the 10 largest companies', 'Weight of the ten largest companies in the S&P 500 and the FTSE All-World according to the holdings of the Vanguard ETF, with share classes combined. How to read it: the higher, the more the index depends on a few companies. Limits: holdings are published monthly with a delay. The S&P 500 share is derived from fund weights; the fund lacks the smallest members, so the value is slightly too high. A history only builds up from now on. Source: Vanguard.'],
    mk_sectors: ['Cyclical vs. defensive sectors', 'Change over one year: equal-weighted basket of cyclical sectors (consumer discretionary, industrials, financials, materials) against defensive ones (consumer staples, health care, utilities). The table shows each sector against the S&P 500. How to read it: a plus means investors prefer companies that depend on the economy. Limits: sectors were redefined in 2016 and 2018, and relative strength says nothing about the direction of the market. Source: SPDR sector ETFs, Yahoo.'],
    mk_margin: ['Margin debt to market cap', 'Margin debt (loans to investors against their securities accounts) divided by the market cap of US stocks as in the Buffett indicator. How to read it: a high or quickly rising value shows a lot of leverage, which can amplify declines. Limits: only margin loans, no leverage through options, futures or leveraged ETFs. Measured differently since 2010, series from 1997, about one month’s delay. Source: FINRA, FRED, Yahoo.'],
    mk_m2: ['M2 money supply', 'M2 money supply (cash, demand deposits, savings, small time deposits and retail money market funds), change from the same month last year. How to read it: high growth means a lot of new money, a contraction is rare. Limits: the link to inflation and stock prices is loose and varies, and values are revised and published with about one month’s delay. Source: Federal Reserve via FRED (M2SL).'],
    mk_curve: ['Yield curve', 'Yield of 10-year US Treasuries minus the 3-month yield, in percentage points, plus 10 minus 2 years. How to read it: below zero (inverted) the market expects falling rates, which preceded most US recessions. Limits: the lead time ranges from months to years, false alarms happen, and central bank bond purchases distort the long rate. Source: FRED (T10Y3M, T10Y2Y).'],
    mk_real: ['10-year real yield', 'Yield of 10-year inflation-protected US Treasuries (TIPS), i.e. the rate after deducting expected inflation. How to read it: high real yields make loans more expensive and bonds more attractive relative to stocks. Limits: includes premiums for maturity and liquidity. The series only starts in 2003, so the percentile says little about long periods. Source: FRED (DFII10).'],
    mk_credit: ['Credit spread', 'Yield of corporate bonds rated Baa (Moody’s) minus the yield of 10-year Treasuries, in percentage points. How to read it: if the spread rises, lenders ask for more to cover default risk; low values show complacency. Limits: Baa is still investment grade and reacts less than high-yield bonds, whose long series is no longer free. Source: FRED (BAA10Y, BAMLH0A0HYM2).'],
    mk_vix: ['VIX', 'Volatility of the S&P 500 over the next 30 days as priced in by the options market, as an annual value in percent. How to read it: below about 15 counts as calm, above 30 as very unsettled. Limits: measures the expected size of the swings, not their direction. It reacts at the same time rather than in advance and can double within a few days. Source: Cboe via FRED (VIXCLS).'],
    mk_sahm: ['Sahm rule', 'Three-month average of the US unemployment rate minus its lowest value in the twelve months before, with the data known at the time. How to read it: from 0.5 percentage points, a recession had usually already begun. Limits: a rule of thumb that detects the start of a downturn rather than predicting it. It triggered in 2024 without a recession following. Source: FRED (SAHMREALTIME).'],

    /* Backtest */
    bt_excess: ['Edge per purchase', 'Return of a purchase minus the return of the average stock over the same days, averaged over all purchases, in percentage points. The t-value measures the distance from chance: purchases from the same phase count as dependent, and from about 2 a result is notable.'],
    bt_alpha: ['After market risk', 'The edge per purchase after removing how strongly these stocks move with the market (beta). If nothing is left here, the edge was just higher risk.'],
    bt_trades: ['Purchases', 'Number of purchases in the portfolio test. A signal counts at the close, the purchase is made at the open of the next trading day.'],
    bt_avg: ['Return per purchase', 'Average return per purchase, with dividends and after 0.15% costs per purchase and sale.'],
    bt_cagr: ['Portfolio per year', 'Return per year of a portfolio with at most 20 equal positions that only buys by this rule. Money that is not invested earns no interest.'],
    bt_maxdd: ['Largest drawdown', 'The largest decline of the portfolio value from an earlier peak.'],
    cb_cases: ['Cases', 'Number of triggers. Per stock a signal counts at most once every three months, so that a phase of constant firing doesn’t enter the calculation hundreds of times.'],
    cb_points: ['Points', 'Return of a purchase minus the return of the average stock over the same days, in percentage points, averaged over all triggers, before trading costs. Because more than a thousand rows are compared, a field only counts as notable from a t-value of 3.'],
    cb_timing: ['Timing', 'Points of the signal minus the points the same stocks returned on random days (returns shifted together in time). Shows whether the signal finds a better moment than chance. Around zero means the edge came from the stocks themselves or the market, not from the signal.'],
    cb_null: ['Random test', 'The same triggers, but with returns shifted in time, 40 times. This is how many rows with a z-score from 3 chance alone produces. If the real hits are not clearly above that, nothing has been shown.'],
    cb_verdict: ['Verdict on the combination', 'Adds value: each component does better with the others than without them, also measured against the other days of the same sell-off. Distance carries it: the edge comes from the distance to the average. Not confirmed: at least one check fails (t-value, random test, market risk, every period, the time after 2016 or 2020).'],
    pf_score: ['Diversification score', 'Compares how much your portfolio swings with how much it would swing if everything in it moved in step, based on weekly returns of the last two years. 0 means they move in step, 100 that all swings cancel out. As a guide: below 40 concentrated, 40 to 60 moderate, from 60 well, from 75 broadly diversified. Ten large stocks from different countries usually reach about 75. An ETF is already diversified inside, so it is compared with the usual swings of the stocks in it.'],
    pv_how: ['How the comparison works', 'Two calculations. The percentage chains daily returns of your stocks, so the timing and size of your deposits play no role. Funds and indices are measured the same way. The gain in money asks a different question: what if every purchase had gone into the index on the same day, and every sale had taken the same part out again? Percentages from times with little money invested count as much as later ones, so the two can disagree.'],
    pv_fall: ['Largest drop', 'The largest fall from a high to a later low within the chosen period, based on daily closing prices.'],
    pv_gain: ['Gain in money', 'For your stocks: value today plus sales and dividends minus purchases, including your order fees. For an index: the same amounts bought on the same days, with the same share sold on each sale. Holdings from before the period count with their value at its start.'],
    pf_bets: ['Behaves like', 'So many equally large stocks that swing equally and have nothing to do with each other would cancel out as much as your portfolio does. Twenty stocks of the same industry can behave like two.'],
    pf_corr: ['Correlation', 'How closely the weekly returns of two stocks went together over the last two years (at least 40 weeks). 1 means in step, 0 unrelated, −1 opposite. Between stocks 0.2 to 0.5 is common, from about 0.7 they hardly diversify each other. The average is weighted by position size.'],
    pf_check: ['Check a stock', 'Calculates the score as if you had already bought the stock at the chosen size. “Diversifies”: the score rises clearly for a purchase of that size. “Concentrates”: it falls, or it stays about the same while the stock grows to 25% or more or its sector to 40% or more of the portfolio. “Mixed”: the score rises, but so does such a cluster. “Hardly changes”: none of these.'],

    verdict: ['Verdict', 'Fixed thresholds. Supported: edge in every period, t-value from 2, also after market risk. Indication: edge in every period, but not statistically confirmed. Market risk only: the edge disappears after market risk. Worse: t-value below −2.']
  };

  /* Mehrere Felder teilen sich eine Erklärung. */
  var ALIAS = {
    fpe1: 'fpe', fpe2: 'fpe', fpe3: 'fpe', fpe4: 'fpe', fpe5: 'fpe', fv_sel: 'fv', candle_w: 'candle', candle_d: 'candle', candle_m: 'candle',
    band_w: 'band', band_d: 'band', hole_w: 'hole', hole_d: 'hole', ladder_w: 'ladder', ladder_d: 'ladder', whales_w: 'whales', whales_d: 'whales',
    poc_dist_w: 'poc', poc_w: 'poc', poc_d: 'poc', tgt_mean: 'tgt', tgt_upside: 'tgt', rec_mean: 'rec', mcap_usd: 'mcap', fpe_sel: 'fpe',
    rk_val: 'ax_val', rk_grf: 'ax_grf', rk_gr: 'ax_gr', rk_roce: 'ax_prof', rk_roe: 'ax_prof', rk_bal: 'ax_bal', rk_pay: 'ax_pay', rk_q: 'ax_q', rk_mom: 'ax_mom',
    m_pe: 'pe_hist', m_ev_ebit: 'ev_ebit', m_p_ocf: 'p_ocf', m_p_fcf: 'p_fcf', peg_ttm: 'peg'
  };

  function key(k) { return TEXT[k] ? k : (ALIAS[k] && TEXT[ALIAS[k]] ? ALIAS[k] : null); }
  function has(k) { return key(k) !== null; }
  function title(k) { var x = key(k); return x ? TEXT[x][0] : ''; }
  function text(k) { var x = key(k); return x ? TEXT[x][1] : ''; }
  function attr(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  /* Der Knopf neben einer Kennzahl. Ohne Erklärung gibt es keinen Knopf. */
  function btn(k) {
    var x = key(k);
    return x ? '<button type="button" class="info" data-info="' + attr(x) + '" aria-label="Explanation: ' + attr(TEXT[x][0]) + '" aria-expanded="false">i</button>' : '';
  }

  /* Bezeichnung mit Info-Knopf. Das letzte Wort und der Knopf bleiben beim Umbruch zusammen, damit der Knopf nie
     allein in der nächsten Zeile steht. Ein weiches Trennzeichen zählt wie ein Leerzeichen, „15 %“ wird nie getrennt.
     `html` ist fertiges HTML ohne Tags hinter dem letzten Leerzeichen. */
  function label(html, k) {
    html = html.replace(/(\d) %/g, '$1\u00A0%');
    var b = btn(k), soft = html.lastIndexOf('&shy;'), i = Math.max(html.lastIndexOf(' '), soft < 0 ? -1 : soft + 4);
    if (!b) return html;
    if (html.indexOf('<', i < 0 ? 0 : i) >= 0 || html.indexOf('>', i < 0 ? 0 : i) >= 0) return html + b;
    return html.slice(0, i + 1) + '<nw-x>' + html.slice(i + 1) + b + '</nw-x>';       /* eigenes Element: Regeln für span greifen hier nicht */
  }

  /* Im Browser: Erklärung beim Antippen zeigen. Ein Fenster für die ganze Seite, es hängt sich in den offenen Dialog. */
  function init(doc, win) {
    var pop = null, cur = null, at = 0;
    function close() {
      if (pop && pop.parentNode) pop.parentNode.removeChild(pop);
      if (cur) { cur.setAttribute('aria-expanded', 'false'); cur.removeAttribute('aria-describedby'); }
      pop = null; cur = null;
    }
    function open(b) {
      var k = key(b.getAttribute('data-info'));
      if (!k) return;
      pop = doc.createElement('div');
      pop.className = 'infopop';
      pop.id = 'infopop';
      pop.setAttribute('role', 'tooltip');
      var h = doc.createElement('b'), p = doc.createElement('span');
      h.textContent = TEXT[k][0];
      p.textContent = TEXT[k][1];
      pop.appendChild(h); pop.appendChild(p);
      (b.closest('dialog[open]') || doc.body).appendChild(pop);
      var r = b.getBoundingClientRect(), vw = doc.documentElement.clientWidth, vh = win.innerHeight;
      var w = Math.min(320, vw - 16), left = Math.max(8, Math.min(vw - w - 8, r.left + r.width / 2 - w / 2));
      pop.style.width = w + 'px';
      pop.style.left = left + 'px';
      var ph = pop.offsetHeight, below = r.bottom + 8;
      pop.style.top = (below + ph > vh - 8 && r.top - 8 - ph > 8 ? r.top - 8 - ph : below) + 'px';
      b.setAttribute('aria-expanded', 'true');
      b.setAttribute('aria-describedby', 'infopop');
      cur = b;
      at = r.top;
    }
    /* Einfangen statt Aufsteigen: Der Knopf sitzt oft in einer anklickbaren Zeile oder Kopfzelle, deren Klick nicht mit auslösen soll. */
    doc.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-info]') : null;
      if (!b) { if (pop && !(ev.target.closest && ev.target.closest('.infopop'))) close(); return; }
      ev.preventDefault();
      ev.stopPropagation();
      var same = cur === b;
      close();
      if (!same) open(b);
    }, true);
    doc.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && pop) { ev.preventDefault(); ev.stopPropagation(); var b = cur; close(); if (b && b.focus) b.focus(); }
    }, true);
    doc.addEventListener('cancel', function (ev) { if (pop) { ev.preventDefault(); close(); } }, true);    /* Escape im Dialog schließt erst die Erklärung */
    /* Nur wenn sich der Knopf dabei bewegt: Scrollt etwas anderes, etwa die Abschnittsleiste, bleibt die Erklärung stehen. */
    doc.addEventListener('scroll', function () { if (pop && Math.abs(cur.getBoundingClientRect().top - at) > 6) close(); }, true);
    win.addEventListener('resize', function () { if (pop) close(); });
    return { close: close };
  }

  return { TEXT: TEXT, ALIAS: ALIAS, key: key, has: has, title: title, text: text, btn: btn, label: label, init: init };
});
