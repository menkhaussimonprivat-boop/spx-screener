"""Elliott-Wellen und Fibonacci-Level auf Wochenkerzen: dieselbe Rechnung wie im TradingView-Indikator (Modul 8).

Zwei Zickzack-Linien aus Wendepunkten (groß: 13 Kerzen links und rechts, klein: 5). Auf jeder Linie sucht eine
Zählung von links nach rechts Impulse aus fünf Wellen und danach Korrekturen A-B-C. Regeln für einen Impuls:
Welle 2 unterschreitet den Start nicht, Welle 3 übertrifft Welle 1 und ist nie die kürzeste, Welle 4 bleibt über
dem Hoch von Welle 1 (strenge Zählung), Welle 5 übertrifft Welle 3. Am rechten Rand zählen angefangene Muster.

Ein Wendepunkt steht erst fest, wenn rechts von ihm so viele Kerzen liegen wie die Linie verlangt. Bis dahin zeigt
der Indikator ein vorläufiges Ende, das sich mit jeder Kerze verschieben kann. `walk` spielt diesen Wissensstand
Kerze für Kerze nach: Jeder Zustand nutzt nur Daten bis zu seiner Kerze. Darauf bauen die Ereignisse für den
Backtest und die Kandidaten auf.
"""
from __future__ import annotations

from typing import Any, Iterator

import numpy as np

NA = None
MAX_PIVOTS = 300
DEFAULTS = {"len_l": 13, "len_s": 5, "strict": True}


def pivots(h: np.ndarray, l: np.ndarray, n: int) -> tuple[np.ndarray, np.ndarray]:
    """Wendepunkte wie ta.pivothigh/ta.pivotlow(n, n). Der Wert steht an der Kerze der Bestätigung (n Kerzen später).

    Ein Hoch gilt, wenn es höher ist als alle n Kerzen rechts und mindestens so hoch wie alle n Kerzen links.
    """
    N = len(h)
    ph, pl = np.full(N, np.nan), np.full(N, np.nan)
    if N < 2 * n + 1:
        return ph, pl
    wh = np.lib.stride_tricks.sliding_window_view(h, n)
    wl = np.lib.stride_tricks.sliding_window_view(l, n)
    c = np.arange(n, N - n)
    hi = (h[c] > wh[c + 1].max(axis=1)) & (h[c] >= wh[c - n].max(axis=1))
    lo = (l[c] < wl[c + 1].min(axis=1)) & (l[c] <= wl[c - n].min(axis=1))
    ph[c[hi] + n] = h[c[hi]]
    pl[c[lo] + n] = l[c[lo]]
    return ph, pl


