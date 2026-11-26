"""Technische Grundbausteine und die einfachen Signale (RSI, Divergenz, Durchschnitte, Kapitulation).

Alle Funktionen arbeiten auf numpy-Arrays in zeitlicher Reihenfolge (ältester Wert zuerst).
Die Glättungen folgen den TradingView-Definitionen (ta.rma mit SMA-Start, ta.ema mit Startwert).
"""
from __future__ import annotations

import numpy as np

NAN = float("nan")


# ─────────────────────────── Bausteine ───────────────────────────

def sma(x: np.ndarray, n: int) -> np.ndarray:
    x = np.asarray(x, dtype=float)
    out = np.full(len(x), NAN)
    if n <= 0 or len(x) < n:
        return out
    c = np.cumsum(np.where(np.isnan(x), 0.0, x))
    cnt = np.cumsum(~np.isnan(x))
    s = c[n - 1:] - np.concatenate(([0.0], c[:-n]))
    k = cnt[n - 1:] - np.concatenate(([0], cnt[:-n]))
    res = s / n
    res[k < n] = NAN
    out[n - 1:] = res
    return out


def rma(x: np.ndarray, n: int) -> np.ndarray:
    """Wilder-Glättung wie ta.rma: Start mit dem einfachen Durchschnitt der ersten n Werte."""
    x = np.asarray(x, dtype=float)
    out = np.full(len(x), NAN)
    valid = np.flatnonzero(~np.isnan(x))
    if len(valid) < n:
        return out
    s = valid[0]
    if s + n > len(x) or np.isnan(x[s:s + n]).any():
        # Lücken am Anfang: ersten lückenlosen Block suchen
        ok = False
        for s in valid:
            if s + n <= len(x) and not np.isnan(x[s:s + n]).any():
                ok = True
                break
        if not ok:
            return out
    prev = float(np.mean(x[s:s + n]))
    out[s + n - 1] = prev
    a = 1.0 / n
    for i in range(s + n, len(x)):
        v = x[i]
        if not np.isnan(v):
            prev = a * v + (1.0 - a) * prev
        out[i] = prev
    return out


def ema(x: np.ndarray, n: int) -> np.ndarray:
    """Exponentieller Durchschnitt wie ta.ema: Start mit dem ersten gültigen Wert."""
    x = np.asarray(x, dtype=float)
    out = np.full(len(x), NAN)
    a = 2.0 / (n + 1.0)
    prev = NAN
    for i in range(len(x)):
        v = x[i]
        if np.isnan(v):
            out[i] = prev
            continue
        prev = v if np.isnan(prev) else a * v + (1.0 - a) * prev
        out[i] = prev
    return out


def rolling_max(x: np.ndarray, n: int) -> np.ndarray:
    x = np.asarray(x, dtype=float)
    out = np.full(len(x), NAN)
    if len(x) < n:
        return out
    w = np.lib.stride_tricks.sliding_window_view(x, n)
    out[n - 1:] = w.max(axis=1)
    return out


def rolling_min(x: np.ndarray, n: int) -> np.ndarray:
    x = np.asarray(x, dtype=float)
    out = np.full(len(x), NAN)
    if len(x) < n:
        return out
    w = np.lib.stride_tricks.sliding_window_view(x, n)
    out[n - 1:] = w.min(axis=1)
    return out


def true_range(h: np.ndarray, l: np.ndarray, c: np.ndarray) -> np.ndarray:
    pc = np.concatenate(([NAN], c[:-1]))
    tr = np.maximum(h, np.where(np.isnan(pc), h, pc)) - np.minimum(l, np.where(np.isnan(pc), l, pc))
    return tr


def pivots(x: np.ndarray, n: int, kind: str) -> np.ndarray:
    """Bestätigte Swing-Punkte. out[i] = Wert des Pivots, der bei Bar i-n liegt und bei Bar i bestätigt ist.

    Ein Pivot muss das eindeutige Extrem seines Fensters (n Bars links und rechts) sein.
    """
    x = np.asarray(x, dtype=float)
    out = np.full(len(x), NAN)
    if len(x) < 2 * n + 1:
        return out
    w = np.lib.stride_tricks.sliding_window_view(x, 2 * n + 1)
    centre = w[:, n]
    if kind == "high":
        ext = w.max(axis=1)
    else:
        ext = w.min(axis=1)
    uniq = (w == ext[:, None]).sum(axis=1) == 1
    hit = (centre == ext) & uniq
    idx = np.flatnonzero(hit) + 2 * n     # Bar, an dem der Pivot bestätigt ist
    out[idx] = centre[hit]
    return out


