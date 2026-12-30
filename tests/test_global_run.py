"""Der Lauf über die weltweite Aktienliste: Zwischenspeicher je Aktie, Reihenfolge der Abrufe, Währungen, Ausgabe."""
import datetime as dt
import json
import os

import pandas as pd
import pytest

from screener import config, demo, estimates, run, yfund
from screener.store import Cache
from tests import DEMO_END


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


def test_refresh_order_new_sp500_first_then_stale_with_signals_then_other_new_stocks():
    today = dt.date(2026, 12, 2)
    uni = uni_rows(("AOS", "US", float("nan"), "S", 1), ("7203.T", "JP", 0.6, "W", float("nan")), ("SAP.DE", "DE", 0.9, "W", float("nan")),
                   ("OLD.L", "GB", 0.1, "W", float("nan")), ("HOT.L", "GB", 0.1, "W", float("nan")), ("FRESH.PA", "FR", 0.2, "W", float("nan")),
                   ("EMPTY.T", "JP", 0.1, "W", float("nan")), ("EMPTY2.T", "JP", 0.1, "W", float("nan")))
    cache = {"OLD.L": {"fetched_at": "2026-11-01"}, "HOT.L": {"fetched_at": "2026-11-20"}, "FRESH.PA": {"fetched_at": "2026-11-28"},
             "EMPTY.T": {"empty": True, "fetched_at": "2026-12-01"}, "EMPTY2.T": {"empty": True, "fetched_at": "2026-11-27"}}
    order = run.refresh_order(uni, cache, {"HOT.L"}, today, 7, 21)
    assert order[0] == "AOS"                                            # ohne Daten und im S&P 500: zuerst
    assert order[1] == "HOT.L"                                          # mit aktivem Signal schon nach einer Woche fällig, vor den neuen
    assert order[2:4] == ["SAP.DE", "7203.T"]                           # übrige ohne Daten nach Gewicht im ETF
    assert set(order[4:]) == {"OLD.L", "EMPTY2.T"} and "FRESH.PA" not in order and "EMPTY.T" not in order


def test_statements_only_for_stocks_without_usable_sec_data():
    uni = uni_rows(("AAPL", "US", 4.7, "SW", 320193), ("NEW", "US", 0.1, "W", 111), ("ASML", "US", 0.5, "W", 937966), ("7203.T", "JP", 0.6, "W", float("nan")),
                   ("V", "US", 0.9, "SW", 1403161))
    sec_cache = {"AAPL": {"years": [{"end": "2025-09-27", "revenue": 1.0, "shares": 15e9}]}, "ASML": {"years": []},     # ASML: Meldungen ohne auswertbare Zahlen
                 "V": {"years": [{"end": "2025-09-30", "revenue": 1.0, "shares": None}]}}                              # Visa: Aktienzahl nur je Klasse gemeldet
    need = {r.ticker for r in uni.itertuples() if run.needs_statements(r, sec_cache)}
    assert need == {"ASML", "7203.T", "V"}                              # NEW wartet auf den ersten SEC-Abruf


def test_yahoo_refresh_fetches_statements_respects_cap_and_time_limit(monkeypatch):
    cfg = config.load_config(None)
    cfg["fundamentals"]["max_refresh_per_run"] = 3
    uni = uni_rows(("A.T", "JP", 0.9, "W", float("nan")), ("B.T", "JP", 0.8, "W", float("nan")), ("C.T", "JP", 0.7, "W", float("nan")),
                   ("D.T", "JP", 0.6, "W", float("nan")), ("AAPL", "US", 4.7, "SW", 320193))
    calls = {"info": [], "stmt": []}
    now = dt.date.today().isoformat()                                   # heute abgerufen: Ein festes Datum veraltet, und die Aktie wäre wieder fällig

    def fake_info(symbol, pause=0.0, retries=0, diag=None):
        calls["info"].append(symbol)
        return None if symbol == "B.T" else {"marketCap": 1.0, "financialCurrency": "JPY", "fetched_at": now}

    def fake_stmt(symbol, pause=0.0, fallback_currency=None):
        calls["stmt"].append((symbol, fallback_currency))
        return {"source": "yahoo", "currency": "JPY", "years": [], "fetched_at": now}

    monkeypatch.setattr(estimates, "fetch", fake_info)
    monkeypatch.setattr(yfund, "fetch", fake_stmt)
    cache, stmt = {}, {}
    stats = run.refresh_yahoo(uni, cache, cfg, set(), stmt, {"A.T", "B.T", "C.T", "D.T"}, None)
    assert calls["info"] == ["AAPL", "A.T", "B.T"]                      # Obergrenze drei, S&P-Aktie zuerst
    assert calls["stmt"] == [("A.T", "JPY")]                            # Abschluss nur, wo es Kennzahlen gab und SEC-Daten fehlen
    assert stats == {"fällig": 5, "ok": 2, "fehler": 1, "abschlüsse": 1}
    assert cache["B.T"] == {"empty": True, "tries": 1, "retry": 3, "fetched_at": dt.date.today().isoformat()} and "A.T" in stmt
    calls["info"].clear()
    late = run.refresh_yahoo(uni, cache, cfg, set(), stmt, set(), deadline=0.0)       # Zeitgrenze schon überschritten
    assert calls["info"] == [] and late["ok"] == 0 and late["fällig"] == 2


