"""Jahresabschlüsse von Yahoo: Antwort lesen, Währungen und Kurs-Einheiten, Basis der Aktienzahl."""
import numpy as np
import pandas as pd
import pytest

from screener import config, fundamentals, yfund


def point(end, raw, cur="EUR"):
    return {"asOfDate": end, "periodType": "12M", "currencyCode": cur, "reportedValue": {"raw": raw, "fmt": str(raw)}}


def payload(cur="EUR", years=("2022-12-31", "2023-12-31", "2024-12-31", "2025-12-31"), scale=1.0):
    def series(name, start, step):
        return {"meta": {"type": [name]}, "timestamp": [1], name: [point(e, (start + i * step) * scale, cur) for i, e in enumerate(years)]}

    return [series("annualTotalRevenue", 1000.0, 100.0), series("annualOperatingIncome", 200.0, 20.0), series("annualNetIncomeCommonStockholders", 100.0, 10.0),
            series("annualOperatingCashFlow", 150.0, 10.0), series("annualCapitalExpenditure", -50.0, -5.0), series("annualCashDividendsPaid", -30.0, -2.0),
            series("annualRepurchaseOfCapitalStock", -10.0, 0.0), series("annualStockholdersEquity", 500.0, 50.0), series("annualTotalAssets", 2000.0, 100.0),
            series("annualCurrentLiabilities", 400.0, 10.0), series("annualTotalDebt", 300.0, 0.0),
            series("annualCashCashEquivalentsAndShortTermInvestments", 100.0, 10.0),
            {"meta": {}, "timestamp": [1], "annualDilutedAverageShares": [{"asOfDate": e, "periodType": "12M", "reportedValue": {"raw": 100.0}} for e in years]},
            {"meta": {}, "timestamp": [1], "annualGoodwill": [None, point(years[-1], 40.0 * scale, cur)]}]


def fx(**per_usd):
    idx = pd.bdate_range("2019-01-01", "2026-12-01")
    return yfund.Fx({k: pd.Series(v, index=idx) for k, v in per_usd.items()})


def test_parse_payload_builds_years_like_the_sec_data():
    rec = yfund.parse_payload(payload())
    assert rec["source"] == "yahoo" and rec["currency"] == "EUR" and [y["end"] for y in rec["years"]] == ["2022-12-31", "2023-12-31", "2024-12-31", "2025-12-31"]
    last = rec["years"][-1]
    assert last["revenue"] == 1300 and last["ebit"] == 260 and last["ebit_est"] is False and last["net_income"] == 130
    assert last["capex"] == 65 and last["dividends"] == 36 and last["buybacks"] == 10          # Abflüsse als positive Beträge
    assert last["shares"] == 100 and last["goodwill"] == 40 and rec["years"][0]["goodwill"] is None
    assert last["filed"] is None and last["shares_filed"] is None


def test_interest_booked_under_financing_is_kept_as_a_payment():
    data = payload("GBP") + [{"meta": {}, "timestamp": [1], "annualInterestPaidCFF": [point("2024-12-31", -12.0, "GBP"), point("2025-12-31", 3.0, "GBP")]}]
    rec = yfund.parse_payload(data)
    assert [y["interest_fin"] for y in rec["years"]] == [None, None, 12.0, 0.0]       # ein Zufluss ist keine Zinszahlung
    out, _yh, _notes = yfund.localise(rec, {"currency": "GBp", "financialCurrency": "GBP"}, fx(GBP=0.8))
    assert out["years"][2]["interest_fin"] == pytest.approx(1200.0)                   # wie die übrigen Beträge in Pence


def test_parse_payload_ignores_partial_periods_and_empty_answers():
    part = [{"annualTotalRevenue": [{"asOfDate": "2025-06-30", "periodType": "6M", "currencyCode": "EUR", "reportedValue": {"raw": 5.0}}]}]
    assert yfund.parse_payload(part) is None
    assert yfund.parse_payload([]) is None and yfund.parse_payload(None) is None


def test_ebit_falls_back_to_yahoos_ebit_and_marks_it():
    data = [b for b in payload() if "annualOperatingIncome" not in b]
    data.append({"annualEBIT": [point("2025-12-31", 250.0)]})
    last = yfund.parse_payload(data)["years"][-1]
    assert last["ebit"] == 250 and last["ebit_est"] is True


