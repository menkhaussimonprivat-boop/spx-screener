"""Kombinationsstudie: Auslöser, Fenster, Suche, Mehrwert-Test und eine Welt mit eingebautem Effekt.

Die kleinen Fälle sind von Hand nachgerechnet. Die große Testwelt prüft die Zusammenarbeit aller Teile: Ein eingebauter Vorteil muss
gefunden werden, Rauschen und ein Zusatzbaustein ohne Wirkung dürfen es nicht werden.
"""
import json

import numpy as np
import pytest

from screener import backtest as bt
from screener import combos as cb
from screener import config, demo, signals
from screener import indicators as ind
from screener.prices import to_weekly
from tests.test_backtest import make_data


def atom(key: str, group: str, kind: str, mat: np.ndarray, **kw) -> cb.Atom:
    return cb.Atom(key, key, group, kind, np.asarray(mat, dtype=bool), **kw)


# ── Auslöser und Fenster ──

def test_trigger_takes_the_first_day_and_keeps_distance(monkeypatch):
    monkeypatch.setattr(cb, "GAP", 5)
    D = make_data(np.full((30, 1), 10.0), start="2006-01-02")
    cond = np.zeros((30, 1), dtype=bool)
    cond[3:6] = cond[7:9] = cond[20:22] = True
    # Tag 7 beginnt neu, liegt aber nur 4 Tage nach Tag 3: zu nah
    assert np.flatnonzero(cb.trigger(D, cond, "2006-01-01")[:, 0]).tolist() == [3, 20]
    assert np.flatnonzero(cb.trigger(D, cond, str(D.dates[10]))[:, 0]).tolist() == [20]      # vor dem Start zählt nichts


def test_trigger_ignores_days_before_a_stock_joined_the_index(monkeypatch):
    monkeypatch.setattr(cb, "GAP", 5)
    D = make_data(np.full((30, 2), 10.0), start="2006-01-02")
    D.member[:15, 1] = False
    cond = np.zeros((30, 2), dtype=bool)
    cond[5, :] = cond[20, :] = True
    t = cb.trigger(D, cond, "2006-01-01")
    assert np.flatnonzero(t[:, 0]).tolist() == [5, 20] and np.flatnonzero(t[:, 1]).tolist() == [20]


def test_event_is_current_for_the_window_and_a_state_until_it_ends():
    T = 60
    ev, st = np.zeros((T, 1), dtype=bool), np.zeros((T, 1), dtype=bool)
    ev[10] = True
    st[12:40] = True
    a, b = atom("ev", "g1", "event", ev), atom("st", "g2", "state", st)
    assert np.flatnonzero(a.active()[:, 0]).tolist() == list(range(10, 10 + cb.WINDOW))
    both = a.active() & b.active()
    assert np.flatnonzero(both[:, 0]).tolist() == list(range(12, 10 + cb.WINDOW))      # Zustand beginnt später, Ereignis läuft aus
    ev[45] = True                                                                       # neues Ereignis, aber der Zustand ist vorbei
    assert not (atom("ev", "g1", "event", ev).active() & b.active())[40:].any()


def test_two_events_far_apart_do_not_form_a_combination():
    T = 80
    a, b = np.zeros((T, 1), dtype=bool), np.zeros((T, 1), dtype=bool)
    a[10], b[15] = True, True                      # 5 Tage Abstand: gemeinsam aktuell
    a[50], b[70] = True, True                      # 20 Tage Abstand: nie gemeinsam
    cond = atom("a", "g1", "event", a).active() & atom("b", "g2", "event", b).active()
    assert np.flatnonzero(cond[:, 0]).tolist() == list(range(15, 20))


# ── Suche ──

def test_walk_visits_groups_once_and_skips_ladders():
    m = np.ones((5, 1), dtype=bool)
    atoms = [atom("a1", "g1", "state", m), atom("a2", "g1", "state", m), atom("b", "g2", "state", m), atom("c", "g3", "state", m),
             atom("l", "g4", "state", m, ladder=True)]
    seen: list[tuple[str, ...]] = []

    def visit(combo, cond):
        seen.append(tuple(atoms[i].key for i in combo))
        return True

    cb.walk(atoms, 3, visit)
    assert ("a1", "a2") not in seen and not any("l" in s for s in seen)
    assert ("a1", "b", "c") in seen and ("a2", "c") in seen and ("b", "c") in seen
    assert len(seen) == len(set(seen)) == 11       # 4 einzeln, 5 Paare (a·b, a·c je zweimal, b·c), 2 Dreier je a1/a2


