import json
import math
import os

import pandas as pd
import pytest

from screener import fundamentals as fa
from screener import sec
from screener.config import DEFAULTS

FIX = os.path.join(os.path.dirname(__file__), "fixtures")

# Ungefähre splitbereinigte Apple-Schlusskurse zum Geschäftsjahresende. Nur für Plausibilitätsgrenzen,
# nicht als exakte Kursdaten gedacht.
AAPL_CLOSES = {
    "2014-09-26": 25.2, "2015-09-25": 28.7, "2016-09-23": 28.2, "2017-09-29": 38.5, "2018-09-28": 56.4,
    "2019-09-27": 54.7, "2020-09-25": 112.3, "2021-09-24": 146.9, "2022-09-23": 150.4, "2023-09-29": 171.2,
    "2024-09-27": 227.8, "2025-09-26": 255.5, "2026-06-30": 270.0,
}


def _aapl():
    with open(os.path.join(FIX, "sec_AAPL.json")) as fh:
        rec = sec.extract_annual(json.load(fh))
    px = pd.DataFrame({"Close": list(AAPL_CLOSES.values())}, index=pd.to_datetime(list(AAPL_CLOSES)))
    px["Stock Splits"] = 0.0
    px.loc[pd.Timestamp("2020-08-31")] = [125.0, 4.0]              # 4:1-Split
    px = px.sort_index()
    yh = {"marketCap": 270.0 * 14.8e9, "totalDebt": 98.7e9, "totalCash": 54.7e9, "trailingEps": 7.46,
          "eps_year_ago": 7.46, "eps_0y": 8.2, "eps_1y": 9.0, "rev_year_ago": 416e9, "rev_0y": 450e9,
          "rev_1y": 480e9, "ltg": 0.10}
    return rec, yh, px


def test_dcf_hand_calculation():
    # 100 je Jahr ohne Wachstum bei 10 % Abzinsung: Barwert der ewigen Rente = 1000, je Aktie 100
    flat = [0.0] * 10
    assert fa.dcf_per_share(100.0, flat, 0.10, 0.0, 10.0) == pytest.approx(100.0)
    assert math.isnan(fa.dcf_per_share(-5.0, flat, 0.09, 0.025, 10.0))
    assert math.isnan(fa.dcf_per_share(100.0, flat, 0.02, 0.025, 10.0))          # Zinssatz unter dem ewigen Wachstum: kein Wert
    assert math.isnan(fa.dcf_per_share(100.0, [], 0.09, 0.025, 10.0))            # ohne Schätzung kein Wachstum, also kein Wert


def test_dcf_does_not_jump_when_the_next_annual_report_arrives():
    # Ist das erste Jahr ganz vergangen, muss dasselbe herauskommen wie mit dem neuen Abschluss und dem Rest des Wegs.
    g = [0.5, 0.3] + [0.1] * 8
    old = fa.dcf_per_share(100.0, g, 0.09, 0.025, 10.0, elapsed=1.0)
    rest, cf = 0.0, 150.0
    for t, x in enumerate(g[1:], start=1):
        cf *= 1.0 + x
        rest += cf / 1.09 ** t
    assert old == pytest.approx((rest + cf * 1.025 / 0.065 / 1.09 ** 9) / 10.0)
    assert fa.dcf_per_share(100.0, g, 0.09, 0.025, 10.0) < fa.dcf_per_share(100.0, g, 0.09, 0.025, 10.0, elapsed=0.5) < old


def test_fair_value_does_not_follow_the_price_when_the_market_cap_is_old():
    rec, yh, px = _aapl()
    yh = dict(yh, currentPrice=270.0, fetched_at=px.index[-1].date().isoformat())
    before, after = (fa.analyse(rec, yh, px, p, "Information Technology", DEFAULTS) for p in (270.0, 200.0))
    assert after["fv_dcf"] == pytest.approx(before["fv_dcf"]) and after["fv_ocf"] == pytest.approx(before["fv_ocf"])
    assert before["mcap"] == pytest.approx(270.0 * 14.8e9) and after["mcap"] == pytest.approx(200.0 * 14.8e9)      # Börsenwert zum heutigen Kurs
    # Kurs in anderer Einheit (Pence statt Pfund): Dann zählt wie bisher der heutige Kurs.
    assert fa.analyse(rec, dict(yh, currentPrice=2.7), px, 270.0, "Information Technology", DEFAULTS)["fv_dcf"] == pytest.approx(before["fv_dcf"])