def test_parse_frames_reads_yfinance_tables():
    cols = [pd.Timestamp("2025-12-31"), pd.Timestamp("2024-12-31")]
    inc = pd.DataFrame({cols[0]: [1300.0, 260.0, 130.0, 100.0], cols[1]: [1200.0, 240.0, 120.0, 100.0]},
                       index=["Total Revenue", "Operating Income", "Net Income Common Stockholders", "Diluted Average Shares"])
    bal = pd.DataFrame({cols[0]: [2300.0, 650.0], cols[1]: [2200.0, np.nan]}, index=["Total Assets", "Stockholders Equity"])
    cf = pd.DataFrame({cols[0]: [180.0, -65.0], cols[1]: [170.0, -60.0]}, index=["Operating Cash Flow", "Capital Expenditure"])
    rec = yfund.parse_frames([inc, bal, None, cf], "JPY")
    assert rec["currency"] == "JPY" and [y["end"] for y in rec["years"]] == ["2024-12-31", "2025-12-31"]
    assert rec["years"][1]["capex"] == 65 and rec["years"][0]["equity"] is None and rec["years"][1]["assets"] == 2300


def test_fx_rates_cross_and_average():
    f = fx(EUR=0.8, GBP=0.5)
    assert f.rate("USD", "EUR") == pytest.approx(0.8) and f.rate("EUR", "USD") == pytest.approx(1.25)
    assert f.rate("EUR", "GBP") == pytest.approx(0.625) and f.rate("EUR", "EUR") == 1.0
    assert f.rate("EUR", "GBP", "2023-12-31", avg_days=365) == pytest.approx(0.625)
    assert f.rate("EUR", "XXX") is None and f.rate("EUR", "GBP", "2010-01-01") is None      # vor Beginn der Reihe


def test_fx_average_differs_from_year_end_when_the_rate_moves():
    idx = pd.bdate_range("2023-01-01", "2023-12-29")
    f = yfund.Fx({"EUR": pd.Series(np.linspace(1.0, 0.8, len(idx)), index=idx)})
    assert f.rate("USD", "EUR", "2023-12-29") == pytest.approx(0.8)
    assert f.rate("USD", "EUR", "2023-12-29", avg_days=365) == pytest.approx(0.9, abs=0.01)


@pytest.mark.parametrize("cur,expect", [("GBp", ("GBP", 100.0)), ("ZAc", ("ZAR", 100.0)), ("ILA", ("ILS", 100.0)), ("EUR", ("EUR", 1.0)),
                                        ("USD", ("USD", 1.0)), (None, (None, 1.0))])
def test_quote_unit(cur, expect):
    assert yfund.quote_unit(cur) == expect


def test_localise_leaves_us_stocks_untouched():
    sec = {"years": [{"end": "2025-12-31", "revenue": 10.0}]}
    yh = {"currency": "USD", "financialCurrency": "USD", "marketCap": 5.0, "trailingEps": 2.0}
    rec, out, notes = yfund.localise(sec, yh, fx())
    assert rec is sec and out == yh and notes == []


def test_localise_pence_quotes_with_pound_statements():
    """Londoner Aktie: Kurs 250 Pence, Abschluss in Pfund. Danach steht alles in Pence."""
    rec0 = yfund.parse_payload(payload("GBP"))
    yh = {"currency": "GBp", "financialCurrency": "GBP", "marketCap": 250.0, "currentPrice": 250.0, "trailingPE": 2.0, "trailingEps": 1.25,
          "eps_0y": 1.3, "totalDebt": 300.0, "targetMeanPrice": 300.0}
    rec, out, notes = yfund.localise(rec0, yh, fx())
    assert out["marketCap"] == 25000.0 and out["totalDebt"] == 30000.0
    assert out["trailingEps"] == pytest.approx(125.0) and out["eps_0y"] == pytest.approx(130.0)    # Pfund → Pence, Faktor aus Yahoos KGV
    assert out["targetMeanPrice"] == 300.0                                                         # Kursziele stehen schon in Pence
    assert rec["years"][-1]["net_income"] == pytest.approx(13000.0) and rec["years"][-1]["shares"] == 100
    assert rec0["years"][-1]["net_income"] == 130                                                  # Original bleibt unverändert
    assert notes == []