def test_statements_without_the_interest_line_are_fetched_again(monkeypatch):
    now = dt.date.today().isoformat()
    year = {"end": "2025-12-31", "revenue": 1.0, "net_income": 1.0}
    old, new = {"years": [year], "fetched_at": now}, {"years": [{**year, "interest_fin": None}], "fetched_at": now}
    assert run.lacks_interest(old) and not run.lacks_interest(new)
    assert not run.lacks_interest(None) and not run.lacks_interest({"empty": True, "fetched_at": now})      # dafür gelten die üblichen Fristen
    uni = uni_rows(("A.T", "JP", 0.9, "W", float("nan")), ("B.T", "JP", 0.8, "W", float("nan")))
    fetched = []
    monkeypatch.setattr(estimates, "fetch", lambda symbol, pause=0.0, diag=None: {"marketCap": 1.0, "fetched_at": now})
    monkeypatch.setattr(yfund, "fetch", lambda symbol, pause=0.0, fallback_currency=None: fetched.append(symbol) or new)
    stmt = {"A.T": old, "B.T": new}
    run.refresh_yahoo(uni, {}, config.load_config(None), set(), stmt, {"A.T", "B.T"}, None)
    assert fetched == ["A.T"] and stmt["A.T"] is new


def refresh_world(monkeypatch, answers, n=12, cap=50):
    """Zwölf Aktien, Yahoo antwortet nach Drehbuch: `answers(symbol, wievielter Abruf dieser Aktie)` → Datensatz oder None."""
    cfg = config.load_config(None)
    cfg["fundamentals"]["max_refresh_per_run"] = cap
    uni = uni_rows(*[(f"S{i:02d}.T", "JP", 1.0 - i * 0.01, "W", float("nan")) for i in range(n)])
    calls, waits, seen = [], [], {}

    def fake_info(symbol, pause=0.0, retries=0, diag=None):
        calls.append(symbol)
        seen[symbol] = seen.get(symbol, 0) + 1
        rec = answers(symbol, seen[symbol])
        if rec is None and diag is not None:
            diag["ohne Kennzahlen"] = diag.get("ohne Kennzahlen", 0) + 1
        return rec

    monkeypatch.setattr(estimates, "fetch", fake_info)
    monkeypatch.setattr(run.time, "sleep", lambda s: waits.append(s))
    return cfg, uni, calls, waits


OK = {"marketCap": 1.0, "currency": "JPY", "financialCurrency": "JPY", "eps_cur": "JPY", "fetched_at": dt.date.today().isoformat()}


def test_failures_right_after_the_price_download_are_retried_not_marked_empty(monkeypatch):
    """Wie im ersten Lauf über die ganze Liste: Die ersten Abrufe nach dem Laden der Kurse liefern nichts, danach läuft es.
    Diese Aktien (die größten der Liste) dürfen nicht für Tage als leer gelten."""
    first = {f"S{i:02d}.T" for i in range(5)}
    cfg, uni, calls, waits = refresh_world(monkeypatch, lambda sym, k: None if sym in first and k == 1 else dict(OK))
    cache = {}
    stats = run.refresh_yahoo(uni, cache, cfg, set(), None, None, None)
    assert calls[:5] == sorted(first) and calls[-5:] == sorted(first)        # am Ende des Laufs noch einmal
    assert waits == [45.0]                                                   # eine Pause, sobald drei in Folge scheitern
    assert stats == {"fällig": 12, "ok": 12, "fehler": 0, "wiederholt": 5, "gründe": {"ohne Kennzahlen": 5}}
    assert not any(rec.get("empty") for rec in cache.values()) and len(cache) == 12
    assert run._refresh_text({"yahoo": stats}) == "Yahoo 12, retried 5"
    assert run._refresh_text({"yahoo": {"fällig": 40, "ok": 1, "fehler": 25}}) == "Yahoo 1, no result 25, still due 14"