def test_walk_stops_growing_where_a_combination_is_too_thin():
    m = np.ones((5, 1), dtype=bool)
    atoms = [atom("a", "g1", "state", m), atom("b", "g2", "state", m), atom("c", "g3", "state", m)]
    seen: list[tuple[str, ...]] = []

    def visit(combo, cond):
        keys = tuple(atoms[i].key for i in combo)
        seen.append(keys)
        return keys != ("a", "b")                  # a + b hat zu wenige Auslöser

    cb.walk(atoms, 3, visit)
    assert ("a", "b") in seen and ("a", "b", "c") not in seen and ("a", "c") in seen


def test_combination_condition_is_the_and_of_its_atoms():
    ev, st = np.zeros((40, 2), dtype=bool), np.zeros((40, 2), dtype=bool)
    ev[10, 0] = ev[10, 1] = True
    st[:, 0] = True                                  # nur Aktie 0 erfüllt den Zustand
    seen = {}
    cb.walk([atom("ev", "g1", "event", ev), atom("st", "g2", "state", st)], 2, lambda c, cond: seen.__setitem__(c, cond.copy()) or True)
    assert seen[(0, 1)][:, 0].any() and not seen[(0, 1)][:, 1].any()


# ── Bausteine ──

def empty_features(T: int, N: int) -> dict[str, np.ndarray]:
    F = {k: np.zeros((T, N), dtype=bool) for k in ("rsi_div_d", "rsi_div_w", "hole_d", "hole_w", "vh_s1_d", "vh_s1_w", "sweep_d", "sweep_w")}
    F.update({k: np.full((T, N), np.nan, dtype=np.float32) for k in
              ("sma50d_dist", "sma100d_dist", "sma200d_dist", "sma50w_dist", "sma100w_dist", "sma200w_dist", "sma200d_slope",
               "fv_m", "fv_m_n", "qh", "qh_n", "band_red_d", "band_red_w", "whale_d", "whale_w")})
    return F


def test_fair_value_gap_and_quality_thresholds():
    D = make_data(np.array([[70.0, 71.0, 70.0]]))
    F = empty_features(1, 3)
    F["fv_m"][:] = 100.0
    F["fv_m_n"][:] = np.array([[2, 2, 1]])
    # 30 % unter Fair Value heißt Kurs höchstens 70 % davon; zwei Methoden nötig
    assert cb.fair_value_gap(D, F, 30.0)[0].tolist() == [True, False, False]
    F["qh"][:], F["qh_n"][:] = np.array([[6.0, 5.0, 7.0]]), np.array([[7, 7, 4]])
    assert cb.quality_at_least(F, 6)[0].tolist() == [True, False, False]      # beim Dritten sind nur vier Kriterien beurteilbar


def test_sweep_variants_use_trend_and_band_on_the_sweep_day():
    T, N = 3, 4
    D = make_data(np.full((T, N), 10.0))
    F = empty_features(T, N)
    F["sweep_d"][1] = True
    F["sma200d_dist"][1] = np.array([-10, -10, 5, 5])         # Kurs unter / über dem 200-Tage-Schnitt
    F["sma200d_slope"][1] = np.array([-1, 1, 1, -1])           # Schnitt fällt / steigt
    F["band_red_d"][1] = np.array([0, 0, 1, np.nan])
    A = {a.key: a for a in cb.build_atoms(D, F)}
    assert A["sweep_d_down"].mat[1].tolist() == [True, False, False, False]      # unter fallendem Schnitt
    assert A["sweep_d_up"].mat[1].tolist() == [False, False, True, False]        # über steigendem Schnitt
    assert A["sweep_d_blue"].mat[1].tolist() == [True, True, False, False]
    assert A["sweep_d_red"].mat[1].tolist() == [False, False, True, False]       # ohne Bandwert weder blau noch rot
    assert A["sweep_d"].mat[1].all() and not A["sweep_w"].mat.any()


def test_sma_atom_is_any_of_three_averages():
    T = 2
    D = make_data(np.full((T, 3), 10.0))
    F = empty_features(T, 3)
    F["sma50w_dist"][1] = np.array([-55, -20, -20])
    F["sma100w_dist"][1] = np.array([-20, -45, -20])
    F["sma200w_dist"][1] = np.array([-20, -20, -20])
    A = {a.key: a for a in cb.build_atoms(D, F)}
    assert A["sma_w50"].mat[1].tolist() == [True, False, False]
    assert A["sma_w30"].mat[1].tolist() == [True, True, False]
    assert not A["sma_d50"].mat.any()