def test_dcf_start_uses_the_margin_and_drops_losses_before_a_turnaround():
    nan = float("nan")
    assert fa.dcf_start([100.0, 110.0, 120.0], [10.0, 11.0, 12.0]) == pytest.approx(12.0)      # gleiche Marge, also der jüngste Stand
    assert fa.dcf_start([100.0, 100.0, 100.0], [5.0, 20.0, 5.0]) == pytest.approx(10.0)       # ein Ausreißer wird geglättet
    assert fa.dcf_start([804.0, 1300.0, 2202.0], [-85.0, 216.0, 684.0]) == pytest.approx(684.0)       # Reddit: aus den roten Zahlen gewachsen
    assert fa.dcf_start([100.0, 100.0, 100.0], [-10.0, 5.0, 20.0]) == pytest.approx(5.0)      # ohne Wachstum zählt der Verlust mit
    assert fa.dcf_start([10.0, 92.0, 530.0], [747.0, -562.0, -3681.0]) < 0                    # Nebius: winziger Umsatz am Anfang zählt kaum
    assert fa.dcf_start([nan, nan, nan], [4.0, 5.0, 6.0]) == pytest.approx(5.0) and math.isnan(fa.dcf_start([1.0], [nan]))


def test_dcf_growth_follows_analysts_then_fades():
    fc, nan = DEFAULTS["fundamentals"], float("nan")
    g = fa.dcf_growth(2200.0, 3300.0, 4290.0, 0.2, fc)
    assert len(g) == 10 and g[:3] == pytest.approx([0.5, 0.3, 0.15]) and g[-1] == pytest.approx(0.025)
    assert all(a > b for a, b in zip(g[2:], g[3:]))
    assert fa.dcf_growth(100.0, 300.0, 310.0, nan, fc)[0] == pytest.approx(0.6)                # begrenzt
    assert fa.dcf_growth(100.0, 95.0, 90.0, nan, fc)[:3] == pytest.approx([-0.05, 90 / 95 - 1, 0.0])
    assert fa.dcf_growth(100.0, nan, nan, 0.4, fc)[:3] == pytest.approx([0.15] * 3)            # nur Gewinnschätzung: engere Grenzen
    assert fa.dcf_growth(100.0, nan, nan, nan, fc) == []


def test_dcf_limits_cash_far_above_profit_for_fast_growers():
    rec, yh, px = _aapl()
    fast = dict(yh, rev_0y=560e9, rev_1y=730e9)
    many = {**rec, "years": [{**y, "ocf": y["ocf"] * 4} for y in rec["years"]]}
    out = fa.analyse(many, fast, px, 270.0, "Information Technology", DEFAULTS)
    assert out["dcf_g3"] == pytest.approx(15.0) and out["dcf_fcf"] == pytest.approx(2 * rec["years"][-1]["net_income"])
    slow = fa.analyse(many, yh, px, 270.0, "Information Technology", DEFAULTS)
    assert slow["dcf_g3"] < 15.0 and slow["dcf_fcf"] > out["dcf_fcf"]                          # gemächliches Wachstum: keine Bremse


