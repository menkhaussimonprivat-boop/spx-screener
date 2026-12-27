"""Backtest: Signalstudie und Strategietests auf der exportierten Kurshistorie.

    python -m screener.backtest --data <Ordner mit prices.npz, sec_pit.json, universe.csv> --out docs/data/backtest.json

Grundsätze:
- Ein Signal ist am Schlusskurs seines Tages bekannt, gehandelt wird zur Eröffnung des nächsten Tages.
- Fundamentaldaten zählen erst ab dem Tag nach ihrer ersten Meldung.
- Renditen enthalten Dividenden. Je Kauf und Verkauf fallen Kosten an.
- Vergleichsmaßstab ist der Durchschnitt aller Aktien derselben Liste über denselben Zeitraum.

Grenze, die kein Rechentrick behebt: Die Liste ist der heutige Index. Firmen, die ausgeschieden oder
untergegangen sind, fehlen. Absolute Renditen sind deshalb zu hoch; aussagekräftig ist der Abstand zum Durchschnitt.
"""
from __future__ import annotations

import argparse
import copy
import datetime as dt
import json
import logging
import math
import os
import sys
import time
import warnings
from dataclasses import dataclass, field
from typing import Any

import numpy as np
import pandas as pd

from . import elliott, pit, signals
from .config import load_config

log = logging.getLogger("screener.backtest")
HORIZONS = {"1 month": 21, "3 months": 63, "6 months": 126, "12 months": 252}
PERIODS = [("2006–2012", "2006-01-01", "2012-12-31"), ("2013–2019", "2013-01-01", "2019-12-31"), ("2020–2026", "2020-01-01", "2030-12-31")]
EVENTS = ["vh_s1_d", "vh_s2_d", "vh_s3_d", "vh_s4_d", "vh_step_d", "vh_up_d", "sweep_d", "stop_d", "flipdn_d", "rsi_div_d", "capit_d",
          "vh_s1_w", "vh_s2_w", "vh_s3_w", "vh_s4_w", "vh_step_w", "vh_up_w", "sweep_w", "stop_w", "flipdn_w", "rsi_div_w", "capit_w"]
LEVELS = ["rsi_d", "rsi_w", "sma100d_dist", "sma50w_dist", "sma200w_dist", "band_red_d", "band_red_w"]
EXTRA_EVENTS = ["hole_d", "hole_blue_d", "hole_w", "hole_blue_w"]        # nur für die Kombinationsstudie (siehe combos.py)
EXTRA_LEVELS = ["sma50d_dist", "sma200d_dist", "sma100w_dist", "sma200d_slope", "whale_d", "whale_w"]
EW_EVENTS = list(elliott.ALL_EVENTS)          # Elliott-Wellen und Fibonacci auf Wochenbasis
EW_LEVELS = list(elliott.LEVEL_KEYS)          # Ziel und Ungültigkeitsmarke zum Ereignis


@dataclass
class Data:
    dates: np.ndarray
    tickers: list[str]
    sectors: list[str]
    O: np.ndarray
    H: np.ndarray
    L: np.ndarray
    C: np.ndarray
    V: np.ndarray
    DIV: np.ndarray
    SPL: np.ndarray
    spy: np.ndarray                 # Tagesrendite des SPY inklusive Dividende
    Cff: np.ndarray = field(default=None)       # Schlusskurs, über Lücken fortgeschrieben
    ret: np.ndarray = field(default=None)       # Tagesrendite je Aktie inklusive Dividende
    ew: np.ndarray = field(default=None)        # Tagesrendite des Durchschnitts aller damaligen Indexmitglieder
    member: np.ndarray = field(default=None)    # Tag × Aktie: war die Aktie an dem Tag schon im Index?

    def day(self, iso: str) -> int:
        return int(np.searchsorted(self.dates, np.datetime64(iso)))


