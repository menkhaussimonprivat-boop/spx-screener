"""Erzeugt erfundene Beispieldaten, damit sich Pipeline und Dashboard ohne Internet prüfen lassen.

Die Ticker heißen DEMO01 … und haben nichts mit echten Unternehmen zu tun.
"""
from __future__ import annotations

import datetime as dt
import math
import random

import numpy as np
import pandas as pd

SECTORS = ["Information Technology", "Health Care", "Financials", "Industrials", "Consumer Staples",
           "Energy", "Real Estate", "Utilities", "Communication Services", "Materials"]


def synth_prices(seed: int, n: int = 2600, start: float = 60.0, vol: float = 0.018,
                 crash: bool = False, end: str | None = None, growth: float | None = None) -> pd.DataFrame:
    rnd = random.Random(seed)
    idx = pd.bdate_range(end=end or dt.date.today().isoformat(), periods=n)
    rows = []
    c = start * math.exp(rnd.gauss(0, 0.5))
    trend0 = c
    drift = 0.0004
    for i in range(n):
        if i % 220 == 0:
            drift = rnd.choice([-0.0012, -0.0004, 0.0003, 0.0008, 0.0014])
            if growth is not None:               # Kurs folgt grob dem Unternehmenswachstum, mit wechselnden Phasen
                drift = growth / 252.0 + rnd.choice([-0.0009, -0.0004, 0.0, 0.0004, 0.0008])
        shock = 0.0
        if crash and n - 90 <= i < n - 60:
            shock = -0.02                       # Ausverkauf kurz vor dem Ende der Reihe
        pull = 0.0
        if growth is not None:                   # der Kurs pendelt um seinen Wachstumspfad, statt beliebig wegzulaufen
            pull = -math.log(c / (trend0 * math.exp(growth / 252.0 * i))) / 500.0
        op = c * math.exp(rnd.gauss(0, vol * 0.3))
        cl = op * math.exp(rnd.gauss(drift + pull + shock, vol))
        hi = max(op, cl) * math.exp(abs(rnd.gauss(0, vol * 0.5)))
        lo = min(op, cl) * math.exp(-abs(rnd.gauss(0, vol * 0.5)))
        volu = 4e6 * math.exp(rnd.gauss(0, 0.45)) * (1 + 25 * abs(math.log(cl / c)))
        rows.append((op, hi, lo, cl, volu, 0.0, 0.0))
        c = cl
    return pd.DataFrame(rows, index=idx, columns=["Open", "High", "Low", "Close", "Volume", "Stock Splits", "Dividends"])


def synth_fundamentals(seed: int, price: float, sector: str, last_bar: pd.Timestamp,
                       growth: float | None = None) -> tuple[dict, dict]:
    """Erfundene Jahresabschlüsse (wie aus sec.extract_annual) und Yahoo-Kennzahlen."""
    rnd = random.Random(seed * 7 + 1)
    shares = rnd.uniform(0.2e9, 3e9)
    mcap = price * shares
    growth = rnd.uniform(-0.02, 0.16) if growth is None else growth
    margin = rnd.uniform(0.06, 0.32)
    pe_now = rnd.uniform(9, 38)
    ni_now = mcap / pe_now
    rev_now = ni_now / (margin * 0.78)
    years = []
    fy_end = dt.date(last_bar.year - 1, 12, 31)
    for k in range(11, -1, -1):
        end = dt.date(fy_end.year - k, 12, 31)
        f = (1 + growth) ** (-k) * math.exp(rnd.gauss(0, 0.05))
        rev = rev_now * f
        ebit = rev * margin * math.exp(rnd.gauss(0, 0.12))
        if rnd.random() < 0.04:
            ebit *= -0.3
        ni = ebit * 0.78
        ocf = ni * rnd.uniform(1.05, 1.4)
        capex = ocf * rnd.uniform(0.1, 0.45)
        assets = rev * rnd.uniform(0.9, 2.2)
        equity = assets * rnd.uniform(0.2, 0.6)
        years.append({
            "end": end.isoformat(), "filed": (end + dt.timedelta(days=50)).isoformat(),
            "revenue": rev, "ebit": ebit, "ebit_est": False, "net_income": ni, "ocf": ocf, "capex": capex,
            "equity": equity, "assets": assets, "liab_current": assets * rnd.uniform(0.12, 0.3),
            "goodwill": assets * rnd.uniform(0.0, 0.2), "cash": assets * rnd.uniform(0.03, 0.2),
            "debt": assets * rnd.uniform(0.0, 0.4), "shares": shares * (1.01 ** k),
            "shares_filed": (end + dt.timedelta(days=50)).isoformat(),
        })
    sec = {"entity": f"Demo {seed}", "cik": 0, "years": years, "fetched_at": dt.date.today().isoformat()}
    eps_ttm = ni_now / shares
    g = _clip(growth + rnd.gauss(0, 0.03), -0.05, 0.25)
    yh = {
        "shortName": f"Demo Corp {seed:02d}", "sector": sector, "marketCap": mcap, "sharesOutstanding": shares,
        "floatShares": shares * 0.95, "totalDebt": years[-1]["debt"], "totalCash": years[-1]["cash"],
        "trailingEps": eps_ttm, "eps_year_ago": eps_ttm, "eps_0y": eps_ttm * (1 + g), "eps_1y": eps_ttm * (1 + g) ** 2,
        "rev_year_ago": rev_now, "rev_0y": rev_now * (1 + g * 0.8), "rev_1y": rev_now * (1 + g * 0.8) ** 2,
        "ltg": g if rnd.random() < 0.7 else None, "freeCashflow": years[-1]["ocf"] - years[-1]["capex"],
        "fetched_at": dt.date.today().isoformat(),
    }
    tgt = price * rnd.uniform(0.9, 1.45)
    rec = rnd.uniform(1.4, 3.3)
    yh.update({
        "targetMeanPrice": tgt, "targetLowPrice": tgt * rnd.uniform(0.6, 0.85), "targetHighPrice": tgt * rnd.uniform(1.15, 1.5),
        "numberOfAnalystOpinions": rnd.randint(6, 42), "recommendationMean": rec,
        "recommendationKey": "strong_buy" if rec < 1.5 else "buy" if rec < 2.5 else "hold",
        "industry": "Sample industry", "fullTimeEmployees": rnd.randint(2, 180) * 1000, "country": "United States",
    })
    return sec, yh