def test_cost_of_equity_from_industry_and_own_debt():
    fc = DEFAULTS["fundamentals"]
    assert fa.cost_of_equity(1.0, 0.0, fc) == pytest.approx((0.09, 1.0))
    assert fa.cost_of_equity(1.6, 0.0, fc) == pytest.approx((0.11, 1.4))              # ein Drittel des Wegs zurück zur 1
    assert fa.cost_of_equity(1.0, 0.4, fc) == pytest.approx((0.105, 1.3))             # Schulden 40 % des Börsenwerts, 25 % Steuer
    assert fa.cost_of_equity(1.0, -0.4, fc) == fa.cost_of_equity(1.0, float("nan"), fc) == pytest.approx((0.09, 1.0))   # Bargeld senkt den Zins nicht
    assert fa.cost_of_equity(None, 3.0, fc) == pytest.approx((0.09, 1.0))              # ohne Branche der Marktdurchschnitt
    assert fa.cost_of_equity(0.2, 0.0, fc) == pytest.approx((0.08, 0.8)) and fa.cost_of_equity(1.0, 9.0, fc) == pytest.approx((0.14, 2.0))


def test_dcf_does_not_subtract_debt_but_discounts_for_it():
    rec, yh, px = _aapl()

    def dcf(asset_beta=None, rec=rec, **more):
        return fa.analyse(rec, dict(yh, **more), px, 270.0, "Information Technology", DEFAULTS, asset_beta)

    base = dcf()
    assert base["dcf_r"] == pytest.approx(9.0) and base["dcf_beta"] is None      # ohne Branchenwert, als solcher erkennbar
    # Der Free Cashflow ist schon nach Zinsen: Bei gleichem Zinssatz dürfen Nettoschulden das Ergebnis nicht ändern.
    more_debt = dcf(totalDebt=900e9)
    assert more_debt["fv_dcf"] == pytest.approx(base["fv_dcf"]) and more_debt["fv_ebit"] < base["fv_ebit"]
    free, loaded = dcf(1.0, totalDebt=0.0), dcf(1.0, totalDebt=54.7e9 + 0.4 * 270.0 * 14.8e9)
    assert (free["dcf_r"], free["dcf_beta"]) == pytest.approx((9.0, 1.0)) and (loaded["dcf_r"], loaded["dcf_beta"]) == pytest.approx((10.5, 1.3))
    assert loaded["fv_dcf"] < free["fv_dcf"] == pytest.approx(base["fv_dcf"])
    assert (loaded["fv_pe"], loaded["fv_fcf"]) == (base["fv_pe"], base["fv_fcf"])   # die übrigen Methoden bleiben, wie sie sind
    # Unter Finanzierung gebuchte Zinsen fehlen im operativen Cashflow: halber Cashflow für Zinsen, halber DCF-Wert.
    half = {**rec, "years": [{**y, "interest_fin": (y["ocf"] - y["capex"]) / 2} for y in rec["years"]]}
    paid = dcf(rec=half)
    assert paid["fv_dcf"] == pytest.approx(base["fv_dcf"] / 2) and paid["fv_fcf"] == base["fv_fcf"]
    bank = fa.analyse(rec, yh, px, 270.0, "Financials", DEFAULTS, 1.6)
    assert bank["dcf_fcf"] is None and bank["dcf_g1"] is None
    assert bank["fv_dcf"] is None and bank["dcf_r"] is None and bank["dcf_beta"] is None      # ohne DCF auch kein Zinssatz


def test_cagr():
    assert fa.cagr(100, 200, 10) == pytest.approx(2 ** 0.1 - 1)
    assert math.isnan(fa.cagr(-1, 200, 10)) and math.isnan(fa.cagr(100, 200, 0))


def test_quality_score_apple():
    rec, yh, px = _aapl()
    out = fa.analyse(rec, yh, px, 270.0, "Information Technology", DEFAULTS)
    # Fenster = letzte elf Geschäftsjahre (2015–2025), also zehn Jahre Wachstum
    assert out["rev_cagr"] == pytest.approx(((416.2 / 233.7) ** 0.1 - 1) * 100, abs=0.1)
    assert out["ebit_cagr"] == pytest.approx(((133.1 / 71.2) ** 0.1 - 1) * 100, abs=0.1)
    assert out["nd_ebit"] == pytest.approx((98.7 - 54.7) / 133.1, abs=0.01)
    assert out["ebit_pos"] == "11/11"
    assert out["ebit_maxdd"] == pytest.approx((71.2 - 60.0) / 71.2 * 100, abs=0.5)
    assert out["roe"] > 100 and out["roce"] > 50
    assert [out[f"q{i}"] for i in range(1, 11)] == [1] * 10
    assert out["quality"] == 10 and out["q_n"] == 10