def from_arrays(z: Any, sector_of: dict[str, str], added_of: dict[str, Any] | None = None, drop_last: bool = False) -> Data:
    """Baut die Matrizen Tag × Aktie. `z` hat die Felder aus export_prices.to_arrays."""
    dates, tick = z["dates"], [str(t) for t in z["tickers"]]
    cut = len(dates) - 1 if drop_last else len(dates)           # der letzte Tag kann ein unfertiger Handelstag sein
    keep = [j for j, t in enumerate(tick) if t != "SPY"]
    mats = {k: np.asarray(z[k])[:cut][:, keep].astype(np.float32) for k in ("open", "high", "low", "close", "volume", "dividends", "splits")}
    spy = np.zeros(cut)
    if "SPY" in tick:
        j = tick.index("SPY")
        c, d = np.asarray(z["close"])[:cut, j].astype(float), np.nan_to_num(np.asarray(z["dividends"])[:cut, j].astype(float))
        spy[1:] = (c[1:] + d[1:]) / c[:-1] - 1.0
        spy = np.nan_to_num(spy)
    D = Data(dates=dates[:cut], tickers=[tick[j] for j in keep], sectors=[sector_of.get(tick[j], "") for j in keep],
             O=mats["open"], H=mats["high"], L=mats["low"], C=mats["close"], V=mats["volume"],
             DIV=np.nan_to_num(mats["dividends"]), SPL=np.nan_to_num(mats["splits"]), spy=spy)
    D.O = np.where(np.isfinite(D.O) & (D.O > 0), D.O, D.C)
    cff = D.C.copy()
    for t in range(1, cff.shape[0]):
        row = cff[t]
        bad = ~np.isfinite(row)
        row[bad] = cff[t - 1][bad]
    D.Cff = cff
    with np.errstate(invalid="ignore", divide="ignore"):
        r = (D.C[1:] + D.DIV[1:]) / D.C[:-1] - 1.0
    r[~np.isfinite(r) | (np.abs(r) > 0.9)] = np.nan             # Datenfehler nicht in den Durchschnitt lassen
    D.ret = np.vstack([np.full((1, r.shape[1]), np.nan, dtype=np.float32), r.astype(np.float32)])
    # Mitgliedschaft: Eine Aktie zählt erst ab dem Tag ihrer Aufnahme in den Index. Sonst gingen Kursanstiege
    # in den Test ein, die erst zur Aufnahme geführt haben.
    D.member = np.zeros(D.C.shape, dtype=bool)
    for j, tk in enumerate(D.tickers):
        a = (added_of or {}).get(tk)
        start = 0 if a is None or pd.isna(a) else int(np.searchsorted(D.dates, np.datetime64(a.date())))
        D.member[start:, j] = True
    D.member &= np.isfinite(D.C)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", category=RuntimeWarning)
        D.ew = np.nan_to_num(np.nanmean(np.where(D.member, D.ret, np.nan), axis=1))
    return D


def load_yahoo(cache_dir: str) -> dict:
    """Yahoo-Zwischenspeicher (Streubesitz, Marktwert) aus dem Ordner mit einer Datei je Aktie, sonst aus der alten Sammeldatei."""
    from .store import Cache

    return dict(Cache(os.path.join(cache_dir, "yahoo"), legacy=os.path.join(cache_dir, "yahoo.json")).load())


def load(folder: str, drop_last: bool = True) -> tuple[Data, dict]:
    z = np.load(os.path.join(folder, "prices.npz"), allow_pickle=False)
    uni = pd.read_csv(os.path.join(folder, "universe.csv"))
    sector_of, added_of = {}, {}
    for r in uni.itertuples():
        for key in {str(r.symbol), str(getattr(r, "ticker", r.symbol))}:
            sector_of[key] = str(r.sector)
            added_of[key] = pd.to_datetime(r.added, errors="coerce")
    D = from_arrays(z, sector_of, added_of, drop_last=drop_last)
    with open(os.path.join(folder, "sec_pit.json"), encoding="utf-8") as fh:
        sec = json.load(fh)
    return D, sec


