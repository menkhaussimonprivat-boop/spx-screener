"""Unabhängige, langsame Referenzfassung des VH-Systems in reinem Python (ohne numpy).

Sie bildet das Pine-Script direkt ab und dient nur dazu, die schnelle Fassung in screener/vh.py
gegenzuprüfen. Zwei getrennt geschriebene Fassungen, die dieselben Ereignisse liefern, sind ein
guter Schutz gegen Portierungsfehler.
"""
import math

NA = None
FIBS = [13, 21, 34, 55, 89, 144, 233, 377]
NB, HALF = 2001, 1000


def highest(src, n):
    return [max(src[i - n + 1:i + 1]) if i >= n - 1 else NA for i in range(len(src))]


def lowest(src, n):
    out = []
    for i in range(len(src)):
        w = src[i - n + 1:i + 1] if i >= n - 1 else None
        out.append(min(w) if w and all(x is not NA for x in w) else NA)
    return out


def sma(src, n):
    out = []
    for i in range(len(src)):
        w = src[i - n + 1:i + 1] if i >= n - 1 else None
        out.append(sum(w) / n if w and all(x is not NA for x in w) else NA)
    return out


def rma(src, n):
    out, prev, buf = [], NA, []
    for x in src:
        if x is NA:
            out.append(prev)
            continue
        if prev is NA:
            buf.append(x)
            if len(buf) == n:
                prev = sum(buf) / n
            out.append(prev)
        else:
            prev = (x + (n - 1) * prev) / n
            out.append(prev)
    return out


def ema(src, n):
    out, prev = [], NA
    a = 2 / (n + 1)
    for x in src:
        if x is NA:
            out.append(prev)
            continue
        prev = x if prev is NA else a * x + (1 - a) * prev
        out.append(prev)
    return out


def pivots(src, n, kind):
    out = [NA] * len(src)
    for i in range(2 * n, len(src)):
        c = i - n
        w = src[c - n:c + n + 1]
        ext = max(w) if kind == "h" else min(w)
        if src[c] == ext and w.count(ext) == 1:
            out[i] = src[c]
    return out


def rnd(x):
    return int(math.floor(x + 0.5))


