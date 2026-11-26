import json
import math
import os

import numpy as np
import pandas as pd
import pytest

from screener import estimates, prices, run, universe
from screener.config import DEFAULTS, load_config


def _raw(symbols, group_by_ticker=True, n=300):
    idx = pd.date_range("2025-01-01", periods=n, freq="B", tz="America/New_York")
    frames = {}
    for k, s in enumerate(symbols):
        base = 50.0 + 10 * k
        frames[s] = pd.DataFrame({"Open": base, "High": base + 1, "Low": base - 1, "Close": base + 0.5, "Adj Close": base,
                                  "Volume": 1e6, "Dividends": 0.0, "Stock Splits": 0.0}, index=idx)
    df = pd.concat(frames, axis=1)
    return df if group_by_ticker else df.swaplevel(axis=1)


@pytest.mark.parametrize("group_by_ticker", [True, False])
def test_split_frames_handles_both_column_layouts(group_by_ticker):
    out = prices.split_frames(_raw(["AAA", "BRK-B"], group_by_ticker), ["AAA", "BRK-B", "MISSING"])
    assert set(out) == {"AAA", "BRK-B"}
    df = out["BRK-B"]
    assert list(df.columns) == prices.FIELDS + prices.EXTRA
    assert df.index.tz is None and df["Close"].iloc[-1] == pytest.approx(60.5)


def test_rows_without_prices_are_dropped():
    raw = _raw(["AAA"])
    raw.iloc[5, raw.columns.get_loc(("AAA", "Close"))] = np.nan
    assert len(prices.split_frames(raw, ["AAA"])["AAA"]) == 299


def test_weekly_and_monthly_bars():
    idx = pd.bdate_range("2026-01-05", periods=10)                 # zwei volle Wochen ab Montag
    df = pd.DataFrame({"Open": range(10), "High": range(10, 20), "Low": range(-10, 0), "Close": range(1, 11),
                       "Volume": 1.0, "Stock Splits": 0.0}, index=idx).astype(float)
    w = prices.to_weekly(df)
    assert len(w) == 2
    assert w.iloc[0][["Open", "High", "Low", "Close", "Volume"]].tolist() == [0, 14, -10, 5, 5]
    assert w.index[0].weekday() == 4
    assert len(prices.to_monthly(df)) == 1


def test_split_factor_and_close_lookup():
    idx = pd.to_datetime(["2020-01-02", "2020-08-31", "2021-01-04", "2024-06-10"])
    df = pd.DataFrame({"Close": [10.0, 11, 12, 13], "Stock Splits": [0.0, 4.0, 0.0, 10.0]}, index=idx)
    assert prices.split_factor_after(df, "2019-12-31") == 40.0
    assert prices.split_factor_after(df, "2020-08-31") == 10.0     # Split am Meldetag selbst zählt nicht mehr
    assert prices.split_factor_after(df, "2025-01-01") == 1.0
    assert prices.close_on_or_before(df, "2020-12-31") == 11.0
    assert math.isnan(prices.close_on_or_before(df, "2019-01-01"))


def test_yahoo_symbol():
    assert prices.yahoo_symbol("BRK.B") == "BRK-B" and prices.yahoo_symbol(" aapl ") == "AAPL"


class _FakeTicker:
    def __init__(self, with_ltg=True):
        self.info = {"marketCap": 1e11, "floatShares": 9e8, "trailingEps": 4.2, "sector": "Energy", "shortName": "Fake",
                     "totalDebt": float("nan"), "unused": 1}
        self.earnings_estimate = pd.DataFrame({"avg": [1.0, 1.1, 4.5, 5.0], "yearAgoEps": [0.9, 1.0, 4.2, 4.5],
                                               "numberOfAnalysts": [10, 10, 12, 12]}, index=["0q", "+1q", "0y", "+1y"])
        self.revenue_estimate = pd.DataFrame({"avg": [1e9, 1e9, 4e9, 4.4e9], "yearAgoRevenue": [9e8, 9e8, 3.7e9, 4e9]},
                                             index=["0q", "+1q", "0y", "+1y"])
        rows = {"stockTrend": [0.1, 0.1, 0.07, 0.11] + ([0.09] if with_ltg else [])}
        self.growth_estimates = pd.DataFrame(rows, index=["0q", "+1q", "0y", "+1y"] + (["LTG"] if with_ltg else []))