def build_features(D: Data, sec: dict, yahoo: dict, cfg: dict, with_vh: bool = True, with_ew: bool = True,
                   asof: Any = None, extra: bool = True) -> dict[str, np.ndarray]:
    """Signale, Zustände und Fundamentaldaten zum jeweiligen Wissensstand als Matrizen Tag × Aktie.

    Ohne `with_vh` entfällt das VH-System (die langsamste Rechnung), ohne `with_ew` die Elliott-Zählung;
    deren Signale bleiben dann leer. Ohne `extra` entfallen die zusätzlichen Reihen der Kombinationsstudie (EXTRA_EVENTS,
    EXTRA_LEVELS): Der tägliche Lauf über Tausende Aktien braucht sie nicht und soll ihren Speicher und ihre Rechenzeit sparen.
    """
    T, N = D.C.shape
    cfg = copy.deepcopy(cfg)
    cfg["vh"]["chip_bars"] = 10 ** 9            # Chip-Verteilung über die ganze Historie: Signale hängen nicht vom Ende der Reihe ab
    F: dict[str, np.ndarray] = {k: np.zeros((T, N), dtype=bool) for k in EVENTS + EW_EVENTS + (EXTRA_EVENTS if extra else [])}
    F.update({k: np.full((T, N), np.nan, dtype=np.float32) for k in LEVELS + EW_LEVELS + (EXTRA_LEVELS if extra else []) + ["qh", "qh_n", "fv_m", "fv_m_n"]})
    index_all = pd.DatetimeIndex(D.dates)
    t0 = time.time()
    for j, tk in enumerate(D.tickers):
        ok = np.isfinite(D.C[:, j]) & np.isfinite(D.H[:, j]) & np.isfinite(D.L[:, j]) & (D.C[:, j] > 0)
        idx = np.flatnonzero(ok)
        if len(idx) < 260:
            continue
        df = pd.DataFrame({"Open": D.O[idx, j], "High": D.H[idx, j], "Low": D.L[idx, j], "Close": D.C[idx, j],
                           "Volume": np.nan_to_num(D.V[idx, j]), "Stock Splits": D.SPL[idx, j], "Dividends": D.DIV[idx, j]},
                          index=index_all[idx]).astype(float)
        y = yahoo.get(tk) or {}
        fl = y.get("floatShares")
        try:
            hist = signals.history(df, float(fl) if fl else None, cfg, with_vh=with_vh, with_ew=with_ew, asof=asof, extra=extra)
        except Exception as exc:                 # eine fehlerhafte Reihe darf den Backtest nicht stoppen
            log.warning("Signale für %s nicht berechenbar: %s", tk, exc)
            continue
        for name, arr in hist.items():
            if name in F:
                F[name][idx, j] = arr
        mc, pr = y.get("marketCap"), y.get("currentPrice") or y.get("regularMarketPrice")
        shares_now = float(mc) / float(pr) if mc and pr else float("nan")
        tl = pit.timeline(sec.get(tk), df, D.sectors[j], cfg["fundamentals"], shares_now)
        for k, (ts, snap) in enumerate(tl):
            a = int(np.searchsorted(D.dates, np.datetime64(ts.date()), side="right"))      # ab dem Tag nach der Meldung
            b = int(np.searchsorted(D.dates, np.datetime64(tl[k + 1][0].date()), side="right")) if k + 1 < len(tl) else T
            if a >= b:
                continue
            F["qh_n"][a:b, j] = snap["qh_n"]
            if snap["qh"] is not None:
                F["qh"][a:b, j] = snap["qh"]
            F["fv_m_n"][a:b, j] = snap["fv_m_n"]
            if snap["fv_m"] is not None:
                F["fv_m"][a:b, j] = snap["fv_m"]
        if (j + 1) % 100 == 0:
            log.info("%d von %d Aktien, %.0f s", j + 1, N, time.time() - t0)
    return F


# ── Hilfen auf Matrizen ──

