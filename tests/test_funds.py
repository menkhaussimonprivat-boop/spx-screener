"""ETFs, Zweitnotierungen und Aktien außerhalb der Listen: Ergänzungsliste, Zeilen, Wechselkurse, Kursdateien."""
import gzip
import json

import numpy as np
import pandas as pd
import pytest

from screener import bars, demo, funds, run, universe, yfund
from screener.config import load_config

COLS = ["ticker", "name", "kind", "sector", "region", "cur", "main"]


def extra(*rows):
    return pd.DataFrame(rows, columns=COLS)


def px(seed=1, vol=0.01, end="2026-01-09", **more):
    df = demo.synth_prices(seed, vol=vol, end=end)
    return df.assign(**more) if more else df


def test_the_list_in_the_repository_is_complete_and_consistent():
    df = universe.load_extra("data/universe/extra.csv")
    raw = pd.read_csv("data/universe/extra.csv", dtype=str, keep_default_na=False)
    assert len(df) == len(raw) and set(df["kind"]) == set(universe.KINDS)          # keine Zeile doppelt oder mit unbekannter Art
    assert (df["ticker"].str.strip() != "").all() and (df["cur"] != "").all()
    etf, line = df[df["kind"] == "etf"], df[df["kind"] == "line"]
    assert (etf["name"] != "").all() and (etf["sector"] != "").all()
    known = {"World"} | set(funds.REGIONS) | set(funds.COUNTRY)
    assert set(etf[~etf["sector"].isin(funds.NO_STOCKS)]["region"]) <= known       # sonst fände inner_sd keine Aktien dazu
    main = set(universe.load(load_config(None), offline=True)["ticker"])
    assert set(line["main"]) <= main and not set(line["ticker"]) & main


def test_extra_stocks_join_the_universe_unless_a_list_already_has_them(tmp_path):
    path = tmp_path / "extra.csv"
    extra(["AAPL", "Doppelt", "stock", "x", "US", "USD", ""], ["NEU.DE", "Neu AG", "stock", "Industrials", "DE", "EUR", ""],
          ["ETF1", "Ein ETF", "etf", "Broad market", "World", "EUR", ""], ["X", "", "quatsch", "", "", "", ""]).to_csv(path, index=False)
    cfg = load_config(None)
    cfg["universe"].update(sources=["sp500", "extra"], extra=str(path), etf=str(tmp_path / "fehlt.csv"))
    df = universe.load(cfg, offline=True).set_index("ticker")
    assert df.loc["NEU.DE", ["idx", "country", "sector"]].tolist() == ["X", "DE", "Industrials"]
    assert df.index.is_unique and df.loc["AAPL", "idx"] == "S" and "ETF1" not in df.index
    cfg["universe"]["sources"] = ["sp500"]
    assert "NEU.DE" not in set(universe.load(cfg, offline=True)["ticker"])
    assert universe.load_extra(str(tmp_path / "fehlt.csv")).empty and universe.load_extra("").empty


def world():
    rows = [{"ticker": "BRK.B", "name": "Berkshire", "sector": "Financials", "ctry": "US", "mcap_usd": 900.0},
            {"ticker": "SAP.DE", "name": "SAP", "sector": "Information Technology", "ctry": "DE", "mcap_usd": 100.0}]
    stock_px = {"BRK-B": px(1, 0.01), "SAP.DE": px(2, 0.03)}
    return rows, stock_px, {"BRK.B": "BRK-B", "SAP.DE": "SAP.DE"}


def test_etfs_and_second_listings_get_a_row_series_and_their_main_stock():
    rows, stock_px, tickers = world()
    ex = extra(["ETF1", "World ETF", "etf", "Broad market", "World", "EUR", ""], ["ETF2", "Bonds", "etf", "Bonds", "World", "EUR", ""],
               ["BRYN.DE", "", "line", "", "", "EUR", "BRK-B"], ["OHNE.DE", "", "line", "", "", "EUR", "FEHLT"],
               ["ALT", "Eingestellt", "etf", "Broad market", "World", "EUR", ""], ["LEER", "Ohne Kurse", "etf", "Broad market", "World", "EUR", ""],
               ["SAP.DE", "steht in der Liste", "etf", "Broad market", "World", "EUR", ""], ["X", "Aktie", "stock", "", "DE", "EUR", ""])
    data = {t: px(i + 5) for i, t in enumerate(["ETF1", "ETF2", "BRYN.DE", "OHNE.DE", "SAP.DE", "X"])}
    data["ALT"] = px(9, end="2025-06-30")
    out = {x["row"]["ticker"]: x for x in funds.build(ex, data, rows, stock_px, tickers, load_config(None))}
    assert list(out) == ["ETF1", "ETF2", "BRYN.DE"]
    one, line = out["ETF1"]["row"], out["BRYN.DE"]["row"]
    assert (one["kind"], one["sector"], one["region"], one["cur"]) == ("etf", "Broad market", "World", "EUR")
    assert one["price"] == pytest.approx(data["ETF1"]["Close"].iloc[-1]) and one["date"] == "2026-01-09"
    assert (line["kind"], line["name"], line["main"]) == ("line", "Berkshire", "BRK.B") and "inner" not in line
    assert out["ETF2"]["row"]["inner"] is None                                         # Anleihen enthalten keine Aktien
    big, small = (funds.weekly_sd(stock_px[t]) for t in ("BRK-B", "SAP.DE"))
    assert one["inner"] == pytest.approx(0.9 * big + 0.1 * small)
    assert funds.build(extra(), {}, rows, stock_px, tickers, load_config(None)) == []


