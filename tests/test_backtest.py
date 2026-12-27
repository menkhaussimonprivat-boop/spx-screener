"""Backtest: Rechenkern, Wissensstand der Daten und das Urteil.

Die Zahlen hier sind von Hand nachgerechnet. Ein Fehler im Rechenkern würde jedes Ergebnis des Berichts verfälschen.
"""
import math

import numpy as np
import pandas as pd
import pytest

from screener import backtest as bt
from screener import config, demo, pit, signals, strategies
from tests import DEMO_END


def make_data(close: np.ndarray, open_: np.ndarray | None = None, div: np.ndarray | None = None, start: str = "2020-01-01") -> bt.Data:
    """Kleine Welt: Spalten sind Aktien, Zeilen Handelstage."""
    close = np.asarray(close, dtype=float)
    T, N = close.shape
    z = {"dates": pd.bdate_range(start, periods=T).values.astype("datetime64[D]"), "tickers": np.array([f"T{j}" for j in range(N)]),
         "open": close if open_ is None else np.asarray(open_, dtype=float), "high": close, "low": close, "close": close,
         "volume": np.ones_like(close), "dividends": np.zeros_like(close) if div is None else np.asarray(div, dtype=float),
         "splits": np.zeros_like(close)}
    return bt.from_arrays(z, {})


# ── Hilfen auf Matrizen ──

def test_recent_and_starts():
    m = np.zeros((10, 1), dtype=bool)
    m[2] = m[7] = True
    assert bt.recent(m, 3)[:, 0].tolist() == [False, False, True, True, True, False, False, True, True, True]
    cond = np.array([0, 1, 1, 0, 1, 0, 0, 0, 0, 1], dtype=bool)[:, None]
    assert np.flatnonzero(bt.starts(cond, 3)[:, 0]).tolist() == [1, 9]       # Tag 4 liegt zu nah am letzten Zustand


def test_dedupe_keeps_distance():
    m = np.zeros((12, 1), dtype=bool)
    m[[1, 2, 5, 9]] = True
    assert np.flatnonzero(bt.dedupe(m, 4)[:, 0]).tolist() == [1, 5, 9]


def test_forward_return_buys_next_open_and_counts_dividends():
    close = np.array([[10.0], [11.0], [12.0], [13.0], [14.0]])
    open_ = np.array([[10.0], [10.5], [11.5], [12.5], [13.5]])
    div = np.array([[0.0], [0.0], [0.5], [0.0], [0.0]])
    D = make_data(close, open_, div)
    r = bt.forward_returns(D, 2)
    # Signal am Tag 0: Kauf zur Eröffnung von Tag 1 (10,5), Verkauf zum Schluss von Tag 2 (12) plus 0,5 Dividende
    assert r[0, 0] == pytest.approx((12.0 + 0.5) / 10.5 - 1.0)
    assert np.isnan(r[3, 0])                     # zu nah am Ende: kein vollständiges Fenster


def test_tstat_treats_one_group_as_one_observation():
    rng = np.random.default_rng(1)
    x = rng.normal(0.5, 1.0, 400)
    own = bt.tstat(x, np.arange(400))            # jede Beobachtung für sich
    plain = x.mean() / (x.std(ddof=1) / math.sqrt(400))
    assert own == pytest.approx(plain, rel=0.02)
    # dieselben Werte je zehnmal wiederholt und als Gruppe gekennzeichnet: nicht mehr Gewissheit als vorher
    rep = bt.tstat(np.repeat(x, 10), np.repeat(np.arange(400), 10))
    assert rep == pytest.approx(own, rel=0.02)
    assert bt.tstat(x[:4], np.arange(4)) is None


def test_blocks_follow_the_holding_period():
    t = np.array([0, 20, 21, 251, 252, 600])
    assert bt.blocks(t, 5).tolist() == [0, 0, 1, 11, 12, 28]          # mindestens ein Monat
    assert bt.blocks(t, 100000).tolist() == [0, 0, 0, 0, 1, 2]        # höchstens ein Jahr


# ── Depot ──