def test_single_misses_are_marked_empty_with_growing_distance(monkeypatch):
    cfg, uni, calls, waits = refresh_world(monkeypatch, lambda sym, k: None if sym in ("S03.T", "S07.T") else dict(OK))
    today = dt.date.today()
    cache = {"S07.T": {"empty": True, "tries": 2, "retry": 6, "fetched_at": (today - dt.timedelta(days=6)).isoformat()}}
    stats = run.refresh_yahoo(uni, cache, cfg, set(), None, None, None)
    assert waits == [] and calls.count("S03.T") == 1                        # kein zweiter Versuch im selben Lauf
    assert stats["ok"] == 10 and stats["fehler"] == 2 and "wiederholt" not in stats
    assert cache["S03.T"] == {"empty": True, "tries": 1, "retry": 3, "fetched_at": today.isoformat()}
    assert cache["S07.T"]["tries"] == 3 and cache["S07.T"]["retry"] == 9     # dritter Fehlschlag: erst in neun Tagen wieder
    assert run.empty_mark({"empty": True, "tries": 9}, today)["retry"] == 21  # nie seltener als alle drei Wochen


def test_a_lasting_block_ends_the_refresh_and_keeps_the_stocks_first_in_line(monkeypatch):
    cfg, uni, calls, waits = refresh_world(monkeypatch, lambda sym, k: dict(OK) if sym == "S00.T" else None, n=40)
    cache = {}
    stats = run.refresh_yahoo(uni, cache, cfg, set(), None, None, None)
    assert len(calls) == 26 and waits == [45.0, 135.0]                       # nach 25 Fehlschlägen in Folge ist Schluss
    assert stats["ok"] == 1 and stats["fehler"] == 25 and stats["fällig"] == 40
    marks = [cache[f"S{i:02d}.T"] for i in range(1, 26)]
    assert all(m["empty"] and m["retry"] == 1 for m in marks)                # beim nächsten Lauf wieder dran …
    tomorrow = dt.date.today() + dt.timedelta(days=1)
    order = run.refresh_order(uni, cache, set(), tomorrow, 7, 21)
    assert order[:3] == ["S01.T", "S02.T", "S03.T"] and len(order) == 39     # … und zwar vorn, nach Gewicht
    again = run.empty_mark(run.empty_mark(marks[0], tomorrow, True), tomorrow, True)
    assert again["tries"] == 3 and again["retry"] == 9                       # bleibt es dabei, gilt es doch als leer


def test_cooldown_respects_the_time_limit(monkeypatch):
    cfg, uni, calls, waits = refresh_world(monkeypatch, lambda sym, k: None)
    stats = run.refresh_yahoo(uni, {}, cfg, set(), None, None, deadline=run.time.time() + 20.0)
    assert len(calls) == 3 and waits == []                                   # die Pause würde über die Zeitgrenze reichen
    assert stats["fehler"] == 3


def test_old_records_without_estimate_currency_are_fetched_again_first():
    today = dt.date(2026, 12, 3)
    uni = uni_rows(("AIA.HK", "HK", 0.3, "W", float("nan")), ("SAP.DE", "DE", 0.9, "W", float("nan")), ("NEW.T", "JP", 0.1, "W", float("nan")),
                   ("UBS.SW", "CH", 0.2, "W", float("nan")), ("BARC.L", "GB", 0.2, "W", float("nan")))
    cache = {"AIA.HK": {"currency": "HKD", "financialCurrency": "USD", "eps_0y": 0.78, "fetched_at": "2026-12-02"},
             "SAP.DE": {"currency": "EUR", "financialCurrency": "EUR", "eps_0y": 7.0, "fetched_at": "2026-12-02"},
             "UBS.SW": {"currency": "CHF", "financialCurrency": "USD", "eps_0y": 3.1, "eps_cur": "USD", "fetched_at": "2026-12-02"},
             "BARC.L": {"currency": "GBp", "financialCurrency": "GBP", "eps_0y": 0.5, "fetched_at": "2026-12-02"}}
    assert run.refresh_order(uni, cache, set(), today, 7, 21) == ["AIA.HK", "NEW.T"]


