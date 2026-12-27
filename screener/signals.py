"""Technische Auswertung einer Aktie: alle Signale auf Tages-, Wochen- und Monatsbasis."""
from __future__ import annotations

import math
from typing import Any

import numpy as np
import pandas as pd

from . import elliott
from . import indicators as ind
from . import vh
from .prices import to_monthly, to_weekly

NAN = float("nan")

# Code, Bezeichnung, Gruppe. Reihenfolge = Reihenfolge im Dashboard.
SIGNALS: list[tuple[str, str, str]] = [
    ("vh_s1_w", "Hole in the falling blue band (S1), weekly", "VH system"),
    ("vh_step_w", "Ladder step S2–S4, weekly", "VH system"),
    ("vh_up_w", "Close above the hole, weekly", "VH system"),
    ("sweep_w", "Sweep below a low, weekly", "VH system"),
    ("vh_s1_d", "Hole in the falling blue band (S1), daily", "VH system"),
    ("vh_step_d", "Ladder step S2–S4, daily", "VH system"),
    ("vh_up_d", "Close above the hole, daily", "VH system"),
    ("sweep_d", "Sweep below a low, daily", "VH system"),
    ("rsi_div_w", "RSI divergence, weekly", "RSI"),
    ("rsi_div_d", "RSI divergence, daily", "RSI"),
    ("rsi_w_os", "Weekly RSI below {rsi:g}", "RSI"),
    ("u_sma200w", "{pct:g}% below the 200-week SMA", "Averages"),
    ("u_sma50w", "{pct:g}% below the 50-week SMA", "Averages"),
    ("u_sma100d", "{pct:g}% below the 100-day SMA", "Averages"),
    ("capit_w", "Capitulation volume, weekly", "Volume"),
    ("capit_d", "Capitulation volume, daily", "Volume"),
]


def signal_list(cfg: dict) -> list[dict[str, str]]:
    """Signale mit ausgeschriebenen Schwellen, so wie sie im Dashboard heißen."""
    sc = cfg["signals"]
    return [{"code": c, "label": lab.format(rsi=float(sc["rsi_w_oversold"]), pct=abs(float(sc["below_sma_pct"]))), "group": g}
            for c, lab, g in SIGNALS]


CANDLE = {2: "red", 1: "dark blue", -2: "yellow", -1: "light blue"}
HOLE_STATE = {0: "none", 1: "open", 2: "breakout above", 3: "break below", 4: "expired"}
LADDER_STATE = {0: "none", 1: "running", 2: "complete", 3: "stopped"}


def _fin(x: Any) -> float | None:
    try:
        v = float(x)
    except (TypeError, ValueError):
        return None
    return v if math.isfinite(v) else None


def _arr(df: pd.DataFrame) -> tuple[np.ndarray, ...]:
    return tuple(df[c].to_numpy(dtype=float) for c in ("Open", "High", "Low", "Close", "Volume"))


def _vh_fields(res: dict, close: float, suffix: str) -> dict[str, Any]:
    """Endzustand des VH-Systems für einen Zeitrahmen."""
    n = res["n"]
    whale = _fin(res["whale"][-1]) if n else None
    poc = _fin(res["poc"][-1]) if n else None
    out = {
        f"candle_{suffix}": CANDLE.get(int(res["cstate"][-1])) if n else None,
        f"band_{suffix}": ("red" if bool(res["rib_red"][-1]) else "blue") if n else None,
        f"band_fall_{suffix}": bool(res["rib_desc"][-1]) if n else None,
        f"hole_{suffix}": HOLE_STATE[res["vh_state"]],
        f"hole_bot_{suffix}": _fin(res["vh_bot"]),
        f"hole_top_{suffix}": _fin(res["vh_top"]),
        f"hole_type_{suffix}": (("blue" if res["vh_blue"] else "red") if res["vh_state"] else None),
        f"hole_age_{suffix}": res["vh_age"],
        f"ladder_{suffix}": res["lad_pct"] if res["lad_state"] in (1, 2) else None,
        f"ladder_state_{suffix}": LADDER_STATE[res["lad_state"]],
        f"ladder_res_{suffix}": _fin(res["lad_res"]) if res["lad_state"] == 1 and not res["lad3"] else None,
        f"whales_{suffix}": whale,
        f"retail_{suffix}": _fin(res["retail"][-1]) if n else None,
        f"poc_{suffix}": poc,
        f"poc_dist_{suffix}": ((close / poc - 1.0) * 100.0) if poc else None,
        f"overhead_{suffix}": _fin(res["overhead"]),
        f"liq_up_{suffix}": _fin(res["liq_up"]),
        f"liq_dn_{suffix}": _fin(res["liq_dn"]),
        f"vh_dn_age_{suffix}": ind.bars_since(res["ev_dn"]),
        f"stop_age_{suffix}": ind.bars_since(res["ev_inv"]),
    }
    return out