def test_new_history_series_match_the_screeners_own_numbers():
    cfg = config.load_config(None)
    cfg["vh"]["chip_bars"] = 10 ** 9
    df = demo.synth_prices(11, n=1700, crash=True, end="2025-06-27")
    h = signals.history(df, None, cfg)
    a = signals.analyse(df, None, cfg)
    c, wc = df["Close"].to_numpy(), to_weekly(df)["Close"].to_numpy()
    assert h["sma50d_dist"][-1] == pytest.approx(ind.pct_vs_sma(c, 50)) and h["sma200d_dist"][-1] == pytest.approx(ind.pct_vs_sma(c, 200))
    assert h["sma100w_dist"][-1] == pytest.approx(ind.pct_vs_sma(wc, 100))
    assert h["whale_d"][-1] == pytest.approx(a["whales_d"]) and h["whale_w"][-1] == pytest.approx(a["whales_w"])
    sma = ind.sma(c, 200)
    assert h["sma200d_slope"][-1] == pytest.approx((sma[-1] / sma[-21] - 1.0) * 100.0)
    assert (h["vh_s1_d"] <= h["hole_d"]).all() and h["hole_d"].any()          # S1 ist ein Hole in einem fallenden blauen Band
    off = signals.history(df, None, cfg, with_vh=False)
    assert np.isnan(off["whale_d"]).all() and not off["hole_d"].any()


def test_extra_series_can_be_switched_off_for_the_daily_run():
    cfg = config.load_config(None)
    df = demo.synth_prices(9, n=700, end="2021-12-31")
    z = {"dates": df.index.values.astype("datetime64[D]"), "tickers": np.array(["AAA"]), "splits": np.zeros((len(df), 1)),
         "dividends": np.zeros((len(df), 1)), **{k: df[c].to_numpy()[:, None] for k, c in
                                                  (("open", "Open"), ("high", "High"), ("low", "Low"), ("close", "Close"), ("volume", "Volume"))}}
    D = bt.from_arrays(z, {"AAA": "Industrials"})
    full = bt.build_features(D, {}, {}, cfg, with_ew=False)
    slim = bt.build_features(D, {}, {}, cfg, with_ew=False, extra=False)
    assert all(k in full for k in bt.EXTRA_EVENTS + bt.EXTRA_LEVELS) and not any(k in slim for k in bt.EXTRA_EVENTS + bt.EXTRA_LEVELS)
    for k in slim:                                    # die übrigen Reihen sind in beiden Fassungen gleich
        assert np.allclose(np.asarray(slim[k], dtype=float), np.asarray(full[k], dtype=float), equal_nan=True), k
    assert signals.history(df, None, cfg, with_ew=False, extra=False).keys() == signals.history(df, None, cfg, with_ew=False, extra=True).keys() - set(
        bt.EXTRA_EVENTS + bt.EXTRA_LEVELS)


# ── Mehrwert-Test ──

def test_covered_marks_parent_events_with_a_child_nearby():
    T = 1000
    tp, jp = np.array([100, 300, 100, 100]), np.array([0, 0, 1, 2])
    tc, jc = np.array([105, 95, 170]), np.array([0, 1, 2])         # Stock 2: 70 Tage später, über GAP hinaus
    assert cb.covered(tp, jp, tc, jc, T).tolist() == [True, False, True, False]
    assert not cb.covered(tp, jp, np.array([], dtype=int), np.array([], dtype=int), T).any()


def test_slope_t_separates_a_real_difference_from_noise():
    rng = np.random.default_rng(2)
    d = np.r_[np.ones(200), np.zeros(200)]
    g = np.arange(400)
    diff, t = cb.slope_t(rng.normal(0, 1, 400) + 2.0 * d, d, g)
    assert diff == pytest.approx(2.0, abs=0.3) and t > 8
    _, t0 = cb.slope_t(rng.normal(0, 1, 400), d, g)
    assert abs(t0) < 3
    assert cb.slope_t(rng.normal(0, 1, 400), d, np.zeros(400, dtype=int))[1] is None        # eine Gruppe: keine Aussage