def test_forward_pe_path():
    rec, yh, px = _aapl()
    out = fa.analyse(rec, yh, px, 270.0, "Information Technology", DEFAULTS)
    assert out["fpe1"] == pytest.approx(270 / 8.2) and out["fpe2"] == pytest.approx(270 / 9.0)
    assert out["eps3"] == pytest.approx(9.0 * 1.1) and out["eps5"] == pytest.approx(9.0 * 1.1 ** 3)
    assert out["fpe1"] > out["fpe2"] > out["fpe3"] > out["fpe4"] > out["fpe5"]
    assert out["eps_g_src"] == "long-term analyst estimate"
    assert out["fc_up"] == 1 and fa.analyse(rec, dict(yh, rev_0y=410e9), px, 270.0, "Information Technology", DEFAULTS)["fc_up"] == 0
    assert fa.analyse(rec, dict(yh, eps_year_ago=None), px, 270.0, "Information Technology", DEFAULTS)["fc_up"] is None
    yh2 = dict(yh, ltg=None)
    out2 = fa.analyse(rec, yh2, px, 270.0, "Information Technology", DEFAULTS)
    assert out2["eps_g"] == pytest.approx((9.0 / 8.2 - 1) * 100) and out2["eps_g_src"].startswith("growth from year")


def test_split_adjusted_history_gives_sane_multiples():
    rec, yh, px = _aapl()
    out = fa.analyse(rec, yh, px, 270.0, "Information Technology", DEFAULTS)
    assert 12 < out["pe_med"] < 35                                 # ohne Split-Bereinigung läge der Wert weit daneben
    assert 8 < out["ev_ebit_med"] < 30
    methods = [out[f"fv_{k}"] for k in ("pe", "ebit", "ocf", "fcf", "dcf")]
    assert all(m is not None and m > 0 for m in methods) and out["fv_n"] == 5
    assert out["fv"] == pytest.approx(sorted(methods)[2])          # Median der fünf Methoden
    assert out["upside"] == pytest.approx((out["fv"] / 270 - 1) * 100)


def test_financials_use_earnings_method_only():
    rec, yh, px = _aapl()
    out = fa.analyse(rec, yh, px, 270.0, "Financials", DEFAULTS)
    assert out["fv_n"] == 1 and out["fv"] == out["fv_pe"]
    assert any("Financial company" in n for n in out["notes"])


def test_missing_data_yields_none_not_guesses():
    out = fa.analyse(None, None, None, 50.0, "Industrials", DEFAULTS)
    assert out["quality"] is None and out["fv"] is None and out["fpe1"] is None and out["upside"] is None
    assert any("No financial statements" in n for n in out["notes"])
    yh = {"eps_0y": 5.0, "eps_1y": 5.5, "marketCap": 5e9}
    out = fa.analyse(None, yh, None, 50.0, "Industrials", DEFAULTS)
    assert out["fpe1"] == pytest.approx(10.0) and out["fpe2"] == pytest.approx(50 / 5.5)
    assert out["fv"] is None


def test_share_class_scaling():
    """Meldet eine Firma ihre Aktienzahl in einer anderen Klasse als der gehandelten (wie Berkshire),
    passt die Bilanz-Aktienzahl nicht zum Börsenwert. Die Historie wird dann auf die heutige Basis skaliert."""
    rec, yh, px = _aapl()
    base = fa.analyse(rec, yh, px, 270.0, "Information Technology", DEFAULTS)
    for y in rec["years"]:
        y["shares"] = y["shares"] / 1500.0
    out = fa.analyse(rec, yh, px, 270.0, "Information Technology", DEFAULTS)
    assert any("scaled" in n for n in out["notes"]) and not any("scaled" in n for n in base["notes"])
    assert out["pe_med"] == pytest.approx(base["pe_med"], rel=0.05)
    assert out["fv"] == pytest.approx(base["fv"], rel=0.05)