def _chart_series(bars: pd.DataFrame, res: dict, div: np.ndarray, cap: np.ndarray, keep: int) -> dict[str, Any]:
    """Kurs, Volumen, Band und Signal-Zeitpunkte der letzten `keep` Bars für das Diagramm der Aktienseite."""
    n = len(bars)
    lo = max(0, n - keep)

    def idx(mask: np.ndarray) -> list[int]:
        return [int(i) for i in np.flatnonzero(np.asarray(mask, dtype=bool)[lo:])]

    epoch = pd.Timestamp("1970-01-01")
    out = {
        "t": [int((ts - epoch).days) for ts in bars.index[lo:]],
        "c": [float(x) for x in bars["Close"].to_numpy()[lo:]],
        "v": [int(round(float(x) / 1000.0)) for x in bars["Volume"].to_numpy()[lo:]],     # in Tausend Stück
        "rib": "".join("1" if x else "0" for x in res["rib_red"][lo:]),
        "ev": {
            "s1": idx(res["ev_s1"]), "step": idx(res["ev_s2"] | res["ev_s3"] | res["ev_s4"]), "up": idx(res["ev_up"]),
            "stop": idx(res["ev_inv"]), "sweep": idx(res["sweep_lo"]), "div": idx(div), "capit": idx(cap),
        },
        "zone": None,
    }
    if res["vh_state"] in (1, 2, 3) and res.get("vh_start") is not None and _fin(res["vh_top"]) is not None:
        out["zone"] = {"i0": max(0, int(res["vh_start"]) - lo), "top": float(res["vh_top"]), "bot": float(res["vh_bot"]),
                       "state": HOLE_STATE[res["vh_state"]]}
    return out


SPARK_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"
SPARK_POINTS, SPARK_DAYS, SPARK_MIN = 30, 252, 40


def spark(close: np.ndarray) -> str | None:
    """Kursverlauf des letzten Jahres als kleine Linie für die Listen: 30 Stützstellen, je ein Zeichen für die Höhe (0 bis 63).

    So kostet er in der Ergebnisdatei nur 30 Zeichen je Aktie; die echten Kurse stehen in den Dateien der Aktienseite.
    Die letzte Stützstelle ist immer der letzte Schlusskurs.
    """
    c = close[-SPARK_DAYS:]
    c = c[np.isfinite(c)]
    if len(c) < SPARK_MIN:
        return None
    pts = c[np.linspace(0, len(c) - 1, SPARK_POINTS).round().astype(int)]
    lo, hi = float(pts.min()), float(pts.max())
    level = np.full(SPARK_POINTS, 32) if hi <= lo else np.round((pts - lo) / (hi - lo) * 63).astype(int)
    return "".join(SPARK_CHARS[i] for i in level)