def run(O, H, L, C, V, float_shares, p):
    n = len(C)
    hh, ll = highest(H, p["kdj_len"]), lowest(L, p["kdj_len"])
    rsv = [NA if hh[i] is NA else (50.0 if hh[i] == ll[i] else (C[i] - ll[i]) / (hh[i] - ll[i]) * 100) for i in range(n)]
    k = rma(rsv, p["kdj_smooth"])
    d = rma(k, p["kdj_smooth"])
    j = [NA if d[i] is NA else 3 * k[i] - 2 * d[i] for i in range(n)]
    lvl = p["j_level"]
    src = [(C[i] + L[i]) / 2 for i in range(n)]
    fast = ema(src, p["rib_fast"])
    slow = ema(ema(src, p["rib_slow"]), p["rib_fast"])
    cstate = []
    for i in range(n):
        up = i > 0 and j[i] is not NA and j[i - 1] is not NA and j[i] > lvl and j[i - 1] <= lvl
        dn = i > 0 and j[i] is not NA and j[i - 1] is not NA and j[i] < lvl and j[i - 1] >= lvl
        cstate.append(2 if up else -2 if dn else (1 if (j[i] is not NA and j[i] > lvl) else -1))
    rib_red = [fast[i] is not NA and slow[i] is not NA and fast[i] > slow[i] for i in range(n)]
    rib_desc = [i > 0 and slow[i] is not NA and slow[i - 1] is not NA and slow[i] < slow[i - 1] for i in range(n)]

    tr = [H[i] - L[i] if i == 0 else max(H[i], C[i - 1]) - min(L[i], C[i - 1]) for i in range(n)]
    atr = rma(tr, 14)
    vol_ma = sma(V, 20)
    hi_ext, lo_ext = highest(H, p["ext_len"]), lowest(L, p["ext_len"])
    rv_s = sma(tr, 5)
    rel_vol = [NA if rv_s[i] is NA else rv_s[i] / C[i] for i in range(n)]
    rv_low = lowest(rel_vol, p["sqz_len"])
    piv_h, piv_l = pivots(H, p["piv_len"], "h"), pivots(L, p["piv_len"], "l")
    hi50 = highest(H, 50)
    lq_h, lq_l = pivots(H, p["liq_len"], "h"), pivots(L, p["liq_len"], "l")

    step_log = math.log(1 + p["chip_step"] / 100)
    sep = max(1, rnd(p["peak_sep"] / p["chip_step"]))
    chips = [0.0] * NB
    st = {"p0": NA, "lo": NA, "hi": NA}
    chip_start = max(0, n - 1 - p["chip_bars"])
    float_ok = p.get("use_float", True) and float_shares is not None and float_shares > 0

    def idx(price):
        return max(0, min(NB - 1, rnd(math.log(price / st["p0"]) / step_log) + HALF))

    def price_of(jx):
        return st["p0"] * math.exp((jx - HALF) * step_log)

    def tri(jx, lo, pk, hi):
        return (jx - lo + 1) / (pk - lo + 1) if jx <= pk else (hi - jx + 1) / (hi - pk + 1)

    def peaks(max_n):
        if st["lo"] is NA:
            return [], []
        mx = max(chips[st["lo"]:st["hi"] + 1])
        cp, cw, out_p, out_w = [], [], [], []
        if mx > 0:
            for jx in range(st["lo"], st["hi"] + 1):
                w = chips[jx]
                if w > 0.05 * mx:
                    ok = True
                    for dd in range(1, sep + 1):
                        wl = chips[jx - dd] if jx - dd >= 0 else 0.0
                        wr = chips[jx + dd] if jx + dd <= NB - 1 else 0.0
                        if wl > w or wr >= w:
                            ok = False
                            break
                    if ok:
                        cp.append(price_of(jx))
                        cw.append(w / mx)
            for _ in range(min(max_n, len(cw))):
                bi = cw.index(max(cw))
                out_p.append(cp[bi])
                out_w.append(cw[bi])
                cw[bi] = -1.0
        return out_p, out_w

    def overhead(px):
        res, best = NA, 0.0
        pp, pw = peaks(40)
        for pr, w in zip(pp, pw):
            if pr > px * 1.01 and w > best:
                best, res = w, pr
        return res

    ev = {key: [False] * n for key in ("new", "new_blue", "up", "dn", "s1", "s2", "s3", "s4", "inv", "sw_hi", "sw_lo", "hole")}
    whale_raw, retail, poc = [NA] * n, [NA] * n, [NA] * n
    piv_bars, liq_hi, liq_lo = [], [], []
    vh_top = vh_bot = NA
    vh_start = vh_last = NA
    vh_state, vh_blue = 0, False
    lad_state, lad2, lad3, lad4 = 0, False, False, False
    lad_bot = lad_res = lad_zone = NA

    for i in range(n):
        big_range = i > 0 and atr[i - 1] is not NA and tr[i] >= p["range_mult"] * atr[i - 1]
        big_vol = i > 0 and vol_ma[i - 1] is not NA and vol_ma[i - 1] > 0 and V[i] >= p["vol_mult"] * vol_ma[i - 1]
        at_ext = (hi_ext[i] is not NA and H[i] >= hi_ext[i]) or (lo_ext[i] is not NA and L[i] <= lo_ext[i])
        climax = (big_range or big_vol) and at_ext
        squeeze = i > 0 and rv_low[i - 1] is not NA and rel_vol[i] is not NA and rel_vol[i] <= rv_low[i - 1]
        if piv_h[i] is not NA or piv_l[i] is not NA:
            piv_bars.append(i - p["piv_len"])
            if len(piv_bars) > p["piv_keep"]:
                piv_bars.pop(0)
        hits = sum(1 for pb in piv_bars if any(abs((i - pb) - f) <= p["fib_tol"] for f in FIBS))
        time_bar = hits >= p["min_hits"]
        hole = time_bar if p["mode"] == "time" else climax if p["mode"] == "climax" else squeeze
        ev["hole"][i] = bool(hole)

        new_hole = handled = False
        if hole:
            if vh_state == 1 and i - vh_last <= p["cluster_gap"]:
                vh_top, vh_bot, vh_last = max(vh_top, H[i]), min(vh_bot, L[i]), i
            else:
                vh_top, vh_bot, vh_start, vh_last, vh_state = H[i], L[i], i, i, 1
                vh_blue = not rib_red[i]
                new_hole = True
                ev["new"][i] = True
                ev["new_blue"][i] = vh_blue
            handled = True
        if not handled and vh_state not in (0, 4):
            if i - vh_last > p["max_age"]:
                vh_state = 4
            elif C[i] > vh_top and vh_state != 2:
                vh_state = 2
                ev["up"][i] = True
            elif C[i] < vh_bot and vh_state != 3:
                vh_state = 3
                ev["dn"][i] = True

        for kx in range(len(liq_hi) - 1, -1, -1):
            if H[i] > liq_hi[kx]:
                if C[i] < liq_hi[kx]:
                    ev["sw_hi"][i] = True
                liq_hi.pop(kx)
        for kx in range(len(liq_lo) - 1, -1, -1):
            if L[i] < liq_lo[kx]:
                if C[i] > liq_lo[kx]:
                    ev["sw_lo"][i] = True
                liq_lo.pop(kx)
        if lq_h[i] is not NA:
            liq_hi.append(lq_h[i])
        if lq_l[i] is not NA:
            liq_lo.append(lq_l[i])

        chip_on = i >= chip_start and L[i] > 0 and C[i] > 0
        if chip_on:
            first = st["p0"] is NA
            if first:
                st["p0"] = C[i]
            keep = 0.5 ** (1 / p["half_life"])
            add = V[i] if V[i] > 0 else 1.0
            if float_ok:
                turn = min(0.95, V[i] / float_shares) if V[i] > 0 else 0.0
                keep = 1 - turn
                add = 1.0 if first else turn
            if not first:
                for jx in range(st["lo"], st["hi"] + 1):
                    chips[jx] *= keep
            i_lo, i_hi = idx(L[i]), idx(H[i])
            i_pk = max(i_lo, min(i_hi, idx((H[i] + L[i] + C[i]) / 3)))
            wsum = sum(tri(jx, i_lo, i_pk, i_hi) for jx in range(i_lo, i_hi + 1))
            for jx in range(i_lo, i_hi + 1):
                chips[jx] += add * tri(jx, i_lo, i_pk, i_hi) / wsum
            st["lo"] = i_lo if st["lo"] is NA else min(st["lo"], i_lo)
            st["hi"] = i_hi if st["hi"] is NA else max(st["hi"], i_hi)
            i_a = idx(C[i] * (1 - p["band_pct"] / 100))
            i_b = idx(C[i] * (1 + p["band_pct"] / 100))
            tot = below = above = mx_w = 0.0
            mx_i = st["lo"]
            for jx in range(st["lo"], st["hi"] + 1):
                w = chips[jx]
                tot += w
                if jx <= i_a:
                    below += w
                elif jx > i_b:
                    above += w
                if w > mx_w:
                    mx_w, mx_i = w, jx
            if tot > 0:
                whale_raw[i], retail[i], poc[i] = below / tot * 100, above / tot * 100, price_of(mx_i)

        is_red = cstate[i] == 2
        flip_up = i > 0 and rib_red[i] and not rib_red[i - 1]
        if new_hole and vh_blue and rib_desc[i] and lad_state != 1:
            lad_state, lad2, lad3, lad4 = 1, False, False, False
            lad_bot, lad_zone = vh_bot, vh_start
            ovh = overhead(C[i]) if chip_on else NA
            lad_res = hi50[i] if ovh is NA else ovh
            ev["s1"][i] = True
        elif lad_state == 1:
            if vh_start == lad_zone:
                lad_bot = vh_bot
            if C[i] < lad_bot:
                lad_state = 3
                ev["inv"][i] = True
            else:
                if not lad2 and is_red:
                    lad2 = True
                    ev["s2"][i] = True
                if not lad3 and lad_res is not NA and C[i] > lad_res:
                    lad3 = True
                    ev["s3"][i] = True
                if not lad4 and flip_up:
                    lad4 = True
                    ev["s4"][i] = True
                if lad2 and lad3 and lad4:
                    lad_state = 2

    return {
        "cstate": cstate, "rib_red": rib_red, "ev": ev, "whale_raw": whale_raw, "retail": retail, "poc": poc,
        "vh_state": vh_state, "vh_top": vh_top, "vh_bot": vh_bot, "lad_state": lad_state,
        "lad": (lad2, lad3, lad4), "liq_up": min(liq_hi) if liq_hi else NA, "liq_dn": max(liq_lo) if liq_lo else NA,
        "peaks": peaks(6),
    }
