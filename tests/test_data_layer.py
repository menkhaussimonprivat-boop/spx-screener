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


def test_parse_ticker_reads_the_currency_of_the_estimates():
    tk = _FakeTicker()
    tk.earnings_estimate["currency"] = "USD"                      # so liefert yfinance die Angabe: eine Spalte, in jeder Zeile gleich
    tk.revenue_estimate["currency"] = "USD"
    rec = estimates.parse_ticker(tk)
    assert rec["eps_cur"] == "USD" and rec["rev_cur"] == "USD" and rec["eps_0y"] == 4.5
    old = estimates.parse_ticker(_FakeTicker())                   # ohne die Spalte bleibt die Angabe leer, der Schlüssel ist da
    assert old["eps_cur"] is None and "rev_cur" in old


def test_fetch_counts_one_reason_per_stock_without_data(monkeypatch):
    import yfinance

    class Nothing:
        info = {"trailingPegRatio": None}
        earnings_estimate = revenue_estimate = growth_estimates = None

    class Boom:
        earnings_estimate = revenue_estimate = growth_estimates = None

        @property
        def info(self):
            raise ConnectionError("Adresse und Einzelheiten gehören nicht in die Zusammenfassung")

    monkeypatch.setattr(estimates.time, "sleep", lambda s: None)
    diag: dict = {}
    monkeypatch.setattr(yfinance, "Ticker", lambda symbol: Nothing())
    assert estimates.fetch("X", pause=0.0, retries=2, diag=diag) is None
    monkeypatch.setattr(yfinance, "Ticker", lambda symbol: Boom())
    assert estimates.fetch("Y", pause=0.0, retries=2, diag=diag) is None
    assert diag == {"ohne Kennzahlen": 1, "ConnectionError": 1}   # nur die Art des Fehlers, je Aktie einmal
    monkeypatch.setattr(yfinance, "Ticker", lambda symbol: _FakeTicker())
    assert estimates.fetch("Z", pause=0.0, diag=diag)["eps_0y"] == 4.5 and len(diag) == 2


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
    cfg["universe"]["sources"] = ["sp500"]
    df = universe.load(cfg, offline=True)
    assert 480 <= len(df) <= 520 and {"symbol", "ticker", "name", "sector", "cik", "country", "idx"} <= set(df.columns)
    assert df.loc[df["symbol"] == "BRK.B", "ticker"].iloc[0] == "BRK-B"
    assert df["cik"].notna().all() and set(df["idx"]) == {"S"} and set(df["country"]) == {"US"}


def test_universe_merges_sp500_and_etf_holdings():
    import pandas as pd

    sp = pd.DataFrame({"symbol": ["AAPL", "BRK.B", "AOS"], "name": ["Apple Inc.", "Berkshire Hathaway", "A. O. Smith"], "sector": ["Information Technology", "Financials", "Industrials"],
                       "sub_industry": ["x", "y", "z"], "cik": [320193, 1067983, 91142], "added": ["1982-11-30", "2010-02-16", "2017-07-26"],
                       "ticker": ["AAPL", "BRK-B", "AOS"]})
    etf = pd.DataFrame({"ticker": ["7203.T", "AAPL", "SAP.DE", "BRK-B"], "symbol": ["7203.T", "AAPL", "SAP.DE", "BRK.B"],
                        "name": ["Toyota Motor Corp", "Apple Inc", "SAP SE", "Berkshire Hathaway Inc"], "sector": ["Consumer Discretionary", "Information Technology", "Information Technology", "Financials"],
                        "sub_industry": ["Automobiles & Parts", "a", "b", "c"], "country": ["JP", "US", "DE", "US"], "weight": [0.6, 4.7, 0.9, 1.0],
                        "isin": ["JP3633400001", "US0378331005", "DE0007164600", "US0846707026"], "cik": [float("nan"), 320193, float("nan"), 1067983]})
    df = universe.merge(sp, etf)
    assert df["ticker"].tolist() == ["AAPL", "BRK-B", "AOS", "SAP.DE", "7203.T"]           # erst der S&P 500, dann der Rest nach Gewicht
    by = {r.ticker: r for r in df.itertuples()}
    assert by["AAPL"].idx == "SW" and by["AOS"].idx == "S" and by["7203.T"].idx == "W"
    assert by["AAPL"].weight == 4.7 and by["AAPL"].name == "Apple Inc." and by["AAPL"].isin == "US0378331005"
    assert by["SAP.DE"].country == "DE" and pd.isna(by["SAP.DE"].cik) and by["BRK-B"].cik == 1067983
    assert universe.REGION_OF["JP"] == "Japan" and universe.REGION_OF["DE"] == "Europe"
    only_etf = universe.merge(None, etf)
    assert only_etf["ticker"].tolist() == ["AAPL", "BRK-B", "SAP.DE", "7203.T"] and set(only_etf["idx"]) == {"W"}


