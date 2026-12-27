"""Die geprüften Strategien: feste Liste, Urteil und Bericht.

Die Liste enthält auch die Regeln, die durchfallen. Der tägliche Lauf nutzt dieselben Funktionen für die
Kandidaten (candidates.py): Was im Backtest geprüft wurde, ist genau die Regel, nach der ausgewählt wird.
"""
from __future__ import annotations

import logging
import time
from typing import Any

import numpy as np
import pandas as pd

from . import backtest as bt
from . import signals

log = logging.getLogger("screener.strategies")

DAILY_EVENTS = ["vh_s1_d", "vh_step_d", "vh_up_d", "sweep_d", "rsi_div_d", "capit_d"]
WEEKLY_EVENTS = ["vh_s1_w", "vh_step_w", "vh_up_w", "sweep_w", "rsi_div_w", "capit_w"]
PANIC_DD = -20.0            # Marktpanik: Die Durchschnittsaktie steht so viele Prozent unter ihrem 1-Jahres-Hoch
QUALITY_MIN = 5             # von 7 historischen Kriterien
FUND_START = "2013-01-01"   # ab hier liegen für fast alle Firmen genug gemeldete Jahre vor
FV_GAP = 30.0               # »mindestens so viele Prozent unter dem Fair Value« bei der Regel am 200-Wochen-Schnitt

VERDICTS = {
    "gestuetzt": "Supported",
    "hinweis": "Indication",
    "marktrisiko": "Market risk only",
    "kein_vorteil": "No edge",
    "schadet": "Worse",
    "zu_wenig": "Too few cases",
}
FEED = ("gestuetzt", "hinweis")     # diese Urteile liefern Kandidaten
FEED_MIN_EXCESS = 2.0                # … wenn der Vorteil je Kauf mindestens so viele Prozentpunkte beträgt, auch nach Abzug des Marktrisikos


def market_state(D: bt.Data, cols: np.ndarray | None = None) -> np.ndarray:
    """Je Tag: Wie viel Prozent steht die Durchschnittsaktie unter ihrem 1-Jahres-Hoch?

    `cols` wählt die Aktien, die zählen. Die Schwelle für »Panik« stammt aus dem Backtest am S&P 500; der tägliche
    Lauf über die weltweite Liste misst die Marktlage deshalb weiter an dessen Mitgliedern.
    """
    close, member = (D.Cff, D.member) if cols is None else (D.Cff[:, cols], D.member[:, cols])
    hi = pd.DataFrame(close).rolling(252, min_periods=60).max().to_numpy()
    with np.errstate(invalid="ignore", divide="ignore"):
        dd = np.where(member, (close / hi - 1.0) * 100.0, np.nan)
    import warnings
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", category=RuntimeWarning)
        return np.nanmean(dd, axis=1)


def context(D: bt.Data, F: dict[str, np.ndarray], cfg: dict, market_cols: np.ndarray | None = None) -> dict[str, np.ndarray]:
    """Abgeleitete Größen, die mehrere Strategien brauchen."""
    sc = cfg["signals"]
    thr = -float(sc["below_sma_pct"])
    d200, d50, d100 = F["sma200w_dist"], F["sma50w_dist"], F["sma100d_dist"]
    with np.errstate(invalid="ignore", divide="ignore"):
        ups = (F["fv_m"] / D.C - 1.0) * 100.0
        qh, qn = F["qh"], F["qh_n"]
        q5, q6 = (qh >= QUALITY_MIN) & (qn >= 5), (qh >= QUALITY_MIN + 1) & (qn >= 5)
        rd, rw = int(sc["recent_days"]), int(sc["recent_weeks"]) * 5
        act = sum(bt.recent(F[k], rd).astype(np.int8) for k in DAILY_EVENTS) + sum(bt.recent(F[k], rw).astype(np.int8) for k in WEEKLY_EVENTS)
        act = act + (F["rsi_w"] < float(sc["rsi_w_oversold"])).astype(np.int8) + (d200 <= thr).astype(np.int8) \
            + (d50 <= thr).astype(np.int8) + (d100 <= thr).astype(np.int8)
        any50 = (d200 <= thr) | (d50 <= thr) | (d100 <= thr)
        near200 = d200 <= float(sc["near_sma_pct"])         # nahe oder unter dem 200-Wochen-Schnitt (ohne Schnitt: falsch)
    dd_avg = market_state(D, market_cols)
    return {"ups": ups, "q5": q5, "q6": q6, "act": act, "any50": any50, "near200": near200, "d200": d200, "d50": d50, "d100": d100,
            "rank_q": np.nan_to_num(qh, nan=0.0) * 1000.0 + np.clip(np.nan_to_num(ups, nan=0.0), -100, 300),
            "deep": -np.nan_to_num(d200, nan=0.0), "dd_avg": dd_avg, "panic": dd_avg <= PANIC_DD, "thr": thr}