def test_localise_converts_statement_currency_with_average_and_year_end_rates():
    """Hongkong-Aktie mit Abschluss in Yuan: 1 Yuan = 1,1 Hongkong-Dollar."""
    rec0 = yfund.parse_payload(payload("CNY"))
    yh = {"currency": "HKD", "financialCurrency": "CNY", "marketCap": 5000.0, "currentPrice": 50.0, "trailingPE": 10.0, "trailingEps": 5.0,
          "eps_0y": 5.5, "freeCashflow": 100.0}
    rec, out, notes = yfund.localise(rec0, yh, fx(CNY=7.0, HKD=7.7))
    assert rec["years"][-1]["revenue"] == pytest.approx(1300 * 1.1) and rec["years"][-1]["assets"] == pytest.approx(2300 * 1.1)
    assert out["freeCashflow"] == pytest.approx(110.0) and out["marketCap"] == 5000.0
    assert out["trailingEps"] == pytest.approx(5.0)            # Yahoos KGV zeigt: der Gewinn je Aktie stand schon in HKD
    assert any("CNY" in n and "HKD" in n for n in notes)


def test_localise_drops_what_cannot_be_converted():
    rec0 = yfund.parse_payload(payload("TWD"))
    yh = {"currency": "USD", "financialCurrency": "TWD", "marketCap": 9.0, "trailingEps": 40.0, "eps_0y": 44.0}       # kein KGV zum Eichen
    rec, out, notes = yfund.localise(rec0, yh, fx())                                                                   # kein Kurs für TWD
    assert rec is None and out["trailingEps"] is None and out["eps_0y"] is None and out["marketCap"] == 9.0
    assert any("exchange rate" in n for n in notes) and any("EPS cannot be converted" in n for n in notes)


def test_localise_without_quote_currency_keeps_statements_out():
    rec, out, notes = yfund.localise(yfund.parse_payload(payload("EUR")), {}, fx(EUR=0.9))
    assert rec is None and notes


@pytest.mark.parametrize("pe,eps,fx_major,unit,same,expect", [
    (10.0, 25.0, 1.0, 100.0, True, 1.0),        # Kurs 250, Gewinn 25: schon in Pence
    (10.0, 0.25, 1.0, 100.0, True, 100.0),      # Gewinn in Pfund
    (10.0, 0.3125, 0.8, 100.0, False, 80.0),    # Gewinn in Dollar, Kurs in Pence
    (10.0, 31.25, 0.8, 1.0, False, 0.8),        # Gewinn in Dollar, Kurs in Euro
    (10.0, 3.0, 0.8, 1.0, False, None),         # passt zu nichts: lieber kein Faktor
])
def test_eps_factor_is_read_from_yahoos_own_pe(pe, eps, fx_major, unit, same, expect):
    yh = {"currentPrice": 250.0, "trailingPE": pe, "trailingEps": eps}
    assert yfund.eps_factor(yh, fx_major, unit, same) == expect


def test_eps_factor_without_pe():
    assert yfund.eps_factor({"trailingEps": 1.0}, 1.0, 100.0, True) == 100.0     # gleiche Währung: nur die Stückelung
    assert yfund.eps_factor({"trailingEps": 1.0}, 0.8, 1.0, False) is None       # fremde Währung ohne Eichung: nichts raten


def test_share_basis_follows_a_later_split_only_if_the_numbers_say_so():
    idx = pd.bdate_range("2021-01-01", "2026-06-30")
    px = pd.DataFrame({"Close": 10.0, "Stock Splits": 0.0}, index=idx)
    px.loc[pd.Timestamp("2024-06-10"), "Stock Splits"] = 10.0
    years = [{"end": "2022-12-31", "shares": 100.0}, {"end": "2023-12-31", "shares": 101.0}, {"end": "2024-12-31", "shares": 1005.0},
             {"end": "2025-12-31", "shares": 1000.0}]
    assert yfund.fix_share_basis(years, px, 1000.0) == [1000.0, 1010.0, 1005.0, 1000.0]         # alte Jahre unbereinigt gemeldet
    adjusted = [{"end": "2022-12-31", "shares": 1000.0}, {"end": "2025-12-31", "shares": 1000.0}]
    assert yfund.fix_share_basis(adjusted, px, 1000.0) == [1000.0, 1000.0]                        # schon bereinigt: bleibt


