"""Kennzahlen zum jeweiligen Wissensstand.

Ein Backtest darf an einem Tag nur wissen, was bis dahin gemeldet war. Dieses Modul rechnet deshalb aus einer
Liste bekannter Geschäftsjahre zwei Größen, die ohne Analystenschätzungen auskommen:

- die historische Qualität: sieben der zehn Qualitätskriterien (ohne die drei Prognose-Kriterien),
- den Fair Value aus Multiplikatoren: mittlere Bewertung der eigenen Vergangenheit mal aktueller Jahreswert.

Der tägliche Lauf nutzt dieselben Funktionen mit allen Jahren. So prüft der Backtest genau die Regel,
nach der später auch die Kandidaten ausgewählt werden.
"""
from __future__ import annotations

import math
from typing import Any

import numpy as np
import pandas as pd

from .fundamentals import FINANCIAL_SECTORS, NAN, REAL_ESTATE_SECTORS, _f, _nz, _ok, _years_between, cagr
from .prices import close_on_or_before, split_factor_after

HIST_CRITERIA = ["Umsatzwachstum", "EBIT-Wachstum", "Verschuldung", "kein Verlustjahr", "EBIT-Rückgang", "Eigenkapitalrendite", "ROCE"]
METHODS = ["pe", "ev_ebit", "p_ocf", "p_fcf"]


def adjusted_shares(years: list[dict], px: pd.DataFrame | None, shares_now: float = NAN) -> list[float]:
    """Aktienzahl je Geschäftsjahr auf heutiger Basis: Erstmeldung mal spätere Splits, bei Bedarf skaliert."""
    out: list[float] = []
    for y in years:
        s = _f(y.get("shares"))
        if _ok(s) and px is not None and y.get("shares_filed"):
            s = s * split_factor_after(px, y["shares_filed"])
        out.append(s)
    if out and _ok(shares_now) and _ok(out[-1]) and out[-1] > 0:
        k = shares_now / out[-1]
        if k < 0.75 or k > 1.33:                 # z. B. mehrere Aktienklassen
            out = [s * k if _ok(s) else s for s in out]
    return out


def snapshot(years: list[dict], shares_adj: list[float], px_fy: list[float], sector: str, fc: dict) -> dict[str, Any]:
    """Historische Qualität und Multiplikator-Fair-Value aus den bekannten Geschäftsjahren (älteste zuerst)."""
    keep = int(fc["history_years"]) + 1
    years, shares_adj, px_fy = years[-keep:], shares_adj[-keep:], px_fy[-keep:]
    n = len(years)
    out: dict[str, Any] = {"qh": None, "qh_n": 0, "fv_m": None, "fv_m_n": 0, "fv_parts": {}, "fy_end": years[-1]["end"] if n else None}
    if n == 0:
        return out
    last = n - 1

    def col(key: str) -> list[float]:
        return [_f(y.get(key)) for y in years]

    rev, ebit, ni, ocf, capex = col("revenue"), col("ebit"), col("net_income"), col("ocf"), col("capex")
    equity, assets, liab_c, goodwill, cash, debt = col("equity"), col("assets"), col("liab_current"), col("goodwill"), col("cash"), col("debt")
    fcf = [o - c if _ok(o) and _ok(c) else NAN for o, c in zip(ocf, capex)]
    net_debt = _nz(debt[last]) - _nz(cash[last]) if (_ok(debt[last]) or _ok(cash[last])) else NAN

    # ── Historische Qualität: dieselben Schwellen wie im Qualitätsscore ──
    q: list[bool | None] = [None] * 7

    def window(series: list[float]) -> tuple[float, float, float]:
        idx = [i for i, x in enumerate(series) if _ok(x)]
        if len(idx) < 2:
            return NAN, NAN, 0.0
        return series[idx[0]], series[idx[-1]], _years_between(years[idx[0]]["end"], years[idx[-1]]["end"])

    r0, r1, r_span = window(rev)
    if r_span >= 4.5:
        g = cagr(r0, r1, r_span)
        q[0] = (g > 0.05) if _ok(g) else None
    e0, e1, e_span = window(ebit)
    if e_span >= 4.5:
        if e1 <= 0:
            q[1] = False
        elif e0 <= 0:
            q[1] = True
        else:
            q[1] = cagr(e0, e1, e_span) > 0.05
    if _ok(net_debt) and _ok(ebit[last]):
        q[2] = True if net_debt <= 0 else (net_debt / ebit[last] < 4.0 if ebit[last] > 0 else False)
    ebit_valid = [e for e in ebit if _ok(e)]
    if len(ebit_valid) >= 5:
        q[3] = all(e > 0 for e in ebit_valid)
        peak, max_dd = -math.inf, 0.0
        for e in ebit_valid:
            peak = max(peak, e)
            if peak > 0:
                max_dd = max(max_dd, (peak - e) / peak)
        q[4] = max_dd < 0.5
    if _ok(ni[last]) and _ok(equity[last]):
        eq_avg = (equity[last] + equity[last - 1]) / 2.0 if n >= 2 and _ok(equity[last - 1]) else equity[last]
        q[5] = (ni[last] / eq_avg > 0.15) if eq_avg > 0 else (ni[last] > 0)
    if _ok(ebit[last]) and _ok(assets[last]) and _ok(liab_c[last]):
        cap = assets[last] - liab_c[last] - _nz(goodwill[last])
        q[6] = (ebit[last] / cap > 0.15) if cap > 0 else (ebit[last] > 0)
    out["qh_n"] = sum(1 for x in q if x is not None)
    out["qh"] = sum(1 for x in q if x is True) if out["qh_n"] else None
    out["qh_flags"] = [None if x is None else int(x) for x in q]

    # ── Fair Value aus Multiplikatoren ──
    hist: dict[str, list[float]] = {m: [] for m in METHODS}
    for i in range(n):
        p, s = px_fy[i], shares_adj[i]
        if not (_ok(p) and _ok(s) and s > 0):
            continue
        mc = p * s
        ev = mc + _nz(debt[i]) - _nz(cash[i])
        if _ok(ni[i]) and ni[i] > 0:
            hist["pe"].append(mc / ni[i])
        if _ok(ebit[i]) and ebit[i] > 0:
            hist["ev_ebit"].append(ev / ebit[i])
        if _ok(ocf[i]) and ocf[i] > 0:
            hist["p_ocf"].append(mc / ocf[i])
        if _ok(fcf[i]) and fcf[i] > 0:
            hist["p_fcf"].append(mc / fcf[i])
    sh = shares_adj[last]
    if not (_ok(sh) and sh > 0):
        return out
    base = {"pe": ni[last], "ev_ebit": ebit[last], "p_ocf": ocf[last], "p_fcf": fcf[last]}
    allowed = ["pe"] if sector in FINANCIAL_SECTORS else ["p_ocf"] if sector in REAL_ESTATE_SECTORS else METHODS
    parts: dict[str, float] = {}
    for m in allowed:
        vals = hist[m]
        if len(vals) < int(fc["min_years_multiple"]) or not (_ok(base[m]) and base[m] > 0):
            continue
        med = float(np.median(vals))
        lo, hi = fc["multiple_clamp"][m]
        if med < lo or med > hi:                  # Ausreißer-Historie: kein verlässlicher Maßstab, Methode entfällt
            continue
        value = (med * base[m] - net_debt) / sh if m == "ev_ebit" and _ok(net_debt) else med * base[m] / sh
        if _ok(value) and value > 0:
            parts[m] = value
    out["fv_parts"] = parts
    out["fv_m_n"] = len(parts)
    out["fv_m"] = float(np.median(list(parts.values()))) if parts else None
    return out