def build(D: bt.Data, F: dict[str, np.ndarray], cfg: dict, control: bool = True,
          market_cols: np.ndarray | None = None) -> tuple[list[bt.Strategy], dict[str, np.ndarray]]:
    """Die feste Strategieliste. Reihenfolge = Reihenfolge im Bericht."""
    X = context(D, F, cfg, market_cols)
    S = bt.Strategy
    d200, d100, q5, q6, ups = X["d200"], X["d100"], X["q5"], X["q6"], X["ups"]
    pct = abs(int(X["thr"]))
    caps = F["capit_d"] | F["capit_w"]
    vh = {"vh": True, "group": "VH system"}
    A200, A50, A100 = ("200-week average", d200), ("50-week average", X["d50"]), ("100-day average", d100)
    sc = cfg["signals"]
    near, rd, rw = float(sc["near_sma_pct"]), int(sc["recent_days"]), int(sc["recent_weeks"])
    with np.errstate(invalid="ignore"):
        two = F["fv_m_n"] >= 2
        # 30 % unter dem Fair Value heißt: Kurs höchstens 70 % davon, also Fair Value / Kurs − 1 ≥ 43 % (wie fair_value_gap in combos.py)
        near_value = X["near200"] & (ups >= 100.0 / (1.0 - FV_GAP / 100.0) - 100.0) & two
        # Der Abstand zum Wochen-Schnitt ändert sich nur zum Wochenschluss: Ein Sweep mitten in der Woche trifft noch den Stand der Vorwoche.
        # Deshalb zählt ein Sweep, der »kürzlich« war (wie bei den Signalen im Screener), und die Aktie ist nahe am Schnitt, sobald beides gilt.
        # Gekauft wird am ersten Tag, an dem beides gilt (steigende Flanke): Ein zweiter Sweep wenige Tage später bleibt derselbe Anlass.
        near_sweep = bt.starts(X["near200"] & (bt.recent(F["sweep_d"], rd) | bt.recent(F["sweep_w"], rw * 5)), 1)
        L = [
            S("sw_ladder_d", "VH ladder (daily)", "swing",
              "Buy at the S1 signal with 30% of the position, add at S2, S3 and S4 (25/25/20%). Sell as soon as the price closes below "
              "the hole or the band turns to falling.",
              F["vh_s1_d"], exit=F["stop_d"] | F["flipdn_d"], adds=[(F["vh_s2_d"], .25), (F["vh_s3_d"], .25), (F["vh_s4_d"], .20)],
              first_weight=.30, max_hold=250, info={**vh, "hold": "until the sell signal"}),
            S("sw_s1_d", "S1 signal (daily)", "swing", "Buy at the S1 signal on the daily chart, sell after 3 months. No stop.",
              F["vh_s1_d"], max_hold=63, info={**vh, "hold": "3 months"}),
            S("sw_div_d", "RSI divergence (daily)", "swing", "Buy at a bullish RSI divergence on the daily chart, sell after 3 months.",
              F["rsi_div_d"], max_hold=63, info={"hold": "3 months", "group": "RSI"}),
            S("sw_capit", "Capitulation volume", "swing",
              "Buy after a new low on exceptionally high volume (day or week), sell after 3 months.",
              caps, max_hold=63, info={"hold": "3 months", "group": "Volume"}),
            S("sw_capit_panic", "Capitulation volume during a market panic", "swing",
              f"As above, but only on days when the average stock is at least {abs(int(PANIC_DD))}% below its 1-year high.",
              caps & X["panic"][:, None], max_hold=63, info={"hold": "3 months", "group": "Volume"}),
            S("sw_cluster", "Five signals at once", "swing",
              "Buy as soon as at least 5 of the 16 screener signals are active at the same time, sell after 3 months.",
              bt.starts(X["act"] >= 5, 20), max_hold=63, info={"vh": True, "hold": "3 months", "group": "Combination"}),
            S("lt_ladder_w", "VH ladder (weekly)", "lang",
              "Like the daily VH ladder, but with the signals of the weekly candles.",
              F["vh_s1_w"], exit=F["stop_w"] | F["flipdn_w"], adds=[(F["vh_s2_w"], .25), (F["vh_s3_w"], .25), (F["vh_s4_w"], .20)],
              first_weight=.30, max_hold=750, info={**vh, "hold": "until the sell signal"}),
            S("lt_s1w_q", "S1 signal (weekly) in quality stocks", "lang",
              f"Buy at the S1 signal on the weekly chart if at least {QUALITY_MIN} of the 7 historical quality criteria are met. "
              "Sell on a close below the hole, after 18 months at the latest.",
              F["vh_s1_w"] & q5, exit=F["stop_w"], max_hold=378, start=FUND_START, rank=X["rank_q"], info={**vh, "hold": "up to 18 months"}),
            S("lt_rsi_w", "Weekly RSI below 30", "lang", "Buy as soon as the weekly RSI falls below 30, sell after 12 months.",
              bt.starts(F["rsi_w"] < float(cfg["signals"]["rsi_w_oversold"]), 20), max_hold=252, info={"hold": "12 months", "group": "RSI"}),
            S("lt_div_w", "RSI divergence (weekly)", "lang",
              "Buy at a bullish RSI divergence on the weekly chart: the price falls to a lower low than before while the weekly RSI "
              "stays above its previous low. The signal is confirmed three weeks after the second low. Sell after 6 months.",
              F["rsi_div_w"], max_hold=126, rank=-np.nan_to_num(F["rsi_w"], nan=100.0), info={"hold": "6 months", "group": "RSI"}),
            S("lt_crash100", "30% below the 100-day average", "lang",
              "Buy as soon as the price closes at least 30% below its 100-day average, sell after 6 months.",
              bt.starts(d100 <= -30, 60), max_hold=126, rank=-np.nan_to_num(d100, nan=0.0),
              info={"hold": "6 months", "group": "Averages", "dists": [A100], "trigger": -30.0}),
            S("lt_any50", f"{pct}% below an average", "lang",
              f"Buy as soon as the price is at least {pct}% below the 200-week, 50-week or 100-day average, sell after 12 months.",
              bt.starts(X["any50"], 60), max_hold=252, rank=X["deep"],
              info={"hold": "12 months", "group": "Averages", "dists": [A200, A50, A100], "trigger": X["thr"]}),
            S("lt_200w40", "40% below the 200-week average", "lang",
              "Buy as soon as the price is at least 40% below its 200-week average, sell after 12 months.",
              bt.starts(d200 <= -40, 60), max_hold=252, rank=X["deep"],
              info={"hold": "12 months", "group": "Averages", "dists": [A200], "trigger": -40.0}),
            S("lt_200w30_q", "Quality, 30% below the 200-week average", "lang",
              f"Buy as soon as the price is at least 30% below its 200-week average and at least {QUALITY_MIN} of the 7 historical "
              "quality criteria are met. Sell after 12 months.",
              bt.starts(d200 <= -30, 60) & q5, max_hold=252, start=FUND_START, rank=X["rank_q"],
              info={"hold": "12 months", "group": "Averages", "dists": [A200], "trigger": -30.0, "need": q5}),
            S("lt_value", "50% below its own fair value", "lang",
              "Buy as soon as the price is at least 50% below the fair value from historical multiples (at least two methods). "
              "Sell when the fair value is reached, after 24 months at the latest.",
              bt.starts((ups >= 100) & two, 60), exit=(ups <= 0), max_hold=504, start=FUND_START, rank=ups, info={"hold": "up to 24 months", "group": "Valuation"}),
            S("lt_quality_value", "Quality, 25% below fair value", "lang",
              f"Buy as soon as at least {QUALITY_MIN + 1} of the 7 quality criteria are met and the price is at least 25% below fair value. "
              "Sell when the fair value is reached, after 24 months at the latest.",
              bt.starts(q6 & (ups >= 100 / 3) & two, 60), exit=(ups <= 0), max_hold=504, start=FUND_START, rank=ups,
              info={"hold": "up to 24 months", "group": "Valuation"}),
            S("lt_200w_value", f"Near the 200-week average, {FV_GAP:g}% below fair value", "lang",
              f"Buy as soon as the price is no more than {near:g}% above its 200-week average, or below it, and at least {FV_GAP:g}% below the "
              "fair value from historical multiples (at least two methods). Sell when the fair value is reached, after 24 months at the latest.",
              bt.starts(near_value, 60), exit=(ups <= 0), max_hold=504, start=FUND_START, rank=ups,
              info={"hold": "up to 24 months", "group": "Averages", "dists": [A200], "state": near_value}),
            S("lt_200w_sweep", "Near the 200-week average with a downward sweep", "lang",
              f"Buy if the price is no more than {near:g}% above its 200-week average, or below it, and there was a downward liquidity sweep in the last "
              f"{rd} trading days ({rw} weeks for weekly candles): the price dips below an earlier swing low and closes above it again. "
              "Sell after 12 months.",
              near_sweep, max_hold=252, rank=X["deep"], info={**vh, "hold": "12 months", "group": "Averages", "dists": [A200]}),
            S("lt_quality", "Quality alone", "lang",
              f"Buy as soon as at least {QUALITY_MIN + 1} of the 7 historical quality criteria are met. Sell when fewer than {QUALITY_MIN} are.",
              bt.starts(q6, 20), exit=(F["qh"] < QUALITY_MIN), max_hold=100000, start=FUND_START, rank=X["rank_q"],
              info={"hold": "as long as quality holds", "group": "Quality",
                    "note": "The comparison is unfair to quality: weak companies that went under are missing from the list. What remains are those that recovered."}),
        ]
    L += elliott_rules(D, F, cfg)
    if control:
        rng = np.random.default_rng(7)
        L.append(S("ctl_random", "Control: random purchases", "kontrolle",
                   "Random purchases, sell after 6 months. Has to land on the average, otherwise the test is wrong.",
                   rng.random(D.C.shape) < 0.002, max_hold=126, info={"hold": "6 months", "group": "Control"}))
    return L, X


