"""ETFs und Zweitnotierungen: Titel, die nur einen Kurs brauchen, dazu die Wechselkurse der letzten Jahre.

Sie stehen in data/universe/extra.csv und erscheinen nicht in der Aktienliste, denn für einen ETF gibt es weder Gewinn noch KGV.
Das Trading Journal, das Portfolio, die Listen und der Chart finden sie trotzdem: `docs/data/funds.json` hat je Titel eine Zeile
mit Kurs und Veränderungen, dazu kommen Zeitreihen und Tageskerzen wie bei jeder Aktie. `docs/data/fx/<Währung>.json` sind die
täglichen Wechselkurse zum Dollar, mit denen die Seite die Wertentwicklung des Portfolios in einer Währung rechnet.
"""
from __future__ import annotations

import json
import logging
import math
import os
from typing import Any

import numpy as np
import pandas as pd

from . import prices, signals, universe, yfund

log = logging.getLogger("screener.funds")
FIELDS = ["price", "date", "chg_1d", "chg_5d", "chg_1m", "chg_1y", "spark", "hi52_dist", "lo52_dist"]
WEEKS, MIN_WEEKS = 104, 40                        # wie in docs/portfolio.js
FX_ALWAYS = {"EUR", "USD", "GBP", "CHF"}          # in diesen Währungen führen Nutzer ihr Journal, auch wenn keine Aktie sie braucht

# Welche Länder hinter einer Region stehen. Jede andere Region ist der Name eines Landes, »World« sind alle.
REGIONS = {
    "Europe": universe.REGIONS["Europe"],
    "Asia-Pacific": ["AU", "NZ", "HK", "SG", "CN", "KR", "TW", "IN", "MY", "TH", "ID", "PH"],
    "Latin America": universe.REGIONS["Latin America"],
    "Emerging markets": ["CN", "IN", "KR", "TW", "BR", "MX", "CL", "CO", "SA", "AE", "QA", "KW", "TR", "ZA", "EG", "MY", "TH", "ID", "PH",
                         "VN", "PK", "PL", "GR", "HU", "CZ", "RO"],
}
COUNTRY = {**{name: code for code, name in universe.COUNTRY.items()}, "United States": "US"}
NO_STOCKS = {"Bonds", "Commodities"}              # Anleihen und Rohstoffe enthalten keine Aktien
OWN_SECTOR = {"Broad market", "Themes"}           # keine Branche, sondern der ganze Markt oder eine Mischung


def weekly_sd(df: pd.DataFrame) -> float | None:
    """Schwankung der Wochenrenditen der letzten zwei Jahre, gerechnet wie auf der Seite (portfolio.js)."""
    c = prices.to_weekly(df)["Close"].to_numpy(dtype=float)[-(WEEKS + 1):]
    r = c[1:] / c[:-1] - 1.0
    r = r[(r > -2 / 3) & (r < 2)]
    return float(np.std(r, ddof=1)) if len(r) >= MIN_WEEKS else None


def inner_sd(rows: list[dict], sd: dict[str, float], region: str, sector: str) -> float | None:
    """Wie stark die einzelnen Aktien in so einem ETF üblicherweise schwanken, nach Börsenwert gewichtet.

    Damit erkennt der Streuungswert des Portfolios, wie viel ein ETF in sich schon streut: Der ganze Weltmarkt schwankt viel weniger
    als die Aktien, aus denen er besteht. Gerechnet wird mit den Aktien des Screeners aus Region und Sektor, nicht mit den
    tatsächlichen Beständen des ETFs.
    """
    if sector in NO_STOCKS:
        return None
    lands = None if region == "World" else set(REGIONS.get(region) or [COUNTRY.get(region)])
    top = total = 0.0
    for r in rows:
        s, cap = sd.get(r["ticker"]), r.get("mcap_usd")
        if s is None or not isinstance(cap, (int, float)) or not cap > 0 or (lands is not None and r.get("ctry") not in lands):
            continue
        if sector not in OWN_SECTOR and r.get("sector") != sector:
            continue
        top += cap * s
        total += cap
    return top / total if total > 0 else None