class ZigZag:
    """Zickzack aus bestätigten Wendepunkten plus laufende Extreme seit dem letzten Wendepunkt."""

    __slots__ = ("p", "b", "t", "live_p", "live_b")

    def __init__(self) -> None:
        self.p: list[float] = []
        self.b: list[int] = []
        self.t: list[int] = []                    # +1 Hoch, -1 Tief
        self.live_p: list[Any] = [NA, NA]         # 0: Überschreitung des letzten Wendepunkts, 1: Gegenextrem danach
        self.live_b: list[Any] = [NA, NA]

    def add(self, price: float, bar: int, typ: int) -> bool:
        if not self.t:
            self.p.append(price); self.b.append(bar); self.t.append(typ)
            return True
        if self.t[-1] == typ:
            if (typ == 1 and price > self.p[-1]) or (typ == -1 and price < self.p[-1]):
                self.p[-1] = price; self.b[-1] = bar
                return True
            return False
        if (typ == 1 and price <= self.p[-1]) or (typ == -1 and price >= self.p[-1]):
            return False                          # Gegenpunkt muss jenseits des letzten liegen
        self.p.append(price); self.b.append(bar); self.t.append(typ)
        if len(self.t) > MAX_PIVOTS:
            self.p.pop(0); self.b.pop(0); self.t.pop(0)
        return True

    def step(self, bar: int, high: float, low: float, ph: Any, pl: Any, n: int, hi_n: float, hi_bar: int, lo_n: float, lo_bar: int) -> None:
        changed = False
        if self.t and self.t[-1] == 1:
            if ph is not NA:
                changed = self.add(ph, bar - n, 1) or changed
            if pl is not NA:
                changed = self.add(pl, bar - n, -1) or changed
        else:
            if pl is not NA:
                changed = self.add(pl, bar - n, -1) or changed
            if ph is not NA:
                changed = self.add(ph, bar - n, 1) or changed
        if not self.t:
            return
        lt, lp = self.t[-1], self.p[-1]
        if changed:
            # Neu aufsetzen: Die n Kerzen rechts vom Wendepunkt haben ihn nicht übertroffen, das Gegenextrem liegt in diesem Fenster.
            self.live_p[0], self.live_b[0] = NA, NA
            if lt == 1:
                self.live_p[1], self.live_b[1] = lo_n, lo_bar
            else:
                self.live_p[1], self.live_b[1] = hi_n, hi_bar
            if self.live_b[1] is not NA and self.live_b[1] <= self.b[-1]:
                self.live_p[1], self.live_b[1] = NA, NA
            return
        ref = lp if self.live_p[0] is NA else self.live_p[0]
        if lt == 1:
            if high > ref:
                self.live_p[0], self.live_b[0] = high, bar
                self.live_p[1], self.live_b[1] = NA, NA
            elif self.live_p[1] is NA or low < self.live_p[1]:
                self.live_p[1], self.live_b[1] = low, bar
        else:
            if low < ref:
                self.live_p[0], self.live_b[0] = low, bar
                self.live_p[1], self.live_b[1] = NA, NA
            elif self.live_p[1] is NA or high > self.live_p[1]:
                self.live_p[1], self.live_b[1] = high, bar

    def with_live(self) -> tuple[list[float], list[int], list[int], int]:
        """Wendepunkte samt vorläufigem Ende: Preise, Kerzen, Typen, Zahl der bestätigten Punkte."""
        P, B, T = list(self.p), list(self.b), list(self.t)
        nconf = len(T)
        if nconf == 0:
            return P, B, T, 0
        if self.live_p[0] is not NA:              # letzter Wendepunkt wurde übertroffen: sein Ende wandert mit
            P[-1], B[-1] = self.live_p[0], self.live_b[0]
            nconf -= 1
        if self.live_p[1] is not NA:
            P.append(self.live_p[1]); B.append(self.live_b[1]); T.append(-T[-1])
        return P, B, T, nconf


def imp_ok(P: list[float], T: list[int], i: int, m: int, strict: bool) -> bool:
    d = 1 if T[i] == -1 else -1
    p = [d * P[i + k] for k in range(m + 1)]
    if m >= 2 and not p[2] > p[0]:
        return False
    if m >= 3 and not p[3] > p[1]:
        return False
    if m >= 4:
        if strict and not p[4] > p[1]:
            return False
        if not p[4] > p[2]:
            return False
    if m >= 5:
        if not p[5] > p[3]:
            return False
        w1, w3, w5 = p[1] - p[0], p[3] - p[2], p[5] - p[4]
        if w3 < w1 and w3 < w5:
            return False
    return True


def abc_ok(P: list[float], j: int, m: int, d: int, start: int) -> bool:
    q = [d * P[j + k] for k in range(m + 1)]
    s = d * P[start]
    if q[1] <= s:                                 # A läuft unter den Start des Impulses: keine Korrektur dieses Impulses
        return False
    if m >= 2 and not q[2] < q[0]:
        return False
    if m >= 3 and (not q[3] < q[1] or q[3] <= s):
        return False
    return True