def test_fill_shares_takes_only_missing_counts_from_matching_years():
    sec = {"cik": 1403161, "years": [{"end": "2023-09-30", "revenue": 1.0, "shares": None, "shares_filed": None},
                                     {"end": "2024-09-30", "revenue": 2.0, "shares": 5.0, "shares_filed": "2024-11-13"},
                                     {"end": "2025-09-30", "revenue": 3.0, "shares": None, "shares_filed": None},
                                     {"end": "2016-09-30", "revenue": 0.5, "shares": None, "shares_filed": None}]}
    stmt = {"source": "yahoo", "years": [{"end": "2023-09-29", "shares": 2000.0}, {"end": "2024-09-30", "shares": 1990.0},
                                         {"end": "2025-09-30", "shares": 1970.0}, {"end": "2022-09-30", "shares": None}]}
    out = yfund.fill_shares(sec, stmt)
    ys = out["years"]
    assert ys[0]["shares"] == 2000.0 and ys[0]["shares_src"] == "yahoo"          # Stichtag einen Tag daneben (52/53-Wochen-Jahr)
    assert ys[1]["shares"] == 5.0 and "shares_src" not in ys[1]                   # SEC-Wert bleibt
    assert ys[2]["shares"] == 1970.0 and ys[2]["shares_filed"] is None
    assert ys[3]["shares"] is None                                                 # zu alt für Yahoo: bleibt leer
    assert sec["years"][0]["shares"] is None and out["cik"] == 1403161             # Original unverändert
    assert yfund.fill_shares(sec, {"years": [{"end": "2025-09-30", "shares": None}]}) is sec
    assert yfund.fill_shares(sec, None) is sec


def test_analyse_works_on_localised_yahoo_statements():
    """Vier Jahre Yahoo-Daten einer Londoner Aktie: Kennzahlen in Pence, lange Kriterien leer."""
    cfg = config.load_config(None)
    idx = pd.bdate_range("2021-01-01", "2026-06-30")
    px = pd.DataFrame({"Open": 250.0, "High": 251.0, "Low": 249.0, "Close": 250.0, "Volume": 1e6, "Stock Splits": 0.0, "Dividends": 0.0}, index=idx)
    yh = {"currency": "GBp", "financialCurrency": "GBP", "marketCap": 250.0, "currentPrice": 250.0, "trailingPE": 2.0, "trailingEps": 1.25,
          "eps_0y": 1.3, "eps_1y": 1.4, "totalDebt": 300.0, "totalCash": 130.0}
    rec, yl, notes = yfund.localise(yfund.parse_payload(payload("GBP")), yh, fx())
    out = fundamentals.analyse(rec, yl, px, 250.0, "Industrials", cfg)
    assert out["hist_years"] == 4 and out["mcap"] == 25000.0
    assert out["pe_ttm"] == pytest.approx(2.0) and out["fpe1"] == pytest.approx(250.0 / 130.0)
    assert out["q1"] is None and out["q3"] is None and out["q6"] is None and out["q7"] is None    # brauchen mehr als vier Jahre
    assert out["q5"] == 1 and out["q8"] == 1                                                       # Schulden und Eigenkapitalrendite rechenbar
    assert out["roe"] == pytest.approx(130.0 / 625.0 * 100.0)
    assert out["fv_pe"] == pytest.approx(out["pe_med"] * 125.0)
    assert any("Yahoo" in n for n in out["notes"])


# ── Währung der Analystenschätzungen: Fälle aus dem ersten Lauf über die ganze Liste ──