def recent(mask: np.ndarray, days: int) -> np.ndarray:
    """Wahr, wenn das Ereignis heute oder in den `days - 1` Tagen davor eintrat."""
    cs = np.cumsum(mask.astype(np.int32), axis=0)
    out = cs.copy()
    out[days:] -= cs[:-days]
    return out > 0


def starts(cond: np.ndarray, gap: int = 20) -> np.ndarray:
    """Erster Tag eines Zustands, nachdem er mindestens `gap` Tage nicht galt."""
    cond = np.asarray(cond, dtype=bool)
    before = np.zeros_like(cond)
    before[1:] = recent(cond, gap)[:-1]
    return cond & ~before


def forward_returns(D: Data, h: int) -> np.ndarray:
    """Rendite inklusive Dividenden: Kauf zur Eröffnung des Folgetags, Verkauf zum Schluss nach h Handelstagen."""
    T, N = D.C.shape
    out = np.full((T, N), np.nan, dtype=np.float32)
    if T <= h + 1:
        return out
    cum = np.cumsum(D.DIV.astype(np.float64), axis=0)
    with np.errstate(invalid="ignore", divide="ignore"):
        r = (D.C[h:] + (cum[h:] - cum[:-h])) / D.O[1:T - h + 1] - 1.0
    r[~np.isfinite(r) | (r > 20) | (r < -0.999)] = np.nan
    out[:T - h] = r
    return out


def tstat(values: np.ndarray, groups: np.ndarray) -> float | None:
    """t-Wert des Mittels. Beobachtungen derselben Gruppe gelten als voneinander abhängig (Signale kommen in Schüben)."""
    x = np.asarray(values, dtype=float)
    if len(x) < 5:
        return None
    mean = float(np.mean(x))
    sums = pd.Series(x - mean).groupby(np.asarray(groups)).sum().to_numpy()
    g = len(sums)
    if g < 5:
        return None
    var = g / (g - 1.0) * float(np.sum(sums ** 2)) / len(x) ** 2
    return mean / math.sqrt(var) if var > 0 else None


def market_model(ret: np.ndarray, bench: np.ndarray, groups: np.ndarray) -> dict[str, float | None] | None:
    """Je Kauf: Rendite = alpha + beta × Rendite der Durchschnittsaktie über dieselben Tage.

    Tief gefallene Aktien schwanken stärker als der Markt. Steigt der Markt nach dem Kauf, liegen sie schon deshalb vorn.
    alpha ist der Teil der Rendite, den das Mitschwingen mit dem Markt nicht erklärt; der t-Wert behandelt Käufe
    derselben Gruppe als voneinander abhängig.
    """
    r, b, g = np.asarray(ret, dtype=float), np.asarray(bench, dtype=float), np.asarray(groups)
    ug = np.unique(g)
    if len(r) < 30 or len(ug) < 5 or np.std(b) == 0:
        return None
    A = np.column_stack([np.ones_like(b), b])
    coef, *_ = np.linalg.lstsq(A, r, rcond=None)
    resid = r - A @ coef
    inv = np.linalg.inv(A.T @ A)
    meat = np.zeros((2, 2))
    for k in ug:
        sc = A[g == k].T @ resid[g == k]
        meat += np.outer(sc, sc)
    V = inv @ meat @ inv * len(ug) / (len(ug) - 1.0)
    se = math.sqrt(V[0, 0]) if V[0, 0] > 0 else 0.0
    return {"alpha": float(coef[0]) * 100, "alpha_t": float(coef[0]) / se if se > 0 else None, "beta": float(coef[1])}


def blocks(t_index: np.ndarray, days: int) -> np.ndarray:
    """Gruppen für den t-Wert: aufeinanderfolgende Blöcke so lang wie die Haltedauer, höchstens ein Jahr."""
    return np.asarray(t_index) // int(min(max(days, 21), 252))


