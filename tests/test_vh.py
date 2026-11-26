"""Schnelle Fassung (screener/vh.py) gegen die unabhängige Referenz (tests/ref_vh.py)."""
import copy
import math

import numpy as np
import pytest

from screener import vh
from screener.config import DEFAULTS
from screener.demo import synth_prices
from tests import ref_vh


def _series(seed, n=1500, vol=0.02):
    df = synth_prices(seed, n=n, vol=vol, crash=(seed % 2 == 0), end="2026-06-30")
    return [df[c].to_numpy(dtype=float) for c in ("Open", "High", "Low", "Close", "Volume")]


def _params(**over):
    p = copy.deepcopy(DEFAULTS["vh"])
    p.update(over)
    return p


CASES = [
    ("time", None), ("time", 2.5e8), ("climax", None), ("climax", 4e7), ("squeeze", None), ("squeeze", 2.5e8),
]


@pytest.mark.parametrize("mode,float_shares", CASES)
@pytest.mark.parametrize("seed", [1, 2, 3])
def test_port_matches_reference(mode, float_shares, seed):
    o, h, l, c, v = _series(seed)
    p = _params(mode=mode)
    fast = vh.compute(o, h, l, c, v, float_shares, p)
    ref = ref_vh.run(list(o), list(h), list(l), list(c), list(v), float_shares, p)

    assert list(fast["cstate"]) == ref["cstate"]
    assert [bool(x) for x in fast["rib_red"]] == ref["rib_red"]
    pairs = {"hole": "hole_bar", "new": "ev_new", "new_blue": "ev_new_blue", "up": "ev_up", "dn": "ev_dn",
             "s1": "ev_s1", "s2": "ev_s2", "s3": "ev_s3", "s4": "ev_s4", "inv": "ev_inv",
             "sw_hi": "sweep_hi", "sw_lo": "sweep_lo"}
    for rk, fk in pairs.items():
        assert [bool(x) for x in fast[fk]] == ref["ev"][rk], f"Ereignis {rk} weicht ab"
    for key in ("whale_raw", "retail", "poc"):
        for a, b in zip(fast[key], ref[key]):
            if b is None:
                assert math.isnan(a)
            else:
                assert a == pytest.approx(b, rel=1e-9, abs=1e-9)
    assert fast["vh_state"] == ref["vh_state"]
    assert fast["lad_state"] == ref["lad_state"]
    assert (fast["lad2"], fast["lad3"], fast["lad4"]) == ref["lad"]
    if ref["vh_top"] is not None:
        assert fast["vh_top"] == pytest.approx(ref["vh_top"])
        assert fast["vh_bot"] == pytest.approx(ref["vh_bot"])
    for a, b in ((fast["liq_up"], ref["liq_up"]), (fast["liq_dn"], ref["liq_dn"])):
        assert (b is None and math.isnan(a)) or a == pytest.approx(b)
    rp, rw = ref["peaks"]
    assert [x[0] for x in fast["peaks"]] == pytest.approx(rp)
    assert [x[1] for x in fast["peaks"]] == pytest.approx(rw)


def test_events_do_not_look_ahead():
    """Ereignisse auf einer gekürzten Reihe müssen mit denen der vollen Reihe übereinstimmen."""
    o, h, l, c, v = _series(5, n=900)
    p = _params(chip_bars=5000)            # Chips ab dem ersten Bar, damit beide Läufe gleich starten
    full = vh.compute(o, h, l, c, v, None, p)
    cut = 700
    part = vh.compute(o[:cut], h[:cut], l[:cut], c[:cut], v[:cut], None, p)
    for key in ("ev_new", "ev_up", "ev_dn", "ev_s1", "ev_s2", "ev_s3", "ev_s4", "ev_inv", "sweep_lo", "sweep_hi"):
        assert list(part[key]) == list(full[key][:cut]), key
    assert list(part["cstate"]) == list(full["cstate"][:cut])


def test_chip_shares_are_consistent():
    o, h, l, c, v = _series(7)
    res = vh.compute(o, h, l, c, v, None, _params())
    w, r = res["whale_raw"], res["retail"]
    ok = ~np.isnan(w)
    assert ok.sum() >= 1000
    assert np.all(w[ok] >= -1e-9) and np.all(r[ok] >= -1e-9)
    assert np.all(w[ok] + r[ok] <= 100 + 1e-6)
    assert np.all(res["poc"][ok] > 0)


def test_candle_states_alternate():
    """Rot und Gelb wechseln sich ab: nach einem Kreuz nach oben kann erst ein Kreuz nach unten folgen."""
    o, h, l, c, v = _series(9)
    cs, *_ = vh.candle_band(h, l, c, _params())
    crosses = [x for x in cs if x in (2, -2)]
    assert len(crosses) > 20
    assert all(a != b for a, b in zip(crosses, crosses[1:]))