def elliott_rules(D: bt.Data, F: dict[str, np.ndarray], cfg: dict) -> list[bt.Strategy]:
    """Regeln aus dem Modul »Elliott-Wellen und Fibonacci« des TradingView-Indikators, auf Wochenkerzen.

    Geprüft wird, was der Indikator zum jeweiligen Wochenschluss anzeigte: bestätigte Wendepunkte plus das vorläufige
    Ende. Große Zählung = Wendepunkte mit 13 Wochen Abstand, kleine = 5 Wochen (Standard des Indikators).
    """
    S = bt.Strategy
    ec = {**{"len_l": 13, "len_s": 5}, **(cfg.get("elliott") or {})}
    zero = np.zeros(D.C.shape, dtype=bool)

    def ev(key: str) -> np.ndarray:
        return F[key] if key in F else zero

    out: list[bt.Strategy] = []
    for deg, n, kind, hold, days, label in (("l", int(ec["len_l"]), "lang", "6 months", 126, "large count"),
                                            ("s", int(ec["len_s"]), "swing", "3 months", 63, "small count")):
        sfx = "" if deg == "l" else "_s"
        info = {"hold": hold, "group": "Elliott waves", "ew": True}
        base = f"{label[0].upper()}{label[1:]} of the indicator (turning points {n} weeks apart)"
        out += [
            S(f"ew_w3{sfx}", f"Elliott: wave 3 confirmed ({label})", kind,
              f"{base}: buy as soon as it shows a wave 3 in an upward impulse, meaning the price rises above the high of wave 1 "
              f"after a higher low. Sell after {hold}.", ev(f"ew3_{deg}"), max_hold=days,
              info={**info, "note": "The comparison is slightly unfair to buying into rising prices: the list only contains companies still in "
                                    "the index today, and among them those that had fallen recovered most strongly."}),
            S(f"ew_w4{sfx}", f"Elliott: pullback in wave 4 ({label})", kind,
              f"{base}: buy as soon as wave 4 is under way and the price has given back at least 38.2% of wave 3 at the weekly close "
              f"without falling below the high of wave 1. Sell after {hold}.", ev(f"ew4_{deg}"), max_hold=days, info=info),
            S(f"ew_w4_sys{sfx}", f"Elliott: wave 4 with target and stop ({label})", kind,
              f"{base}: buy as with the pullback in wave 4. Sell at the high of wave 3 (target) or on a close below the high of "
              f"wave 1 (count invalid), after {'12' if deg == 'l' else '6'} months at the latest.",
              ev(f"ew4_{deg}"), target=F.get(f"ew4_{deg}_tgt"), floor=F.get(f"ew4_{deg}_inv"), max_hold=2 * days,
              info={**info, "hold": "until target or stop"}),
            S(f"ew_abc{sfx}", f"Elliott: A-B-C correction at its target ({label})", kind,
              f"{base}: buy as soon as wave C of the correction after a completed upward impulse is as long as wave A "
              f"and stays above the start of the impulse. Sell after {hold}.", ev(f"ewc_{deg}"), max_hold=days, info=info),
            S(f"ew_dn5{sfx}", f"Elliott: downward impulse at its target ({label})", kind,
              f"{base}: buy as soon as wave 5 of a downward impulse is as long as wave 1. The theory then expects a "
              f"countermove. Sell after {hold}.", ev(f"ewd_{deg}"), max_hold=days, info=info),
        ]
    fib = {"hold": "6 months", "group": "Fibonacci", "ew": True}
    out += [
        S("fib_50", "Fibonacci: 50% retracement", "lang",
          "Buy as soon as the price has given back at least 50% of the last major upward leg at the weekly close "
          "(the leg the indicator uses for its Fibonacci levels). Sell after 6 months.", ev("fib50"), max_hold=126, info=fib),
        S("fib_618", "Fibonacci: 61.8% retracement", "lang",
          "As above, but only once at least 61.8% has been given back. Sell after 6 months.", ev("fib62"), max_hold=126, info=fib),
    ]
    return out