def _clip(x: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, x))


def _add_payouts(rnd: random.Random, df: pd.DataFrame, sec: dict, yh: dict, growth: float) -> None:
    """Quartalsdividenden in die Kursreihe und Ausschüttungen in die Jahresabschlüsse schreiben (zwei von drei Aktien zahlen)."""
    payout = rnd.uniform(0.15, 0.65) if rnd.random() < 0.67 else 0.0
    dps_now = max(0.0, yh["trailingEps"]) * payout
    div = np.zeros(len(df))
    if dps_now > 0:                              # Zahlung am ersten Handelstag im März, Juni, September und Dezember
        last_year, seen = df.index[-1].year, set()
        for i, ts in enumerate(df.index):
            if ts.month in (3, 6, 9, 12) and (ts.year, ts.month) not in seen:
                seen.add((ts.year, ts.month))
                div[i] = dps_now / 4.0 * (1.0 + max(growth, 0.0)) ** (-(last_year - ts.year))
    df["Dividends"] = div
    for k, year in enumerate(reversed(sec["years"])):
        dps_year = dps_now * (1.0 + max(growth, 0.0)) ** (-(k + 1))
        year["dividends"] = dps_year * year["shares"]
        year["buybacks"] = max(0.0, year["net_income"]) * rnd.uniform(0.0, 0.7)


def build(n_tickers: int = 40, seed: int = 11, end: str | None = None) -> tuple[pd.DataFrame, dict, dict, dict]:
    """Universum, Kurse, SEC-Cache und Yahoo-Cache für die Demo.

    Die Kurse enden am Tag `end`, ohne Angabe heute. Tests geben ein festes Datum an: Endet die Reihe heute,
    verschieben sich die Wochenkerzen mit jedem Kalendertag, und ein Ergebnis knapp an einer Schwelle kippt.
    """
    rnd = random.Random(seed)
    uni_rows, px, sec_cache, yh_cache = [], {}, {}, {}
    for i in range(1, n_tickers + 1):
        t = f"DEMO{i:02d}"
        sector = SECTORS[i % len(SECTORS)]
        growth = rnd.uniform(-0.02, 0.16)
        df = synth_prices(seed * 100 + i, crash=(i % 6 == 0), vol=rnd.uniform(0.012, 0.03), end=end, growth=growth)
        px[t] = df
        s, y = synth_fundamentals(seed * 100 + i, float(df["Close"].iloc[-1]), sector, df.index[-1], growth=growth)
        _add_payouts(rnd, df, s, y, growth)
        sec_cache[t], yh_cache[t] = s, y
        uni_rows.append({"symbol": t, "ticker": t, "name": y["shortName"], "sector": sector,
                         "sub_industry": "Sample", "cik": float("nan")})
    return pd.DataFrame(uni_rows), px, sec_cache, yh_cache


def funds(seed: int = 7, end: str | None = None) -> tuple[pd.DataFrame, dict]:
    """Zwei erfundene ETFs und eine Zweitnotierung für die Demo, wie universe.load_extra und funds.load sie liefern."""
    rows = [("DEMOETF1", "Demo World ETF (Acc)", "etf", "Broad market", "World", "USD", ""),
            ("DEMOETF2", "Demo Technology ETF (Acc)", "etf", SECTORS[1], "United States", "USD", ""),
            ("DEMO01.L", "", "line", "", "", "GBp", "DEMO01")]
    px = {r[0]: synth_prices(seed * 100 + i, vol=0.009, end=end, growth=0.07) for i, r in enumerate(rows)}
    return pd.DataFrame(rows, columns=["ticker", "name", "kind", "sector", "region", "cur", "main"]), px
