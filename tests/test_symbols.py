"""Zuordnung der ETF-Bestände zu Yahoo-Kürzeln: Wahl der Heimatbörse, Umschreiben der Kürzel, Namensprüfung."""
import pytest

from screener import holdings, symbols


def q(symbol, name, kind="EQUITY"):
    return {"symbol": symbol, "longname": name, "quoteType": kind}


@pytest.mark.parametrize("symbol,suffix", [("AAPL", ""), ("BRK-B", ""), ("7203.T", ".T"), ("2330.TW", ".TW"), ("3105.TWO", ".TWO"),
                                           ("NOVO-B.CO", ".CO"), ("M&M.NS", ".NS"), ("0700.HK", ".HK")])
def test_suffix(symbol, suffix):
    assert symbols.suffix_of(symbol) == suffix


def test_pick_prefers_home_exchange_over_foreign_listings():
    quotes = [q("SAP.F", "SAP SE"), q("SAPG.MX", "SAP SE"), q("SAP.DE", "SAP SE"), q("SAP", "SAP SE")]
    assert symbols.pick(quotes, "DE")["symbol"] == "SAP.DE"
    assert symbols.pick([q("HDFCBANK.BO", "HDFC Bank"), q("HDFCBANK.NS", "HDFC Bank")], "IN")["symbol"] == "HDFCBANK.NS"
    assert symbols.pick([q("APC.F", "Apple"), q("AAPL", "Apple Inc.")], "US")["symbol"] == "AAPL"
    assert symbols.pick([q("SAP.F", "SAP SE")], "DE") is None                      # nur Auslandsnotierung: nicht nehmen
    assert symbols.pick([q("SAP.DE", "Fonds", kind="MUTUALFUND")], "DE") is None


@pytest.mark.parametrize("ticker,country,first", [
    ("700", "HK", "0700.HK"), ("600519", "CN", "600519.SS"), ("002594", "CN", "002594.SZ"), ("300750", "CN", "300750.SZ"),
    ("RR/", "GB", "RR.L"), ("BT/A", "GB", "BT-A.L"), ("INVEB", "SE", "INVE-B.ST"), ("NOVOB", "DK", "NOVO-B.CO"),
    ("PTT/F", "TH", "PTT.BK"), ("WALMEX*", "MX", "WALMEX.MX"), ("005930", "KR", "005930.KS"), ("2330", "TW", "2330.TW"),
    ("AAPL", "US", "AAPL"), ("BRK/B", "US", "BRK-B"), ("SQM/B", "CL", "SQM-B.SN"), ("7203", "JP", "7203.T")])
def test_guesses(ticker, country, first):
    assert symbols.guesses(ticker, country)[0] == first


def test_guesses_offer_second_exchange():
    assert symbols.guesses("035720", "KR") == ["035720.KS", "035720.KQ"]
    assert symbols.guesses("SAND", "SE") == ["SAND.ST"]
    assert symbols.guesses("X", "ZZ") == []


@pytest.mark.parametrize("a,b,ok", [
    ("Taiwan Semiconductor Manufacturing Co Ltd", "Taiwan Semiconductor Manufacturing Company Limited", True),
    ("Muenchener Rueckversicherungs-Gesellschaft AG in Muenchen", "Münchener Rückversicherungs-Gesellschaft AG", True),
    ("Samsung Electronics Co Ltd", "Samsung Electronics Co., Ltd.", True),
    ("DBS Group Holdings Ltd", "DBS Group Holdings Ltd", True),
    ("Shell PLC", "Shell plc", True),
    ("Malayan Banking Bhd", "Maybank", False),
    ("Reliance Industries Ltd", "Tata Motors Limited", False)])
def test_name_score(a, b, ok):
    assert (symbols.name_score(a, b) >= 0.5) is ok


def test_resolve_uses_isin_first():
    calls = []

    def search(text):
        calls.append(text)
        return {"SG1L01001701": [q("D05.SI", "DBS Group Holdings Ltd"), q("DEVL.F", "DBS Group Holdings Ltd")]}.get(text, [])

    res = symbols.resolve_one({"isin": "SG1L01001701", "name": "DBS Group Holdings Ltd", "vg_ticker": "DBS", "country": "SG"}, search)
    assert res["symbol"] == "D05.SI" and res["how"] == "isin" and res["score"] == 1.0 and calls == ["SG1L01001701"]


def test_resolve_falls_back_to_ticker_and_checks_name():
    def search(text):
        return {"PTT.BK": [q("PTT.BK", "PTT Public Company Limited")], "XYZ.BK": [q("XYZ.BK", "Ganz andere Firma")]}.get(text, [])

    ok = symbols.resolve_one({"isin": "TH0646010Z18", "name": "PTT PCL", "vg_ticker": "PTT/F", "country": "TH"}, search)
    assert ok["symbol"] == "PTT.BK" and ok["how"] == "kuerzel"
    bad = symbols.resolve_one({"isin": "TH000000000", "name": "Krung Thai Bank PCL", "vg_ticker": "XYZ/F", "country": "TH"}, search)
    assert bad["symbol"] is None and any("anderer Name" in t for t in bad["tried"])