def verdict(rep: dict[str, Any]) -> dict[str, Any]:
    """Mechanisches Urteil aus dem Abstand je Kauf zur Durchschnittsaktie über dieselben Tage.

    Gestützt: Abstand positiv, statistisch auffällig, in jedem Zeitabschnitt positiv, und das bleibt so,
              wenn man das Mitschwingen mit dem Markt herausrechnet (alpha).
    Hinweis:  Abstand positiv und in jedem Zeitabschnitt positiv, alpha positiv, aber nicht gesichert.
    Nur Marktrisiko: Der Abstand verschwindet, sobald das höhere Marktrisiko herausgerechnet ist.
    """
    tr = rep.get("trades") or {}
    x, t, alpha, alpha_t = tr.get("excess"), tr.get("t"), tr.get("alpha"), tr.get("alpha_t")
    periods = [p for p in tr.get("periods", []) if p["n"] >= 20 and p["excess"] is not None]
    steady = all(p["excess"] > 0 for p in periods)
    if rep["n_trades"] < 30 or x is None or t is None:
        code = "zu_wenig"
    elif x < 0 and t <= -2:
        code = "schadet"
    elif x > 0 and t >= 1.5 and steady:
        if alpha is not None and alpha <= 0:
            code = "marktrisiko"
        elif t >= 2 and len(periods) >= 2 and alpha_t is not None and alpha_t >= 2:
            code = "gestuetzt"
        else:
            code = "hinweis"
    else:
        code = "kein_vorteil"
    feeds = (code in FEED and x is not None and x >= FEED_MIN_EXCESS and alpha is not None and alpha >= FEED_MIN_EXCESS
             and rep.get("kind") != "kontrolle")
    return {"code": code, "label": VERDICTS[code], "feeds": bool(feeds)}