def dedupe(mask: np.ndarray, cooldown: int) -> np.ndarray:
    """Je Aktie nach einem gezählten Ereignis `cooldown` Tage Pause, damit sich Fenster nicht überlappen."""
    out = np.zeros_like(mask, dtype=bool)
    for j in range(mask.shape[1]):
        last = -10 ** 9
        for t in np.flatnonzero(mask[:, j]):
            if t - last >= cooldown:
                out[t, j] = True
                last = t
    return out


def event_study(D: Data, mask: np.ndarray, fwd: dict[str, np.ndarray], bench: dict[str, np.ndarray], start: str = "2006-01-01",
                cooldown: int = 21) -> dict[str, Any]:
    """Was geschah nach dem Signal: Rendite und Abstand zum Durchschnitt aller Aktien über dieselben Tage."""
    m = dedupe(mask & D.member, cooldown)
    m[:D.day(start)] = False
    tt, jj = np.nonzero(m)
    res: dict[str, Any] = {"n": int(len(tt)), "h": {}}
    for label, h in HORIZONS.items():
        r = fwd[label][tt, jj].astype(float)
        x = r - bench[label][tt]
        ok = np.isfinite(x)
        if ok.sum() < 5:
            res["h"][label] = None
            continue
        r, x, t_ok = r[ok], x[ok], tt[ok]
        row = {"n": int(ok.sum()), "ret": float(np.mean(r)) * 100, "median": float(np.median(r)) * 100, "excess": float(np.mean(x)) * 100,
               "excess_median": float(np.median(x)) * 100, "win": float(np.mean(r > 0)) * 100, "beat": float(np.mean(x > 0)) * 100,
               "p10": float(np.percentile(r, 10)) * 100, "t": tstat(x, blocks(t_ok, h)), "periods": []}
        for name, a, b in PERIODS:
            sel = (D.dates[t_ok] >= np.datetime64(a)) & (D.dates[t_ok] <= np.datetime64(b))
            row["periods"].append({"name": name, "n": int(sel.sum()), "excess": float(np.mean(x[sel])) * 100 if sel.sum() >= 5 else None})
        res["h"][label] = row
    return res


# ── Strategien ──

@dataclass
class Strategy:
    key: str
    name: str
    kind: str                       # "swing" oder "lang"
    rule: str                       # Regel in einem Satz
    entry: np.ndarray
    exit: np.ndarray | None = None
    adds: list = field(default_factory=list)       # [(Matrix, Anteil am Platz)] für Nachkäufe
    first_weight: float = 1.0
    max_hold: int = 252
    stop: float | None = None
    rank: np.ndarray | None = None
    target: np.ndarray | None = None               # Kursziel je Kauf (Matrix, Wert am Signaltag): Verkauf beim Schluss darüber
    floor: np.ndarray | None = None                # Marke je Kauf: Verkauf beim Schluss darunter
    max_pos: int = 20
    start: str = "2006-01-01"
    info: dict = field(default_factory=dict)       # Zusatzangaben: Haltedauer als Text, Nähe zum Auslöser, braucht VH


