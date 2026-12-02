"""Der Lauf über die weltweite Aktienliste: Zwischenspeicher je Aktie, Reihenfolge der Abrufe, Währungen, Ausgabe."""
import datetime as dt
import json
import os

import pandas as pd
import pytest

from screener import config, demo, estimates, run, yfund
from screener.store import Cache


# ── Zwischenspeicher mit einer Datei je Aktie ──

def test_cache_writes_one_file_per_stock_and_keeps_the_date_apart(tmp_path):
    c = Cache(str(tmp_path / "yahoo")).load()
    c["AAPL"] = {"marketCap": 3.0e12, "fetched_at": "2026-12-01"}
    c["M&M.NS"] = {"marketCap": 4.0e12, "fetched_at": "2026-12-01"}
    assert c.save() == 2
    assert sorted(os.listdir(tmp_path / "yahoo")) == ["AAPL.json", "M_M.NS.json", "_index.json"]
    assert json.loads((tmp_path / "yahoo" / "AAPL.json").read_text()) == {"marketCap": 3.0e12}       # ohne Abrufdatum
    back = Cache(str(tmp_path / "yahoo")).load()
    assert back["M&M.NS"] == {"marketCap": 4.0e12, "fetched_at": "2026-12-01"} and not back.dirty


def test_cache_does_not_touch_files_whose_content_is_unchanged(tmp_path):
    c = Cache(str(tmp_path / "sec")).load()
    c["AAPL"] = {"years": [1, 2], "fetched_at": "2026-12-01"}
    c.save()
    path = tmp_path / "sec" / "AAPL.json"
    before = path.stat().st_mtime_ns
    c2 = Cache(str(tmp_path / "sec")).load()
    c2["AAPL"] = {"years": [1, 2], "fetched_at": "2026-12-08"}                                          # neu abgerufen, gleicher Inhalt
    assert c2.save() == 0 and path.stat().st_mtime_ns == before
    assert json.loads((tmp_path / "sec" / "_index.json").read_text())["AAPL"] == "2026-12-08"
    c2["AAPL"] = {"years": [1, 2, 3], "fetched_at": "2026-12-09"}
    assert c2.save() == 1


def test_cache_takes_over_the_old_single_file_once(tmp_path):
    legacy = tmp_path / "sec.json"
    legacy.write_text(json.dumps({"AAPL": {"years": [1], "fetched_at": "2026-11-28"}, "MSFT": {"years": [2], "fetched_at": "2026-11-29"}}))
    c = Cache(str(tmp_path / "sec"), legacy=str(legacy)).load()
    assert set(c) == {"AAPL", "MSFT"} and c.dirty == {"AAPL", "MSFT"}
    c.save()
    assert not legacy.exists() and (tmp_path / "sec" / "MSFT.json").exists()
    again = Cache(str(tmp_path / "sec"), legacy=str(legacy)).load()
    assert again["AAPL"]["fetched_at"] == "2026-11-28" and not again.dirty


# ── Reihenfolge und Grenzen der Yahoo-Abrufe ──

def uni_rows(*rows):
    return pd.DataFrame([{"symbol": t, "ticker": t, "name": t, "sector": "Industrials", "sub_industry": "", "cik": cik, "added": "",
                          "country": c, "weight": w, "isin": "", "idx": idx} for t, c, w, idx, cik in rows])


def test_refresh_order_new_big_stocks_first_then_stale_with_signals():
    today = dt.date(2026, 12, 2)
    uni = uni_rows(("AOS", "US", float("nan"), "S", 1), ("7203.T", "JP", 0.6, "W", float("nan")), ("SAP.DE", "DE", 0.9, "W", float("nan")),
                   ("OLD.L", "GB", 0.1, "W", float("nan")), ("HOT.L", "GB", 0.1, "W", float("nan")), ("FRESH.PA", "FR", 0.2, "W", float("nan")),
                   ("EMPTY.T", "JP", 0.1, "W", float("nan")), ("EMPTY2.T", "JP", 0.1, "W", float("nan")))
    cache = {"OLD.L": {"fetched_at": "2026-11-01"}, "HOT.L": {"fetched_at": "2026-11-20"}, "FRESH.PA": {"fetched_at": "2026-11-28"},
             "EMPTY.T": {"empty": True, "fetched_at": "2026-12-01"}, "EMPTY2.T": {"empty": True, "fetched_at": "2026-11-27"}}
    order = run.refresh_order(uni, cache, {"HOT.L"}, today, 7, 21)
    assert order[:3] == ["AOS", "SAP.DE", "7203.T"]                     # ohne Daten: S&P zuerst, dann nach Gewicht im ETF
    assert order[3] == "HOT.L"                                          # mit aktivem Signal schon nach einer Woche fällig
    assert set(order[4:]) == {"OLD.L", "EMPTY2.T"} and "FRESH.PA" not in order and "EMPTY.T" not in order