def scan(P: list[float], T: list[int], strict: bool = True, min_part: int = 3) -> list[tuple[str, int, int, int]]:
    """Zählung von links nach rechts: Liste aus (Art, Startpunkt, Zahl der Wellen, Richtung)."""
    n = len(T)
    pats: list[tuple[str, int, int, int]] = []
    i = 0
    while i < n - 1:
        d = 1 if T[i] == -1 else -1
        avail = n - 1 - i
        if avail >= 5 and imp_ok(P, T, i, 5, strict):
            pats.append(("imp", i, 5, d))
            j = i + 5
            m2 = min(3, n - 1 - j)
            if m2 >= 1 and abc_ok(P, j, m2, d, i):
                pats.append(("abc", j, m2, d))
                if m2 == 3:
                    i = j + 3
                    continue
                break
            i = j
            continue
        if min_part <= avail < 5 and imp_ok(P, T, i, avail, strict):
            pats.append(("imp", i, avail, d))
            break
        i += 1
    return pats


def last_pattern(pats: list[tuple[str, int, int, int]], n: int) -> tuple[str, int, int, int] | None:
    """Das letzte Muster, wenn es am aktuellen Rand endet."""
    if not pats:
        return None
    _k, s, m, _d = pats[-1]
    return pats[-1] if s + m == n - 1 else None


def targets(P: list[float], pat: tuple[str, int, int, int], strict: bool = True) -> tuple[list[tuple[str, float]], float]:
    """Kursziele der laufenden Welle und die Marke, an der die Zählung ungültig wird (wie im Indikator)."""
    k, s, m, d = pat
    out: list[tuple[str, float]] = []
    if k == "imp":
        p = [d * P[s + i] for i in range(m + 1)]
        if m == 3:
            w1 = p[1] - p[0]
            out = [("1,618 × Welle 1", p[2] + 1.618 * w1), ("2,618 × Welle 1", p[2] + 2.618 * w1)]
            inval = p[0]
        elif m == 4:
            w3 = p[3] - p[2]
            out = [("38,2 % von Welle 3", p[3] - 0.382 * w3), ("50 % von Welle 3", p[3] - 0.5 * w3)]
            inval = p[1] if strict else p[2]
        else:
            out = [("Welle 5 = Welle 1", p[4] + (p[1] - p[0])), ("0,618 × Strecke 0–3", p[4] + 0.618 * (p[3] - p[0]))]
            inval = p[1] if strict else p[2]
    else:
        q = [d * P[s + i] for i in range(m + 1)]
        p0 = d * P[s - 5]
        if m == 1:
            out = [("38,2 % des Impulses", q[0] - 0.382 * (q[0] - p0)), ("61,8 % des Impulses", q[0] - 0.618 * (q[0] - p0))]
            inval = q[0]
        elif m == 2:
            a = q[0] - q[1]
            out = [("50 % von Welle A", q[1] + 0.5 * a), ("61,8 % von Welle A", q[1] + 0.618 * a)]
            inval = q[0]
        else:
            a = q[0] - q[1]
            out = [("C = A", q[2] - a), ("C = 1,618 × A", q[2] - 1.618 * a)]
            inval = q[2]
    return [(t, d * v) for t, v in out if d * v > 0], d * inval


def fib_leg(P: list[float], T: list[int], has_counter: bool) -> tuple[int, int] | None:
    """Schenkel für die Fibonacci-Level: der letzte große Schenkel; ist er zu mehr als 100 % zurückgelaufen, die neue Bewegung."""
    n = len(T)
    if n < 2:
        return None
    if has_counter and n >= 3:
        a, e, o = n - 3, n - 2, n - 1
        d = 1 if T[e] == 1 else -1
        if d * (P[o] - P[a]) > 0:
            return a, e
    return n - 2, n - 1