def simulate(st: Strategy, D: Data, cost: float = 0.0015) -> dict[str, Any]:
    """Depot mit höchstens `max_pos` gleich großen Plätzen. Ausführung zur Eröffnung des Folgetags."""
    T, N = D.C.shape
    t0 = D.day(st.start)
    cash, pos = 1.0, {}
    equity = np.full(T, np.nan)
    invested_share = np.zeros(T)
    trades: list[dict] = []
    ew_level = np.cumprod(1.0 + D.ew)
    pending_exit: set[int] = set()
    pending_buy: list[tuple[int, float, bool]] = []
    for t in range(t0, T):
        op = D.O[t]
        for j in pending_exit:
            p = pos.pop(j, None)
            if p is None:
                continue
            px = float(op[j]) if np.isfinite(op[j]) and op[j] > 0 else float(D.Cff[t - 1, j])
            proceeds = p["shares"] * px * (1.0 - cost)
            cash += proceeds
            trades.append({"t0": p["t"], "t1": t, "j": j, "ret": (proceeds + p["divs"]) / p["invested"] - 1.0,
                           "bench": ew_level[t - 1] / ew_level[p["t"] - 1] - 1.0, "reason": p.get("reason", "")})
        pending_exit = set()
        eq_prev = equity[t - 1] if t > t0 else 1.0
        slot = eq_prev / st.max_pos
        for j, w, new in pending_buy:
            if (new and (j in pos or len(pos) >= st.max_pos)) or (not new and j not in pos):
                continue
            px = float(op[j])
            if not np.isfinite(px) or px <= 0:
                continue
            base = slot if new else pos[j]["slot"]
            amount = min(base * w, cash)
            if amount <= eq_prev * 0.002:
                continue
            sh = amount * (1.0 - cost) / px
            cash -= amount
            if new:
                pos[j] = {"shares": sh, "slot": base, "invested": amount, "t": t, "divs": 0.0}
                for name, mat in (("tgt", st.target), ("flr", st.floor)):       # Marken vom Signaltag (gestern) mitnehmen
                    if mat is not None and np.isfinite(mat[t - 1, j]):
                        pos[j][name] = float(mat[t - 1, j])
            else:
                pos[j]["shares"] += sh
                pos[j]["invested"] += amount
        pending_buy = []
        val = 0.0
        for j, p in pos.items():
            d = float(D.DIV[t, j])
            if d > 0:
                cash += d * p["shares"]
                p["divs"] += d * p["shares"]
            val += p["shares"] * float(D.Cff[t, j])
        equity[t] = cash + val
        invested_share[t] = val / equity[t] if equity[t] > 0 else 0.0
        if t + 1 >= T:
            break
        for j, p in pos.items():
            held = t - p["t"] + 1
            avg = p["invested"] / p["shares"]
            if st.exit is not None and st.exit[t, j]:
                p["reason"] = "Regel"
            elif "tgt" in p and D.Cff[t, j] >= p["tgt"]:
                p["reason"] = "Ziel"
            elif "flr" in p and D.Cff[t, j] <= p["flr"]:
                p["reason"] = "Stop"
            elif held >= st.max_hold:
                p["reason"] = "Zeit"
            elif st.stop is not None and D.Cff[t, j] <= avg * (1.0 - st.stop):
                p["reason"] = "Stop"
            else:
                continue
            pending_exit.add(j)
        cands = [int(j) for j in np.flatnonzero(st.entry[t] & D.member[t]) if j not in pos]
        if cands and st.rank is not None:
            cands.sort(key=lambda j: -(st.rank[t, j] if np.isfinite(st.rank[t, j]) else -1e9))
        free = st.max_pos - (len(pos) - len(pending_exit))
        pending_buy = [(j, st.first_weight, True) for j in cands[:max(0, free)]]
        for mat, w in st.adds:
            pending_buy += [(j, w, False) for j in pos if j not in pending_exit and mat[t, j]]
    # offene Positionen zum letzten Kurs bewerten, damit sie in der Statistik nicht fehlen
    for j, p in pos.items():
        trades.append({"t0": p["t"], "t1": T - 1, "j": j, "ret": (p["shares"] * float(D.Cff[T - 1, j]) + p["divs"]) / p["invested"] - 1.0,
                       "bench": ew_level[T - 1] / ew_level[p["t"] - 1] - 1.0, "reason": "offen"})
    return {"equity": equity, "invested": invested_share, "trades": trades, "t0": t0}


def curve_stats(level: np.ndarray, dates: np.ndarray) -> dict[str, float]:
    level = level[np.isfinite(level)]
    if len(level) < 30:
        return {}
    years = len(level) / 252.0
    r = level[1:] / level[:-1] - 1.0
    peak = np.maximum.accumulate(level)
    return {"cagr": (level[-1] / level[0]) ** (1 / years) * 100 - 100, "maxdd": float(np.min(level / peak - 1.0)) * 100,
            "vol": float(np.std(r)) * math.sqrt(252) * 100, "sharpe": float(np.mean(r) / np.std(r) * math.sqrt(252)) if np.std(r) > 0 else 0.0}


