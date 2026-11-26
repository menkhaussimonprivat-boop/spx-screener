"""Auswertung echter SEC-Daten (gekürzte Originalmeldungen von Apple, Nvidia und Alphabet)."""
import json
import os

import pytest

from screener import sec

FIX = os.path.join(os.path.dirname(__file__), "fixtures")


def _annual(name):
    with open(os.path.join(FIX, f"sec_{name}.json")) as fh:
        return sec.extract_annual(json.load(fh))


def _year(rec, end_prefix):
    return next(y for y in rec["years"] if y["end"].startswith(end_prefix))


def test_apple_reported_figures():
    rec = _annual("AAPL")
    y25 = _year(rec, "2025-09")
    assert y25["revenue"] == pytest.approx(416.2e9, rel=0.002)     # Umsatz Geschäftsjahr 2025
    assert y25["ebit"] == pytest.approx(133.1e9, rel=0.002)
    assert y25["net_income"] == pytest.approx(112.0e9, rel=0.002)
    assert y25["ocf"] - y25["capex"] == pytest.approx(98.8e9, rel=0.01)
    assert len(rec["years"]) == 12
    assert all(y["revenue"] and y["ebit"] and y["net_income"] for y in rec["years"])


def test_revenue_series_is_merged_across_tag_changes():
    # Apple hat den Umsatz-Tag 2018 gewechselt, Nvidia und Alphabet haben je ein Jahr nur unter dem zweiten Tag
    for name in ("AAPL", "NVDA", "GOOGL"):
        rec = _annual(name)
        assert all(y["revenue"] is not None for y in rec["years"]), name
    assert _year(_annual("NVDA"), "2019-01")["revenue"] == pytest.approx(11.7e9, rel=0.01)
    assert _year(_annual("GOOGL"), "2022-12")["revenue"] == pytest.approx(282.8e9, rel=0.01)


def test_share_counts_are_first_filed_not_restated():
    rec = _annual("AAPL")
    y19 = _year(rec, "2019-09")
    assert y19["shares"] == pytest.approx(4.65e9, rel=0.01)        # vor dem 4:1-Split vom August 2020
    assert y19["shares_filed"] < "2020-08-31"
    y20 = _year(rec, "2020-09")
    assert y20["shares"] == pytest.approx(17.5e9, rel=0.01) and y20["shares_filed"] > "2020-08-31"


def test_missing_capex_stays_missing():
    rec = _annual("NVDA")                                           # 2015–2021 unter firmeneigenem Tag gemeldet
    assert _year(rec, "2018-01")["capex"] is None
    assert _year(rec, "2026-01")["capex"] == pytest.approx(6.04e9, rel=0.01)


def test_empty_input():
    assert sec.extract_annual({"facts": {}})["years"] == []