def _peg(eps0=5.0, eps1=6.0, ltg=None, ttm=4.0, price=100.0):
    """Nur Schätzungen und KGV: Mehr braucht die PEG nicht."""
    yh = {"eps_0y": eps0, "eps_1y": eps1, "ltg": ltg, "trailingEps": ttm, "marketCap": 5e9}
    return fa.analyse(None, yh, None, price, "Industrials", DEFAULTS)


def _peg_notes(out):
    return [n for n in out["notes"] if "PEG" in n]


def test_peg_divides_pe_by_growth_in_percent():
    out = _peg()                                       # KGV +1 = 20, KGV = 25, Wachstum 20 %
    assert out["peg_g"] == pytest.approx(20.0)
    assert out["peg"] == pytest.approx(1.0) and out["peg_ttm"] == pytest.approx(1.25)
    assert not _peg_notes(out)


def test_peg_uses_unclamped_growth():
    out = _peg(ltg=0.6)
    assert out["eps_g"] == pytest.approx(30.0)         # die Hochrechnung bleibt begrenzt
    assert out["peg_g"] == pytest.approx(60.0) and out["peg"] == pytest.approx(20 / 60)
    assert out["eps_g_src"] == "long-term analyst estimate"
    doubled = _peg(eps1=10.0)                          # genau 100 % von Jahr +1 auf +2, noch ohne Warnung
    assert doubled["peg_g"] == pytest.approx(100.0) and doubled["peg"] == pytest.approx(0.2)
    assert not _peg_notes(doubled)


def test_peg_flags_growth_above_100_percent():
    out = _peg(eps0=1.0, eps1=4.0)
    assert out["peg_g"] == pytest.approx(300.0) and out["peg"] == pytest.approx(100 / 300)
    assert _peg_notes(out) == ["PEG: earnings growth above 100%, not very meaningful"]


def test_peg_ignores_implausible_long_term_estimate():
    out = _peg(ltg=1.5)                                # unplausibel: es zählt Jahr +1 auf +2
    assert out["peg_g"] == pytest.approx(20.0) and out["eps_g_src"].startswith("growth from year")


@pytest.mark.parametrize("kw", [{"eps1": 5.0}, {"eps1": 4.0}, {"ltg": 0.0}, {"ltg": -0.05}])
def test_peg_needs_positive_growth(kw):
    out = _peg(**kw)
    assert out["peg"] is None and out["peg_ttm"] is None
    assert _peg_notes(out) == ["PEG: expected earnings growth is zero or negative"]


@pytest.mark.parametrize("kw", [{"eps0": -1.0}, {"eps1": -1.0}, {"eps1": None}])
def test_peg_without_determinable_growth(kw):
    out = _peg(**kw)
    assert out["peg_g"] is None and out["peg"] is None and out["peg_ttm"] is None
    assert _peg_notes(out) == ["PEG: earnings growth cannot be determined (loss or gap)"]


def test_peg_without_pe():
    out = _peg(ttm=-2.0)                               # Verlust in den letzten zwölf Monaten
    assert out["peg"] == pytest.approx(1.0) and out["peg_ttm"] is None
    assert _peg_notes(out) == ["Trailing PEG: trailing twelve-month P/E missing"]
    out = _peg(eps0=-1.0, ltg=0.1)                     # kein erwartetes KGV, die Trailing-PEG steht trotzdem
    assert out["peg"] is None and out["peg_ttm"] == pytest.approx(2.5)
    assert _peg_notes(out) == ["Forward PEG: forward P/E missing"]
    out = _peg(eps0=-1.0, ltg=0.1, ttm=-2.0)
    assert out["peg"] is None and out["peg_ttm"] is None
    assert _peg_notes(out) == ["PEG: P/E missing (loss or no earnings figure)"]