def curve_index(t0: int, T: int, step: int = 10) -> list[int]:
    sel = list(range(t0, T, step))
    if sel[-1] != T - 1:
        sel.append(T - 1)
    return sel


def bench_curves(D: Data, start: str) -> dict[str, Any]:
    """Vergleichskurven ab `start`: Durchschnitt der damaligen Indexmitglieder und SPY, beide mit Dividenden."""
    t0, T = D.day(start), len(D.dates)
    ew = np.cumprod(1.0 + D.ew[t0:]) / (1.0 + D.ew[t0])
    spy = np.cumprod(1.0 + D.spy[t0:]) / (1.0 + D.spy[t0])
    sel = curve_index(t0, T)
    return {"start": str(D.dates[t0]), "t": [int((D.dates[i] - np.datetime64("1970-01-01")).astype(int)) for i in sel],
            "ew": [round(float(ew[i - t0]), 4) for i in sel], "spy": [round(float(spy[i - t0]), 4) for i in sel],
            "ew_stats": curve_stats(ew, D.dates[t0:]), "spy_stats": curve_stats(spy, D.dates[t0:])}


def strategy_report(st: Strategy, D: Data, sim: dict) -> dict[str, Any]:
    t0, eq = sim["t0"], sim["equity"]
    T = len(eq)
    ew = np.full(T, np.nan)
    spy = np.full(T, np.nan)
    ew[t0:] = np.cumprod(1.0 + D.ew[t0:]) / (1.0 + D.ew[t0])
    spy[t0:] = np.cumprod(1.0 + D.spy[t0:]) / (1.0 + D.spy[t0])
    tr = sim["trades"]
    out: dict[str, Any] = {"key": st.key, "name": st.name, "kind": st.kind, "rule": st.rule, "start": str(D.dates[t0]), "end": str(D.dates[-1]),
                           "max_pos": st.max_pos, "stats": curve_stats(eq[t0:], D.dates[t0:]), "ew": curve_stats(ew[t0:], D.dates[t0:]),
                           "spy": curve_stats(spy[t0:], D.dates[t0:]), "exposure": float(np.mean(sim["invested"][t0:])) * 100, "n_trades": len(tr)}
    if tr:
        ret = np.array([x["ret"] for x in tr])
        exc = ret - np.array([x["bench"] for x in tr])
        days = np.array([x["t1"] - x["t0"] for x in tr])
        grp = blocks(np.array([x["t0"] for x in tr]), st.max_hold)
        d0 = D.dates[[x["t0"] for x in tr]]
        out["trades"] = {"win": float(np.mean(ret > 0)) * 100, "avg": float(np.mean(ret)) * 100, "median": float(np.median(ret)) * 100,
                         "excess": float(np.mean(exc)) * 100, "beat": float(np.mean(exc > 0)) * 100, "t": tstat(exc, grp), "bench": float(np.mean(ret - exc)) * 100,
                         "days": float(np.mean(days)), "worst": float(np.min(ret)) * 100, "p10": float(np.percentile(ret, 10)) * 100,
                         "per_year": len(tr) / max(1e-9, (T - t0) / 252.0),
                         "periods": [{"name": n, "n": int(((d0 >= np.datetime64(a)) & (d0 <= np.datetime64(b))).sum()),
                                      "excess": float(np.mean(exc[(d0 >= np.datetime64(a)) & (d0 <= np.datetime64(b))])) * 100
                                      if ((d0 >= np.datetime64(a)) & (d0 <= np.datetime64(b))).sum() >= 5 else None} for n, a, b in PERIODS],
                         "reasons": {k: int(sum(1 for x in tr if x["reason"] == k)) for k in ("Regel", "Ziel", "Zeit", "Stop", "offen")}}
        # Marktmodell nur bei fester Haltedauer: Hängt der Verkauf vom Kursverlauf ab, verzerrt das den Vergleich je Kauf.
        fixed = st.exit is None and not st.adds and st.stop is None and st.target is None and st.floor is None
        out["trades"].update((market_model(ret, ret - exc, grp) if fixed else None) or {"alpha": None, "alpha_t": None, "beta": None})
    sel = curve_index(t0, T)
    out["curve"] = [round(float(eq[i]), 4) for i in sel]
    return out


