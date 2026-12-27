import math

import numpy as np
import pytest

from screener import indicators as ind


def _rsi_reference(close, n):
    """Wilder-RSI in reinem Python: Start mit dem Durchschnitt der ersten n Veränderungen."""
    out = [math.nan] * len(close)
    gains = [max(close[i] - close[i - 1], 0.0) for i in range(1, len(close))]
    losses = [max(close[i - 1] - close[i], 0.0) for i in range(1, len(close))]
    if len(gains) < n:
        return out
    ag, al = sum(gains[:n]) / n, sum(losses[:n]) / n
    for i in range(n, len(close)):
        if i > n:
            ag = (ag * (n - 1) + gains[i - 1]) / n
            al = (al * (n - 1) + losses[i - 1]) / n
        out[i] = 100.0 if al == 0 else 100.0 - 100.0 / (1.0 + ag / al)
    return out


def test_rsi_matches_reference_and_bounds():
    rng = np.random.default_rng(3)
    close = 100 * np.exp(np.cumsum(rng.normal(0, 0.02, 400)))
    got = ind.rsi(close, 14)
    ref = _rsi_reference(list(close), 14)
    for a, b in zip(got, ref):
        assert (math.isnan(a) and math.isnan(b)) or a == pytest.approx(b, abs=1e-9)
    ok = ~np.isnan(got)
    assert got[ok].min() >= 0 and got[ok].max() <= 100


def test_rsi_extremes():
    up = np.arange(1.0, 60.0)
    assert ind.rsi(up, 14)[-1] == pytest.approx(100.0)
    assert ind.rsi(up[::-1].copy(), 14)[-1] == pytest.approx(0.0)


def test_sma_ema_rma_basics():
    x = np.array([1.0, 2, 3, 4, 5, 6])
    assert ind.sma(x, 3)[-1] == pytest.approx(5.0)
    assert math.isnan(ind.sma(x, 3)[1])
    assert ind.ema(x, 3)[0] == pytest.approx(1.0)                 # Start mit dem ersten Wert
    assert ind.ema(x, 3)[1] == pytest.approx(0.5 * 2 + 0.5 * 1)
    r = ind.rma(x, 3)
    assert math.isnan(r[1]) and r[2] == pytest.approx(2.0)        # Start mit dem Durchschnitt der ersten drei
    assert r[3] == pytest.approx((4 + 2 * 2.0) / 3)


def test_pivots_are_confirmed_later():
    x = np.array([5, 4, 3, 2, 1, 2, 3, 4, 5, 6, 7], dtype=float)
    p = ind.pivots(x, 3, "low")
    assert np.flatnonzero(~np.isnan(p)).tolist() == [7]           # Tief bei Index 4, bestätigt 3 Bars später
    assert p[7] == 1.0


def _two_lows(first_leg, second_leg):
    """Vorlauf, dann zwei Abwärtsbewegungen mit Erholung dazwischen. Gibt Tiefs, Schlusskurse und die Positionen der Tiefs zurück."""
    close = [100.0 + (0.3 if i % 2 else -0.3) for i in range(30)]
    lows = []
    for step, bars in (first_leg, (0.8, 10), second_leg, (1.0, 12)):
        for _ in range(bars):
            close.append(close[-1] + step)
        if step < 0:
            lows.append(len(close) - 1)
    close = np.array(close)
    return close - 0.1, close, lows


def test_bullish_divergence_fires_at_confirmation_only():
    # erst steiler Fall, dann flacher Fall auf ein tieferes Tief: Kurs tiefer, RSI höher
    low, close, (first_low, second_low) = _two_lows((-2.0, 10), (-0.6, 16))
    r = ind.rsi(close, 14)
    piv = 3
    assert low[second_low] < low[first_low] and r[second_low] > r[first_low]
    sig = ind.bullish_divergence(low, r, piv, 60, 5, 45.0)
    assert np.flatnonzero(sig).tolist() == [second_low + piv]
    cut = second_low + piv                                         # ohne den Bestätigungs-Bar gibt es kein Signal
    assert not ind.bullish_divergence(low[:cut], r[:cut], piv, 60, 5, 45.0).any()


def test_no_divergence_when_rsi_also_lower():
    # erst flacher Fall, dann steiler Fall auf ein tieferes Tief: Kurs tiefer, RSI ebenfalls tiefer
    low, close, (first_low, second_low) = _two_lows((-0.6, 16), (-2.0, 10))
    r = ind.rsi(close, 14)
    assert low[second_low] < low[first_low] and r[second_low] < r[first_low]
    assert not ind.bullish_divergence(low, r, 3, 60, 5, 45.0).any()


def test_capitulation_needs_new_low_and_volume():
    n = 320
    close = np.full(n, 100.0)
    low = close - 0.5
    vol = np.full(n, 1e6)
    low[-1], close[-1], vol[-1] = 90.0, 92.0, 3e6                  # neues Tief mit dreifachem Volumen
    assert ind.capitulation(low, close, vol, 252, 50, 2.5)[-1]
    vol[-1] = 1.5e6                                                # Volumen zu niedrig
    assert not ind.capitulation(low, close, vol, 252, 50, 2.5)[-1]
    vol[-1], low[-1] = 3e6, 99.6                                   # kein neues Tief
    assert not ind.capitulation(low, close, vol, 252, 50, 2.5)[-1]


def test_pct_vs_sma_and_bars_since():
    close = np.concatenate((np.full(99, 100.0), [50.0]))
    assert ind.pct_vs_sma(close, 100) == pytest.approx((50 / 99.5 - 1) * 100)
    assert math.isnan(ind.pct_vs_sma(close[:50], 100))
    assert ind.bars_since(np.array([False, True, False, False])) == 2
    assert ind.bars_since(np.array([False, False])) is None


def test_spark_is_a_short_line_ending_at_the_last_close():
    from screener.signals import SPARK_CHARS, SPARK_POINTS, spark

    up = np.linspace(50.0, 100.0, 600)
    line = [SPARK_CHARS.index(ch) for ch in spark(up)]
    assert len(line) == SPARK_POINTS and line[0] == 0 and line[-1] == 63 and line == sorted(line)
    fall = np.concatenate([np.full(300, 10.0), np.full(251, 100.0), [20.0]])          # nur das letzte Jahr zählt, der Sprung davor nicht
    line = [SPARK_CHARS.index(ch) for ch in spark(fall)]
    assert line[0] == 63 and line[-1] == 0
    assert set(spark(np.full(300, 7.0))) == {SPARK_CHARS[32]}                         # unveränderter Kurs: eine Linie in der Mitte
    assert spark(up[:30]) is None                                                     # zu kurze Reihe: lieber keine Linie als eine irreführende
    gaps = up.copy()
    gaps[-10:-5] = np.nan
    assert len(spark(gaps)) == SPARK_POINTS