def test_statements_only_for_stocks_without_usable_sec_data():
    uni = uni_rows(("AAPL", "US", 4.7, "SW", 320193), ("NEW", "US", 0.1, "W", 111), ("ASML", "US", 0.5, "W", 937966), ("7203.T", "JP", 0.6, "W", float("nan")))
    sec_cache = {"AAPL": {"years": [{"end": "2025-09-27", "revenue": 1.0}]}, "ASML": {"years": []}}       # ASML: Meldungen ohne auswertbare Zahlen
    need = {r.ticker for r in uni.itertuples() if run.needs_statements(r, sec_cache)}
    assert need == {"ASML", "7203.T"}                                   # NEW wartet auf den ersten SEC-Abruf


def test_yahoo_refresh_fetches_statements_respects_cap_and_time_limit(monkeypatch):
    cfg = config.load_config(None)
    cfg["fundamentals"]["max_refresh_per_run"] = 3
    uni = uni_rows(("A.T", "JP", 0.9, "W", float("nan")), ("B.T", "JP", 0.8, "W", float("nan")), ("C.T", "JP", 0.7, "W", float("nan")),
                   ("D.T", "JP", 0.6, "W", float("nan")), ("AAPL", "US", 4.7, "SW", 320193))
    calls = {"info": [], "stmt": []}

    def fake_info(symbol, pause=0.0, retries=0):
        calls["info"].append(symbol)
        return None if symbol == "B.T" else {"marketCap": 1.0, "financialCurrency": "JPY", "fetched_at": "2026-12-02"}

    def fake_stmt(symbol, pause=0.0, fallback_currency=None):
        calls["stmt"].append((symbol, fallback_currency))
        return {"source": "yahoo", "currency": "JPY", "years": [], "fetched_at": "2026-12-02"}

    monkeypatch.setattr(estimates, "fetch", fake_info)
    monkeypatch.setattr(yfund, "fetch", fake_stmt)
    cache, stmt = {}, {}
    stats = run.refresh_yahoo(uni, cache, cfg, set(), stmt, {"A.T", "B.T", "C.T", "D.T"}, None)
    assert calls["info"] == ["AAPL", "A.T", "B.T"]                      # Obergrenze drei, S&P-Aktie zuerst
    assert calls["stmt"] == [("A.T", "JPY")]                            # Abschluss nur, wo es Kennzahlen gab und SEC-Daten fehlen
    assert stats == {"fällig": 5, "ok": 2, "fehler": 1, "abschlüsse": 1}
    assert cache["B.T"]["empty"] is True and "A.T" in stmt
    calls["info"].clear()
    late = run.refresh_yahoo(uni, cache, cfg, set(), stmt, set(), deadline=0.0)       # Zeitgrenze schon überschritten
    assert calls["info"] == [] and late["ok"] == 0 and late["fällig"] == 2


# ── Zeilen für Aktien mit fremder Währung ──

def world(tmp_path):
    uni0, px, sec_cache, yh_cache = demo.build(n_tickers=3, seed=9)
    us, uk, jp = list(px)
    uni = uni_rows((us, "US", 1.0, "SW", 1), (uk, "GB", 0.5, "W", float("nan")), (jp, "JP", 0.4, "W", float("nan")))
    uni.loc[1, "symbol"] = uni.loc[1, "ticker"] = "SHEL.L"
    uni.loc[2, "symbol"] = uni.loc[2, "ticker"] = "7203.T"
    px = {us: px[us], "SHEL.L": px[uk], "7203.T": px[jp]}
    price = float(px["SHEL.L"]["Close"].iloc[-1])
    stmt = {"SHEL.L": {"source": "yahoo", "currency": "USD", "fetched_at": "2026-12-01", "years": [
        {"end": f"{y}-12-31", "revenue": 1000.0 + 50 * i, "ebit": 150.0 + 10 * i, "ebit_est": False, "net_income": 100.0 + 10 * i, "ocf": 160.0, "capex": 60.0,
         "dividends": 40.0, "buybacks": 10.0, "equity": 600.0, "assets": 2000.0, "liab_current": 400.0, "goodwill": 50.0, "cash": 100.0, "debt": 300.0,
         "shares": 10.0, "filed": None, "first_filed": None, "shares_filed": None} for i, y in enumerate((2022, 2023, 2024, 2025))]}}
    # Kurs in Pence, Abschluss in Dollar, 1 Dollar = 0,8 Pfund. Börsenwert von Yahoo in Pfund.
    yh = {us: yh_cache[us], "SHEL.L": {"currency": "GBp", "financialCurrency": "USD", "marketCap": price / 100.0 * 10.0, "currentPrice": price,
                                       "trailingPE": price / (13.0 * 0.8 * 100.0), "trailingEps": 13.0 * 0.8, "eps_0y": 14.0 * 0.8, "eps_1y": 15.0 * 0.8,
                                       "totalDebt": 300.0, "totalCash": 100.0, "fetched_at": "2026-12-01"},
          "7203.T": {}}
    idx = pd.bdate_range("2019-01-01", "2026-12-31")
    fx = yfund.Fx({"GBP": pd.Series(0.8, index=idx)})
    return uni, px, {us: sec_cache[us]}, yh, stmt, fx, price


