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


def norm(isin, name, country, weight):
    return {"isin": isin, "name": name, "desc": name, "vg_ticker": name[:4].upper(), "country": country, "kind": "EQ.STOCK",
            "sector": "Financials", "icb_industry": "Financials", "icb_sector": "Banks", "weight": weight}


def test_combine_joins_two_funds_and_keeps_the_weights_of_the_first():
    world = [norm("US0378331005", "Apple Inc", "US", 4.7), norm("JP3633400001", "Toyota Motor Corp", "JP", 0.6),
             norm("CNE0000016L5", "Nur im All-World", "CN", 0.01),
             norm("US8168511090", "Sempra", "US", 0.05), norm("US8168511090", "Sempra", "US", 0.01)]   # zwei Linien, eine ISIN
    allcap = [norm("US0378331005", "Apple Inc", "US", 4.2), norm("JP3633400001", "Toyota Motor Corp", "JP", 0.5),
              norm("JP3000000001", "Kleiner Wert KK", "JP", 0.002), norm("US8168511090", "Sempra", "US", 0.04)]
    rows = holdings.combine({"W": world, "A": allcap})
    by = {}
    for r in rows:
        by.setdefault(r["name"], []).append(r)
    assert by["Apple Inc"][0]["funds"] == "WA" and by["Apple Inc"][0]["weight"] == 4.7       # Gewicht des All-World-ETF
    assert by["Kleiner Wert KK"][0]["funds"] == "A" and by["Kleiner Wert KK"][0]["weight"] == 0.002
    assert by["Nur im All-World"][0]["funds"] == "W"
    assert [r["funds"] for r in by["Sempra"]] == ["WA", "WA"] and len(rows) == 6                # beide Linien bleiben
    assert rows[0]["name"] == "Apple Inc" and rows[-1]["name"] == "Kleiner Wert KK"             # nach Gewicht


def raw_fund(name, items):
    return {"fund": name, "currency": "USD", "as_of": "2026-10-31", "endpoint": "www.de.vanguard", "port_id": "1",
            "total": len(items), "items": items}


def test_main_writes_both_funds_into_one_list(monkeypatch, tmp_path):
    import csv

    lists = {"9679": [item("Apple Inc", "AAPL", "US", 4.7), item("Toyota Motor Corp", "7203", "JP", 0.6)],
             "8617": [item("Apple Inc", "AAPL", "US", 4.2), item("Kleiner Wert KK", "3657", "JP", 0.002)]}
    for i, it in enumerate(lists["9679"] + lists["8617"]):
        it["isin"] = {"Apple Inc": "US0378331005", "Toyota Motor Corp": "JP3633400001"}.get(it["issuerName"], f"JP{i:010d}")
    calls = []

    def fake_fetch(port_ids=holdings.PORT_IDS, **kw):
        calls.append(port_ids)
        return raw_fund("Fonds " + port_ids[0], lists[port_ids[0]])

    monkeypatch.setattr(holdings, "fetch", fake_fetch)
    assert holdings.main(["--out", str(tmp_path), "--no-resolve"]) == 0
    assert calls == [holdings.FUNDS["W"][1], holdings.FUNDS["A"][1]]
    rows = list(csv.DictReader(open(tmp_path / "holdings.csv", encoding="utf-8")))
    assert {r["name"]: r["funds"] for r in rows} == {"Apple Inc": "WA", "Toyota Motor Corp": "W", "Kleiner Wert KK": "A"}
    meta = json.load(open(tmp_path / "holdings_meta.json", encoding="utf-8"))
    assert meta["fund"] == "Fonds 9679" and set(meta["funds"]) == {"W", "A"} and meta["n_stocks"] == 3


def test_main_keeps_the_old_list_when_one_fund_is_missing(monkeypatch, tmp_path):
    def fake_fetch(port_ids=holdings.PORT_IDS, **kw):
        if port_ids == holdings.FUNDS["A"][1]:
            raise holdings.HoldingsError("HTTP 403")
        return raw_fund("Fonds W", [item("Apple Inc", "AAPL", "US", 4.7)])

    monkeypatch.setattr(holdings, "fetch", fake_fetch)
    (tmp_path / "holdings.csv").write_text("alt", encoding="utf-8")
    assert holdings.main(["--out", str(tmp_path), "--no-resolve"]) == 1
    assert (tmp_path / "holdings.csv").read_text(encoding="utf-8") == "alt"
    err = json.load(open(tmp_path / "holdings_error.json", encoding="utf-8"))
    assert "Global All Cap" in err["fund"] and "403" in err["error"]
    assert holdings.main(["--out", str(tmp_path), "--no-resolve", "--funds", "W"]) == 0          # nur der erste Fonds geht weiter