def shift(mask: np.ndarray, days: int) -> np.ndarray:
    out = np.zeros_like(mask)
    out[days:] = mask[:-days]
    return out


def stress(st: bt.Strategy, D: bt.Data, rep: dict[str, Any]) -> dict[str, Any]:
    """Belastungsproben für Regeln, die Kandidaten liefern."""
    import dataclasses

    out: dict[str, Any] = {"delay": []}
    for days in (5, 10):
        late = dataclasses.replace(st, entry=shift(st.entry, days))
        r = bt.strategy_report(late, D, bt.simulate(late, D))
        tr = r.get("trades") or {}
        out["delay"].append({"days": days, "excess": tr.get("excess"), "t": tr.get("t"), "alpha": tr.get("alpha"), "n": r["n_trades"]})
    tr = rep.get("trades") or {}
    x, b = tr.get("excess"), tr.get("bench")
    if x is not None and b is not None and x > 0:
        # Fehlende Totalverluste: Jeder brächte −100 % statt der Rendite des Durchschnitts.
        out["breakeven_loss_share"] = x / (x + 100.0 + b) * 100.0
    return out


def signal_study(D: bt.Data, F: dict[str, np.ndarray], X: dict[str, np.ndarray], cfg: dict) -> dict[str, Any]:
    """Was geschah nach jedem der 16 Screener-Signale, und wie hängt das vom Abstand zum Durchschnitt ab?"""
    import warnings

    fwd = {label: bt.forward_returns(D, h) for label, h in bt.HORIZONS.items()}
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", category=RuntimeWarning)
        bench = {label: np.nanmean(np.where(D.member, m, np.nan), axis=1) for label, m in fwd.items()}
    sc = cfg["signals"]
    with np.errstate(invalid="ignore"):
        state = {"rsi_w_os": bt.starts(F["rsi_w"] < float(sc["rsi_w_oversold"]), 20), "u_sma200w": bt.starts(X["d200"] <= X["thr"], 60),
                 "u_sma50w": bt.starts(X["d50"] <= X["thr"], 60), "u_sma100d": bt.starts(X["d100"] <= X["thr"], 60)}
        rows = []
        for s in signals.signal_list(cfg):
            mask = state.get(s["code"], F.get(s["code"]))
            res = bt.event_study(D, mask, fwd, bench)
            rows.append({"code": s["code"], "label": s["label"], "group": s["group"], **res})
        for code, label, group in EW_SIGNALS:           # dieselbe Auswertung für die Ereignisse aus Elliott-Zählung und Fibonacci
            if code in F:
                rows.append({"code": code, "label": label, "group": group, **bt.event_study(D, F[code], fwd, bench)})
        levels = []
        for name, key in (("200-week average", "d200"), ("50-week average", "d50"), ("100-day average", "d100")):
            for thr in (20, 30, 40, 50):
                res = bt.event_study(D, bt.starts(X[key] <= -thr, 60), fwd, bench)
                levels.append({"avg": name, "pct": thr, **res})
    return {"signals": rows, "levels": levels}


