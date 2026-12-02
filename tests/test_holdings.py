"""Bestände des ETF: Antwortseiten lesen, blättern, auf Aktien eingrenzen."""
import json

import pytest

from screener import holdings


def item(name, ticker, country, weight, kind="EQ.STOCK"):
    return {"issuerName": name, "securityLongDescription": name.upper(), "gicsSectorDescription": "Financials",
            "icbSectorDescription": "Banks", "icbIndustryDescription": "Financials", "marketValuePercentage": weight,
            "ticker": ticker, "securityType": kind, "effectiveDate": "2026-10-31", "bloombergIsoCountry": country}


class FakeResponse:
    def __init__(self, payload, status=200):
        self.payload, self.status_code = payload, status

    def json(self):
        return self.payload


class FakeSession:
    """Liefert zwei Seiten; die zweite hat keinen Schlüssel für eine weitere."""

    def __init__(self, pages, fail_first_host=False):
        self.pages, self.calls, self.fail_first_host = pages, [], fail_first_host

    def post(self, url, headers=None, data=None, timeout=None):
        body = json.loads(data)
        self.calls.append((url, body["variables"].get("lastItemKey"), headers.get("X-Consumer-ID")))
        if self.fail_first_host and "de.vanguard" in url:
            return FakeResponse({}, status=403)
        key = body["variables"].get("lastItemKey")
        idx = 0 if key is None else int(key)
        nxt = str(idx + 1) if idx + 1 < len(self.pages) else None
        return FakeResponse({"data": {"funds": [{"profile": {"fundFullName": "Testfonds", "fundCurrency": "USD"}}],
                                      "borHoldings": [{"holdings": {"items": self.pages[idx], "totalHoldings": 1203,
                                                                    "lastItemKey": nxt}}]}})


def pages():
    first = [item(f"Firma {i}", f"T{i}", "US", 0.05) for i in range(1200)]
    second = [item("Samsung Electronics Co Ltd", "005930", "KR", 0.9), item("Kasse", "", "US", 0.2, kind="CASH"),
              item("Index-Future", "ESZ6", "US", 0.1, kind="FUT.INDEX")]
    return [first, second]


def test_fetch_reads_all_pages(monkeypatch):
    monkeypatch.setattr(holdings.time, "sleep", lambda s: None)
    sess = FakeSession(pages())
    raw = holdings.fetch(session=sess)
    assert len(raw["items"]) == 1203 and raw["as_of"] == "2026-10-31" and raw["fund"] == "Testfonds"
    assert [c[1] for c in sess.calls] == [None, "1"]


def test_fetch_falls_back_to_next_host(monkeypatch):
    monkeypatch.setattr(holdings.time, "sleep", lambda s: None)
    sess = FakeSession(pages(), fail_first_host=True)
    raw = holdings.fetch(session=sess)
    assert raw["endpoint"] == "www.vanguard.co.uk"
    assert any("de.vanguard" in c[0] for c in sess.calls)


def test_fetch_rejects_short_lists(monkeypatch):
    monkeypatch.setattr(holdings.time, "sleep", lambda s: None)
    with pytest.raises(holdings.HoldingsError):
        holdings.fetch(session=FakeSession([[item("A", "A", "US", 1.0)]]))


def test_normalise_keeps_stocks_only_and_sorts_by_weight():
    rows = holdings.normalise(pages()[0][:3] + pages()[1])
    assert rows[0]["name"] == "Samsung Electronics Co Ltd" and rows[0]["vg_ticker"] == "005930" and rows[0]["country"] == "KR"
    assert all(r["kind"].startswith("EQ") for r in rows) and len(rows) == 4


def test_error_answer_raises():
    with pytest.raises(holdings.HoldingsError):
        holdings.parse_page({"errors": [{"message": "Cannot query field"}]})