def test_peg_without_estimates_adds_no_second_note():
    out = _peg(eps0=None, eps1=None)
    assert out["peg"] is None and out["peg_ttm"] is None and out["peg_g"] is None
    assert "No earnings estimates from Yahoo" in out["notes"] and not _peg_notes(out)


# ── Yahoos Gewinn je Aktie gegen den Nettogewinn geprüft (Lauf mit Kursen vom 2026-12-03) ──

def _yahoo_stock(price, trailing_eps, ni_ttm, shares, ni_years, implied=None):
    """Aktie mit vier Jahren Yahoo-Abschlüssen, wie sie außerhalb der USA ankommen."""
    ends = ["2022-12-31", "2023-12-31", "2024-12-31", "2025-12-31"]
    years = [{"end": end, "revenue": 10.0 * ni, "net_income": ni, "shares": shares} for end, ni in zip(ends, ni_years)]
    idx = pd.bdate_range("2022-01-03", "2026-12-03")
    px = pd.DataFrame({"Close": price, "Stock Splits": 0.0}, index=idx)
    yh = {"marketCap": price * shares, "impliedSharesOutstanding": implied or shares, "trailingEps": trailing_eps,
          "netIncomeToCommon": ni_ttm}
    return fa.analyse({"source": "yahoo", "years": years}, yh, px, price, "Financials", DEFAULTS)


def _replaced(out):
    return any("does not match net income" in n for n in out["notes"])


@pytest.mark.parametrize("price,trailing,ni_ttm,shares,ni_years", [
    # PSSA3.SA: 43 938 statt 5,8 je Aktie, Fair Value vorher 386 371 bei Kurs 43,90
    (43.90, 43938.3, 3.691e9, 640.4e6, [1.140e9, 2.266e9, 2.645e9, 3.381e9]),
    # 2488.KL: 12,78 statt 0,51, Fair Value vorher 115,82 bei Kurs 4,71
    (4.71, 12.78, 878.0e6, 1730.2e6, [678e6, 690e6, 751e6, 827e6]),
    # YKBNK.IS: derselbe Fehler nach unten, 0,06 statt 5,99
    (32.94, 0.06, 50.2e9, 8.39e9, [52.7e9, 68.0e9, 29.0e9, 47.1e9]),
])
def test_broken_trailing_eps_is_replaced_by_net_income_per_share(price, trailing, ni_ttm, shares, ni_years):
    out = _yahoo_stock(price, trailing, ni_ttm, shares, ni_years)
    eps = ni_ttm / shares
    assert out["pe_ttm"] == pytest.approx(price / eps)
    assert out["fv_pe"] == pytest.approx(out["pe_med"] * eps)
    assert out["fv"] == out["fv_pe"] and out["upside"] == pytest.approx((out["fv"] / price - 1) * 100)
    assert _replaced(out)


@pytest.mark.parametrize("trailing,ni_ttm,ni_fy,implied", [
    (1.30, 100e6, 100e6, None),      # kleine Abweichung (verwässerte Aktienzahl, Vorzugsdividende)
    (0.07, 7e6, 2800e6, None),       # Gewinn eingebrochen: weit unter dem Abschluss, aber vom Nettogewinn gedeckt
    (1.00, 1000e6, 100e6, None),     # Nettogewinn passt nicht, der letzte Abschluss stützt Yahoos Wert
    (1.00, 1000e6, -50e6, 1000e6),   # nur Yahoos eigene Aktienzahl stützt den Wert (mehrere Aktiengattungen)
    (1.00, -300e6, 100e6, None),     # Verlust laut Nettogewinn: kein Vergleich möglich
])
def test_plausible_trailing_eps_is_kept(trailing, ni_ttm, ni_fy, implied):
    shares = 100e6
    out = _yahoo_stock(20.0, trailing, ni_ttm, shares, [ni_fy] * 4, implied)
    assert out["pe_ttm"] == pytest.approx(20.0 / trailing)
    assert not _replaced(out)


