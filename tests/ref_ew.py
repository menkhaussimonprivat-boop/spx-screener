"""Schlichte Vergleichsfassung des Elliott-Zickzacks: Schleifen statt Vektoren, ohne Vorberechnung.

Sie entspricht der Fassung, die Zeile für Zeile gegen das Pine-Skript des Indikators geprüft wurde (gleiche Zustände
auf 360 Fällen mit echten Wochenkursen). Die Tests vergleichen screener/elliott.py Kerze für Kerze mit ihr.
"""
NA = None


def pivots(h, l, n):
    N = len(h)
    ph, pl = [NA] * N, [NA] * N
    for t in range(2 * n, N):
        c = t - n
        if all(h[c] > h[c + k] for k in range(1, n + 1)) and all(h[c] >= h[c - k] for k in range(1, n + 1)):
            ph[t] = h[c]
        if all(l[c] < l[c + k] for k in range(1, n + 1)) and all(l[c] <= l[c - k] for k in range(1, n + 1)):
            pl[t] = l[c]
    return ph, pl


class ZZ:
    def __init__(self):
        self.p, self.b, self.t = [], [], []
        self.live_p, self.live_b = [NA, NA], [NA, NA]

    def add(self, price, bar, typ):
        if not self.t:
            self.p.append(price); self.b.append(bar); self.t.append(typ)
            return True
        if self.t[-1] == typ:
            if (typ == 1 and price > self.p[-1]) or (typ == -1 and price < self.p[-1]):
                self.p[-1] = price; self.b[-1] = bar
                return True
            return False
        if (typ == 1 and price <= self.p[-1]) or (typ == -1 and price >= self.p[-1]):
            return False
        self.p.append(price); self.b.append(bar); self.t.append(typ)
        if len(self.t) > 300:
            self.p.pop(0); self.b.pop(0); self.t.pop(0)
        return True

    def step(self, bar, high, low, ph, pl, n, hi_n, hi_bar, lo_n, lo_bar):
        changed = False
        if self.t and self.t[-1] == 1:
            if ph is not NA: changed = self.add(ph, bar - n, 1) or changed
            if pl is not NA: changed = self.add(pl, bar - n, -1) or changed
        else:
            if pl is not NA: changed = self.add(pl, bar - n, -1) or changed
            if ph is not NA: changed = self.add(ph, bar - n, 1) or changed
        if not self.t:
            return
        lt, lp = self.t[-1], self.p[-1]
        if changed:
            self.live_p[0], self.live_b[0] = NA, NA
            if lt == 1:
                self.live_p[1], self.live_b[1] = lo_n, lo_bar
            else:
                self.live_p[1], self.live_b[1] = hi_n, hi_bar
            if self.live_b[1] is not NA and self.live_b[1] <= self.b[-1]:
                self.live_p[1], self.live_b[1] = NA, NA
        else:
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

    def with_live(self):
        P, B, T = list(self.p), list(self.b), list(self.t)
        nconf = len(T)
        if nconf == 0:
            return P, B, T, 0
        if self.live_p[0] is not NA:
            P[-1], B[-1] = self.live_p[0], self.live_b[0]
            nconf -= 1
        if self.live_p[1] is not NA:
            P.append(self.live_p[1]); B.append(self.live_b[1]); T.append(-T[-1])
        return P, B, T, nconf


def states(h, l, n):
    """Je Kerze der Stand (Preise, Kerzen, Typen, Zahl bestätigter Punkte)."""
    h, l = [float(x) for x in h], [float(x) for x in l]
    ph, pl = pivots(h, l, n)
    zz, out = ZZ(), []
    for t in range(len(h)):
        a = max(0, t - n + 1)
        win_h, win_l = h[a:t + 1], l[a:t + 1]
        hi, lo = max(win_h), min(win_l)
        zz.step(t, h[t], l[t], ph[t], pl[t], n, hi, a + win_h.index(hi), lo, a + win_l.index(lo))
        out.append(zz.with_live())
    return out