def test_parse_ticker_reads_estimates():
    rec = estimates.parse_ticker(_FakeTicker())
    assert rec["eps_0y"] == 4.5 and rec["eps_1y"] == 5.0 and rec["eps_year_ago"] == 4.2
    assert rec["rev_1y"] == 4.4e9 and rec["rev_year_ago"] == 3.7e9 and rec["ltg"] == 0.09
    assert rec["totalDebt"] is None and rec["sector"] == "Energy" and "unused" not in rec
    assert estimates.has_data(rec)
    assert estimates.parse_ticker(_FakeTicker(with_ltg=False))["ltg"] is None


def test_parse_ticker_survives_missing_tables():
    class Broken:
        info = {}

        @property
        def earnings_estimate(self):
            raise KeyError("kein Feld")

        revenue_estimate = pd.DataFrame()
        growth_estimates = None

    rec = estimates.parse_ticker(Broken())
    assert rec["eps_0y"] is None and not estimates.has_data(rec)


def test_universe_snapshot_and_offline_load():
    cfg = load_config(None)
    df = universe.load(cfg, offline=True)
    assert len(df) >= 480 and {"symbol", "ticker", "name", "sector", "cik"} <= set(df.columns)
    assert df.loc[df["symbol"] == "BRK.B", "ticker"].iloc[0] == "BRK-B"
    assert df["cik"].notna().all()


def test_clean_makes_json_safe():
    obj = {"a": np.float64("nan"), "b": np.int64(3), "c": [np.bool_(True), 1234.56789, 0.000123456789], "d": float("inf")}
    out = run.clean(obj)
    assert out == {"a": None, "b": 3, "c": [True, 1234.57, 0.00012346], "d": None}
    json.dumps(out)


def test_stale_logic():
    import datetime as dt

    today = dt.date(2026, 11, 26)
    assert run._stale(None, 7, "AAPL", today) and run._stale({}, 7, "AAPL", today)
    assert not run._stale({"fetched_at": "2026-11-25"}, 7, "AAPL", today)
    assert run._stale({"fetched_at": "2026-11-01"}, 7, "AAPL", today)


def test_demo_pipeline_end_to_end(tmp_path):
    out = tmp_path / "data"
    assert run.main(["--demo", "--out", str(out), "--config", "none.yaml"]) == 0
    data = json.loads((out / "latest.json").read_text(encoding="utf-8"))
    meta, rows = data["meta"], data["rows"]
    assert meta["demo"] is True and meta["n_rows"] == len(rows) == 40
    codes = {s["code"] for s in meta["signals"]}
    for r in rows:
        assert set(r["signals"]) <= codes and r["n_sig"] == len(r["signals"])
        assert r["price"] > 0 and r["date"] == meta["data_date"]
        assert r["quality"] is None or 0 <= r["quality"] <= 10
    csv = pd.read_csv(out / "latest.csv")
    assert len(csv) == 40 and list(csv.columns[:4]) == ["ticker", "name", "sector", "price"]
    assert not (out / "signals_history.csv").exists()               # Demo-Läufe schreiben keine Signal-Historie


def test_download_retries_missing_but_not_short_histories(monkeypatch):
    import sys
    import types

    calls = []

    def fake_download(chunk, **kw):
        calls.append(list(chunk))
        assert kw["auto_adjust"] is False and kw["actions"] is True and kw["group_by"] == "ticker"
        # FLAKY kommt erst beim zweiten Versuch, DEAD nie
        have = [s for s in chunk if s != "DEAD" and (s != "FLAKY" or len(calls) > 1)]
        if not have:
            return pd.DataFrame()
        raw = _raw(have, n=300)
        if "NEW" in have:                                                     # frisch gelistet: nur 30 Tage Historie
            raw.loc[raw.index[:-30], "NEW"] = np.nan
        return raw

    fake = types.SimpleNamespace(download=fake_download, config=types.SimpleNamespace(network=types.SimpleNamespace(retries=0)))
    monkeypatch.setitem(sys.modules, "yfinance", fake)
    monkeypatch.setattr(prices.time, "sleep", lambda s: None)
    cfg = load_config(None)
    out = prices.download(["AAA", "FLAKY", "NEW", "DEAD"], cfg)
    assert set(out) == {"AAA", "FLAKY"}
    assert calls[0] == ["AAA", "FLAKY", "NEW", "DEAD"] and calls[1] == ["FLAKY", "DEAD"]   # NEW wird nicht wiederholt
    assert len(calls) == 1 + cfg["prices"]["retries"]                         # DEAD: alle Wiederholungen, dann Aufgabe


def test_short_history_still_computes():
    from screener import signals
    from screener.demo import synth_prices

    df = synth_prices(4, n=130, end="2026-06-30")
    out = signals.analyse(df, None, DEFAULTS)
    assert out["price"] > 0 and out["sma200w_dist"] is None and out["sma100d_dist"] is not None
    assert isinstance(out["signals"], list)