def timeline(rec: dict | None, px: pd.DataFrame | None, sector: str, fc: dict, shares_now: float = NAN) -> list[tuple[pd.Timestamp, dict]]:
    """Für jeden Tag, an dem ein neues Geschäftsjahr erstmals gemeldet wurde: der Stand, der ab dann bekannt war."""
    years = [y for y in ((rec or {}).get("years") or []) if (y.get("revenue") is not None or y.get("net_income") is not None)]
    if not years:
        return []
    shares_adj = adjusted_shares(years, px, shares_now)
    px_fy = [close_on_or_before(px, y["end"]) if px is not None else NAN for y in years]
    filed = [y.get("first_filed") or y.get("shares_filed") or y.get("filed") for y in years]
    # ohne Meldedatum: 90 Tage nach dem Bilanzstichtag als vorsichtige Annahme
    filed = [f if f else (pd.Timestamp(y["end"]) + pd.Timedelta(days=90)).strftime("%Y-%m-%d") for f, y in zip(filed, years)]
    out: list[tuple[pd.Timestamp, dict]] = []
    for k in range(len(years)):
        day = filed[k]
        known = [i for i in range(k + 1) if filed[i] <= day]
        if not known or known[-1] != k:
            continue
        snap = snapshot([years[i] for i in known], [shares_adj[i] for i in known], [px_fy[i] for i in known], sector, fc)
        ts = pd.Timestamp(day)
        if out and out[-1][0] >= ts:              # mehrere Jahre am selben Tag gemeldet: der vollständigere Stand zählt
            out[-1] = (out[-1][0], snap)
        else:
            out.append((ts, snap))
    return out


def current(rec: dict | None, px: pd.DataFrame | None, sector: str, fc: dict, shares_now: float = NAN) -> dict[str, Any]:
    """Stand mit allen gemeldeten Jahren: für den täglichen Lauf."""
    years = [y for y in ((rec or {}).get("years") or []) if (y.get("revenue") is not None or y.get("net_income") is not None)]
    if not years:
        return snapshot([], [], [], sector, fc)
    shares_adj = adjusted_shares(years, px, shares_now)
    px_fy = [close_on_or_before(px, y["end"]) if px is not None else NAN for y in years]
    return snapshot(years, shares_adj, px_fy, sector, fc)