def walk(h: np.ndarray, l: np.ndarray, n: int) -> Iterator[tuple[int, ZigZag]]:
    """Spielt die Kerzen der Reihe nach durch und liefert nach jeder Kerze den Stand des Zickzacks."""
    N = len(h)
    ph, pl = pivots(h, l, n)
    hi_n, lo_n = np.empty(N), np.empty(N)
    hi_b, lo_b = np.empty(N, dtype=np.int64), np.empty(N, dtype=np.int64)
    for t in range(min(N, n - 1)):                # Anfang der Reihe: Fenster kürzer als n
        hi_b[t], lo_b[t] = int(np.argmax(h[:t + 1])), int(np.argmin(l[:t + 1]))
        hi_n[t], lo_n[t] = h[hi_b[t]], l[lo_b[t]]
    if N >= n:
        wh = np.lib.stride_tricks.sliding_window_view(h, n)
        wl = np.lib.stride_tricks.sliding_window_view(l, n)
        ah, al = wh.argmax(axis=1), wl.argmin(axis=1)
        base = np.arange(N - n + 1)
        hi_b[n - 1:], lo_b[n - 1:] = base + ah, base + al
        hi_n[n - 1:], lo_n[n - 1:] = h[hi_b[n - 1:]], l[lo_b[n - 1:]]
    zz = ZigZag()
    hl, ll = h.tolist(), l.tolist()
    phl = [NA if x != x else x for x in ph.tolist()]
    pll = [NA if x != x else x for x in pl.tolist()]
    hnl, lnl, hbl, lbl = hi_n.tolist(), lo_n.tolist(), hi_b.tolist(), lo_b.tolist()
    for t in range(N):
        zz.step(t, hl[t], ll[t], phl[t], pll[t], n, hnl[t], hbl[t], lnl[t], lbl[t])
        yield t, zz


# Ereignisse je Zickzack-Linie (Endung _l = große, _s = kleine Zählung) und für die Fibonacci-Level der großen Linie
EVENT_KEYS = ("ew3", "ew4", "ewc", "ewd")
FIB_KEYS = ("fib50", "fib62")
ALL_EVENTS = tuple(f"{k}_{deg}" for deg in ("l", "s") for k in EVENT_KEYS) + FIB_KEYS
LEVEL_KEYS = ("ew4_l_tgt", "ew4_l_inv", "ew4_s_tgt", "ew4_s_inv")


def events(h: np.ndarray, l: np.ndarray, c: np.ndarray, cfg: dict | None = None) -> dict[str, np.ndarray]:
    """Ereignisse je Wochenkerze, jeweils mit dem Wissensstand zum Schluss dieser Kerze.

    ew3   Aufwärtsimpuls: Welle 3 bestätigt (Kurs über dem Hoch von Welle 1, nach höherem Tief)
    ew4   Aufwärtsimpuls: Welle 4 läuft und hat mindestens 38,2 % von Welle 3 zurückgegeben, Zählung noch gültig
    ewc   Korrektur A-B-C nach einem Aufwärtsimpuls: Welle C hat das Ziel C = A erreicht
    ewd   Abwärtsimpuls: Welle 5 hat das Ziel Welle 5 = Welle 1 erreicht
    fib50, fib62  Rücklauf des letzten großen Aufwärtsschenkels um 50 % bzw. 61,8 %

    Jedes Ereignis zählt je Muster einmal: an der ersten Kerze, an der die Bedingung zum Wochenschluss gilt.
    Dazu für ew4 das Ziel (Hoch von Welle 3) und die Marke, unter der die Zählung ungültig ist (Hoch von Welle 1).
    """
    ec = {**DEFAULTS, **(cfg or {})}
    strict = bool(ec["strict"])
    h, l, c = (np.ascontiguousarray(x, dtype=float) for x in (h, l, c))
    N = len(c)
    out: dict[str, np.ndarray] = {k: np.zeros(N, dtype=bool) for k in ALL_EVENTS}
    out.update({k: np.full(N, np.nan) for k in LEVEL_KEYS})
    cl = c.tolist()
    for deg, n in (("l", int(ec["len_l"])), ("s", int(ec["len_s"]))):
        e3, e4, ecv, ed = (out[f"{k}_{deg}"] for k in EVENT_KEYS)
        tgt, inv = out[f"ew4_{deg}_tgt"], out[f"ew4_{deg}_inv"]
        f50, f62 = out["fib50"], out["fib62"]
        seen: set[tuple] = set()
        for t, zz in walk(h, l, n):
            P, B, T, _nconf = zz.with_live()
            if len(T) < 3:
                continue
            close = cl[t]
            pat = last_pattern(scan(P, T, strict), len(T))
            if pat is not None:
                k, s, m, d = pat
                key = (B[s], d)
                if k == "imp" and d == 1:
                    if m == 3 and ("3", key) not in seen:
                        seen.add(("3", key))
                        e3[t] = True
                    if m == 4 and ("4", key) not in seen:
                        p2, p3 = P[s + 2], P[s + 3]
                        if p3 > p2 and (p3 - close) >= 0.382 * (p3 - p2):
                            seen.add(("4", key))
                            e4[t] = True
                            tgt[t], inv[t] = p3, (P[s + 1] if strict else p2)
                elif k == "abc" and d == 1 and m == 3 and ("c", key) not in seen:
                    a = P[s] - P[s + 1]
                    if close <= P[s + 2] - a:
                        seen.add(("c", key))
                        ecv[t] = True
                elif k == "imp" and d == -1 and m == 5 and ("d", key) not in seen:
                    target = P[s + 4] - (P[s] - P[s + 1])          # Welle 5 so lang wie Welle 1, nach unten abgetragen
                    if close <= target:
                        seen.add(("d", key))
                        ed[t] = True
            if deg == "l":
                leg = fib_leg(P, T, zz.live_p[1] is not NA)
                if leg is not None:
                    a, e = leg
                    if T[e] == 1 and P[e] > P[a]:
                        retr = (P[e] - close) / (P[e] - P[a])
                        fkey = (B[a], B[e])
                        if 0.5 <= retr < 1.0 and ("f50", fkey) not in seen:
                            seen.add(("f50", fkey))
                            f50[t] = True
                        if 0.618 <= retr < 1.0 and ("f62", fkey) not in seen:
                            seen.add(("f62", fkey))
                            f62[t] = True
    return out