AIA = {"currency": "HKD", "financialCurrency": "USD", "currentPrice": 73.85, "trailingPE": 73.85 / 5.93, "trailingEps": 5.93,
       "forwardPE": 73.85 / 6.839, "forwardEps": 6.839, "eps_0y": 0.780, "eps_1y": 0.872, "eps_year_ago": 0.675,
       "rev_0y": 21e9, "rev_1y": 23e9, "rev_year_ago": 20e9, "totalRevenue": 20e9}
ANGLO = {"currency": "ZAc", "financialCurrency": "USD", "currentPrice": 138943.0, "trailingPE": 1389.43 / 127.52, "trailingEps": 127.52,
         "forwardPE": 1389.43 / 163.09, "forwardEps": 163.09, "eps_0y": 133.14, "eps_1y": 163.09, "eps_year_ago": 86.9}
UBS = {"currency": "CHF", "financialCurrency": "USD", "currentPrice": 38.56, "trailingPE": 38.56 / 2.45, "trailingEps": 2.45,
       "forwardPE": 38.56 / 3.604, "forwardEps": 3.604, "eps_0y": 3.096, "eps_1y": 3.604, "eps_year_ago": 2.336}
RATES = dict(HKD=7.85, ZAR=17.0, CHF=0.824, GBP=0.75, JPY=150.0, EUR=0.89)


def test_estimates_in_the_statement_currency_are_converted_at_the_exchange_rate():
    """AIA: Kurs in Hongkong-Dollar, Schätzungen in US-Dollar. Yahoo nennt die Währung der Schätzungen."""
    _rec, out, notes = yfund.localise(None, dict(AIA, eps_cur="USD", rev_cur="USD"), fx(**RATES))
    assert out["trailingEps"] == pytest.approx(5.93)                         # von Yahoo schon in Hongkong-Dollar
    assert out["eps_0y"] == pytest.approx(0.780 * 7.85) and out["eps_1y"] == pytest.approx(0.872 * 7.85)
    assert 73.85 / out["eps_1y"] == pytest.approx(73.85 / 6.839, rel=0.01)   # dasselbe KGV wie bei Yahoo
    assert out["rev_1y"] == pytest.approx(23e9 * 7.85) and out["totalRevenue"] == pytest.approx(20e9 * 7.85)
    assert not any("estimates" in n for n in notes)


def test_old_records_without_the_currency_are_read_from_the_forward_eps():
    """Ältere Datensätze nennen die Währung der Schätzungen nicht: »Forward EPS« liegt genau um den Wechselkurs daneben."""
    _rec, out, notes = yfund.localise(None, AIA, fx(**RATES))
    assert out["eps_0y"] == pytest.approx(0.780 * 7.85) and out["rev_0y"] == pytest.approx(21e9 * 7.85)
    assert yfund.estimate_currency(AIA, "HKD", "USD", fx(**RATES)) == "USD"
    drifted = dict(AIA, forwardEps=6.0)                                      # weder gleich noch um den Wechselkurs versetzt
    assert yfund.estimate_currency(drifted, "HKD", "USD", fx(**RATES)) == "USD"   # der Gewinn der letzten zwölf Monate entscheidet
    assert yfund.estimate_currency(dict(drifted, trailingEps=None), "HKD", "USD", fx(**RATES)) is None


@pytest.mark.parametrize("label", ["ZAR", "ZAc", None])
def test_estimates_in_the_quote_currency_only_get_the_unit(label):
    """AngloGold in Johannesburg: Abschluss in Dollar, Kurs in Cent, Schätzungen in Rand."""
    yh = dict(ANGLO, eps_cur=label) if label else ANGLO
    _rec, out, notes = yfund.localise(None, yh, fx(**RATES))
    assert out["trailingEps"] == pytest.approx(12752.0) and out["eps_1y"] == pytest.approx(16309.0)
    assert 138943.0 / out["eps_1y"] == pytest.approx(8.52, abs=0.01)
    assert not any("estimates" in n for n in notes)


