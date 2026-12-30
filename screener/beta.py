"""Beta je Branche ohne Schulden, für den Zinssatz im DCF (fundamentals.cost_of_equity).

Beta sagt, wie stark eine Aktie die Bewegungen ihres Marktes mitmacht: 1 heißt genauso stark, 1,5 anderthalbmal so stark.
Der Weg in zwei Schritten: Beta jeder Aktie messen (betas), daraus je Branche den Median ohne Schulden bilden
(by_industry). fundamentals.cost_of_equity rechnet dann die Schulden der einzelnen Firma wieder hinein.

Warum nicht das gemessene Beta der Firma selbst? Weil darin die Schulden nicht zu sehen sind. Innerhalb einer Branche hing
es im Dezember 2026 nicht von der Verschuldung ab (Steigung 0,02 ± 0,03, nach der Theorie wäre sie 1), und hoch
verschuldete Firmen bekämen denselben Zinssatz wie schuldenfreie. Der Median einer Branche schwankt zudem viel weniger.

Yahoo nennt auch ein Beta, misst es aber offenbar gegen den US-Markt. Außerhalb der USA kommt dabei fast nichts heraus: In
Japan lag der Median im Dezember 2026 bei 0,35, in Indien bei 0,36 und in Indonesien bei 0,10. Deshalb rechnet der Lauf
selbst, aus den Wochenkursen der letzten Jahre und gegen alle Aktien, die in derselben Währung gehandelt werden.
"""
from __future__ import annotations

import math
from typing import Any

import numpy as np
import pandas as pd

from .yfund import quote_unit

MAX_WEIGHT = 0.10       # Höchstgewicht einer Aktie im Heimatmarkt: Sonst wäre der Markt in Taiwan oder Korea fast nur eine Firma
MIN_STOCKS = 20         # weniger Aktien in einer Währung ergeben keinen Markt, gegen den sich messen ließe
MIN_WEEKS = 104         # weniger gemeinsame Wochen ergeben kein verlässliches Beta
MAX_MOVE = 0.5          # Wochenrenditen darüber zählen nur bis hier: Ein Übernahmesprung oder Datenfehler soll nicht alles bestimmen
MIN_INDUSTRY = 10       # weniger Firmen ergeben keinen brauchbaren Median für ihre Branche
WEEK = 7


def weekly_returns(px: dict[str, pd.DataFrame], tickers: list[str], years: int) -> np.ndarray:
    """Wochenrenditen (Freitag zu Freitag) als Tabelle Woche × Aktie. Eine Woche ohne Handel bleibt leer."""
    last = max((px[t].index[-1] for t in tickers), default=None)
    if last is None:
        return np.empty((0, 0))
    end = np.datetime64(pd.Timestamp(last).normalize(), "D").astype("int64")
    friday = end - (end - 1) % WEEK             # Tag 1 seit 1970 war ein Freitag; die angebrochene Woche zählt nicht
    weeks = friday - WEEK * np.arange(round(years * 365.25 / WEEK), -1, -1)
    close = np.full((len(weeks), len(tickers)), np.nan)
    for j, t in enumerate(tickers):
        days = pd.DatetimeIndex(px[t].index).values.astype("datetime64[D]").astype("int64")
        c = px[t]["Close"].to_numpy(dtype=float)
        pos = np.searchsorted(days, weeks, side="right") - 1
        fresh = (pos >= 0) & (weeks - days[np.maximum(pos, 0)] < WEEK)
        close[fresh, j] = c[pos[fresh]]
    close[~(close > 0)] = np.nan
    return np.clip(close[1:] / close[:-1] - 1.0, -MAX_MOVE, MAX_MOVE)


def _capped(weights: np.ndarray) -> np.ndarray:
    """Anteile am Börsenwert, jeder höchstens MAX_WEIGHT. Was oben wegfällt, verteilt sich auf die übrigen."""
    w = weights / weights.sum()
    cap = max(MAX_WEIGHT, 1.0 / len(w))
    for _ in range(len(w)):
        over = w > cap + 1e-12
        if not over.any():
            break
        w[over] = cap
        rest = w < cap - 1e-12
        if not rest.any():
            break
        w[rest] *= (1.0 - w[~rest].sum()) / w[rest].sum()
    return w


def against_market(returns: np.ndarray, weights: np.ndarray) -> np.ndarray:
    """Beta jeder Spalte gegen den gewichteten Durchschnitt aller Spalten. Zu kurze Reihen bleiben leer."""
    there = np.isfinite(returns)
    w = _capped(weights)
    mass = there @ w
    market = np.full(len(returns), np.nan)
    enough = mass > 0.5                         # Feiertagswochen, in denen kaum jemand gehandelt wurde, zählen nicht
    market[enough] = (np.where(there, returns, 0.0) @ w)[enough] / mass[enough]
    out = np.full(returns.shape[1], np.nan)
    for j in range(returns.shape[1]):
        ok = there[:, j] & enough
        if ok.sum() < MIN_WEEKS:
            continue
        m = market[ok] - market[ok].mean()
        var = float(m @ m)
        if var > 0:
            out[j] = float(m @ (returns[ok, j] - returns[ok, j].mean())) / var
    return out


def betas(px: dict[str, pd.DataFrame], yh_cache: dict[str, Any], years: int = 5) -> dict[str, float]:
    """Gemessenes Beta je Aktie, nur wo Währung, Börsenwert, Markt und Kursreihe reichen."""
    markets: dict[str, list[tuple[str, float]]] = {}
    for t, df in px.items():
        yh = yh_cache.get(t) or {}
        cur = quote_unit(yh.get("currency") if isinstance(yh.get("currency"), str) else None)[0]
        cap = yh.get("marketCap")
        if cur and df is not None and len(df) and isinstance(cap, (int, float)) and math.isfinite(cap) and cap > 0:
            markets.setdefault(cur, []).append((t, float(cap)))
    out: dict[str, float] = {}
    for stocks in markets.values():
        if len(stocks) < MIN_STOCKS:
            continue
        tickers = [t for t, _ in stocks]
        values = against_market(weekly_returns(px, tickers, years), np.array([c for _, c in stocks]))
        out.update({t: float(b) for t, b in zip(tickers, values) if math.isfinite(b)})
    return out


def levered(asset_beta: float, debt: float, tax: float) -> float:
    """Schulden machen den Gewinn der Aktionäre beweglicher (Hamada). `debt` = Nettoschulden durch Börsenwert; ein
    Barbestand senkt das Beta nicht, weil das DCF ihn auch nicht mitbewertet."""
    return asset_beta * (1.0 + (1.0 - tax) * max(0.0, debt))


def by_industry(measured: dict[str, float], debt: dict[str, float], industry: dict[str, str], tax: float) -> dict[str, float]:
    """Median der gemessenen Betas je Branche, jedes vorher um die Schulden seiner Firma bereinigt."""
    groups: dict[str, list[float]] = {}
    for t, b in measured.items():
        if t in debt and industry.get(t):
            groups.setdefault(industry[t], []).append(b / levered(1.0, debt[t], tax))
    return {name: float(np.median(v)) for name, v in groups.items() if len(v) >= MIN_INDUSTRY}