EW_SIGNALS = [
    ("ew3_l", "Elliott: wave 3 confirmed, large count", "Elliott waves"),
    ("ew4_l", "Elliott: pullback in wave 4, large count", "Elliott waves"),
    ("ewc_l", "Elliott: A-B-C correction at its target, large count", "Elliott waves"),
    ("ewd_l", "Elliott: downward impulse at its target, large count", "Elliott waves"),
    ("ew3_s", "Elliott: wave 3 confirmed, small count", "Elliott waves"),
    ("ew4_s", "Elliott: pullback in wave 4, small count", "Elliott waves"),
    ("ewc_s", "Elliott: A-B-C correction at its target, small count", "Elliott waves"),
    ("ewd_s", "Elliott: downward impulse at its target, small count", "Elliott waves"),
    ("fib50", "Fibonacci: 50% retracement", "Fibonacci"),
    ("fib62", "Fibonacci: 61.8% retracement", "Fibonacci"),
]
VH_KEYS = ("sw_ladder_d", "sw_s1_d", "lt_ladder_w", "lt_s1w_q")


def vh_cross_check(D: bt.Data, F: dict[str, np.ndarray], yahoo: dict, cfg: dict) -> list[dict[str, Any]]:
    """Gegenprobe: Ändert eine andere Hole-Erkennung das Ergebnis der VH-Regeln?"""
    import copy

    out = []
    for mode in ("time", "climax", "squeeze"):
        if mode == cfg["vh"]["mode"]:
            Fm, cm = F, cfg
        else:
            cm = copy.deepcopy(cfg)
            cm["vh"]["mode"] = mode
            Fm = bt.build_features(D, {}, yahoo, cm, with_ew=False, extra=False)  # nur VH-Signale, die Bilanzgrößen bleiben dieselben
            for k in ("qh", "qh_n", "fv_m", "fv_m_n"):
                Fm[k] = F[k]
        L, _ = build(D, Fm, cm, control=False)
        row: dict[str, Any] = {"mode": mode, "used": mode == cfg["vh"]["mode"], "strategies": []}
        for st in L:
            if st.key in VH_KEYS:
                rep = bt.strategy_report(st, D, bt.simulate(st, D))
                tr = rep.get("trades") or {}
                row["strategies"].append({"key": st.key, "name": st.name, "n": rep["n_trades"], "excess": tr.get("excess"), "t": tr.get("t"),
                                          "alpha": tr.get("alpha"), "win": tr.get("win"), "cagr": rep["stats"].get("cagr")})
        out.append(row)
        log.info("Gegenprobe %s: %s", mode, ", ".join(f"{x['key']} {x['excess']:+.1f}" for x in row["strategies"]))
    return out