def test_simulate_one_trade_by_hand():
    close = np.array([[100.0, 50.0]] * 3 + [[110.0, 50.0], [120.0, 50.0], [130.0, 50.0], [140.0, 50.0], [150.0, 50.0]])
    D = make_data(close)
    entry = np.zeros(close.shape, dtype=bool)
    entry[2, 0] = True                           # Signal am Tag 2, Kauf zur Eröffnung von Tag 3 (110)
    st = bt.Strategy("x", "x", "swing", "", entry, max_hold=2, max_pos=1, start="2020-01-01")
    sim = bt.simulate(st, D, cost=0.01)
    tr = sim["trades"]
    assert len(tr) == 1 and (tr[0]["t0"], tr[0]["t1"]) == (3, 5)        # zwei Tage gehalten, Verkauf zur Eröffnung von Tag 5
    assert tr[0]["ret"] == pytest.approx(130.0 / 110.0 * 0.99 * 0.99 - 1.0)
    assert sim["equity"][-1] == pytest.approx(130.0 / 110.0 * 0.99 * 0.99)


def test_simulate_ignores_stocks_before_they_joined_the_index():
    close = np.full((30, 2), 100.0)
    D = make_data(close)
    D.member[:20, 1] = False                     # Aktie 1 kam erst am Tag 20 in den Index
    entry = np.zeros(close.shape, dtype=bool)
    entry[5, 1] = entry[22, 1] = True
    sim = bt.simulate(bt.Strategy("x", "x", "swing", "", entry, max_hold=3, start="2020-01-01"), D)
    assert [t["t0"] for t in sim["trades"]] == [23]


def test_tranches_add_to_an_open_position():
    close = np.array([[100.0]] * 4 + [[100.0], [100.0], [100.0], [100.0]])
    D = make_data(close)
    entry, add = np.zeros(close.shape, dtype=bool), np.zeros(close.shape, dtype=bool)
    entry[0, 0], add[2, 0] = True, True
    st = bt.Strategy("x", "x", "swing", "", entry, adds=[(add, 0.25)], first_weight=0.30, max_hold=100, max_pos=1, start="2020-01-01")
    sim = bt.simulate(st, D, cost=0.0)
    assert sim["invested"][1] == pytest.approx(0.30)
    assert sim["invested"][3] == pytest.approx(0.55)


def test_random_entries_match_the_average():
    """Kontrolle des Rechenkerns: Zufallskäufe dürfen im Mittel weder besser noch schlechter sein als der Durchschnitt."""
    rng = np.random.default_rng(3)
    T, N = 1500, 60
    close = 100.0 * np.exp(np.cumsum(rng.normal(0.0004, 0.02, (T, N)), axis=0))
    D = make_data(close, start="2015-01-01")
    st = bt.Strategy("ctl", "Control", "kontrolle", "", rng.random((T, N)) < 0.01, max_hold=60, start="2015-01-01")
    rep = bt.strategy_report(st, D, bt.simulate(st, D, cost=0.0))
    assert rep["n_trades"] > 300
    assert abs(rep["trades"]["excess"]) < 1.5 and abs(rep["trades"]["t"]) < 2.5


# ── Wissensstand ──

def history_cut(chip_bars: int) -> list[str]:
    """Namen der Reihen, deren Vergangenheit sich ändert, wenn die Zukunft abgeschnitten wird."""
    cfg = config.load_config(None)
    cfg["vh"]["chip_bars"] = chip_bars
    df = demo.synth_prices(42, n=1700, crash=True, end="2025-06-27")
    full = signals.history(df, None, cfg)
    cut = 1400
    part = signals.history(df.iloc[:cut], None, cfg)
    last_done = cut - 6                          # die letzte Woche der gekürzten Reihe kann unvollständig sein
    return [key for key, arr in full.items()
            if not np.allclose(np.asarray(arr[:last_done], dtype=float), np.asarray(part[key][:last_done], dtype=float), equal_nan=True)]


def test_signal_history_does_not_depend_on_the_future():
    assert history_cut(10 ** 9) == []


def test_short_chip_window_would_leak_the_future():
    """Gegenprobe: Mit dem kurzen Fenster des täglichen Laufs hängen alte Signale vom Ende der Reihe ab.
    Deshalb rechnet der Backtest die Chip-Verteilung über die ganze Historie."""
    assert history_cut(300) != []