WAVE = ["1", "2", "3", "4", "5"]
CORR = ["A", "B", "C"]


def status(pat: tuple[str, int, int, int] | None, big: bool) -> str:
    if pat is None:
        return "keine gültige Zählung"
    k, _s, m, d = pat
    name = (WAVE if k == "imp" else CORR)[m - 1]
    if big:
        name = "(" + name + ")"
    arrow = "↑" if d == 1 else "↓"
    return f"Welle {name} läuft · Impuls {arrow}" if k == "imp" else f"Welle {name} läuft · Korrektur nach Impuls {arrow}"


def snapshot(h: np.ndarray, l: np.ndarray, c: np.ndarray, cfg: dict | None = None) -> dict[str, Any]:
    """Stand an der letzten Kerze, wie ihn die Tabelle des Indikators zeigt: Zählung, Ziele, Rücklauf."""
    ec = {**DEFAULTS, **(cfg or {})}
    strict = bool(ec["strict"])
    h, l, c = (np.ascontiguousarray(x, dtype=float) for x in (h, l, c))
    out: dict[str, Any] = {}
    if len(c) == 0:
        return out
    close = float(c[-1])
    for deg, n in (("l", int(ec["len_l"])), ("s", int(ec["len_s"]))):
        zz = None
        for _t, zz in walk(h, l, n):
            pass
        if zz is None:
            continue
        P, B, T, _nconf = zz.with_live()
        pat = last_pattern(scan(P, T, strict), len(T)) if len(T) >= 3 else None
        out[f"ew_{deg}"] = status(pat, deg == "l")
        out[f"ew_{deg}_code"] = None if pat is None else f"{pat[0]}{pat[2]}{'+' if pat[3] == 1 else '-'}"
        if pat is not None:
            tg, invalid = targets(P, pat, strict)
            out[f"ew_{deg}_targets"] = [[txt, float(v)] for txt, v in tg]
            out[f"ew_{deg}_invalid"] = float(invalid)
        if deg == "l":
            leg = fib_leg(P, T, zz.live_p[1] is not NA)
            if leg is not None and P[leg[1]] != P[leg[0]]:
                a, e = leg
                out["fib_from"], out["fib_to"] = float(P[a]), float(P[e])
                out["fib_retr"] = float((P[e] - close) / (P[e] - P[a]) * 100.0)
                out["fib_up"] = bool(T[e] == 1)
    return out