# ── Zeilen für Aktien mit fremder Währung ──

def world(tmp_path):
    uni0, px, sec_cache, yh_cache = demo.build(n_tickers=3, seed=9, end=DEMO_END)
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
    # Kurs in Pence, Abschluss in Dollar, 1 Dollar = 0,8 Pfund. Börsenwert und Gewinn je Aktie nennt Yahoo in Pfund,
    # die Schätzungen der Analysten in Dollar.
    yh = {us: yh_cache[us], "SHEL.L": {"currency": "GBp", "financialCurrency": "USD", "marketCap": price / 100.0 * 10.0, "currentPrice": price,
                                       "trailingPE": price / (13.0 * 0.8 * 100.0), "trailingEps": 13.0 * 0.8, "eps_0y": 14.0, "eps_1y": 15.0,
                                       "eps_cur": "USD", "totalDebt": 300.0, "totalCash": 100.0, "fetched_at": "2026-12-01"},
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
    assert r["mcap_usd"] == pytest.approx(r["mcap"] / 0.8)                             # und in Dollar, für die gemeinsame Grenze der Kandidaten
    assert r["net_debt"] == pytest.approx((300.0 - 100.0) * 0.8)                       # Dollar → Pfund
    assert r["pe_ttm"] == pytest.approx(price / (13.0 * 0.8 * 100.0))                  # Kurs in Pence durch Gewinn je Aktie in Pence
    assert r["fpe1"] == pytest.approx(price / (14.0 * 0.8 * 100.0))
    assert r["hist_years"] == 4 and r["q1"] is None and r["roe"] == pytest.approx(130.0 / 600.0 * 100.0)
    fy = details["SHEL.L"]["fy"]
    assert fy["rev"][-1] == pytest.approx(1150.0 * 0.8) and fy["eps"][-1] == pytest.approx(130.0 * 0.8 * 100.0 / 10.0)   # Umsatz in Pfund, Gewinn je Aktie in Pence
    assert any("USD" in n and "GBP" in n for n in r["notes"])
    us = next(x for x in rows if x["ctry"] == "US")
    assert us["src"] == "sec" and us["hist_years"] >= 10 and us["cur"] in ("USD", None)
    assert us["mcap_usd"] == pytest.approx(us["mcap"])                                 # US-Aktie ohne Währungsangabe: Dollar
    assert run.mcap_in_usd({"mcap": 5e10, "cur_m": "JPY", "cur": "JPY", "ctry": "JP"}, fx) is None   # ohne Wechselkurs kein Wert, nicht 50 Mrd. Dollar
    assert run.mcap_in_usd({"mcap": 5e10, "cur_m": None, "cur": None, "ctry": "JP"}, fx) is None
    jp = by["7203.T"]
    assert jp["src"] is None and jp["cur"] is None and jp["quality"] is None and jp["price"] > 0     # Kurs und Signale ja, Kennzahlen noch nicht


def test_dcf_uses_the_industry_beta_and_the_debt_of_the_company(tmp_path, monkeypatch):
    uni, px, sec_cache, yh, stmt, fx, _ = world(tmp_path)
    us = uni.loc[0, "ticker"]
    uni = uni.assign(peer=["Software", "Oil", "Oil"])
    cfg = config.load_config(None)

    def row():
        return run.build_rows(uni, px, sec_cache, yh, cfg, stmt, fx)[0][0]

    plain = row()                                                      # drei Aktien sind kein Heimatmarkt: Marktdurchschnitt
    assert plain["ticker"] == us and plain["dcf_r"] == pytest.approx(9.0) and plain["dcf_beta"] is None
    seen = {}
    monkeypatch.setattr(run.beta, "betas", lambda px, yh_cache, years: {"SHEL.L": 1.0})
    monkeypatch.setattr(run.beta, "by_industry", lambda measured, debt, group, tax: seen.update(debt=debt, group=group) or {"Software": 1.6})
    risky = row()
    assert risky["dcf_beta"] >= 1.4 and risky["dcf_r"] == pytest.approx(4.0 + 5.0 * risky["dcf_beta"]) and risky["fv_dcf"] < plain["fv_dcf"]
    # Shell: Schulden in Dollar, Börsenwert in Pfund. Der Quotient muss in einer Währung gerechnet sein.
    assert seen["group"]["SHEL.L"] == "Oil" and seen["debt"]["SHEL.L"] == pytest.approx(200.0 * 0.8 / yh["SHEL.L"]["marketCap"])


def test_sec_data_without_share_counts_takes_them_from_yahoo(tmp_path):
    uni, px, sec_cache, yh, stmt, fx, _ = world(tmp_path)
    us = uni.loc[0, "ticker"]
    years = sec_cache[us]["years"]
    sec_cache = {us: {**sec_cache[us], "years": [{**y, "shares": None, "shares_filed": None} for y in years]}}
    cfg = config.load_config(None)
    rows, _missing, errors, _details = run.build_rows(uni.iloc[:1], px, sec_cache, yh, cfg, {}, fx)
    r = rows[0]
    assert not errors and r["src"] == "sec" and r["hist_years"] >= 10
    assert r["pe_med"] is None and r["fv_pe"] is None and r["fv_ebit"] is None       # ohne Aktienzahl keine Multiplikatoren
    assert any(n.startswith("Share counts of earlier fiscal years missing") for n in r["notes"])
    # Yahoo nennt die Aktienzahl für die letzten vier Jahre, den Rest des Abschlusses liefert weiter die SEC.
    stmt = {us: {"source": "yahoo", "currency": "USD", "fetched_at": "2026-12-01",
                 "years": [{"end": y["end"], "revenue": 1.0, "net_income": 1.0, "shares": y["shares"]} for y in years[-4:]]}}
    rows, _missing, errors, details = run.build_rows(uni.iloc[:1], px, sec_cache, yh, cfg, stmt, fx)
    r = rows[0]
    assert not errors and r["src"] == "sec" and r["hist_years"] >= 10
    assert r["pe_med"] is not None and r["fv_pe"] is not None and r["fv"] is not None
    assert "Share count for 4 fiscal years from Yahoo because the SEC data has none" in r["notes"]
    assert not any(n.startswith("Share counts of earlier fiscal years missing") for n in r["notes"])
    fy = details[us]["fy"]
    assert fy["rev"][-1] == pytest.approx(years[-1]["revenue"])                        # Umsatz weiter von der SEC
    assert all(pd.isna(v) for v in fy["sh"][:-4]) and not any(pd.isna(v) for v in fy["sh"][-4:])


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


# ── Handelstage: angefangener Folgetag, Wochen ohne Freitag ──

def frame(dates, close=10.0):
    return pd.DataFrame({"Open": close, "High": close, "Low": close, "Close": close, "Volume": 1.0, "Stock Splits": 0.0, "Dividends": 0.0},
                        index=pd.DatetimeIndex(dates))


def test_only_finished_trading_days_count_per_exchange():
    from screener import prices

    wed, thu = pd.Timestamp("2026-12-02"), pd.Timestamp("2026-12-03")
    # Geplanter Lauf, von GitHub verspätet gestartet: 00:14 UTC am Donnerstag. In Tokio läuft schon der Donnerstag.
    night = "2026-12-03 00:14"
    assert prices.last_closed("AAPL", night) == wed and prices.last_closed("7203.T", night) == wed
    assert prices.last_closed("AAPL", "2026-12-02 22:37") == wed            # pünktlicher Lauf nach US-Schluss
    assert prices.last_closed("AAPL", pd.Timestamp("2026-12-03 01:14", tz="Europe/Vienna")) == wed
    # Von Hand gestarteter Lauf am Donnerstagvormittag: Asien ist fertig (ab 11:30 UTC), Europa und Amerika handeln noch.
    noon = "2026-12-03 12:00"
    assert prices.last_closed("7203.T", noon) == thu and prices.last_closed("0700.HK", noon) == thu
    assert prices.last_closed("SAP.DE", noon) == wed and prices.last_closed("SHEL.L", noon) == wed
    assert prices.last_closed("2222.SR", noon) == wed and prices.last_closed("2222.SR", "2026-12-03 16:00") == thu
    assert prices.last_closed("SAP.DE", "2026-12-03 17:15") == thu and prices.last_closed("BRK-B", "2026-12-03 17:15") == wed
    assert prices.last_closed("7203.T", "2026-12-03 09:05") == wed          # Tokio hat zwar geschlossen, Indien aber noch nicht: eine Grenze für Asien
    assert prices.last_closed("ABC.XX", noon) == wed                         # unbekannte Börse: wie die späteste

    days = pd.bdate_range("2026-11-02", "2026-12-03")
    px = {"AAPL": frame(days[:-1]), "7203.T": frame(days), "SAP.DE": frame(days), "2222.SR": frame(days[:-2])}
    assert prices.trim_unfinished(px, night) == 2                            # Tokio und Frankfurt lieferten schon eine Donnerstagskerze
    assert px["7203.T"].index[-1] == wed and px["SAP.DE"].index[-1] == wed and px["2222.SR"].index[-1] == pd.Timestamp("2026-12-01")
    px = {"7203.T": frame(days), "SAP.DE": frame(days)}
    assert prices.trim_unfinished(px, noon) == 1 and px["7203.T"].index[-1] == thu and px["SAP.DE"].index[-1] == wed


def test_a_week_counts_as_closed_from_friday_night_on():
    from screener import prices

    friday = pd.Timestamp("2026-12-04")
    assert prices.week_asof("2026-12-04 15:00") < friday                 # Freitagnachmittag: US-Handel läuft noch
    assert prices.week_asof("2026-12-04 22:37") == friday                # der Lauf am Freitagabend
    assert prices.week_asof("2026-12-05 00:20") == friday                # derselbe Lauf, verspätet nach Mitternacht
    assert prices.week_asof("2026-12-03 23:50") < friday                 # Donnerstagabend


def test_week_without_friday_trading_counts_as_finished_once_friday_is_reached():
    """Handelswoche Sonntag bis Donnerstag: Das Wochensignal steht am Donnerstag, sobald der Lauf den Freitag erreicht hat."""
    import numpy as np
    from screener import signals
    from tests.test_candidates_mail import with_divergence

    _uni, px, _sec, _yh = demo.build(n_tickers=2, seed=4, end=DEMO_END)
    df = with_divergence(next(iter(px.values())))                        # Divergenz, bestätigt in der letzten vollen Woche (endet freitags)
    last_friday = max(d for d in df.index if d.weekday() == 4)
    thu = df.loc[:last_friday].iloc[:-1]                                 # dieselbe Aktie an einer Börse, die freitags geschlossen hat
    cfg = config.load_config(None)
    late = signals.history(thu, None, cfg, with_vh=False, with_ew=False)
    assert not late["rsi_div_w"][-5:].any()                              # ohne Stichtag: Woche gilt noch als offen
    on_time = signals.history(thu, None, cfg, with_vh=False, with_ew=False, asof=last_friday)
    assert on_time["rsi_div_w"][-1] and on_time["rsi_div_w"].sum() == late["rsi_div_w"].sum() + 1     # am Donnerstag, dem letzten Handelstag der Woche
    midweek = signals.history(thu.iloc[:-1], None, cfg, with_vh=False, with_ew=False, asof=thu.index[-1])
    assert not midweek["rsi_div_w"][-4:].any()                           # Mittwoch gerechnet, Stichtag Donnerstag: Woche läuft noch
    full = signals.history(df.loc[:last_friday], None, cfg, with_vh=False, with_ew=False)
    assert full["rsi_div_w"][-1]                                         # zum Vergleich: Börse mit Freitagshandel


def test_backtest_export_stays_on_the_sp500(monkeypatch, tmp_path):
    """Die weltweite Liste gilt für den täglichen Lauf. Der Backtest lädt weiter nur den S&P 500."""
    from screener import export_prices, prices, universe

    asked = {}
    _uni, px, _sec, _yh = demo.build(n_tickers=2, seed=4, end=DEMO_END)
    frames = list(px.values())
    sp = pd.DataFrame({"symbol": ["AAA", "BBB"], "name": ["A", "B"], "sector": ["Energy", "Energy"], "sub_industry": ["", ""], "cik": [1, 2],
                       "added": ["2001-01-01", "2002-01-01"], "ticker": ["AAA", "BBB"]})
    monkeypatch.setattr(universe, "load_sp500", lambda cfg, offline=False: sp.copy())
    monkeypatch.setattr(universe, "load_etf", lambda path: (_ for _ in ()).throw(AssertionError("ETF-Liste darf hier nicht geladen werden")))

    def fake_download(symbols, cfg, report=None):
        asked["symbols"] = list(symbols)
        return {s: frames[i % 2] for i, s in enumerate(symbols)}

    monkeypatch.setattr(prices, "download", fake_download)
    assert export_prices.main(["--config", "none.yaml", "--out", str(tmp_path / "export")]) == 0
    assert asked["symbols"] == ["AAA", "BBB", "SPY"]
    assert pd.read_csv(tmp_path / "export" / "universe.csv")["symbol"].tolist() == ["AAA", "BBB"]