@pytest.mark.parametrize("trailing,n_methods", [
    (300.0, 0),      # KGV 0,9: der Gewinn eines Jahres übersteigt den Börsenwert (Fall TERA.IS, RALYH.IS)
    (260.0, 5),      # KGV knapp über 1: alle Methoden bleiben
])
def test_no_fair_value_below_a_pe_of_one(trailing, n_methods):
    rec, yh, px = _aapl()
    out = fa.analyse(rec, dict(yh, trailingEps=trailing), px, 270.0, "Information Technology", DEFAULTS)
    assert out["pe_ttm"] == pytest.approx(270.0 / trailing)                      # das KGV selbst bleibt stehen
    assert out["fv_n"] == n_methods
    assert [out[f"fv_{k}"] is None for k in ("pe", "ebit", "ocf", "fcf", "dcf")] == [n_methods == 0] * 5
    assert (out["fv"] is None and out["upside"] is None) == (n_methods == 0)
    assert any("Current P/E below 1" in n for n in out["notes"]) == (n_methods == 0)


# ── Faustregeln: Rule of 40 und Magic Number 12 ──

def test_rule_of_40_adds_growth_and_cash_margin_of_the_same_year():
    ends = ["2024-12-31", "2025-12-31"]
    total, growth = fa.rule_of_40([100.0, 125.0], [5.0, 25.0], ends)               # 25 % Wachstum, 20 % Marge
    assert growth == pytest.approx(0.25) and total == pytest.approx(0.45)
    assert fa.rule_of_40([100.0, 80.0], [5.0, 8.0], ends)[0] == pytest.approx(-0.10)   # schrumpfender Umsatz zählt negativ
    assert fa.rule_of_40([100.0, 125.0], [5.0, 25.0], ["2025-01-31", "2026-01-25"])[0] == pytest.approx(0.45)   # Geschäftsjahr mit 52 Wochen


def test_rule_of_40_stays_empty_instead_of_guessing():
    ends, nan = ["2024-12-31", "2025-12-31"], float("nan")
    total, growth = fa.rule_of_40([100.0, 125.0], [5.0, nan], ends)                # Investitionen fehlen: kein Free Cashflow
    assert math.isnan(total) and growth == pytest.approx(0.25)
    assert math.isnan(fa.rule_of_40([100.0, 125.0], [5.0, 25.0], ends, is_bank=True)[0])
    assert math.isnan(fa.rule_of_40([100.0, 125.0], [5.0, 25.0], ["2023-12-31", "2025-12-31"])[0])     # ein Jahr fehlt
    assert math.isnan(fa.rule_of_40([nan, 125.0], [5.0, 25.0], ends)[0]) and math.isnan(fa.rule_of_40([125.0], [25.0], ends[1:])[0])


def test_rule_of_40_apple_and_not_part_of_the_score():
    rec, yh, px = _aapl()
    out = fa.analyse(rec, yh, px, 270.0, "Information Technology", DEFAULTS)
    assert out["rev_g1"] == pytest.approx((416.161 / 391.035 - 1) * 100, abs=0.05)
    assert out["rule40"] == pytest.approx(out["rev_g1"] + out["m_fcf"])
    assert out["rule40"] < 40 and out["quality"] == 10                              # nicht erfüllt, der Score bleibt bei 10 von 10
    # Finanzwert mit ausgewiesenen kurzfristigen Verbindlichkeiten (wie Visa): Wert. Ohne sie (Banken, Versicherer): keiner.
    assert fa.analyse(rec, yh, px, 270.0, "Financials", DEFAULTS)["rule40"] == pytest.approx(out["rule40"])
    for y in rec["years"]:
        y["liab_current"] = None
    bank = fa.analyse(rec, yh, px, 270.0, "Financials", DEFAULTS)
    assert bank["rule40"] is None and bank["rev_g1"] is not None
    assert fa.analyse(rec, yh, px, 270.0, "Information Technology", DEFAULTS)["rule40"] is not None
    empty = fa.analyse(None, None, None, 50.0, "Industrials", DEFAULTS)
    assert empty["rule40"] is None and empty["rev_g1"] is None and empty["magic12"] is None