def analyse(df: pd.DataFrame, float_shares: float | None, cfg: dict) -> dict[str, Any]:
    """Alle technischen Felder und die Liste der aktiven Signale für eine Aktie."""
    sc, vc = cfg["signals"], cfg["vh"]
    w = to_weekly(df)
    m = to_monthly(df)
    o, h, l, c, v = _arr(df)
    wo, wh, wl, wc, wv = _arr(w)
    _, mh, ml, mc, _ = _arr(m)
    n = len(c)
    close = float(c[-1])

    out: dict[str, Any] = {
        "price": close,
        "date": df.index[-1].strftime("%Y-%m-%d"),
        "chg_1d": (close / c[-2] - 1.0) * 100.0 if n > 1 else None,
        "chg_5d": (close / c[-6] - 1.0) * 100.0 if n > 5 else None,
        "chg_1m": (close / c[-22] - 1.0) * 100.0 if n > 21 else None,
        "chg_1y": (close / c[-253] - 1.0) * 100.0 if n > 252 else None,
        "spark": spark(c),
    }
    hi52 = float(np.max(h[-252:])) if n else NAN
    lo52 = float(np.min(l[-252:])) if n else NAN
    out["hi52_dist"] = (close / hi52 - 1.0) * 100.0 if hi52 > 0 else None
    out["lo52_dist"] = (close / lo52 - 1.0) * 100.0 if lo52 > 0 else None

    # RSI und Durchschnitte
    rsi_d = ind.rsi(c, sc["rsi_len"])
    rsi_w = ind.rsi(wc, sc["rsi_len"])
    out["rsi_d"] = _fin(rsi_d[-1])
    out["rsi_w"] = _fin(rsi_w[-1]) if len(rsi_w) else None
    out["sma100d_dist"] = _fin(ind.pct_vs_sma(c, 100))
    out["sma50w_dist"] = _fin(ind.pct_vs_sma(wc, 50))
    out["sma200w_dist"] = _fin(ind.pct_vs_sma(wc, 200))

    dv = sc["divergence"]
    div_d = ind.bullish_divergence(l, rsi_d, dv["pivot_d"], dv["max_gap_d"], dv["min_gap"], dv["rsi_max_first"])
    div_w = ind.bullish_divergence(wl, rsi_w, dv["pivot_w"], dv["max_gap_w"], dv["min_gap"], dv["rsi_max_first"])
    cp = sc["capitulation"]
    cap_d = ind.capitulation(l, c, v, cp["low_lookback_d"], cp["vol_avg_d"], cp["vol_mult_d"])
    cap_w = ind.capitulation(wl, wc, wv, cp["low_lookback_w"], cp["vol_avg_w"], cp["vol_mult_w"])

    # VH-System auf Tages- und Wochenbasis, Kerze/Band zusätzlich auf Monatsbasis
    rd = vh.compute(o, h, l, c, v, float_shares, vc)
    rw = vh.compute(wo, wh, wl, wc, wv, float_shares, vc)
    out.update(_vh_fields(rd, close, "d"))
    out.update(_vh_fields(rw, close, "w"))
    if len(mc) >= 3:
        mcs, _, mfast, mslow = vh.candle_band(mh, ml, mc, vc)
        out["candle_m"] = CANDLE.get(int(mcs[-1]))
        out["band_m"] = "red" if mfast[-1] > mslow[-1] else "blue"
    else:
        out["candle_m"] = out["band_m"] = None

    # ── Signale: Ereignisse mit Alter in Bars, Zustände mit Alter 0 ──
    ages: dict[str, int | None] = {
        "vh_s1_w": ind.bars_since(rw["ev_s1"]),
        "vh_step_w": ind.bars_since(rw["ev_s2"] | rw["ev_s3"] | rw["ev_s4"]),
        "vh_up_w": ind.bars_since(rw["ev_up"]),
        "sweep_w": ind.bars_since(rw["sweep_lo"]),
        "vh_s1_d": ind.bars_since(rd["ev_s1"]),
        "vh_step_d": ind.bars_since(rd["ev_s2"] | rd["ev_s3"] | rd["ev_s4"]),
        "vh_up_d": ind.bars_since(rd["ev_up"]),
        "sweep_d": ind.bars_since(rd["sweep_lo"]),
        "rsi_div_w": ind.bars_since(div_w),
        "rsi_div_d": ind.bars_since(div_d),
        "capit_w": ind.bars_since(cap_w),
        "capit_d": ind.bars_since(cap_d),
    }
    thr = -abs(float(sc["below_sma_pct"]))
    states = {
        "rsi_w_os": out["rsi_w"] is not None and out["rsi_w"] < float(sc["rsi_w_oversold"]),
        "u_sma200w": out["sma200w_dist"] is not None and out["sma200w_dist"] <= thr,
        "u_sma50w": out["sma50w_dist"] is not None and out["sma50w_dist"] <= thr,
        "u_sma100d": out["sma100d_dist"] is not None and out["sma100d_dist"] <= thr,
    }
    active: list[str] = []
    sig_age: dict[str, int] = {}
    for code, _label, _group in SIGNALS:
        if code in states:
            if states[code]:
                active.append(code)
                sig_age[code] = 0
            continue
        age = ages.get(code)
        limit = int(sc["recent_weeks"]) if code.endswith("_w") else int(sc["recent_days"])
        if age is not None and age < limit:
            active.append(code)
            sig_age[code] = age
    out["signals"] = active
    out["sig_age"] = sig_age
    out["n_sig"] = len(active)
    out["bars_d"] = n
    out["bars_w"] = len(wc)
    out["_series"] = {"w": _chart_series(w, rw, div_w, cap_w, 530), "d": _chart_series(df, rd, div_d, cap_d, 380)}
    return out