def test_history_without_vh_keeps_the_other_series():
    cfg = config.load_config(None)
    df = demo.synth_prices(7, n=700, crash=True, end="2025-06-27")
    a, b = signals.history(df, None, cfg), signals.history(df, None, cfg, with_vh=False)
    for key in ("rsi_w", "sma200w_dist", "sma100d_dist", "capit_d", "rsi_div_d"):
        assert np.allclose(np.asarray(a[key], dtype=float), np.asarray(b[key], dtype=float), equal_nan=True)
    assert not b["vh_s1_d"].any()


def year(end: str, filed: str, **kw) -> dict:
    base = {"end": end, "first_filed": filed, "shares_filed": filed, "revenue": 100.0, "ebit": 20.0, "net_income": 15.0, "ocf": 18.0,
            "capex": 4.0, "equity": 60.0, "assets": 150.0, "liab_current": 30.0, "goodwill": 0.0, "cash": 10.0, "debt": 5.0, "shares": 10.0}
    base.update(kw)
    return base


def test_timeline_knows_a_year_only_after_its_first_filing():
    fc = config.load_config(None)["fundamentals"]
    years = [year(f"{y}-12-31", f"{y + 1}-02-20", revenue=100.0 * 1.1 ** (y - 2014), ebit=20.0 * 1.1 ** (y - 2014)) for y in range(2014, 2021)]
    tl = pit.timeline({"years": years}, None, "Industrials", fc)
    assert [str(ts.date()) for ts, _ in tl] == [f"{y + 1}-02-20" for y in range(2014, 2021)]
    by_day = {str(ts.date()): snap for ts, snap in tl}
    assert by_day["2016-02-20"]["fy_end"] == "2015-12-31"
    # Wachstum über fünf Jahre lässt sich erst mit dem sechsten gemeldeten Jahr beurteilen
    assert by_day["2019-02-20"]["qh_flags"][0] is None
    assert by_day["2020-02-20"]["qh_flags"][0] == 1


def test_features_start_the_day_after_the_filing():
    cfg = config.load_config(None)
    df = demo.synth_prices(9, n=1600, end="2021-12-31")
    z = {"dates": df.index.values.astype("datetime64[D]"), "tickers": np.array(["AAA"]), "splits": np.zeros((len(df), 1)),
         "dividends": np.zeros((len(df), 1)), **{k: df[c].to_numpy()[:, None] for k, c in
                                                  (("open", "Open"), ("high", "High"), ("low", "Low"), ("close", "Close"), ("volume", "Volume"))}}
    D = bt.from_arrays(z, {"AAA": "Industrials"})
    years = [year(f"{y}-12-31", f"{y + 1}-02-19") for y in range(2014, 2020)]
    years.append(year("2020-12-31", "2021-02-19", ebit=-5.0, net_income=-8.0))      # das Verlustjahr wird an einem Freitag gemeldet
    F = bt.build_features(D, {"AAA": {"years": years}}, {}, cfg, with_vh=False)
    day = int(np.searchsorted(D.dates, np.datetime64("2021-02-19")))
    assert str(D.dates[day]) == "2021-02-19"
    assert F["qh"][day, 0] > F["qh"][day + 1, 0]          # am Meldetag gilt noch der alte Stand, am nächsten Handelstag der neue
    assert F["qh"][day + 1, 0] == F["qh"][-1, 0]


# ── Urteil ──

def rep(excess, t, periods, n=200, kind="lang", alpha=None, alpha_t=None):
    return {"n_trades": n, "kind": kind, "trades": {"excess": excess, "t": t, "alpha": excess if alpha is None else alpha, "alpha_t": t if alpha_t is None else alpha_t,
                                                    "periods": [{"name": str(i), "n": 40, "excess": p} for i, p in enumerate(periods)]}}


def test_verdict_rule():
    v = strategies.verdict
    assert v(rep(12.0, 2.4, [3.0, 5.0, 9.0])) == {"code": "gestuetzt", "label": "Supported", "feeds": True}
    assert v(rep(12.0, 2.4, [3.0, -1.0, 9.0]))["code"] == "kein_vorteil"          # nicht in jedem Abschnitt positiv
    assert v(rep(12.0, 1.7, [3.0, 9.0])) == {"code": "hinweis", "label": "Indication", "feeds": True}
    assert v(rep(1.0, 1.7, [3.0, 9.0]))["feeds"] is False                         # Vorteil zu klein für die Kandidatenliste
    assert v(rep(-2.0, -5.0, [-1.0, -2.0]))["code"] == "schadet"
    assert v(rep(0.3, 0.4, [1.0, -1.0]))["code"] == "kein_vorteil"
    assert v(rep(30.0, 4.0, [1.0, 2.0], n=12))["code"] == "zu_wenig"
    assert v(rep(12.0, 2.4, [3.0, 5.0], kind="kontrolle"))["feeds"] is False