def test_volatility_inside_an_etf_follows_region_and_sector():
    rows, stock_px, tickers = world()
    sd = {r["ticker"]: funds.weekly_sd(stock_px[tickers[r["ticker"]]]) for r in rows}
    assert funds.inner_sd(rows, sd, "Germany", "Broad market") == pytest.approx(sd["SAP.DE"])
    assert funds.inner_sd(rows, sd, "World", "Financials") == pytest.approx(sd["BRK.B"])
    assert funds.inner_sd(rows, sd, "Japan", "Broad market") is None
    assert funds.weekly_sd(px().tail(60)) is None                                       # zu kurz für eine Aussage


def test_result_file_and_exchange_rates_read_back(tmp_path):
    rows, stock_px, tickers = world()
    more = funds.build(extra(["ETF1", "World ETF", "etf", "Broad market", "World", "EUR", ""]), {"ETF1": px(5)}, rows, stock_px, tickers, load_config(None))
    funds.write(more, "2026-01-09", str(tmp_path))
    d = json.loads((tmp_path / "funds.json").read_text(encoding="utf-8"))
    assert d["date"] == "2026-01-09" and d["rows"][0]["ticker"] == "ETF1" and len(d["rows"][0]["spark"]) > 5
    idx = pd.bdate_range("2026-01-02", periods=4, tz="UTC")
    n = funds.write_fx(yfund.Fx({"EUR": pd.Series([0.85, 0.86, np.nan, 0.87], idx), "IDR": pd.Series([16250.0, 16300.5, 16299.0, 16310.25], idx)}), str(tmp_path))
    assert n == 2
    for cur, want in (("EUR", [0.85, 0.86, 0.87]), ("IDR", [16250.0, 16300.5, 16299.0, 16310.25])):
        f = json.loads((tmp_path / "fx" / f"{cur}.json").read_text(encoding="utf-8"))
        assert np.allclose(np.cumsum(f["c"]) / 10 ** f["k"], want, rtol=1e-5)
        assert pd.to_datetime(np.cumsum(f["d"])[0], unit="D") == pd.Timestamp("2026-01-02")


def test_price_files_carry_dividends_and_splits_and_the_index_names_the_main_listing(tmp_path):
    rows, stock_px, tickers = world()
    df = px(5).tail(5)
    df = df.assign(**{"Dividends": [0, 0.5, 0, 0, 0], "Stock Splits": [0, 0, 0, 2.0, 0]})
    p = bars.pack(df)
    days = np.cumsum(p["d"])
    assert p["dv"] == [[int(days[1]), 0.5]] and p["sp"] == [[int(days[3]), 2.0]]
    assert "dv" not in bars.pack(px(5).tail(5)) and "sp" not in bars.pack(px(5).tail(5))
    uni = pd.DataFrame([{"symbol": "BRK.B", "ticker": "BRK-B", "isin": ""}])
    more = [{"row": {"ticker": "BRYN.DE", "name": "Berkshire", "cur": "EUR", "main": "BRK.B", "chg_1d": 1.0}, "df": df},
            {"row": {"ticker": "ETF1", "name": "World ETF", "cur": "EUR", "chg_1d": None}, "df": df}]
    assert bars.write(uni, stock_px, {}, rows, "2026-01-09", str(tmp_path), more) == 3
    index = json.loads((tmp_path / "bars" / "index.json").read_text(encoding="utf-8"))["rows"]
    assert index[1:] == [["BRYN.DE", "Berkshire", "", 1.0, "BRK-B"], ["ETF1", "World ETF", "", None]]      # Kürzel wie im Chart, nicht wie in der Liste
    assert json.loads(gzip.decompress((tmp_path / "bars" / "BRYN.DE.bin").read_bytes()))["dv"] == p["dv"]


def test_exchange_rates_cover_the_usual_journal_currencies(monkeypatch):
    seen = []
    monkeypatch.setattr(yfund, "fx_symbols", lambda curs: seen.extend(sorted(curs)) or [])
    run.load_fx({"7203.T": {"currency": "JPY"}}, {}, load_config(None))
    assert set(seen) >= {"EUR", "GBP", "CHF", "JPY"}
