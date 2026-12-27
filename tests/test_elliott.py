"""Elliott-Wellen und Fibonacci: Zickzack, Zählung, Ereignisse und der Wissensstand je Kerze."""
import numpy as np
import pytest

from screener import backtest as bt
from screener import elliott as ew
from screener import config, signals, strategies
from tests import ref_ew
from tests.test_backtest import make_data


def random_bars(seed: int, n: int = 420):
    rng = np.random.default_rng(seed)
    c = 100.0 * np.exp(np.cumsum(rng.normal(0.001, 0.035, n)))
    h = c * (1.0 + np.abs(rng.normal(0.0, 0.015, n)))
    l = c * (1.0 - np.abs(rng.normal(0.0, 0.015, n)))
    return h, l, c


def path(points, step=1.0):
    """Kurs, der die Punkte nacheinander geradlinig anläuft; Hoch und Tief liegen knapp um den Schluss."""
    c = [float(points[0])]
    for p in points[1:]:
        k = max(1, int(round(abs(p - c[-1]) / step)))
        c.extend(np.linspace(c[-1], p, k + 1)[1:].tolist())
    c = np.array(c)
    return c + 0.05, c - 0.05, c


# ── Zickzack ──

def test_pivot_needs_n_bars_on_each_side_and_is_known_n_bars_later():
    h = np.array([1, 2, 3, 9, 3, 2, 1, 2, 3], dtype=float)
    l = h - 0.5
    ph, pl = ew.pivots(h, l, 2)
    assert np.flatnonzero(np.isfinite(ph)).tolist() == [5] and ph[5] == 9          # Hoch an Kerze 3, bekannt an Kerze 5
    assert np.flatnonzero(np.isfinite(pl)).tolist() == [8] and pl[8] == 0.5        # Tief an Kerze 6, bekannt an Kerze 8


def test_equal_highs_count_the_later_one_only():
    h = np.array([1, 5, 5, 1, 1, 1, 1], dtype=float)
    ph, _ = ew.pivots(h, h - 0.5, 2)
    assert np.flatnonzero(np.isfinite(ph)).tolist() == [4]                         # das rechte der beiden gleichen Hochs


@pytest.mark.parametrize("seed", [1, 2, 3, 4, 5])
@pytest.mark.parametrize("n", [3, 5, 13])
def test_zigzag_matches_plain_reference_bar_by_bar(seed, n):
    h, l, _ = random_bars(seed)
    want = ref_ew.states(h, l, n)
    got = [zz.with_live() for _, zz in ew.walk(h, l, n)]
    assert got == want


def test_zigzag_alternates_and_keeps_extremes():
    h, l, _ = random_bars(11, 600)
    for _, zz in ew.walk(h, l, 5):
        pass
    assert all(a != b for a, b in zip(zz.t, zz.t[1:]))
    for i in range(1, len(zz.t)):
        assert (zz.p[i] > zz.p[i - 1]) == (zz.t[i] == 1)


# ── Zählung ──

def test_impulse_rules():
    T = [-1, 1, -1, 1, -1, 1]
    assert ew.imp_ok([10, 20, 15, 35, 25, 40], T, 0, 5, True)
    assert not ew.imp_ok([10, 20, 9, 35, 25, 40], T, 0, 5, True)                   # Welle 2 unter dem Start
    assert not ew.imp_ok([10, 20, 15, 35, 19, 40], T, 0, 5, True)                  # Welle 4 im Bereich von Welle 1
    assert ew.imp_ok([10, 20, 15, 35, 19, 40], T, 0, 5, False)                     # locker gezählt erlaubt
    assert not ew.imp_ok([10, 30, 15, 33, 25, 60], T, 0, 5, True)                  # Welle 3 ist die kürzeste
    assert not ew.imp_ok([10, 20, 15, 35, 25, 34], T, 0, 5, True)                  # Welle 5 bleibt unter Welle 3
    assert ew.imp_ok([40, 30, 35, 15, 25, 10], [1, -1, 1, -1, 1, -1], 0, 5, True)  # dasselbe abwärts


def test_scan_finds_impulse_then_correction():
    P = [10, 20, 15, 35, 25, 40, 30, 36, 27]
    T = [-1, 1, -1, 1, -1, 1, -1, 1, -1]
    pats = ew.scan(P, T)
    assert pats == [("imp", 0, 5, 1), ("abc", 5, 3, 1)]
    assert ew.last_pattern(pats, len(T)) == ("abc", 5, 3, 1)
    assert ew.status(pats[-1], True) == "Wave (C) under way, correction after impulse ↑"


def test_scan_counts_partial_impulse_at_the_edge_only_from_three_waves():
    assert ew.scan([10, 20, 15], [-1, 1, -1]) == []
    assert ew.scan([10, 20, 15, 22], [-1, 1, -1, 1]) == [("imp", 0, 3, 1)]
    assert ew.scan([10, 20, 15, 19], [-1, 1, -1, 1]) == []                         # noch unter dem Hoch von Welle 1


