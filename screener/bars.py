"""Tageskerzen je Aktie für den Online-Chart (docs/chart) und das Verzeichnis für seine Aktiensuche.

Je Aktie eine Datei `bars/<Yahoo-Kürzel>.bin`: JSON, mit gzip gepackt und erst im Browser entpackt. GitHub Pages würde
JSON zwar gepackt übertragen, aber ungepackt speichern; bei 7.500 Aktien wären das über 500 statt rund 170 MB. Die Endung
.bin verhindert, dass ein Server die Datei schon unterwegs entpackt. Gelesen wird das Format in chart/bars.js.
"""
from __future__ import annotations

import gzip
import json
import logging
import math
import os
from typing import Any

import numpy as np
import pandas as pd

from .symbols import file_key

log = logging.getLogger("screener.bars")


def _digits(close: np.ndarray) -> int:
    """Nachkommastellen, mit denen auch die niedrigsten Kurse der Reihe auf etwa fünf Stellen genau bleiben."""
    return min(8, max(2, math.ceil(5 - math.log10(float(np.percentile(close, 5))))))


def _diff(a: np.ndarray) -> list[int]:
    return np.diff(a, prepend=0).tolist()


def pack(df: pd.DataFrame) -> dict[str, Any]:
    """Kursreihe als ganze Zahlen. Abstände statt voller Werte: Kleine, ähnliche Zahlen packt gzip viel besser.

    k Nachkommastellen, d Tage seit 1970 und c Schlusskurs (jeweils Abstand zum Vortag), o, h, l Abstand zum Schlusskurs,
    v Volumen mit fünf gültigen Ziffern. dv und sp: Dividenden je Aktie und Aktiensplits mit ihrem Tag, für die Wertentwicklung
    des Portfolios (docs/performance.js); die Dividenden sind wie die Kurse um spätere Splits bereinigt.
    """
    close = df["Close"].to_numpy(dtype=float)
    k = _digits(close)

    def ints(values: np.ndarray) -> np.ndarray:
        return np.rint(values * 10 ** k).astype("int64")

    c = ints(close)
    o = ints(df["Open"].to_numpy(dtype=float))
    h = np.maximum(ints(df["High"].to_numpy(dtype=float)), np.maximum(o, c))       # Yahoo liefert vereinzelt Hochs unter dem Schlusskurs
    low = np.minimum(ints(df["Low"].to_numpy(dtype=float)), np.minimum(o, c))
    v = np.nan_to_num(df["Volume"].to_numpy(dtype=float))
    unit = 10.0 ** np.maximum(0, np.floor(np.log10(np.maximum(v, 1))) - 4)
    days = pd.DatetimeIndex(df.index).values.astype("datetime64[D]").astype("int64")
    out = {"k": k, "d": _diff(days), "c": _diff(c), "o": (o - c).tolist(), "h": (h - c).tolist(), "l": (c - low).tolist(),
           "v": (np.rint(v / unit) * unit).astype("int64").tolist()}
    for key, col in (("dv", "Dividends"), ("sp", "Stock Splits")):
        events = df[col].to_numpy(dtype=float) if col in df.columns else np.zeros(len(df))
        if (events > 0).any():
            out[key] = [[int(days[i]), float(f"{events[i]:.7g}")] for i in np.flatnonzero(events > 0)]
    return out


def save(folder: str, ticker: str, data: dict[str, Any]) -> None:
    blob = json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode()
    with open(os.path.join(folder, f"{file_key(ticker)}.bin"), "wb") as fh:
        fh.write(gzip.compress(blob, 6, mtime=0))


def _pct(x: Any) -> float | None:
    return round(x, 2) if isinstance(x, (int, float)) and math.isfinite(x) else None


def _count(x: Any) -> int | None:
    return int(x) if isinstance(x, (int, float)) and math.isfinite(x) and x > 0 else None


def write(uni: pd.DataFrame, px: dict[str, pd.DataFrame], yh_cache: dict, rows: list[dict], date: str | None, out_dir: str,
          more: list[dict] | None = None) -> int:
    """Schreibt die Kursdateien aller Aktien mit Ergebnis und danach das Verzeichnis. Gibt die Zahl der Aktien zurück.

    `more` sind die ETFs und Zweitnotierungen (funds.build). Bei einer Zweitnotierung nennt das Verzeichnis als fünfte Angabe die
    Aktie im Screener, damit der Chart den Weg dorthin findet.
    """
    folder = os.path.join(out_dir, "bars")
    os.makedirs(folder, exist_ok=True)
    by_symbol = {r["ticker"]: r for r in rows}
    index = []
    for u in uni.itertuples():
        row, df = by_symbol.get(u.symbol), px.get(u.ticker)
        if row is None or df is None or not len(df):
            continue
        yh = yh_cache.get(u.ticker) or {}
        shares = _count(yh.get("impliedSharesOutstanding")) or _count(yh.get("sharesOutstanding"))
        cur = row.get("cur") or ("USD" if (row.get("ctry") or "US") == "US" else None)
        data = {"n": row["name"], "cur": cur, "f": _count(yh.get("floatShares")), "s": shares, **pack(df)}
        save(folder, u.ticker, data)
        isin = getattr(u, "isin", None)
        index.append([u.ticker, row["name"], isin if isinstance(isin, str) else "", _pct(row.get("chg_1d"))])
    yahoo = dict(zip(uni["symbol"], uni["ticker"]))                           # der Chart kennt nur die Kürzel von Yahoo (BRK-B)
    for x in more or []:
        row = x["row"]
        save(folder, row["ticker"], {"n": row["name"], "cur": row["cur"], "f": None, "s": None, **pack(x["df"])})
        index.append([row["ticker"], row["name"], "", _pct(row.get("chg_1d"))] + ([yahoo.get(row["main"], row["main"])] if row.get("main") else []))
    # Das Verzeichnis zuletzt: Es nennt nur Aktien, deren Datei schon da ist.
    with open(os.path.join(folder, "index.json"), "w", encoding="utf-8") as fh:
        json.dump({"v": 1, "date": date, "rows": index}, fh, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    log.info("Kursdateien für den Online-Chart: %d", len(index))
    return len(index)
