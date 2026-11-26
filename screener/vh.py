"""Python-Fassung des TradingView-Indikators »VH-System«.

Die Logik folgt dem Pine-Script Zeile für Zeile, damit der Screener dieselben Signale
meldet, die der Indikator im Chart zeigt:

  1 Kerzenfarben   KDJ(9,3,3), J kreuzt 50 (2 rot, 1 dunkelblau, -2 gelb, -1 hellblau)
  2 Band           EMA((C+L)/2, 8) gegen EMA(EMA((C+L)/2, 20), 8)
  3 Volatility Hole  Zeitfenster-, Klimax- oder Squeeze-Erkennung; Zone = Hoch/Tief der Signal-Kerzen
  4 Chips          Volumen nach Preis mit Alterung: POC, Whale-/Retail-Anteil, Momentum-Balken
  6 Kauf-Leiter    S1 30 % / S2 25 % / S3 25 % / S4 20 %, Stopp unter der Hole-Untergrenze
  8 Liquidität     unberührte Swing-Hochs/-Tiefs und Sweeps

Abweichungen zum Chart sind möglich, weil TradingView andere Kurs- und Volumendaten nutzt
als Yahoo und weil der Indikator auf der gesamten Chart-Historie rechnet.
"""
from __future__ import annotations

import math
from typing import Any

import numpy as np

from .indicators import ema, pivots, rma, rolling_max, rolling_min, sma, true_range

NAN = float("nan")
FIBS = (13, 21, 34, 55, 89, 144, 233, 377)
NB = 2001
HALF = 1000


def candle_band(h: np.ndarray, l: np.ndarray, c: np.ndarray, p: dict) -> tuple[np.ndarray, ...]:
    """Kerzen-Zustand, J-Linie und die beiden Bandlinien (entspricht f_state() im Pine-Script)."""
    hh = rolling_max(h, p["kdj_len"])
    ll = rolling_min(l, p["kdj_len"])
    with np.errstate(divide="ignore", invalid="ignore"):
        rsv = np.where(hh == ll, 50.0, (c - ll) / (hh - ll) * 100.0)
    rsv[np.isnan(hh)] = NAN
    k = rma(rsv, p["kdj_smooth"])
    d = rma(k, p["kdj_smooth"])
    j = 3.0 * k - 2.0 * d
    lvl = p["j_level"]
    jp = np.concatenate(([NAN], j[:-1]))
    with np.errstate(invalid="ignore"):
        up = (j > lvl) & (jp <= lvl)
        dn = (j < lvl) & (jp >= lvl)
        cs = np.where(up, 2, np.where(dn, -2, np.where(j > lvl, 1, -1))).astype(int)
    src = (c + l) / 2.0
    fast = ema(src, p["rib_fast"])
    slow = ema(ema(src, p["rib_slow"]), p["rib_fast"])
    return cs, j, fast, slow


def _round(x: float) -> int:
    return int(math.floor(x + 0.5))


