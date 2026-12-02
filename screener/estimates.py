"""Aktuelle Kennzahlen und Analystenschätzungen von Yahoo Finance (über yfinance, inoffiziell).

Yahoo liefert Gewinn- und Umsatzschätzungen nur für das laufende und das nächste Geschäftsjahr,
dazu teils eine langfristige Wachstumsschätzung. Alles Weitere rechnet fundamentals.py hoch.
"""
from __future__ import annotations

import datetime as dt
import math
import time
from typing import Any

INFO_KEYS = [
    "shortName", "longName", "sector", "industry", "currency", "financialCurrency",
    "marketCap", "enterpriseValue", "sharesOutstanding", "impliedSharesOutstanding", "floatShares",
    "totalDebt", "totalCash", "ebitda", "totalRevenue", "operatingMargins", "operatingCashflow",
    "freeCashflow", "netIncomeToCommon", "returnOnEquity", "trailingEps", "forwardEps",
    "trailingPE", "forwardPE", "bookValue", "dividendYield", "currentPrice", "regularMarketPrice",
    "targetMeanPrice", "numberOfAnalystOpinions", "earningsGrowth", "revenueGrowth", "beta",
    "targetLowPrice", "targetHighPrice", "targetMedianPrice", "recommendationMean", "recommendationKey",
    "fullTimeEmployees", "country", "website",
]


def _num(x: Any) -> float | None:
    try:
        f = float(x)
    except (TypeError, ValueError):
        return None
    return f if math.isfinite(f) else None


def _row(df, period: str, col: str) -> float | None:
    try:
        if df is None or len(df) == 0 or period not in df.index or col not in df.columns:
            return None
        return _num(df.loc[period, col])
    except Exception:
        return None


def _label(df, col: str = "currency") -> str | None:
    """Text aus einer Spalte, die in jeder Zeile dasselbe sagt (bei yfinance die Währung der Schätzungen)."""
    try:
        if df is None or len(df) == 0 or col not in df.columns:
            return None
        for v in df[col]:
            if isinstance(v, str) and v.strip():
                return v.strip()
    except Exception:
        pass
    return None


def parse_ticker(tk: Any, diag: dict[str, int] | None = None) -> dict[str, Any]:
    """Liest aus einem yfinance-Ticker-Objekt die benötigten Felder. Fehlendes bleibt None.

    `diag` zählt mit, woran der Abruf der Kennzahlen scheiterte (nur die Art des Fehlers, keine Meldungstexte).
    """
    out: dict[str, Any] = {}
    try:
        info = tk.info or {}
    except Exception as exc:                      # Rate-Limit nach oben durchreichen
        if exc.__class__.__name__ == "YFRateLimitError":
            raise
        if diag is not None:
            diag[exc.__class__.__name__] = diag.get(exc.__class__.__name__, 0) + 1
        info = {}
    for k in INFO_KEYS:
        v = info.get(k)
        out[k] = v if isinstance(v, str) else _num(v)

    try:
        ee = tk.earnings_estimate
    except Exception as exc:
        if exc.__class__.__name__ == "YFRateLimitError":
            raise
        ee = None
    try:
        re_ = tk.revenue_estimate
    except Exception as exc:
        if exc.__class__.__name__ == "YFRateLimitError":
            raise
        re_ = None
    try:
        ge = tk.growth_estimates
    except Exception as exc:
        if exc.__class__.__name__ == "YFRateLimitError":
            raise
        ge = None

    out["eps_0y"] = _row(ee, "0y", "avg")
    out["eps_1y"] = _row(ee, "+1y", "avg")
    out["eps_year_ago"] = _row(ee, "0y", "yearAgoEps")
    out["eps_analysts"] = _row(ee, "0y", "numberOfAnalysts")
    out["rev_0y"] = _row(re_, "0y", "avg")
    out["rev_1y"] = _row(re_, "+1y", "avg")
    out["rev_year_ago"] = _row(re_, "0y", "yearAgoRevenue")
    # In welcher Währung die Schätzungen stehen, sagt Yahoo dazu. Das ist mal die des Abschlusses, mal die des Kurses.
    out["eps_cur"] = _label(ee)
    out["rev_cur"] = _label(re_)
    ltg = None
    for period in ("LTG", "+5y"):
        ltg = _row(ge, period, "stockTrend")
        if ltg is not None:
            break
    out["ltg"] = ltg
    out["fetched_at"] = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")
    return out


def has_data(rec: dict[str, Any] | None) -> bool:
    return bool(rec) and (rec.get("marketCap") is not None or rec.get("eps_0y") is not None)


def fetch(symbol: str, pause: float = 0.4, retries: int = 2, diag: dict[str, int] | None = None) -> dict[str, Any] | None:
    """Holt Kennzahlen und Schätzungen für eine Aktie. Gibt None zurück, wenn Yahoo nichts liefert."""
    import yfinance as yf

    for attempt in range(retries + 1):
        seen: dict[str, int] = {}
        try:
            rec = parse_ticker(yf.Ticker(symbol), seen)
            time.sleep(pause)
            if has_data(rec):
                return rec
        except Exception as exc:
            if exc.__class__.__name__ == "YFRateLimitError":
                raise
            seen[exc.__class__.__name__] = 1
        if diag is not None and attempt == retries:          # nur der letzte Versuch zählt: eine Aktie, ein Grund
            reason = next(iter(seen), "ohne Kennzahlen")
            diag[reason] = diag.get(reason, 0) + 1
        time.sleep(pause * (attempt + 2))
    return None
