"""Zeitreihen für die Aktienseite: Detaildateien, Jahresreihen, Dividenden und Ränge."""
import json
import os

import numpy as np
import pandas as pd
import pytest

from screener import demo, fundamentals, prices, run, sec, signals
from screener.config import DEFAULTS

FIX = os.path.join(os.path.dirname(__file__), "fixtures")


def test_demo_run_writes_one_detail_file_per_stock(tmp_path):
    out = tmp_path / "out"
    assert run.main(["--demo", "--out", str(out)]) == 0
    data = json.loads((out / "latest.json").read_text(encoding="utf-8"))
    files = sorted(os.listdir(out / "detail"))
    assert len(files) == len(data["rows"]) == data["meta"]["n_detail"] and files[0] == "DEMO01.json"
    assert all("_series" not in r and "_hist" not in r for r in data["rows"])      # Zeitreihen stehen nicht in der Tabelle
    det = json.loads((out / "detail" / "DEMO01.json").read_text(encoding="utf-8"))
    for tf, most in (("w", 530), ("d", 380)):
        s = det[tf]
        n = len(s["t"])
        assert 100 < n <= most and len(s["c"]) == len(s["v"]) == len(s["rib"]) == n
        assert s["t"] == sorted(s["t"]) and set(s["rib"]) <= {"0", "1"}
        for code, idx in s["ev"].items():
            assert all(0 <= i < n for i in idx), code
        if s["zone"]:
            assert 0 <= s["zone"]["i0"] < n and s["zone"]["bot"] <= s["zone"]["top"]
    row = next(r for r in data["rows"] if r["ticker"] == "DEMO01")
    assert det["w"]["c"][-1] == pytest.approx(row["price"], rel=1e-4) and det["date"] == row["date"]
    fy = det["fy"]
    n = len(fy["end"])
    assert n >= 10 and all(len(fy[k]) == n for k in fy if k not in ("est", "med"))
    assert len(fy["est"]["eps"]) == 5 and len(fy["est"]["rev"]) == 2


def test_chart_series_indices_are_relative_to_the_window():
    df = demo.synth_prices(3, n=900)
    out = signals.analyse(df, None, DEFAULTS)["_series"]["d"]
    assert len(out["t"]) == 380
    epoch = pd.Timestamp("1970-01-01")
    assert out["t"][-1] == (df.index[-1] - epoch).days and out["t"][0] == (df.index[-380] - epoch).days
    assert out["c"][0] == pytest.approx(float(df["Close"].iloc[-380]))
    assert out["v"][-1] == round(float(df["Volume"].iloc[-1]) / 1000)


def test_dividends_between_needs_full_coverage():
    idx = pd.bdate_range("2024-01-01", periods=300)
    df = pd.DataFrame({"Close": 10.0, "Dividends": 0.0}, index=idx)
    df.loc[idx[50], "Dividends"] = 0.5
    df.loc[idx[120], "Dividends"] = 0.6
    assert prices.dividends_between(df, idx[10], idx[200]) == pytest.approx(1.1)
    assert prices.dividends_between(df, idx[50], idx[200]) == pytest.approx(0.6)      # Beginn zählt nicht mit
    assert np.isnan(prices.dividends_between(df, "2023-01-01", idx[200]))               # Historie beginnt später
    assert np.isnan(prices.dividends_between(df.drop(columns="Dividends"), idx[10], idx[200]))


def _aapl_frame() -> pd.DataFrame:
    idx = pd.bdate_range("2015-01-02", "2025-11-20")
    px = pd.DataFrame({"Open": 100.0, "High": 101.0, "Low": 99.0, "Close": 100.0, "Volume": 1e6,
                       "Stock Splits": 0.0, "Dividends": 0.0}, index=idx)
    px.loc[px.index >= "2020-08-31", ["Open", "High", "Low", "Close"]] = 200.0
    px.loc[pd.Timestamp("2020-08-31"), "Stock Splits"] = 4.0
    for year in range(2016, 2026):                     # eine Zahlung je Geschäftsjahr, jedes Jahr 10 Cent mehr
        px.loc[px.index[px.index >= f"{year}-05-10"][0], "Dividends"] = 0.1 * (year - 2015)
    return px


def test_history_series_from_real_filings():
    with open(os.path.join(FIX, "sec_AAPL.json")) as fh:
        rec = sec.extract_annual(json.load(fh))
    px = _aapl_frame()
    yh = {"marketCap": 200.0 * 15.0e9, "trailingEps": 7.0, "eps_0y": 8.0, "eps_1y": 9.0, "rev_0y": 4.5e11, "rev_1y": 4.8e11,
          "targetMeanPrice": 250.0, "targetLowPrice": 180.0, "targetHighPrice": 300.0, "numberOfAnalystOpinions": 40,
          "recommendationMean": 2.0, "recommendationKey": "buy"}
    out = fundamentals.analyse(rec, yh, px, 200.0, "Information Technology", DEFAULTS)
    h = out["_hist"]
    i24 = h["end"].index("2024-09-28")
    assert h["rev"][i24] == pytest.approx(391.035e9) and h["ni"][i24] == pytest.approx(93.736e9)
    assert h["eps"][i24] == pytest.approx(6.08, abs=0.02)                    # berichteter verwässerter Gewinn je Aktie
    assert h["div"][i24] == pytest.approx(15.234e9, rel=0.01) and h["bb"][i24] == pytest.approx(94.949e9, rel=0.01)
    assert h["m_ebit"][i24] == pytest.approx(31.5, abs=0.3) and h["m_ni"][i24] == pytest.approx(24.0, abs=0.3)
    assert h["px"][i24] == 200.0 and h["pe"][i24] == pytest.approx(200.0 / h["eps"][i24], rel=1e-6)
    # Vor dem Split 2020: Gewinn je Aktie steht auf heutiger Aktienbasis (Erstmeldung durch 4)
    i19 = h["end"].index("2019-09-28")
    assert h["eps"][i19] == pytest.approx(11.89 / 4, abs=0.02)
    assert h["dps"][i24] == pytest.approx(0.9) and h["dps"][h["end"].index("2020-09-26")] == pytest.approx(0.5)
    assert h["est"]["eps"][:2] == [8.0, 9.0] and h["med"]["pe"] == out["pe_med"]
    assert out["div_streak"] >= 5 and out["dps_ttm"] == pytest.approx(1.0) and out["div_yield"] == pytest.approx(0.5)
    assert out["payout"] == pytest.approx(1.0 / 7.0 * 100) and out["tgt_upside"] == pytest.approx(25.0)
    assert out["tgt_n"] == 40 and out["rec_key"] == "buy" and out["eq_ratio"] > 0


def test_ranks_are_percentiles_with_ties_and_direction():
    rows = [{"upside": 10.0, "nd_ebit": 1.0}, {"upside": 20.0, "nd_ebit": 3.0}, {"upside": 20.0, "nd_ebit": None},
            {"upside": 40.0, "nd_ebit": -2.0}, {"upside": None, "nd_ebit": 2.0}]
    run.add_ranks(rows)
    assert [r["rk_val"] for r in rows] == [12, 50, 50, 88, None]                   # höher ist besser, Gleichstand teilt den Rang
    assert [r["rk_bal"] for r in rows] == [62, 12, None, 88, 38]                   # weniger Schulden ist besser
    assert all(r["rk_q"] is None for r in rows)                                    # ohne Werte kein Rang