def history(df: pd.DataFrame, float_shares: float | None, cfg: dict, with_vh: bool = True, with_ew: bool = True,
            asof: Any = None, extra: bool = True) -> dict[str, np.ndarray]:
    """Alle Signale und Zustände als Reihen über die ganze Kurshistorie, für Backtests.

    Jeder Wert nutzt nur Daten bis zu seinem Tag. Wochensignale stehen am letzten Handelstag der
    abgeschlossenen Woche, Wochen-Zustände (RSI, Abstand zu den Durchschnitten, Band) gelten ab dann
    bis zum nächsten Wochenschluss. Ohne `extra` entfallen die Reihen, die nur die Kombinationsstudie braucht (weitere Durchschnitte,
    Steigung des 200-Tage-Schnitts, Hole-Ereignisse, rote Balken): Der tägliche Lauf rechnet sie nicht mit.
    """
    sc, vc = cfg["signals"], cfg["vh"]
    w = to_weekly(df)
    o, h, l, c, v = _arr(df)
    wo, wh, wl, wc, wv = _arr(w)
    n, nw = len(c), len(wc)
    rsi_d, rsi_w = ind.rsi(c, sc["rsi_len"]), ind.rsi(wc, sc["rsi_len"])
    dv, cp = sc["divergence"], sc["capitulation"]
    div_d = ind.bullish_divergence(l, rsi_d, dv["pivot_d"], dv["max_gap_d"], dv["min_gap"], dv["rsi_max_first"])
    div_w = ind.bullish_divergence(wl, rsi_w, dv["pivot_w"], dv["max_gap_w"], dv["min_gap"], dv["rsi_max_first"])
    cap_d = ind.capitulation(l, c, v, cp["low_lookback_d"], cp["vol_avg_d"], cp["vol_mult_d"])
    cap_w = ind.capitulation(wl, wc, wv, cp["low_lookback_w"], cp["vol_avg_w"], cp["vol_mult_w"])
    if with_vh:
        rd = vh.compute(o, h, l, c, v, float_shares, vc)
        rw = vh.compute(wo, wh, wl, wc, wv, float_shares, vc)
    else:                                       # nur die schnellen Größen: VH-Felder bleiben leer
        keys = ("ev_s1", "ev_s2", "ev_s3", "ev_s4", "ev_up", "sweep_lo", "ev_inv", "flip_dn", "rib_red", "ev_new", "ev_new_blue")
        rd, rw = {k: np.zeros(n, dtype=bool) for k in keys}, {k: np.zeros(nw, dtype=bool) for k in keys}
        rd["whale"], rw["whale"] = np.full(n, np.nan), np.full(nw, np.nan)

    # letzter Handelstag jeder Woche; die laufende Woche zählt erst, wenn ihr Freitag erreicht ist. `asof` ist der Tag des
    # Laufs: Damit gilt eine Woche auch dann als fertig, wenn die Börse freitags nicht handelt (Feiertag, oder eine
    # Handelswoche von Sonntag bis Donnerstag). Ohne `asof` muss der Freitag in den Kursen der Aktie selbst liegen.
    pos = np.searchsorted(df.index.values, w.index.values, side="right") - 1
    done = np.ones(nw, dtype=bool)
    reached = df.index[-1] if asof is None else max(df.index[-1], pd.Timestamp(asof))
    if nw and w.index[-1] > reached:
        done[-1] = False

    def at_week_end(mask: np.ndarray) -> np.ndarray:
        out = np.zeros(n, dtype=bool)
        out[pos[np.asarray(mask, dtype=bool) & done]] = True
        return out

    def held(values: np.ndarray) -> np.ndarray:
        out = np.full(n, np.nan)
        out[pos[done]] = np.asarray(values, dtype=float)[done]
        last = np.nan
        for i in range(n):                      # bis zum nächsten Wochenschluss gilt der letzte Stand
            if np.isnan(out[i]):
                out[i] = last
            else:
                last = out[i]
        return out

    def dist(x: np.ndarray, length: int) -> np.ndarray:
        with np.errstate(invalid="ignore", divide="ignore"):
            return (x / ind.sma(x, length) - 1.0) * 100.0

    ew: dict[str, np.ndarray] = {}
    if with_ew:                                 # Elliott-Wellen und Fibonacci auf Wochenkerzen, Stand jeweils zum Wochenschluss
        res = elliott.events(wh, wl, wc, cfg.get("elliott"))
        ew = {k: at_week_end(res[k]) for k in elliott.ALL_EVENTS}
        for k in elliott.LEVEL_KEYS:
            lvl = np.full(n, np.nan)
            sel = done & np.isfinite(res[k])
            lvl[pos[sel]] = res[k][sel]
            ew[k] = lvl

    more: dict[str, np.ndarray] = {}
    if extra:
        sma200d = ind.sma(c, 200)
        with np.errstate(invalid="ignore", divide="ignore"):
            slope200d = np.full(n, np.nan)         # Steigung des 200-Tage-Schnitts über 20 Handelstage, in Prozent
            slope200d[20:] = (sma200d[20:] / sma200d[:-20] - 1.0) * 100.0
        more = {"sma50d_dist": dist(c, 50), "sma200d_dist": dist(c, 200), "sma100w_dist": held(dist(wc, 100)), "sma200d_slope": slope200d,
                "hole_d": rd["ev_new"], "hole_blue_d": rd["ev_new_blue"],
                "hole_w": at_week_end(rw["ev_new"]), "hole_blue_w": at_week_end(rw["ev_new_blue"]),
                "whale_d": np.asarray(rd["whale"], dtype=float), "whale_w": held(rw["whale"])}

    return {
        **ew, **more,
        "vh_s1_d": rd["ev_s1"], "vh_s2_d": rd["ev_s2"], "vh_s3_d": rd["ev_s3"], "vh_s4_d": rd["ev_s4"],
        "vh_step_d": rd["ev_s2"] | rd["ev_s3"] | rd["ev_s4"], "vh_up_d": rd["ev_up"], "sweep_d": rd["sweep_lo"],
        "stop_d": rd["ev_inv"], "flipdn_d": rd["flip_dn"], "rsi_div_d": div_d, "capit_d": cap_d,
        "vh_s1_w": at_week_end(rw["ev_s1"]), "vh_s2_w": at_week_end(rw["ev_s2"]), "vh_s3_w": at_week_end(rw["ev_s3"]),
        "vh_s4_w": at_week_end(rw["ev_s4"]), "vh_step_w": at_week_end(rw["ev_s2"] | rw["ev_s3"] | rw["ev_s4"]),
        "vh_up_w": at_week_end(rw["ev_up"]), "sweep_w": at_week_end(rw["sweep_lo"]), "stop_w": at_week_end(rw["ev_inv"]),
        "flipdn_w": at_week_end(rw["flip_dn"]), "rsi_div_w": at_week_end(div_w), "capit_w": at_week_end(cap_w),
        "rsi_d": rsi_d, "rsi_w": held(rsi_w), "sma100d_dist": dist(c, 100),
        "sma50w_dist": held(dist(wc, 50)), "sma200w_dist": held(dist(wc, 200)),
        "band_red_d": rd["rib_red"].astype(float), "band_red_w": held(rw["rib_red"].astype(float)),
    }