class _Chips:
    """Chip-Verteilung auf einem festen logarithmischen Preisraster."""

    def __init__(self, step_pct: float, peak_sep: float):
        self.w = np.zeros(NB)
        self.p0 = NAN
        self.step_log = math.log(1.0 + step_pct / 100.0)
        self.sep = max(1, _round(peak_sep / step_pct))
        self.lo = -1
        self.hi = -1

    def idx(self, price: float) -> int:
        raw = _round(math.log(price / self.p0) / self.step_log) + HALF
        return max(0, min(NB - 1, raw))

    def price(self, j: int) -> float:
        return self.p0 * math.exp((j - HALF) * self.step_log)

    def update(self, low: float, high: float, close: float, keep: float, add: float, first: bool) -> None:
        if not first:
            self.w[self.lo:self.hi + 1] *= keep
        i_lo, i_hi = self.idx(low), self.idx(high)
        i_pk = max(i_lo, min(i_hi, self.idx((high + low + close) / 3.0)))
        js = np.arange(i_lo, i_hi + 1)
        tri = np.where(js <= i_pk, (js - i_lo + 1) / (i_pk - i_lo + 1), (i_hi - js + 1) / (i_hi - i_pk + 1))
        self.w[i_lo:i_hi + 1] += add * tri / tri.sum()
        self.lo = i_lo if self.lo < 0 else min(self.lo, i_lo)
        self.hi = max(self.hi, i_hi)

    def shares(self, close: float, band_pct: float) -> tuple[float, float, float]:
        """Anteil unter/über der Schwelle (in %) und Preis mit dem meisten Gewicht (POC)."""
        seg = self.w[self.lo:self.hi + 1]
        tot = float(seg.sum())
        if tot <= 0:
            return NAN, NAN, NAN
        i_a = self.idx(close * (1.0 - band_pct / 100.0))
        i_b = self.idx(close * (1.0 + band_pct / 100.0))
        below = float(self.w[self.lo:min(i_a, self.hi) + 1].sum()) if i_a >= self.lo else 0.0
        above = float(self.w[max(i_b + 1, self.lo):self.hi + 1].sum()) if i_b < self.hi else 0.0
        poc = self.price(self.lo + int(np.argmax(seg)))
        return below / tot * 100.0, above / tot * 100.0, poc

    def peaks(self, max_n: int) -> tuple[list[float], list[float]]:
        """Spitzen der Verteilung nach Gewicht absteigend: (Preise, relative Gewichte)."""
        if self.lo < 0:
            return [], []
        w = self.w
        mx = float(w[self.lo:self.hi + 1].max())
        if mx <= 0:
            return [], []
        is_pk = w > 0.05 * mx
        for d in range(1, self.sep + 1):
            left = np.concatenate((np.zeros(d), w[:-d]))
            right = np.concatenate((w[d:], np.zeros(d)))
            is_pk &= ~(left > w) & ~(right >= w)
        in_range = np.zeros(NB, dtype=bool)
        in_range[self.lo:self.hi + 1] = True
        cand = np.flatnonzero(is_pk & in_range)
        if len(cand) == 0:
            return [], []
        order = cand[np.argsort(-w[cand], kind="stable")][:max_n]
        return [self.price(int(j)) for j in order], [float(w[j] / mx) for j in order]

    def overhead_peak(self, px: float) -> float:
        """Schwerste Spitze oberhalb eines Preises (»längster Momentum-Balken« als Widerstand)."""
        pp, _ = self.peaks(40)
        for price in pp:                      # bereits nach Gewicht absteigend sortiert
            if price > px * 1.01:
                return price
        return NAN