def clean(obj: Any) -> Any:
    if isinstance(obj, dict):
        return {k: clean(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [clean(v) for v in obj]
    if isinstance(obj, (np.floating, float)):
        f = float(obj)
        return None if not math.isfinite(f) else float(f"{f:.4g}")
    if isinstance(obj, np.integer):
        return int(obj)
    return obj


def summary_markdown(report: dict) -> str:
    """Kurzfassung für die Zusammenfassung des Laufs auf GitHub."""
    m = report["meta"]

    def num(v: Any, nd: int = 1) -> str:
        return "–" if v is None else f"{v:+.{nd}f}"

    lines = [f"## Backtest {m.get('generated_at', '')}", "", f"- Stocks: **{m.get('n_tickers')}**, prices from {m.get('from')} to {m.get('to')}",
             "- Benchmark: the average stock over the same period. Points per purchase = return minus average stock.", "",
             "| Rule | Verdict | Points per purchase | t-value | after market risk | Purchases | supplies candidates |", "|---|---|---|---|---|---|---|"]
    for s in report["strategies"]:
        tr = s.get("trades") or {}
        lines.append(f"| {s['name']} | {s['verdict']['label']} | {num(tr.get('excess'))} | {num(tr.get('t'))} | {num(tr.get('alpha'))} | "
                     f"{s['n_trades']} | {'yes' if s['verdict']['feeds'] else ''} |")
    return "\n".join(lines) + "\n"


def main(argv: list[str] | None = None) -> int:
    from . import strategies as strat

    ap = argparse.ArgumentParser(description="Signalstudie und Strategietests")
    ap.add_argument("--data", required=True)
    ap.add_argument("--config", default="config.yaml")
    ap.add_argument("--cache-dir", default="data/cache")
    ap.add_argument("--features", default="", help="Zwischenspeicher für die berechneten Matrizen (.npz)")
    ap.add_argument("--out", default="docs/data/backtest.json")
    ap.add_argument("--min-tickers", type=int, default=400, help="unter dieser Zahl von Aktien wird kein Bericht geschrieben")
    ap.add_argument("--cross-check", action="store_true", help="VH-Regeln zusätzlich mit den beiden anderen Hole-Erkennungen rechnen")
    args = ap.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s", datefmt="%H:%M:%S")
    cfg = load_config(args.config)
    D, sec = load(args.data)
    if len(D.tickers) < args.min_tickers:        # gebremster Abruf: lieber keinen Bericht als einen aus halben Daten
        log.error("Nur %d Aktien mit Kursen (mindestens %d nötig). Der bisherige Bericht bleibt unverändert.", len(D.tickers), args.min_tickers)
        return 2
    yahoo = load_yahoo(args.cache_dir)
    if args.features and os.path.exists(args.features):
        z = np.load(args.features)
        F = {k: z[k] for k in z.files}
    else:
        F = build_features(D, sec, yahoo, cfg)
        if args.features:
            np.savez_compressed(args.features, **F)
    report = strat.run_all(D, F, cfg)
    if args.cross_check:
        report["vh_modes"] = strat.vh_cross_check(D, F, yahoo, cfg)
    report["meta"].update({"generated_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d %H:%M UTC"), "from": str(D.dates[0]),
                           "to": str(D.dates[-1]), "n_tickers": len(D.tickers)})
    os.makedirs(os.path.dirname(args.out) or ".", exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as fh:
        json.dump(clean(report), fh, ensure_ascii=False, separators=(",", ":"))
    log.info("Bericht geschrieben: %s", args.out)
    step = os.environ.get("GITHUB_STEP_SUMMARY")
    if step:
        with open(step, "a", encoding="utf-8") as fh:
            fh.write(summary_markdown(clean(report)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