def test_targets_follow_the_indicator():
    tg, inval = ew.targets([10, 20, 15, 22], ("imp", 0, 3, 1))
    assert tg[0] == ("1.618 × wave 1", pytest.approx(15 + 16.18)) and inval == 10
    tg, inval = ew.targets([10, 20, 15, 35, 28], ("imp", 0, 4, 1))
    assert tg[0][1] == pytest.approx(35 - 0.382 * 20) and inval == 20
    tg, inval = ew.targets([10, 20, 15, 35, 28], ("imp", 0, 4, 1), strict=False)
    assert inval == 15


def test_fib_leg_switches_after_full_retracement():
    P, T = [10, 30, 22], [-1, 1, -1]
    assert ew.fib_leg(P, T, True) == (0, 1)                                         # Rücklauf läuft: Level am Aufwärtsschenkel
    assert ew.fib_leg([10, 30, 8], T, True) == (1, 2)                               # Start unterschritten: neue Bewegung


# ── Ereignisse ──

CFG = {"len_l": 3, "len_s": 2, "strict": True}


def test_wave3_fires_once_when_price_passes_the_top_of_wave1():
    h, l, c = path([30, 10, 20, 15, 40])
    e = ew.events(h, l, c, CFG)
    hits = np.flatnonzero(e["ew3_l"]).tolist()
    assert len(hits) == 1
    assert h[hits[0]] > 20.05 >= h[hits[0] - 1]                                     # erste Kerze über dem Hoch von Welle 1
    assert not e["ew4_l"].any()


def test_wave4_pullback_needs_382_and_carries_target_and_stop():
    # Impuls 10 → 20 → 15 → 35, dann Rücksetzer auf 27 (40 % von Welle 3), über dem Hoch von Welle 1
    h, l, c = path([30, 10, 20, 15, 35, 27, 28])
    e = ew.events(h, l, c, CFG)
    hits = np.flatnonzero(e["ew4_l"]).tolist()
    assert len(hits) == 1
    t = hits[0]
    assert c[t] <= 35.05 - 0.382 * (35.05 - 14.95) < c[t - 1]                     # erste Kerze, die tief genug schließt
    assert e["ew4_l_tgt"][t] == pytest.approx(35.05) and e["ew4_l_inv"][t] == pytest.approx(20.05)
    assert np.isnan(np.delete(e["ew4_l_tgt"], t)).all()


def test_shallow_pullback_is_no_wave4_event():
    h, l, c = path([30, 10, 20, 15, 35, 31, 33])                                    # nur 20 % zurück
    assert not ew.events(h, l, c, CFG)["ew4_l"].any()


def test_fibonacci_events_fire_at_first_close_beyond_the_level():
    h, l, c = path([30, 10, 30, 12])
    e = ew.events(h, l, c, CFG)
    t50, t62 = np.flatnonzero(e["fib50"]).tolist(), np.flatnonzero(e["fib62"]).tolist()
    assert len(t50) == 1 and len(t62) == 1 and t50[0] < t62[0]
    leg = 30.05 - 9.95
    assert c[t50[0]] <= 30.05 - 0.5 * leg < c[t50[0] - 1]
    assert c[t62[0]] <= 30.05 - 0.618 * leg < c[t62[0] - 1]


@pytest.mark.parametrize("seed", [21, 22, 23])
def test_events_never_look_ahead(seed):
    """Der Stand an Kerze t darf nicht davon abhängen, was danach geschieht."""
    h, l, c = random_bars(seed, 500)
    full = ew.events(h, l, c)
    for cut in (130, 260, 377, 499):
        part = ew.events(h[:cut], l[:cut], c[:cut])
        for k in ew.ALL_EVENTS:
            assert np.array_equal(part[k], full[k][:cut]), (k, cut)
        for k in ew.LEVEL_KEYS:
            assert np.array_equal(part[k], full[k][:cut], equal_nan=True), (k, cut)


def test_events_occur_on_random_data_and_stay_rare():
    counts = {k: 0 for k in ew.ALL_EVENTS}
    for seed in range(12):
        h, l, c = random_bars(100 + seed, 1100)
        e = ew.events(h, l, c)
        for k in counts:
            counts[k] += int(e[k].sum())
    assert counts["ew3_s"] > counts["ew3_l"] > 0 and counts["fib50"] >= counts["fib62"] > 0
    assert counts["ew3_s"] < 12 * 1100 * 0.05


def test_snapshot_reports_count_and_retracement():
    h, l, c = path([30, 10, 20, 15, 22])
    snap = ew.snapshot(h, l, c, CFG)
    assert snap["ew_l"] == "Wave (3) under way, impulse ↑" and snap["ew_l_code"] == "imp3+"
    assert snap["ew_l_invalid"] == pytest.approx(9.95)
    assert snap["fib_up"] in (True, False) and "fib_retr" in snap


# ── Einbindung in Signale und Depot-Test ──