def run_all(D: bt.Data, F: dict[str, np.ndarray], cfg: dict) -> dict[str, Any]:
    t0 = time.time()
    L, X = build(D, F, cfg)
    reports = []
    for st in L:
        rep = bt.strategy_report(st, D, bt.simulate(st, D))
        rep["hold"], rep["group"], rep["vh"] = st.info.get("hold", ""), st.info.get("group", ""), bool(st.info.get("vh"))
        rep["ew"] = bool(st.info.get("ew"))
        if st.info.get("note"):
            rep["note"] = st.info["note"]
        rep["verdict"] = verdict(rep)
        if rep["verdict"]["feeds"]:
            rep["stress"] = stress(st, D, rep)
        reports.append(rep)
        tr = rep.get("trades") or {}
        log.info("%-16s %-12s CAGR %5.1f  Käufe %5d  Abstand %+6.1f (t %s)  alpha %+6.1f (t %s)  beta %s", st.key, rep["verdict"]["code"],
                 rep["stats"].get("cagr", float("nan")), rep["n_trades"], tr.get("excess") or 0.0, "–" if tr.get("t") is None else f"{tr['t']:.1f}",
                 tr.get("alpha") or 0.0, "–" if tr.get("alpha_t") is None else f"{tr['alpha_t']:.1f}", "–" if tr.get("beta") is None else f"{tr['beta']:.2f}")
    study = signal_study(D, F, X, cfg)
    starts = sorted({r["start"] for r in reports})
    bench = {s: bt.bench_curves(D, s) for s in starts}
    log.info("Strategien gerechnet in %.0f s", time.time() - t0)
    return {
        "meta": {"cost_pct": 0.15, "max_pos": 20, "start": min(starts), "n_strategies": len([r for r in reports if r["kind"] != "kontrolle"]),
                 "n_signals": len(study["signals"]), "n_levels": len(study["levels"]), "panic_dd": PANIC_DD,
                 "feed_rule": {"verdicts": list(FEED), "min_excess": FEED_MIN_EXCESS},
                 "periods": [p[0] for p in bt.PERIODS], "horizons": list(bt.HORIZONS)},
        "bench": bench,
        "strategies": reports,
        "signals": study["signals"],
        "levels": study["levels"],
    }