def test_marginal_rewards_a_real_extra_atom_and_not_a_useless_one():
    rng = np.random.default_rng(4)
    T, N = 3000, 40
    X = rng.normal(0.0, 0.05, (T, N))
    tt, jj = rng.integers(100, T - 100, 400), rng.integers(0, N, 400)
    parent = (tt, jj)
    child = (tt[:150], jj[:150])
    useless = cb.marginal(X, T, 126, parent, child)
    assert abs(useless["diff"]) < 3 and abs(useless["t"]) < 3
    X[child[0], child[1]] += 0.30                  # mit dem zusätzlichen Baustein 30 Punkte mehr
    real = cb.marginal(X, T, 126, parent, child)
    assert real["diff"] == pytest.approx(30.0, abs=4) and real["t"] > 5 and real["n_with"] >= 140
    assert cb.marginal(X, T, 126, parent, (tt[:5], jj[:5])) is None                          # zu wenige Fälle


def test_adds_value_needs_every_atom_to_help():
    good = {"a": {"diff": 5.0, "t": 3.0}, "b": {"diff": 2.0, "t": 2.1}}
    assert cb.adds_value(good)
    assert not cb.adds_value({**good, "c": {"diff": 4.0, "t": 1.0}})          # c hilft nicht gesichert
    assert not cb.adds_value({**good, "c": {"diff": -1.0, "t": 3.0}})
    assert not cb.adds_value({**good, "c": None}) and not cb.adds_value({})


def phases_world(seed: int = 3, T: int = 4000, N: int = 30):
    """Je Aktie wiederholt sich eine Phase von 120 Tagen, in der der Zustand gilt (durchgehend wahr), mit 80 Tagen Pause."""
    rng = np.random.default_rng(seed)
    cond = np.zeros((T, N), dtype=bool)
    starts = np.arange(50, T - 200, 200)
    for s0 in starts:
        cond[s0:s0 + 120] = True
    return rng, cond, starts, rng.normal(0.0, 0.02, (T, N))


def test_episode_lift_compares_the_entry_day_with_the_rest_of_the_phase():
    rng, cond, starts, X = phases_world()
    T, N = X.shape
    tt = np.repeat(starts + 30, N)                      # Einstieg 30 Tage nach Beginn der Phase
    jj = np.tile(np.arange(N), len(starts))
    random_days = starts[:, None] + rng.integers(5, 110, (len(starts), N))
    plain = cb.episode_lift(X, cond, random_days.ravel(), jj, 126)
    assert abs(plain["lift"]) < 1.5 and abs(plain["t"]) < 3             # irgendein Tag der Phase: kein Vorsprung gegenüber der Phase
    X[tt, jj] += 0.25                                                    # der Einstiegstag ist wirklich besser als die übrigen Tage
    real = cb.episode_lift(X, cond, tt, jj, 126)
    assert real["lift"] == pytest.approx(25.0, abs=2.5) and real["t"] > 8 and real["n"] == len(tt)
    assert cb.episode_lift(X, cond, tt[:5], jj[:5], 126) is None         # zu wenige Fälle
    assert cb.episode_lift(X, np.zeros_like(cond), tt, jj, 126) is None  # Zustand gilt nie: nichts zu vergleichen


def test_a_later_entry_is_not_credited_to_the_extra_atom():
    """Wer erst spät in der Phase einsteigt, kauft näher am Tief. Der Vergleich mit den übrigen Phasentagen rechnet das heraus."""
    rng, cond, starts, X = phases_world(seed=8)
    T, N = X.shape
    day = np.arange(T)[:, None]
    phase_start = np.maximum.accumulate(np.where(cond & ~np.vstack([np.zeros((1, N), dtype=bool), cond[:-1]]), day, -1), axis=0)
    X = X + np.where(cond, 0.002 * (day - phase_start), 0.0)             # je später in der Phase, desto mehr Vorsprung (Tag 100 = +20 Punkte)
    late = np.repeat(starts + 100, N)
    jj = np.tile(np.arange(N), len(starts))
    assert X[late, jj].mean() > 0.15                                     # roh sieht der späte Einstieg glänzend aus
    ctl = cb.episode_lift(X, cond, late, jj, 126)
    assert ctl["lift"] < 12                                              # gegen die Phase gemessen bleibt davon nur ein Teil