def test_history_places_weekly_events_on_the_last_trading_day_of_the_week():
    px, _ = __import__("screener.demo", fromlist=["x"]).build()[1:3]
    df = next(iter(px.values()))
    hist = signals.history(df, None, config.load_config(None), with_vh=False)
    for k in ew.ALL_EVENTS:
        assert hist[k].dtype == bool and len(hist[k]) == len(df)
        days = df.index[hist[k]]
        assert all(d.dayofweek >= 3 for d in days)                                  # Wochenschluss: Freitag, bei Feiertag Donnerstag
    off = signals.history(df, None, config.load_config(None), with_vh=False, with_ew=False)
    assert "ew3_l" not in off


def test_target_and_floor_close_a_position():
    close = np.array([[10.0, 10.0]] * 3 + [[10.5, 10.0], [11.0, 9.6], [12.2, 9.4], [12.5, 8.8], [12.6, 8.7], [12.6, 8.7]])
    D = make_data(close)
    entry = np.zeros(close.shape, dtype=bool)
    entry[1] = True
    tgt = np.full(close.shape, np.nan)
    flr = np.full(close.shape, np.nan)
    tgt[1], flr[1] = 12.0, 9.0
    st = bt.Strategy("x", "x", "lang", "", entry, target=tgt, floor=flr, max_hold=50, start="2020-01-01")
    sim = bt.simulate(st, D, cost=0.0)
    by = {t["j"]: t for t in sim["trades"]}
    assert by[0]["reason"] == "Ziel" and by[0]["t1"] == 6                           # Schluss 12,2 an Tag 5, Verkauf zur Eröffnung von Tag 6
    assert by[1]["reason"] == "Stop" and by[1]["t1"] == 7                           # Schluss 8,8 an Tag 6, Verkauf an Tag 7
    rep = bt.strategy_report(st, D, sim)
    assert rep["trades"]["reasons"]["Ziel"] == 1 and rep["trades"]["alpha"] is None


def test_elliott_rules_are_part_of_the_fixed_list():
    uni, px, sec_cache, yh_cache = __import__("screener.demo", fromlist=["x"]).build()
    from screener import export_prices

    D = bt.from_arrays(export_prices.to_arrays(px, "1900-01-01"), {})
    cfg = config.load_config(None)
    F = bt.build_features(D, {}, {}, cfg, with_vh=False)
    L, _ = strategies.build(D, F, cfg, control=False)
    keys = [s.key for s in L]
    for k in ("ew_w3", "ew_w4", "ew_w4_sys", "ew_abc", "ew_dn5", "ew_w3_s", "ew_w4_s", "ew_w4_sys_s", "ew_abc_s", "ew_dn5_s", "fib_50", "fib_618"):
        assert k in keys
    by = {s.key: s for s in L}
    assert by["ew_w4_sys"].target is not None and by["ew_w4"].target is None and by["ew_w3"].max_hold == 126 and by["ew_w3_s"].max_hold == 63
    assert all(by[k].info.get("ew") for k in keys if k.startswith(("ew_", "fib_")))
    bare, _ = strategies.build(D, bt.build_features(D, {}, {}, cfg, with_vh=False, with_ew=False), cfg, control=False)
    assert not {s.key: s for s in bare}["ew_w3"].entry.any()                        # ohne Elliott-Rechnung: Regel vorhanden, aber stumm


def test_abc_correction_fires_when_wave_c_is_as_long_as_wave_a():
    # Impuls 10 → 20 → 15 → 35 → 27 → 45, dann A auf 38, B auf 43, C fällt weiter
    h, l, c = path([30, 10, 20, 15, 35, 27, 45, 38, 43, 33, 36])
    e = ew.events(h, l, c, CFG)
    hits = np.flatnonzero(e["ewc_l"]).tolist()
    assert len(hits) == 1
    t = hits[0]
    target = 43.05 - (45.05 - 37.95)                                               # C so lang wie A, vom Hoch der Welle B abgetragen
    assert c[t] <= target < c[t - 1]
    assert not e["ewd_l"].any()


def test_correction_that_breaks_the_start_of_the_impulse_is_no_abc():
    h, l, c = path([30, 10, 20, 15, 35, 27, 45, 38, 43, 8])                        # fällt unter den Start bei 10
    e = ew.events(h, l, c, CFG)
    last = np.flatnonzero(e["ewc_l"])
    assert len(last) <= 1 and (len(last) == 0 or c[last[0]] > 10)                  # höchstens einmal, solange die Zählung galt


def test_down_impulse_fires_when_wave_5_matches_wave_1():
    # Abwärtsimpuls 100 → 80 → 90 → 55 → 68, Welle 5 läuft unter 55
    h, l, c = path([70, 100, 80, 90, 55, 68, 44, 50])
    e = ew.events(h, l, c, CFG)
    hits = np.flatnonzero(e["ewd_l"]).tolist()
    assert len(hits) == 1
    t = hits[0]
    target = 68.05 - (100.05 - 79.95)                                              # Welle 5 so lang wie Welle 1
    assert c[t] <= target < c[t - 1]
    assert not e["ew3_l"].any() and not e["ew4_l"].any()                           # kein Aufwärtsimpuls in dieser Reihe