def test_one_peer_grouping_for_the_whole_list():
    """Die S&P-Liste gliedert fein nach GICS, die ETF-Liste nach ICB. Für den Branchenvergleich gilt überall ICB."""
    import pandas as pd

    sp = pd.DataFrame({"symbol": ["MSFT", "ADBE", "AKAM", "ODD"], "name": ["Microsoft", "Adobe", "Akamai", "Sonderfall"], "sector": ["Information Technology"] * 4,
                       "sub_industry": ["Systems Software", "Application Software", "Application Software", "Ohne Nachbarn"],
                       "cik": [1, 2, 3, 4], "added": [""] * 4, "ticker": ["MSFT", "ADBE", "AKAM", "ODD"]})
    etf = pd.DataFrame({"ticker": ["MSFT", "ADBE", "SAP.DE"], "symbol": ["MSFT", "ADBE", "SAP.DE"], "name": ["Microsoft Corp", "Adobe Inc", "SAP SE"],
                        "sector": ["Information Technology"] * 3, "sub_industry": ["Software & Computer Services"] * 3, "country": ["US", "US", "DE"],
                        "weight": [4.0, 0.3, 0.9], "isin": ["a", "b", "c"], "cik": [1, 2, float("nan")]})
    by = {r.ticker: r for r in universe.merge(sp, etf).itertuples()}
    assert by["MSFT"].peer == by["ADBE"].peer == by["SAP.DE"].peer == "Software & Computer Services"
    assert by["MSFT"].sub_industry == "Systems Software"                    # die feine Branche bleibt daneben erhalten
    assert by["AKAM"].peer == "Software & Computer Services"                # nur im S&P 500: Gruppe ihrer GICS-Nachbarn
    assert by["ODD"].peer == ""                                             # ohne Nachbarn: leer, der Vergleich nimmt den Sektor
    assert universe.merge(sp, None)["peer"].tolist() == [""] * 4            # ohne ETF-Liste gibt es keine gemeinsame Einteilung


def test_universe_with_the_all_cap_fund(tmp_path):
    """Die ETF-Liste trägt in »funds« die Fonds je Titel; universe.sources wählt, welche Fonds mitrechnen."""
    import pandas as pd

    path = tmp_path / "liste.csv"
    pd.DataFrame({"ticker": ["AAPL", "XYZ", "7203.T", "3657.T", "ALT.L"], "symbol": ["AAPL", "XYZ", "7203.T", "3657.T", "ALT.L"],
                  "name": ["Apple Inc", "Xyz Corp", "Toyota Motor Corp", "Kleiner Wert KK", "Alt plc"],
                  "sector": ["Information Technology", "Industrials", "Consumer Discretionary", "Industrials", "Financials"],
                  "sub_industry": ["a", "b", "c", "d", "e"], "country": ["US", "US", "JP", "JP", "GB"],
                  "weight": [4.7, 0.003, 0.6, 0.002, 0.01], "isin": ["i1", "i2", "i3", "i4", "i5"], "cik": [320193, 1, "", "", ""],
                  "funds": ["WA", "A", "WA", "A", ""]}).to_csv(path, index=False)
    assert universe.load_etf(str(path), "W")["ticker"].tolist() == ["AAPL", "7203.T", "ALT.L"]      # leer = ältere Zeile: All-World
    assert universe.load_etf(str(path), "A")["ticker"].tolist() == ["AAPL", "XYZ", "7203.T", "3657.T"]
    sp = pd.DataFrame({"symbol": ["AAPL", "XYZ", "AOS"], "name": ["Apple Inc.", "Xyz Corp", "A. O. Smith"], "sector": ["x"] * 3,
                       "sub_industry": ["x"] * 3, "cik": [320193, 1, 91142], "added": [""] * 3, "ticker": ["AAPL", "XYZ", "AOS"]})
    df = universe.merge(sp, universe.load_etf(str(path), "WA"))
    by = {r.ticker: r for r in df.itertuples()}
    assert by["AAPL"].idx == "SWA" and by["XYZ"].idx == "SA" and by["AOS"].idx == "S"
    assert by["7203.T"].idx == "WA" and by["3657.T"].idx == "A" and by["ALT.L"].idx == "W"
    assert by["AAPL"].weight == 4.7 and pd.isna(by["XYZ"].weight)        # S&P-Gewicht nur aus dem All-World-ETF
    cfg = load_config(None)
    cfg["universe"]["etf"] = str(path)
    assert set(universe.load(cfg, offline=True)["ticker"]) >= {"3657.T", "7203.T", "ALT.L"}
    cfg["universe"]["sources"] = ["etf"]
    assert universe.load(cfg, offline=True)["ticker"].tolist() == ["AAPL", "7203.T", "ALT.L"]
    cfg["universe"]["sources"] = ["allcap"]
    assert set(universe.load(cfg, offline=True)["idx"]) == {"A"}