def _payer(first: float, last: float, years: int = 8) -> pd.DataFrame:
    """Kurs 100, jedes Jahr im Mai eine Dividende, die gleichmäßig von `first` (vor fünf Jahren) auf `last` wächst."""
    idx = pd.bdate_range(end="2026-11-27", periods=years * 261)
    px = pd.DataFrame({"Close": 100.0, "Stock Splits": 0.0, "Dividends": 0.0}, index=idx)
    for year in range(2019, 2027):
        value = first * (last / first) ** ((year - 2021) / 5) if first > 0 else (last if year >= 2024 else 0.0)
        px.loc[px.index[px.index >= f"{year}-05-11"][0], "Dividends"] = value
    return px


def test_magic_number_uses_price_history_when_statements_are_short():
    """Abschlüsse von Yahoo reichen vier Jahre zurück. Das Wachstum über fünf Jahre kommt dann aus den Dividenden der Kursdaten."""
    out = fa.analyse(None, {"marketCap": 5e9}, _payer(2.0, 4.0), 100.0, "Industrials", DEFAULTS)
    assert out["div_yield"] == pytest.approx(4.0) and out["div_cagr5"] == pytest.approx((2 ** 0.2 - 1) * 100)
    assert out["magic12"] == pytest.approx(4.0 + 14.87, abs=0.01)


def test_magic_number_needs_a_dividend_now_and_five_years_ago():
    young = fa.analyse(None, {"marketCap": 5e9}, _payer(0.0, 4.0), 100.0, "Industrials", DEFAULTS)
    assert young["div_yield"] == pytest.approx(4.0) and young["div_cagr5"] is None and young["magic12"] is None
    none = fa.analyse(None, {"marketCap": 5e9}, _payer(0.0, 0.0), 100.0, "Industrials", DEFAULTS)
    assert none["div_yield"] == 0 and none["magic12"] is None                       # 0 plus nichts ergibt keinen Wert
    short = fa.analyse(None, {"marketCap": 5e9}, _payer(2.0, 4.0, years=4), 100.0, "Industrials", DEFAULTS)
    assert short["magic12"] is None                                                 # Kurshistorie reicht nicht fünf Jahre zurück


# ── Wachstum laut Prognose (Bedingung für Kandidaten) ──

@pytest.mark.parametrize("rev_base, rev, eps_base, eps, want", [
    (100.0, [110.0, 120.0, 130.0], 1.0, [1.1, 1.2, 1.3], 1),
    (100.0, [110.0, 110.0, 110.0], 1.0, [1.1, 1.2, 1.3], 0),               # Stillstand ist kein Wachstum
    (100.0, [95.0, 120.0, 130.0], 1.0, [1.1, 1.2, 1.3], 0),                # Rückgang nur im ersten Jahr, über zwei Jahre trotzdem ein Plus
    (100.0, [110.0, 120.0, 130.0], 1.0, [1.1, 1.0, 0.9], 0),               # Umsatz wächst, Gewinn nicht
    (100.0, [110.0, 120.0, 130.0], -1.0, [0.5, 0.8, 1.0], 1),              # aus dem Verlust heraus
    (math.nan, [110.0, 120.0, 130.0], 1.0, [1.1, 1.2, 1.3], None),              # Vorjahr fehlt
    (100.0, [110.0, 120.0, 130.0], -2.0, [-1.0, -0.5, math.nan], None),         # Verlust lässt sich nicht fortschreiben
    (100.0, [110.0, 100.0, math.nan], 1.0, [math.nan] * 3, 0),                 # ein bekannter Rückgang genügt
])
def test_forecast_growth_compares_every_year_with_the_one_before(rev_base, rev, eps_base, eps, want):
    assert fa.forecast_growth(rev_base, rev, eps_base, eps) == want