def test_close_currencies_stay_open_without_yahoos_label():
    """UBS: »Forward EPS« gleich der Schätzung, Franken und Dollar liegen zu nah beieinander, um es an den Zahlen zu erkennen."""
    _rec, out, notes = yfund.localise(None, UBS, fx(**RATES))
    assert out["eps_0y"] is None and out["eps_1y"] is None and out["trailingEps"] == pytest.approx(2.45)
    assert any("Currency of Yahoo’s analyst estimates" in n for n in notes)
    _rec, out, notes = yfund.localise(None, dict(UBS, eps_cur="USD"), fx(**RATES))
    assert out["eps_1y"] == pytest.approx(3.604 * 0.824)                     # Yahoos eigenes »Forward KGV« mischt hier die Währungen
    assert not any("estimates" in n for n in notes)


@pytest.mark.parametrize("label", ["GBP", "GBp"])
def test_pound_estimates_for_pence_quotes(label):
    yh = {"currency": "GBp", "financialCurrency": "GBP", "currentPrice": 414.15, "trailingPE": 4.1415 / 0.5, "trailingEps": 0.5,
          "eps_0y": 0.515, "eps_1y": 0.624, "eps_year_ago": 0.44, "eps_cur": label}
    _rec, out, _notes = yfund.localise(None, yh, fx(**RATES))
    assert out["trailingEps"] == pytest.approx(50.0) and out["eps_0y"] == pytest.approx(51.5)


def test_estimates_of_the_wrong_magnitude_are_dropped():
    """Tokio-Aktie: Die Schätzungen sollen in Dollar stehen, die Zahlen sind aber offensichtlich Yen."""
    yh = {"currency": "JPY", "financialCurrency": "USD", "currentPrice": 3000.0, "trailingPE": 15.0, "trailingEps": 200.0,
          "eps_0y": 210.0, "eps_1y": 225.0, "eps_year_ago": 190.0, "rev_0y": 5e11, "eps_cur": "USD", "rev_cur": "USD"}
    _rec, out, notes = yfund.localise(None, yh, fx(**RATES))
    assert out["trailingEps"] == pytest.approx(200.0)
    assert out["eps_0y"] is None and out["eps_1y"] is None and out["rev_0y"] is None
    assert any("do not match the scale" in n for n in notes)
    _rec, out, notes = yfund.localise(None, dict(yh, eps_cur="JPY", rev_cur="JPY"), fx(**RATES))
    assert out["eps_0y"] == pytest.approx(210.0) and out["rev_0y"] == pytest.approx(5e11) and not any("do not match the scale" in n for n in notes)


def test_estimates_in_a_third_currency_are_converted_even_if_quote_and_statement_agree():
    yh = {"currency": "USD", "financialCurrency": "USD", "trailingEps": 2.0, "eps_0y": 2.0, "eps_1y": 2.2, "eps_cur": "EUR", "rev_1y": 100.0}
    sec = {"years": [{"end": "2025-12-31", "revenue": 10.0}]}
    rec, out, notes = yfund.localise(sec, yh, fx(**RATES))
    assert rec is sec and out["eps_0y"] == pytest.approx(2.0 / 0.89) and out["rev_1y"] == pytest.approx(100.0 / 0.89)
    _rec, out, notes = yfund.localise(sec, dict(yh, eps_cur="XXX"), fx(**RATES))
    assert out["eps_0y"] is None and any("No exchange rate XXX/USD" in n for n in notes)


def test_yahoo_figures_use_yahoos_currency_even_next_to_sec_statements():
    """Abschluss von der SEC in Dollar, Yahoos Kennzahlen in Yuan (US-Hinterlegungsschein): jede Zahl mit ihrem Kurs."""
    sec = {"years": [{"end": "2025-12-31", "revenue": 10.0, "net_income": 1.0}]}
    yh = {"currency": "USD", "financialCurrency": "CNY", "totalDebt": 660.0, "trailingEps": 9.13, "trailingPE": 88.69 / 9.13, "currentPrice": 88.69,
          "eps_0y": 71.9, "eps_1y": 84.2, "eps_year_ago": 72.4, "forwardEps": 12.61, "forwardPE": 88.69 / 12.61}
    rec, out, notes = yfund.localise(sec, yh, fx(CNY=6.6))
    assert rec is sec                                                        # der Abschluss steht schon in Dollar
    assert out["totalDebt"] == pytest.approx(100.0) and out["eps_1y"] == pytest.approx(84.2 / 6.6)