def test_adds_value_needs_the_entry_control_when_state_and_event_mix():
    good = {"a": {"diff": 5.0, "t": 3.0}, "b": {"diff": 2.0, "t": 2.1}}
    assert cb.adds_value(good) and cb.adds_value(good, False)                     # False = trifft nicht zu (nur Zustände oder nur Ereignisse)
    assert cb.adds_value(good, {"lift": 8.0, "t": 2.5, "n": 40})
    assert not cb.adds_value(good, {"lift": -3.0, "t": -1.0, "n": 40})            # nur besser, weil später eingestiegen
    assert not cb.adds_value(good, {"lift": 8.0, "t": 1.2, "n": 40})
    assert not cb.adds_value(good, None)                                           # zu wenige Fälle für die Kontrolle


# ── Eine Welt mit eingebautem Effekt ──

def planted_world(seed: int = 5, T: int = 4800, N: int = 60):
    """Zufallskurse. Nach jedem »sweep_d« steigt die Aktie 126 Tage lang um 0,2 % mehr je Tag (rund 28 %). Alle anderen Bausteine sind Rauschen."""
    rng = np.random.default_rng(seed)
    ret = rng.normal(0.0003, 0.02, (T, N))
    event = rng.random((T, N)) < 0.004
    prev = np.vstack([np.zeros((1, N), dtype=int), event[:-1].astype(int)])
    cs = np.cumsum(prev, axis=0)
    lag = np.vstack([np.zeros((126, N), dtype=int), cs[:-126]])
    ret += 0.002 * ((cs - lag) > 0)
    D = make_data(50.0 * np.exp(np.cumsum(ret, axis=0)), start="2006-01-02")
    F = empty_features(T, N)
    F["sweep_d"] = event
    F["rsi_div_d"] = rng.random((T, N)) < 0.004
    F["hole_w"] = rng.random((T, N)) < 0.004
    block = np.repeat(rng.random((T // 100 + 1, N)) < 0.5, 100, axis=0)[:T]
    F["whale_d"] = np.where(block, 40.0, 60.0).astype(np.float32)
    return D, F


@pytest.fixture(scope="module")
def planted_report():
    D, F = planted_world()
    return cb.run_study(D, F, max_size=2, min_events=25, nulls=12)


def row_of(report: dict, *keys: str) -> dict:
    return next(r for r in report["rows"] if r["keys"] == list(keys))


def test_study_finds_the_planted_effect(planted_report):
    r = row_of(planted_report, "sweep_d")
    h = r["h"]["6 Monate"]
    assert h["n"] > 200 and h["excess"] > 15 and h["t"] > 5
    assert h["z"] > cb.Z_MIN and h["timing"] > 10 and r["robust"]["6 Monate"]
    assert h["excess"] > r["h"]["3 Monate"]["excess"] > r["h"]["1 Monat"]["excess"] > r["h"]["1 Woche"]["excess"] > 0      # baut sich über die Haltedauer auf


def test_study_does_not_reward_noise(planted_report):
    for key in ("div_d", "hole_w", "whale_d"):
        r = row_of(planted_report, key)
        assert not r["robust"]["6 Monate"] and not r["robust"]["12 Monate"], key
        assert abs(r["h"]["6 Monate"]["excess"]) < 5


def test_study_does_not_credit_a_useless_second_atom(planted_report):
    """sweep_d + Rauschen erbt den Vorteil des Sweeps, aber das Rauschen bringt nichts hinzu."""
    r = row_of(planted_report, "div_d", "sweep_d")
    assert r["h"]["6 Monate"]["excess"] > 10
    assert not r["adds"]["6 Monate"]
    assert r["marg"]["6 Monate"]["div_d"]["diff"] < 15 or r["marg"]["6 Monate"]["div_d"]["t"] < 2


def test_study_runs_the_entry_control_for_a_state_and_an_event(planted_report):
    r = row_of(planted_report, "sweep_d", "whale_d")
    ep = r["episode"]["6 Monate"]
    assert ep and ep["lift"] > 10 and ep["t"] > 3                          # der Sweep-Tag ist besser als andere Tage derselben Phase (so gebaut)
    assert not r["adds"]["6 Monate"]                                         # aber der Zustandsbaustein (Rauschen) bringt nichts, also kein Mehrwert
    assert row_of(planted_report, "div_d", "sweep_d")["episode"]["6 Monate"] is False      # zwei Ereignisse: Kontrolle trifft nicht zu


def test_shift_test_sees_few_chance_hits_but_many_real_ones(planted_report):
    nl = planted_report["null"]
    assert nl["real_hits"]["6 Monate"] >= 1 and nl["null_hits"]["6 Monate"] <= 3
    assert nl["tested"]["6 Monate"] > 5


def test_report_is_json_and_summary_renders(planted_report):
    D, _ = planted_world()
    planted_report = dict(planted_report, meta={"generated_at": "x", "n_tickers": 60, "n_atoms": len(planted_report["atoms"]),
                                                "n_rows": len(planted_report["rows"])})
    text = json.dumps(bt.clean(planted_report))
    assert "NaN" not in text
    assert "Kombinationsstudie" in cb.summary_markdown(bt.clean(planted_report))


def test_selection_test_picks_by_early_period_and_judges_by_late(planted_report):
    sel = planted_report["selection"]["6 Monate"]
    assert sel is not None and sel["k"] > 0
    assert sel["oos_excess"] >= sel["all_oos_excess"] > -10                     # die früh ausgewählten Kombinationen tragen auch später


def test_breakeven_is_the_share_of_missing_total_losses_that_would_erase_the_edge():
    """Vorsprung 24 Punkte bei 6 % Durchschnittsrendite: Fehlen 18,5 % der Fälle als Totalverlust, bleibt von 130 % nach Abzug nichts übrig."""
    D = make_data(np.full((2200, 1), 10.0), start="2006-01-02")
    tt = np.arange(40) * 50
    row = cb.horizon_row(D, np.full(40, 0.30), np.full(40, 0.24), tt, 126, cb.SPLIT, model=True)
    assert row["breakeven"] == pytest.approx(0.24 / (0.24 + 1.0 + 0.06) * 100.0)
    assert cb.horizon_row(D, np.full(40, 0.01), np.full(40, -0.02), tt, 126, cb.SPLIT, model=True)["breakeven"] is None     # kein Vorsprung, nichts zu retten
    assert "breakeven" not in cb.horizon_row(D, np.full(40, 0.3), np.full(40, 0.24), tt, 126, cb.SPLIT, model=False)


# ── Gekürzte Fassung für das Dashboard ──

@pytest.fixture(scope="module")
def full_report(planted_report):
    meta = {"generated_at": "x", "n_tickers": 60, "n_atoms": len(planted_report["atoms"]), "n_rows": len(planted_report["rows"]), "horizons": cb.HORIZONS}
    return bt.clean(dict(planted_report, meta=meta))


def test_uses_sma_recognises_the_depth_below_an_average():
    assert cb.uses_sma(["sma_d50", "hole_w"]) and cb.uses_sma(["l_sma200w_40"]) and cb.uses_sma(["sweep_d", "sma_w30"])
    assert not cb.uses_sma(["sweep_d"]) and not cb.uses_sma(["fv30", "q6"]) and not cb.uses_sma(["l_fv_30"])


def test_web_report_keeps_every_single_signal_and_only_the_best_combinations(full_report):
    w = cb.web_report(full_report, top=2)
    singles = [r["keys"] for r in full_report["rows"] if r["size"] == 1]
    assert [r["keys"] for r in w["rows"] if r["size"] == 1] == singles
    combos = [r for r in w["rows"] if r["size"] >= 2]
    assert 0 < len(combos) <= 2 * len(cb.KEY_HORIZONS) + 2 and len(combos) < sum(1 for r in full_report["rows"] if r["size"] >= 2)
    best = max((r for r in full_report["rows"] if r["size"] >= 2 and r["h"]["6 Monate"]["n"] >= cb.MIN_N), key=lambda r: r["h"]["6 Monate"]["z"])
    assert best["keys"] in [r["keys"] for r in combos]


def test_web_report_always_keeps_a_combination_that_adds_value(full_report):
    rows = [dict(r) for r in full_report["rows"]]
    rated = [r for r in rows if r["size"] >= 2 and r["h"]["12 Monate"]["n"] >= cb.MIN_N and r["h"]["12 Monate"]["z"] is not None]
    weak = min(rated, key=lambda r: r["h"]["12 Monate"]["z"])
    assert len(rated) >= 2 and weak is not max(rated, key=lambda r: r["h"]["12 Monate"]["z"])
    weak["robust"] = dict(weak["robust"], **{"12 Monate": True})
    weak["adds"] = dict(weak["adds"], **{"12 Monate": True})
    w = cb.web_report(dict(full_report, rows=rows), top=1)
    assert weak["keys"] in [r["keys"] for r in w["rows"]]
    assert w["summary"]["12 Monate"]["adds"] == [weak["keys"]]


def test_web_report_gives_details_only_for_the_holding_periods_that_matter(full_report):
    w = cb.web_report(full_report)
    r = next(r for r in w["rows"] if r["keys"] == ["sweep_d"])
    assert {"periods", "calm", "oos"} <= set(r["h"]["6 Monate"]) and {"periods", "calm", "oos"} <= set(r["h"]["12 Monate"])
    for label in ("1 Woche", "3 Monate", "24 Monate"):
        assert "periods" not in r["h"][label] and "excess" in r["h"][label] and "timing" in r["h"][label]
    assert set(r["robust"]) == set(cb.KEY_HORIZONS) and r["sma"] is False


def test_web_report_is_rounded_small_and_free_of_nan(full_report):
    w = cb.web_report(full_report)
    text = json.dumps(bt.clean(w), ensure_ascii=False, separators=(",", ":"))
    assert "NaN" not in text and "Infinity" not in text
    assert len(text) < 0.5 * len(json.dumps(full_report, separators=(",", ":")))

    def walk(x):
        if isinstance(x, float):
            assert x == round(x, 1), x
        elif isinstance(x, dict):
            [walk(v) for v in x.values()]
        elif isinstance(x, list):
            [walk(v) for v in x]
    walk(w["rows"]), walk(w["null"])
    assert "selection" not in w and w["meta"]["n_tickers"] == 60


def test_web_summary_counts_come_from_the_rows(full_report):
    s = cb.web_report(full_report)["summary"]
    for label in cb.KEY_HORIZONS:
        rob = [r for r in full_report["rows"] if r["robust"].get(label)]
        assert s[label]["robust"] == len(rob) and s[label]["robust_combos"] == sum(1 for r in rob if r["size"] >= 2)
        assert s[label]["robust_singles"] + s[label]["robust_combos"] == s[label]["robust"]
        assert s[label]["robust_combos_without_sma"] == s[label]["robust_combos"]               # die Testwelt kennt keinen SMA-Baustein
        assert s[label]["tested"] == full_report["null"]["tested"][label] and s[label]["null_hits"] == round(full_report["null"]["null_hits"][label], 1)


def synthetic_row(keys: list[str], n: int, excess: float, z: float, t: float = 4.0) -> dict:
    h = {label: {"n": n, "ret": 1.0, "excess": excess, "excess_median": 0.0, "win": 50.0, "t": t, "z": z, "timing": 1.0, "p10": -1.0, "periods": [], "calm": None, "oos": None}
         for label in cb.HORIZONS}
    return {"keys": keys, "label": " + ".join(keys), "size": len(keys), "ladder": False, "start": "2006-01-01", "n": n, "h": h, "marg": {},
            "episode": {}, "robust": {k: False for k in cb.KEY_HORIZONS}, "adds": {k: False for k in cb.KEY_HORIZONS}}


def test_web_report_lists_combinations_with_identical_cases_once():
    """Hole »entsteht« und Hole im blauen Band treffen oft dieselben Tage: Dieselben Fälle und Zahlen sind eine Zeile, die Zahl der gleichen steht dabei."""
    rows = [synthetic_row(["sma_d50"], 100, 50.0, 5.0),
            synthetic_row(["sma_d50", "hole_w", "whale_d"], 54, 84.6, 9.7), synthetic_row(["sma_d50", "hole_w"], 54, 84.6, 9.7), synthetic_row(["sma_d50", "s1_w"], 54, 84.6, 9.7),
            synthetic_row(["sma_d50", "div_w"], 70, 40.0, 3.0), synthetic_row(["sma_d50", "sweep_d"], 60, 30.0, 2.0)]
    report = {"rows": rows, "meta": {}, "atoms": [], "null": {}, "selection": {}}
    w = cb.web_report(report, top=2)
    combos = {tuple(r["keys"]): r for r in w["rows"] if r["size"] >= 2}
    assert set(combos) == {("sma_d50", "hole_w"), ("sma_d50", "div_w")}                         # das kürzere Paar bleibt, die zwei Gleichen und die Nummer drei fallen weg
    assert combos[("sma_d50", "hole_w")]["same"] == {"6 Monate": 2, "12 Monate": 2} and combos[("sma_d50", "div_w")]["same"] == {}