def compute(o: np.ndarray, h: np.ndarray, l: np.ndarray, c: np.ndarray, v: np.ndarray,
            float_shares: float | None, p: dict) -> dict[str, Any]:
    """Rechnet den ganzen Indikator über eine Kursreihe und gibt Verläufe und Endzustand zurück."""
    o, h, l, c = (np.asarray(a, dtype=float) for a in (o, h, l, c))
    v = np.nan_to_num(np.asarray(v, dtype=float), nan=0.0)
    n = len(c)

    cs, j, fast, slow = candle_band(h, l, c, p)
    with np.errstate(invalid="ignore"):
        rib_red = fast > slow
        slow_prev = np.concatenate(([NAN], slow[:-1]))
        rib_desc = slow < slow_prev
    rib_prev = np.concatenate(([False], rib_red[:-1]))
    flip_up = rib_red & ~rib_prev
    flip_dn = ~rib_red & rib_prev
    is_red = cs == 2
    is_yellow = cs == -2

    # Erkennung der Hole-Kerzen
    tr = true_range(h, l, c)
    atr = rma(tr, 14)
    vol_ma = sma(v, 20)
    hi_ext = rolling_max(h, p["ext_len"])
    lo_ext = rolling_min(l, p["ext_len"])
    with np.errstate(divide="ignore", invalid="ignore"):
        rel_vol = sma(tr, 5) / c
    rv_low = rolling_min(rel_vol, p["sqz_len"])
    piv_h = pivots(h, p["piv_len"], "high")
    piv_l = pivots(l, p["piv_len"], "low")
    hi50 = rolling_max(h, 50)
    liq_ph = pivots(h, p["liq_len"], "high")
    liq_pl = pivots(l, p["liq_len"], "low")

    mode = p.get("mode", "time")
    piv_bars: list[int] = []
    fib_tol = int(p["fib_tol"])

    chips = _Chips(p["chip_step"], p["peak_sep"])
    chip_start = max(0, n - 1 - int(p["chip_bars"]))
    float_ok = bool(p.get("use_float", True)) and float_shares is not None and float_shares > 0
    hl_keep = 0.5 ** (1.0 / p["half_life"])
    whale_raw = np.full(n, NAN)
    retail = np.full(n, NAN)
    poc = np.full(n, NAN)

    hole_bar = np.zeros(n, dtype=bool)
    ev_new = np.zeros(n, dtype=bool)
    ev_new_blue = np.zeros(n, dtype=bool)
    ev_up = np.zeros(n, dtype=bool)
    ev_dn = np.zeros(n, dtype=bool)
    ev_s1 = np.zeros(n, dtype=bool)
    ev_s2 = np.zeros(n, dtype=bool)
    ev_s3 = np.zeros(n, dtype=bool)
    ev_s4 = np.zeros(n, dtype=bool)
    ev_inv = np.zeros(n, dtype=bool)
    sweep_hi = np.zeros(n, dtype=bool)
    sweep_lo = np.zeros(n, dtype=bool)

    vh_top = vh_bot = NAN
    vh_start = vh_last = -1
    vh_state = 0
    vh_blue = False
    lad_state = 0
    lad2 = lad3 = lad4 = False
    lad_bot = lad_res = NAN
    lad_zone = -1
    liq_hi: list[float] = []
    liq_lo: list[float] = []
    chip_on = False

    for i in range(n):
        # ── Hole-Kerze? ──
        if mode == "time":
            if not math.isnan(piv_h[i]) or not math.isnan(piv_l[i]):
                piv_bars.append(i - p["piv_len"])
                if len(piv_bars) > p["piv_keep"]:
                    piv_bars.pop(0)
            hits = 0
            for pb in piv_bars:
                dist = i - pb
                if fib_tol == 0:
                    if dist in FIBS:
                        hits += 1
                elif any(abs(dist - f) <= fib_tol for f in FIBS):
                    hits += 1
            is_hole = hits >= p["min_hits"]
        elif mode == "climax":
            big_range = i > 0 and not math.isnan(atr[i - 1]) and tr[i] >= p["range_mult"] * atr[i - 1]
            big_vol = (i > 0 and not math.isnan(vol_ma[i - 1]) and vol_ma[i - 1] > 0
                       and v[i] >= p["vol_mult"] * vol_ma[i - 1])
            at_ext = h[i] >= hi_ext[i] or l[i] <= lo_ext[i]      # NaN-Vergleiche sind False
            is_hole = bool((big_range or big_vol) and at_ext)
        else:
            is_hole = bool(i > 0 and not math.isnan(rv_low[i - 1]) and rel_vol[i] <= rv_low[i - 1])
        hole_bar[i] = is_hole

        # ── Zone ──
        new_hole = False
        handled = False
        if is_hole:
            if vh_state == 1 and i - vh_last <= p["cluster_gap"]:
                vh_top = max(vh_top, h[i])
                vh_bot = min(vh_bot, l[i])
                vh_last = i
            else:
                vh_top, vh_bot = h[i], l[i]
                vh_start = vh_last = i
                vh_state = 1
                vh_blue = not bool(rib_red[i])
                new_hole = True
                ev_new[i] = True
                ev_new_blue[i] = vh_blue
            handled = True
        if not handled and vh_state not in (0, 4):
            if i - vh_last > p["max_age"]:
                vh_state = 4
            elif c[i] > vh_top and vh_state != 2:
                vh_state = 2
                ev_up[i] = True
            elif c[i] < vh_bot and vh_state != 3:
                vh_state = 3
                ev_dn[i] = True

        # ── Liquiditäts-Pools ──
        if liq_hi:
            keep_hi = []
            for lv in liq_hi:
                if h[i] > lv:
                    if c[i] < lv:
                        sweep_hi[i] = True
                else:
                    keep_hi.append(lv)
            liq_hi = keep_hi
        if liq_lo:
            keep_lo = []
            for lv in liq_lo:
                if l[i] < lv:
                    if c[i] > lv:
                        sweep_lo[i] = True
                else:
                    keep_lo.append(lv)
            liq_lo = keep_lo
        if not math.isnan(liq_ph[i]):
            liq_hi.append(float(liq_ph[i]))
            if len(liq_hi) > 200:
                liq_hi.pop(0)
        if not math.isnan(liq_pl[i]):
            liq_lo.append(float(liq_pl[i]))
            if len(liq_lo) > 200:
                liq_lo.pop(0)

        # ── Chips ──
        chip_on = i >= chip_start and l[i] > 0 and c[i] > 0
        if chip_on:
            first = math.isnan(chips.p0)
            if first:
                chips.p0 = float(c[i])
            keep = hl_keep
            add = float(v[i]) if v[i] > 0 else 1.0
            if float_ok:
                turn = min(0.95, float(v[i]) / float_shares) if v[i] > 0 else 0.0
                keep = 1.0 - turn
                add = 1.0 if first else turn
            chips.update(float(l[i]), float(h[i]), float(c[i]), keep, add, first)
            whale_raw[i], retail[i], poc[i] = chips.shares(float(c[i]), p["band_pct"])

        # ── Kauf-Leiter ──
        if new_hole and vh_blue and bool(rib_desc[i]) and lad_state != 1:
            lad_state = 1
            lad2 = lad3 = lad4 = False
            lad_bot = vh_bot
            lad_zone = vh_start
            ovh = chips.overhead_peak(float(c[i])) if chip_on else NAN
            lad_res = float(hi50[i]) if math.isnan(ovh) else ovh
            ev_s1[i] = True
        elif lad_state == 1:
            if vh_start == lad_zone:
                lad_bot = vh_bot
            if c[i] < lad_bot:
                lad_state = 3
                ev_inv[i] = True
            else:
                if not lad2 and is_red[i]:
                    lad2 = True
                    ev_s2[i] = True
                if not lad3 and c[i] > lad_res:
                    lad3 = True
                    ev_s3[i] = True
                if not lad4 and flip_up[i]:
                    lad4 = True
                    ev_s4[i] = True
                if lad2 and lad3 and lad4:
                    lad_state = 2

    whale = sma(whale_raw, p["whale_len"])
    lad_pct = 30 + (25 if lad2 else 0) + (25 if lad3 else 0) + (20 if lad4 else 0) if lad_state in (1, 2) else 0
    peaks_p, peaks_w = chips.peaks(6) if chip_on else ([], [])
    overhead = chips.overhead_peak(float(c[-1])) if (n and chip_on) else NAN

    return {
        "n": n,
        # Verläufe
        "cstate": cs, "j": j, "rib_fast": fast, "rib_slow": slow, "rib_red": rib_red, "rib_desc": rib_desc,
        "flip_up": flip_up, "flip_dn": flip_dn, "is_red": is_red, "is_yellow": is_yellow,
        "hole_bar": hole_bar, "ev_new": ev_new, "ev_new_blue": ev_new_blue, "ev_up": ev_up, "ev_dn": ev_dn,
        "ev_s1": ev_s1, "ev_s2": ev_s2, "ev_s3": ev_s3, "ev_s4": ev_s4, "ev_inv": ev_inv,
        "sweep_hi": sweep_hi, "sweep_lo": sweep_lo,
        "whale": whale, "whale_raw": whale_raw, "retail": retail, "poc": poc,
        # Endzustand
        "vh_state": vh_state, "vh_top": vh_top, "vh_bot": vh_bot, "vh_blue": vh_blue,
        "vh_age": (n - 1 - vh_last) if vh_last >= 0 else None,
        "vh_start": vh_start if vh_start >= 0 else None,
        "lad_state": lad_state, "lad_pct": lad_pct, "lad2": lad2, "lad3": lad3, "lad4": lad4,
        "lad_res": lad_res, "lad_bot": lad_bot,
        "liq_up": min(liq_hi) if liq_hi else NAN, "liq_dn": max(liq_lo) if liq_lo else NAN,
        "peaks": list(zip(peaks_p, peaks_w)), "overhead": overhead,
    }
