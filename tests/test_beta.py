"""Beta gegen den Heimatmarkt und je Branche ohne Schulden (screener/beta.py)."""
import numpy as np
import pandas as pd
import pytest

from screener import beta

END = pd.Timestamp("2026-12-29")                                    # ein Dienstag: Die letzte Woche ist angebrochen


def _series(returns, end=END):
    """Tageskurse, deren Wochenrenditen (Freitag zu Freitag) genau `returns` sind."""
    fridays = pd.date_range(end="2026-12-25", periods=len(returns) + 1, freq="W-FRI")
    close = 100.0 * np.cumprod(np.concatenate([[1.0], 1.0 + np.asarray(returns)]))
    days = pd.bdate_range(fridays[0], end)
    return pd.DataFrame({"Close": pd.Series(close, index=fridays).reindex(days).bfill().ffill()})


@pytest.fixture()
def world():
    rng = np.random.default_rng(4)
    market = rng.normal(0.002, 0.02, 260)
    px, yh = {}, {}
    slopes = np.linspace(0.4, 1.6, 30)                              # im Schnitt 1, gleich große Firmen
    for i, b in enumerate(slopes):
        px[f"E{i}"] = _series(b * market)
        yh[f"E{i}"] = {"currency": "EUR", "marketCap": 1e9}
    return px, yh, slopes, market


def test_beta_recovers_the_slope_against_the_own_market(world):
    px, yh, slopes, market = world
    rng = np.random.default_rng(5)
    for i in range(25):                                             # ein zweiter Markt, der sich ganz anders bewegt
        px[f"J{i}"] = _series(rng.normal(0.0, 0.03, 260))
        yh[f"J{i}"] = {"currency": "JPY", "marketCap": 1e14}        # Yen-Beträge dürfen den Euro-Markt nicht erdrücken
    b = beta.betas(px, yh)
    assert [b[f"E{i}"] for i in range(30)] == pytest.approx(list(slopes), abs=1e-6)
    assert np.mean([b[f"J{i}"] for i in range(25)]) == pytest.approx(1.0, abs=1e-6)


def test_pence_and_pounds_are_one_market(world):
    px, yh, slopes, _ = world
    for i in range(30):
        yh[f"E{i}"]["currency"] = "GBp" if i % 2 else "GBP"
    assert len(beta.betas(px, yh)) == 30


def test_no_beta_instead_of_a_guess(world):
    px, yh, _slopes, market = world
    px["KURZ"], yh["KURZ"] = _series(market[-60:]), {"currency": "EUR", "marketCap": 1e9}      # gut ein Jahr Kurse
    px["OHNE"], yh["OHNE"] = _series(market), {"currency": "EUR"}                              # kein Börsenwert
    px["FREMD"], yh["FREMD"] = _series(market), {"currency": "ISK", "marketCap": 1e9}          # allein in ihrer Währung
    px["LEER"] = _series(market)                                                               # keine Kennzahlen von Yahoo
    b = beta.betas(px, yh)
    assert len(b) == 30 and not {"KURZ", "OHNE", "FREMD", "LEER"} & set(b)
    assert beta.betas({}, {}) == {}


def test_one_giant_does_not_become_the_market():
    w = beta._capped(np.array([1000.0] + [1.0] * 40))
    assert w[0] == pytest.approx(beta.MAX_WEIGHT) and w.sum() == pytest.approx(1.0) and w[1] == pytest.approx(0.9 / 40)
    w = beta._capped(np.array([50.0, 9.0] + [1.0] * 41))            # nach dem Kappen der ersten steigt die zweite über die Grenze
    assert w.max() <= beta.MAX_WEIGHT + 1e-9 and w.sum() == pytest.approx(1.0)


def test_weeks_without_trading_stay_empty(world):
    px, _yh, _slopes, market = world
    df = px["E0"].copy()
    px["E0"] = df[(df.index < "2026-06-01") | (df.index > "2026-07-01")]                       # ein Monat ausgesetzt
    r = beta.weekly_returns(px, ["E0", "E1"], 5)
    assert np.isnan(r[:, 0]).sum() > np.isnan(r[:, 1]).sum() + 3
    assert r[-1, 1] == pytest.approx(float(_slope(1) * market[-1]))                            # die angebrochene Woche zählt nicht


def _slope(i):
    return np.linspace(0.4, 1.6, 30)[i]


def test_industry_beta_takes_the_debt_out():
    debt = {f"T{i}": i / 10 for i in range(12)}
    measured = {t: beta.levered(0.6, d, 0.25) for t, d in debt.items()}                        # dasselbe Geschäft, verschieden hoch verschuldet
    industry = {**{t: "Telecom" for t in debt}, "X1": "Tiny"}
    out = beta.by_industry({**measured, "X1": 1.0, "Y1": 5.0}, {**debt, "X1": 0.0, "Y1": 0.0}, industry, 0.25)
    assert out == {"Telecom": pytest.approx(0.6)}                                              # eine Firma allein ist keine Branche
    assert beta.levered(0.6, -0.5, 0.25) == pytest.approx(0.6)                                 # Bargeld senkt das Beta nicht