def test_verdict_takes_market_risk_out():
    v = strategies.verdict
    # klar vor dem Durchschnitt, aber nach Abzug des Marktrisikos bleibt nichts: keine Kandidaten
    assert v(rep(13.0, 2.3, [8.0, 5.0, 17.0], alpha=-1.3, alpha_t=-0.2)) == {"code": "marktrisiko", "label": "Market risk only", "feeds": False}
    # Rest positiv, aber nicht gesichert: nur ein Hinweis
    assert v(rep(18.0, 3.4, [6.0, 23.0, 22.0], alpha=12.0, alpha_t=1.8)) == {"code": "hinweis", "label": "Indication", "feeds": True}
    assert v(rep(18.0, 3.4, [6.0, 23.0, 22.0], alpha=1.0, alpha_t=0.2))["feeds"] is False
    no_model = rep(18.0, 3.4, [6.0, 23.0, 22.0])
    no_model["trades"]["alpha"] = no_model["trades"]["alpha_t"] = None            # Verkauf hängt vom Kurs ab: kein Marktmodell
    assert v(no_model) == {"code": "hinweis", "label": "Indication", "feeds": False}


def test_market_model_recovers_alpha_and_beta():
    rng = np.random.default_rng(5)
    b = rng.normal(0.08, 0.2, 600)
    r = 0.03 + 1.5 * b + rng.normal(0, 0.05, 600)
    m = bt.market_model(r, b, np.arange(600) // 10)
    assert m["alpha"] == pytest.approx(3.0, abs=0.8) and m["beta"] == pytest.approx(1.5, abs=0.05) and m["alpha_t"] > 5
    pure = bt.market_model(1.6 * b + rng.normal(0, 0.05, 600), b, np.arange(600) // 10)
    assert abs(pure["alpha_t"]) < 2.5 and (1.6 * b - b).mean() > 0.03             # roher Abstand groß, alpha nicht
    assert bt.market_model(r[:10], b[:10], np.arange(10)) is None


def test_fixed_strategy_list_runs_on_demo_data():
    cfg = config.load_config(None)
    uni, px, sec_cache, yh = demo.build(n_tickers=8, seed=3, end=DEMO_END)
    from screener import export_prices

    D = bt.from_arrays(export_prices.to_arrays(px, "1900-01-01"), {r.ticker: r.sector for r in uni.itertuples()})
    F = bt.build_features(D, sec_cache, yh, cfg)
    report = strategies.run_all(D, F, cfg)
    keys = [s["key"] for s in report["strategies"]]
    assert len(keys) == len(set(keys)) and {"ctl_random", "lt_any50", "lt_div_w", "lt_200w_value", "lt_200w_sweep"} <= set(keys)
    assert len(report["signals"]) == 16 + 10 and len(report["levels"]) == 12       # 16 Screener-Signale, 10 aus Elliott und Fibonacci
    assert {"ew3_l", "ew4_s", "fib62"} <= {s["code"] for s in report["signals"]}
    assert {"ew_w3", "ew_w4_sys", "fib_50"} <= set(keys)
    for s in report["strategies"]:
        assert s["verdict"]["code"] in strategies.VERDICTS
        assert len(s["curve"]) == len(report["bench"][s["start"]]["t"])
    import json
    json.dumps(bt.clean(report))                 # der Bericht muss sich als JSON schreiben lassen


def test_rules_at_the_200_week_average_need_both_conditions():
    """Nahe am oder unter dem 200-Wochen-Schnitt (höchstens 5 % darüber), dazu Fair Value oder Sweep. Sechs Aktien, bei den meisten fehlt eine Bedingung."""
    T, N = 12, 6
    D = make_data(np.full((T, N), 100.0))
    F = {k: np.zeros((T, N), dtype=bool) for k in bt.EVENTS + bt.EW_EVENTS}
    F.update({k: np.full((T, N), np.nan, dtype=np.float32) for k in bt.LEVELS + bt.EW_LEVELS + ["qh", "qh_n", "fv_m", "fv_m_n"]})
    F["sma200w_dist"][:] = [4.0, 6.0, -20.0, 4.0, 4.0, 4.0]       # nahe, zu weit darüber, tief darunter, nahe, nahe, nahe
    F["sma200w_dist"][:6, 4] = 12.0                                # Aktie 4 liegt erst ab Tag 6 nahe (der Abstand ändert sich am Wochenschluss)
    F["sma200w_dist"][:8, 5] = 12.0                                # Aktie 5 erst ab Tag 8
    F["fv_m"][:] = [143.0, 143.0, 143.0, 142.0, 143.0, 143.0]      # 143 = 30 % unter dem Fair Value (100 ≤ 0,7 · 143), 142 knapp nicht
    F["fv_m_n"][:] = 2
    F["sweep_d"][5, [0, 1, 3, 4]] = True                           # Sweep am Tag 5 bei vier Aktien
    F["sweep_d"][0, 5] = True                                      # bei Aktie 5 schon am Tag 0: bis sie nahe liegt, ist er nicht mehr aktuell
    F["sweep_w"][8, 2] = True                                      # bei Aktie 2 ein Wochen-Sweep am Tag 8
    cfg = config.load_config(None)
    L, X = strategies.build(D, F, cfg, control=False)
    by = {s.key: s for s in L}

    value, sweep = by["lt_200w_value"], by["lt_200w_sweep"]
    assert np.flatnonzero(value.entry.any(axis=0)).tolist() == [0, 2, 4, 5]          # 1: zu weit über dem Schnitt, 3: Fair Value knapp verfehlt
    assert [np.flatnonzero(value.entry[:, j]).tolist() for j in (0, 2, 4, 5)] == [[0], [0], [6], [8]]       # der erste Tag des Zustands
    assert value.info["state"][-1].tolist() == [True, False, True, False, True, True]  # solange es gilt, zählt die Regel als »weiter erfüllt«
    assert value.exit is not None and value.max_hold == 504 and value.kind == "lang"

    assert np.flatnonzero(sweep.entry.any(axis=0)).tolist() == [0, 2, 3, 4]          # 1 zu weit über dem Schnitt, 5: Sweep zu lange her
    assert [np.flatnonzero(sweep.entry[:, j]).tolist() for j in (0, 2, 3, 4)] == [[5], [8], [5], [6]]       # bei 4: Sweep an Tag 5, nahe ab Tag 6
    assert sweep.info["vh"] is True                                                    # der Sweep kommt aus dem VH-System, der Lauf muss es rechnen
    assert "state" not in sweep.info and "trigger" not in sweep.info                   # ein Ereignis gilt nicht »weiter«, und es gibt keine Schwelle zum Annähern

    cfg["signals"]["near_sma_pct"] = 8.0                                               # die Nähe lässt sich einstellen
    L2, _ = strategies.build(D, F, cfg, control=False)
    assert np.flatnonzero({s.key: s for s in L2}["lt_200w_sweep"].entry.any(axis=0)).tolist() == [0, 1, 2, 3, 4]


def test_load_yahoo_reads_the_folder_with_one_file_per_stock(tmp_path):
    """Der Backtest las früher die Sammeldatei yahoo.json. Seit dem Umstieg auf eine Datei je Aktie gibt es sie nicht mehr,
    und er rechnete still ohne Streubesitz und Aktienzahl."""
    from screener.store import Cache

    c = Cache(str(tmp_path / "yahoo"))
    c["AAPL"] = {"floatShares": 15.0e9, "fetched_at": "2026-12-01"}
    c["M&M.NS"] = {"floatShares": 1.2e9, "fetched_at": "2026-12-01"}
    c.save()
    y = bt.load_yahoo(str(tmp_path))
    assert set(y) == {"AAPL", "M&M.NS"} and y["AAPL"]["floatShares"] == 15.0e9
    assert type(y) is dict                                              # ein gewöhnliches Wörterbuch, keine Cache-Hülle


def test_load_yahoo_falls_back_to_the_old_collection_file_and_to_nothing(tmp_path):
    import json

    assert bt.load_yahoo(str(tmp_path)) == {}
    (tmp_path / "yahoo.json").write_text(json.dumps({"MSFT": {"floatShares": 7.4e9}}), encoding="utf-8")
    assert bt.load_yahoo(str(tmp_path))["MSFT"]["floatShares"] == 7.4e9