def test_rows_for_a_london_stock_reporting_in_dollars(tmp_path):
    uni, px, sec_cache, yh, stmt, fx, price = world(tmp_path)
    rows, missing, errors, details = run.build_rows(uni, px, sec_cache, yh, config.load_config(None), stmt, fx)
    assert not missing and not errors
    by = {r["ticker"]: r for r in rows}
    r = by["SHEL.L"]
    assert (r["ctry"], r["idx"], r["cur"], r["cur_m"], r["src"]) == ("GB", "W", "GBp", "GBP", "yahoo")
    assert r["mcap"] == pytest.approx(price / 100.0 * 10.0)                            # Börsenwert wieder in Pfund
    assert r["net_debt"] == pytest.approx((300.0 - 100.0) * 0.8)                       # Dollar → Pfund
    assert r["pe_ttm"] == pytest.approx(price / (13.0 * 0.8 * 100.0))                  # Kurs in Pence durch Gewinn je Aktie in Pence
    assert r["fpe1"] == pytest.approx(price / (14.0 * 0.8 * 100.0))
    assert r["hist_years"] == 4 and r["q1"] is None and r["roe"] == pytest.approx(130.0 / 600.0 * 100.0)
    fy = details["SHEL.L"]["fy"]
    assert fy["rev"][-1] == pytest.approx(1150.0 * 0.8) and fy["eps"][-1] == pytest.approx(130.0 * 0.8 * 100.0 / 10.0)   # Umsatz in Pfund, Gewinn je Aktie in Pence
    assert any("USD" in n and "GBP" in n for n in r["notes"])
    us = next(x for x in rows if x["ctry"] == "US")
    assert us["src"] == "sec" and us["hist_years"] >= 10 and us["cur"] in ("USD", None)
    jp = by["7203.T"]
    assert jp["src"] is None and jp["cur"] is None and jp["quality"] is None and jp["price"] > 0     # Kurs und Signale ja, Kennzahlen noch nicht


def test_stocks_without_recent_prices_count_as_missing(tmp_path):
    uni, px, sec_cache, yh, stmt, fx, _ = world(tmp_path)
    px["7203.T"] = px["7203.T"].iloc[:-20]                             # letzter Kurs vier Wochen alt
    rows, missing, _errors, _details = run.build_rows(uni, px, sec_cache, yh, config.load_config(None), stmt, fx)
    assert missing == ["7203.T"] and len(rows) == 2


def test_result_file_is_a_table_and_reads_back(tmp_path):
    rows = [{"ticker": "A", "price": 1.5, "signals": ["x"], "extra": 7}, {"ticker": "B", "price": None, "signals": [], "name": "Beta"}]
    packed = run.pack_rows(rows)
    assert packed["cols"][:2] == ["ticker", "name"] and "extra" in packed["cols"]          # bekannte Spalten zuerst
    back = run.unpack_rows(packed)
    assert back[0]["extra"] == 7 and back[0]["name"] is None and back[1]["name"] == "Beta"
    assert run.unpack_rows({"rows": rows}) == rows                                           # frühere Form
    path = tmp_path / "latest.json"
    path.write_text(json.dumps({"meta": {"n_rows": 2}, **packed}))
    assert run.read_latest(str(path))["rows"][1]["ticker"] == "B"


def test_status_carries_coverage_per_country_and_a_sample(tmp_path):
    uni, px, sec_cache, yh, stmt, fx, _ = world(tmp_path)
    cfg = config.load_config(None)
    meta, rows, _details = run.run(cfg, uni, px, sec_cache, yh, stmt_cache=stmt, fx=fx)
    st = run.status_of(meta, rows)
    assert st["countries"]["GB"][:3] == [1, 1, 1] and st["countries"]["JP"][:3] == [1, 0, 0]
    assert st["fundamentals_source"] == {"sec": 1, "yahoo": 1, "None": 1}
    assert st["universe"]["sp500"] == 1 and st["universe"]["etf"] == 3
    sample = [dict(zip(st["sample_cols"], v)) for v in st["sample"]]
    assert sample[0]["ticker"] == "SHEL.L" and sample[0]["cur"] == "GBp" and "signals" not in st
    json.dumps(run.clean(st))