def build(extra: pd.DataFrame, px: dict[str, pd.DataFrame], rows: list[dict], stock_px: dict[str, pd.DataFrame], tickers: dict[str, str],
          cfg: dict) -> list[dict[str, Any]]:
    """Je ETF und Zweitnotierung { row, detail, df }. rows und stock_px sind die Aktien des Laufs, tickers deren Yahoo-Kürzel."""
    main_of = {tickers.get(r["ticker"], r["ticker"]): r for r in rows}
    sd = {r["ticker"]: s for r in rows if (df := stock_px.get(tickers.get(r["ticker"], r["ticker"]))) is not None and (s := weekly_sd(df))}
    spread: dict[tuple[str, str], float | None] = {}
    newest = max((df.index[-1] for df in px.values() if len(df)), default=None)
    out = []
    for x in extra[extra["kind"] != "stock"].itertuples():
        df, main = px.get(x.ticker), main_of.get(x.main)
        if df is None or x.ticker in main_of or (newest - df.index[-1]).days > int(cfg["prices"].get("stale_days", 10)):
            continue
        if x.kind == "line" and main is None:
            continue
        try:
            res = signals.analyse(df, None, cfg)
        except Exception:                         # ein einzelner Titel darf die übrigen nicht aufhalten
            log.exception("Fehler bei %s", x.ticker)
            continue
        row: dict[str, Any] = {"ticker": x.ticker, "name": x.name or main["name"], "kind": x.kind, "cur": x.cur}
        if x.kind == "line":
            row["main"] = main["ticker"]
        else:
            key = (x.region, x.sector)
            if key not in spread:
                spread[key] = inner_sd(rows, sd, *key)
            row.update(sector=x.sector, region=x.region, inner=spread[key])
        row.update({k: res.get(k) for k in FIELDS})
        series = res["_series"]
        out.append({"row": row, "df": df, "detail": {"v": 1, "ticker": x.ticker, "date": row["date"], "w": series["w"], "d": series["d"], "fy": None}})
    return out


def _digits(v: Any) -> Any:
    return float(f"{v:.6g}") if isinstance(v, float) and math.isfinite(v) else None if isinstance(v, float) else v


def write(items: list[dict], date: str | None, out_dir: str) -> None:
    rows = [{k: _digits(v) for k, v in x["row"].items() if v is not None} for x in items]
    with open(os.path.join(out_dir, "funds.json"), "w", encoding="utf-8") as fh:
        json.dump({"v": 1, "date": date, "rows": rows}, fh, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    log.info("ETFs und Zweitnotierungen: %d", len(rows))


def write_fx(fx: yfund.Fx, out_dir: str) -> int:
    """Je Währung eine Datei mit den Einheiten je Dollar: Tage und Kurse als ganze Zahlen, jeweils der Abstand zum Vortag."""
    folder = os.path.join(out_dir, "fx")
    os.makedirs(folder, exist_ok=True)
    for cur, s in fx.per_usd.items():
        days = pd.DatetimeIndex(s.index).tz_localize(None).values.astype("datetime64[D]").astype("int64")
        v = s.to_numpy(dtype=float)
        k = max(0, 6 - math.ceil(math.log10(float(np.median(v)))))              # rund sechs gültige Ziffern, bei EUR wie bei IDR
        data = {"k": k, "d": np.diff(days, prepend=0).tolist(), "c": np.diff(np.rint(v * 10 ** k).astype("int64"), prepend=0).tolist()}
        with open(os.path.join(folder, f"{cur}.json"), "w", encoding="utf-8") as fh:
            json.dump(data, fh, separators=(",", ":"), allow_nan=False)
    return len(fx.per_usd)


def load(extra: pd.DataFrame, cfg: dict) -> dict[str, pd.DataFrame]:
    px = prices.download(list(extra[extra["kind"] != "stock"]["ticker"]), cfg)
    prices.trim_unfinished(px)
    return px