def test_universe_falls_back_to_sp500_while_the_etf_list_is_missing(tmp_path):
    cfg = load_config(None)
    cfg["universe"]["etf"] = str(tmp_path / "fehlt.csv")
    cfg["universe"]["extra"] = ""
    df = universe.load(cfg, offline=True)
    assert 480 <= len(df) <= 520 and set(df["idx"]) == {"S"}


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
    data = run.read_latest(str(out / "latest.json"))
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
        # FLAKY kommt erst beim zweiten Versuch, DEAD und GONE nie
        have = [s for s in chunk if s not in ("DEAD", "GONE") and (s != "FLAKY" or len(calls) > 1)]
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
    report: dict = {}
    out = prices.download(["AAA", "FLAKY", "NEW", "DEAD"], cfg, report)
    assert set(out) == {"AAA", "FLAKY"}
    assert calls[0] == ["AAA", "FLAKY", "NEW", "DEAD"] and calls[1] == ["FLAKY", "DEAD"]   # NEW wird nicht wiederholt
    assert len(calls) == 1 + cfg["prices"]["retries"]                         # DEAD: alle Wiederholungen, dann Aufgabe
    assert report == {"too_short": ["NEW"], "no_data": ["DEAD"], "single": []}

    # Zum Schluss ein Einzelabruf auf anderem Weg: Er rettet eine Aktie, die im Sammelabruf nie ankam.
    class OneByOne:
        def __init__(self, symbol):
            self.symbol = symbol

        def history(self, **kw):
            assert kw["auto_adjust"] is False and kw["actions"] is True
            if self.symbol == "GONE":
                raise ValueError("delisted")
            return _raw(["X"], n=300)["X"]

    fake.Ticker = OneByOne
    calls.clear()
    report = {}
    out = prices.download(["AAA", "DEAD", "GONE"], cfg, report)
    assert set(out) == {"AAA", "DEAD"} and report == {"too_short": [], "no_data": ["GONE"], "single": ["DEAD"]}
    assert len(out["DEAD"]) == 300 and list(out["DEAD"].columns) == list(out["AAA"].columns)


def test_missing_stocks_are_listed_with_their_reason():
    import pandas as pd

    cfg = load_config(None)
    uni = pd.DataFrame({"symbol": ["BRK.B", "NEW", "HALT", "DEAD"], "ticker": ["BRK-B", "NEW", "HALT", "DEAD"]})
    px = {"HALT": pd.DataFrame({"Close": 1.0}, index=pd.bdate_range("2024-01-01", periods=300))}
    why = run.missing_reasons(uni, px, ["BRK.B", "NEW", "HALT", "DEAD"], cfg, {"too_short": ["NEW"], "no_data": ["BRK-B", "DEAD"]})
    assert why == {"no prices received from Yahoo": ["BRK.B", "DEAD"], "price history too short (under 120 trading days)": ["NEW"],
                   "no price for more than 10 days": ["HALT"]}
    assert run.missing_last(uni, px, ["BRK.B", "NEW", "HALT", "DEAD"]) == {"HALT": str(px["HALT"].index[-1].date())}


def test_short_history_still_computes():
    from screener import signals
    from screener.demo import synth_prices

    df = synth_prices(4, n=130, end="2026-06-30")
    out = signals.analyse(df, None, DEFAULTS)
    assert out["price"] > 0 and out["sma200w_dist"] is None and out["sma100d_dist"] is not None
    assert isinstance(out["signals"], list)