def rsi(close: np.ndarray, n: int = 14) -> np.ndarray:
    close = np.asarray(close, dtype=float)
    out = np.full(len(close), NAN)
    if len(close) <= n:
        return out
    d = np.diff(close)
    up = np.concatenate(([NAN], np.maximum(d, 0.0)))
    dn = np.concatenate(([NAN], np.maximum(-d, 0.0)))
    au, ad = rma(up, n), rma(dn, n)
    with np.errstate(divide="ignore", invalid="ignore"):
        rs = au / ad
        out = 100.0 - 100.0 / (1.0 + rs)
    out[(ad == 0) & ~np.isnan(au)] = 100.0
    out[(au == 0) & (ad == 0)] = 50.0
    return out


def bars_since(flags: np.ndarray) -> int | None:
    """Anzahl Bars seit dem letzten True (0 = letzter Bar). None, wenn nie."""
    idx = np.flatnonzero(np.asarray(flags, dtype=bool))
    if len(idx) == 0:
        return None
    return int(len(flags) - 1 - idx[-1])


# ─────────────────────────── Signale ───────────────────────────

def bullish_divergence(low: np.ndarray, rsi_v: np.ndarray, piv: int, max_gap: int,
                       min_gap: int = 5, rsi_max_first: float = 40.0) -> np.ndarray:
    """Bullische RSI-Divergenz: tieferes Kurstief bei höherem RSI-Tief.

    Verglichen werden zwei aufeinanderfolgende bestätigte Swing-Tiefs. Das Signal steht auf dem Bar,
    an dem das zweite Tief bestätigt ist (piv Bars nach dem Tief), es schaut also nicht in die Zukunft.
    """
    n = len(low)
    out = np.zeros(n, dtype=bool)
    pl = pivots(low, piv, "low")
    conf = np.flatnonzero(~np.isnan(pl))
    prev_c = None
    for ci in conf:
        c = ci - piv                         # Position des Tiefs
        if prev_c is not None:
            gap = c - prev_c
            r1, r2 = rsi_v[prev_c], rsi_v[c]
            if (min_gap <= gap <= max_gap and not np.isnan(r1) and not np.isnan(r2)
                    and low[c] < low[prev_c] and r2 > r1 and r1 < rsi_max_first):
                out[ci] = True
        prev_c = c
    return out


def capitulation(low: np.ndarray, close: np.ndarray, volume: np.ndarray,
                 lookback: int, vol_avg: int, vol_mult: float) -> np.ndarray:
    """Kapitulation: neues Tief über `lookback` Bars bei Volumen ≥ vol_mult × Durchschnitt der Vor-Bars."""
    n = len(low)
    out = np.zeros(n, dtype=bool)
    if n < max(lookback, vol_avg) + 2:
        lookback = min(lookback, max(20, n - 2))
        if n < max(lookback, vol_avg) + 2:
            return out
    prior_low = np.concatenate(([NAN], rolling_min(low, lookback)[:-1]))
    prior_vol = np.concatenate(([NAN], sma(volume, vol_avg)[:-1]))
    with np.errstate(invalid="ignore"):
        out = (low < prior_low) & (volume >= vol_mult * prior_vol) & (prior_vol > 0)
    return np.nan_to_num(out, nan=0).astype(bool)


def pct_vs_sma(close: np.ndarray, n: int) -> float:
    """Abstand des letzten Schlusskurses zum einfachen Durchschnitt in Prozent (negativ = darunter)."""
    if len(close) < n:
        return NAN
    m = float(np.mean(close[-n:]))
    if not np.isfinite(m) or m <= 0:
        return NAN
    return (float(close[-1]) / m - 1.0) * 100.0