def test_resolve_infers_country_from_isin():
    res = symbols.resolve_one({"isin": "JP3633400001", "name": "Toyota Motor Corp", "vg_ticker": "7203", "country": ""},
                              lambda text: [q("7203.T", "Toyota Motor Corporation")])
    assert res["symbol"] == "7203.T" and res["country"] == "JP"


def holding(isin, name, ticker, country, weight, kind="EQ.STOCK"):
    return {"isin": isin, "name": name, "desc": name, "vg_ticker": ticker, "country": country, "kind": kind, "sector": "Financials",
            "icb_industry": "Financials", "icb_sector": "Banks", "weight": weight}


def test_resolve_all_is_resumable_and_respects_limit():
    items = [holding(f"US{i:010d}", f"Firma {i}", f"T{i}", "US", 1.0) for i in range(6)]
    cache = {}
    stats = holdings.resolve_all(items, cache, search=lambda text: [q("T" + str(int(text[2:])), "Firma " + str(int(text[2:])))],
                                 max_lookups=4, pause=0, today="2026-12-02")
    assert stats["neu"] == 4 and stats["abgebrochen"] == 1 and len(cache) == 4
    stats = holdings.resolve_all(items, cache, search=lambda text: [q("T" + str(int(text[2:])), "x")], max_lookups=10, pause=0, today="2026-12-02")
    assert stats["neu"] == 2 and stats["suchen"] == 2 and len(cache) == 6


def test_resolve_all_retries_open_ones_only_after_a_while():
    items = [holding("XX0000000001", "Unbekannt AG", "UNB", "DE", 0.1)]
    cache = {}
    holdings.resolve_all(items, cache, search=lambda text: [], pause=0, today="2026-12-02")
    assert cache["XX0000000001"]["symbol"] is None
    again = holdings.resolve_all(items, cache, search=lambda text: [], pause=0, today="2026-12-10")
    assert again["suchen"] == 0
    later = holdings.resolve_all(items, cache, search=lambda text: [q("UNB.DE", "Unbekannt AG")], pause=0, today="2027-01-10")
    assert later["neu"] == 1 and cache["XX0000000001"]["symbol"] == "UNB.DE"


def test_resolve_all_stops_when_yahoo_blocks():
    def search(text):
        raise holdings.StopLookups("gebremst")

    stats = holdings.resolve_all([holding("US0000000001", "A", "A", "US", 1.0)], {}, search=search, pause=0, today="2026-12-02")
    assert stats["abgebrochen"] == 1 and stats["neu"] == 0


def test_build_universe_merges_lines_drops_unpriced_and_adds_cik():
    items = [holding("US0378331005", "Apple Inc", "AAPL", "US", 4.7), holding("US0846707026", "Berkshire Hathaway Inc", "BRK/B", "US", 1.0),
             holding("TH0646010Z18", "PTT PCL", "PTT/F", "TH", 0.02, kind="EQ.FSH"), holding("TH0646010Z00", "PTT PCL", "PTT", "TH", 0.01),
             holding("XX1", "Ohne Kurs AG", "OK", "DE", 0.05), holding("XX2", "Offen AG", "OF", "DE", 0.03),
             holding("XX3", "Bezugsrecht", "R", "DE", 0.0, kind="EQ.RIGHT")]
    cache = {"US0378331005": {"symbol": "AAPL", "how": "isin", "yname": "Apple Inc.", "score": 1.0, "country": "US"},
             "US0846707026": {"symbol": "BRK-B", "how": "isin", "yname": "Berkshire Hathaway Inc.", "score": 1.0, "country": "US"},
             "TH0646010Z18": {"symbol": "PTT.BK", "how": "kuerzel", "yname": "PTT PCL", "score": 1.0, "country": "TH"},
             "TH0646010Z00": {"symbol": "PTT.BK", "how": "isin", "yname": "PTT PCL", "score": 1.0, "country": "TH"},
             "XX1": {"symbol": "OK.DE", "how": "isin", "country": "DE"}, "XX2": {"symbol": None, "how": "offen", "tried": ["ISIN: kein Treffer"]}}
    rows, open_ = holdings.build_universe(items, cache, {"AAPL", "BRK-B", "PTT.BK"}, {"AAPL": 320193, "BRK-B": 1067983})
    by = {r["ticker"]: r for r in rows}
    assert set(by) == {"AAPL", "BRK-B", "PTT.BK"}
    assert by["BRK-B"]["symbol"] == "BRK.B" and by["BRK-B"]["cik"] == 1067983 and by["PTT.BK"]["cik"] == ""
    assert by["PTT.BK"]["weight"] == pytest.approx(0.03)
    assert {o["name"] for o in open_} == {"Ohne Kurs AG", "Offen AG"}
    rep = holdings.report(items, rows, open_, {"as_of": "2026-10-31"}, {})
    assert rep["n_symbols"] == 3 and rep["n_open"] == 2 and rep["countries"]["DE"][:2] == [2, 0] and rep["n_holdings"] == 6
