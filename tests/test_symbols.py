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
    assert symbols.guesses("SAND", "SE") == ["SAND.ST", "SAN-D.ST"]
    assert symbols.guesses("SAGAD", "SE") == ["SAGAD.ST", "SAGA-D.ST"]
    assert symbols.guesses("X", "ZZ") == []


@pytest.mark.parametrize("a,b,ok", [
    ("Taiwan Semiconductor Manufacturing Co Ltd", "Taiwan Semiconductor Manufacturing Company Limited", True),
    ("Muenchener Rueckversicherungs-Gesellschaft AG in Muenchen", "Münchener Rückversicherungs-Gesellschaft AG", True),
    ("Samsung Electronics Co Ltd", "Samsung Electronics Co., Ltd.", True),
    ("DBS Group Holdings Ltd", "DBS Group Holdings Ltd", True),
    ("Shell PLC", "Shell plc", True),
    ("Malayan Banking Bhd", "Maybank", False),
    ("Oersted AS", "Ørsted A/S", True),
    ("AP Moller - Maersk A/S", "A.P. Møller - Mærsk A/S", True),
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


def test_resolve_prefers_main_exchange_when_isin_only_finds_the_second_one():
    def search(text):
        return {"INE018A01030": [q("LT.BO", "Larsen & Toubro Limited")], "LT.NS": [q("LT.NS", "Larsen & Toubro Limited")]}.get(text, [])

    res = symbols.resolve_one({"isin": "INE018A01030", "name": "Larsen & Toubro Ltd", "vg_ticker": "LT", "country": "IN"}, search)
    assert res["symbol"] == "LT.NS" and res["how"] == "isin"
    only_bse = symbols.resolve_one({"isin": "INE018A01030", "name": "Larsen & Toubro Ltd", "vg_ticker": "LT", "country": "IN"},
                                   lambda text: [q("LT.BO", "Larsen & Toubro Limited")] if text.startswith("INE") else [])
    assert only_bse["symbol"] == "LT.BO"


def test_resolve_skips_symbols_known_to_have_no_prices():
    def search(text):
        return {"INE018A01030": [q("LT.BO", "Larsen & Toubro Limited"), q("LT.NS", "Larsen & Toubro Limited")]}.get(text, [])

    res = symbols.resolve_one({"isin": "INE018A01030", "name": "Larsen & Toubro Ltd", "vg_ticker": "LT", "country": "IN"}, search,
                              avoid=frozenset({"LT.NS"}))
    assert res["symbol"] == "LT.BO"


def test_resolve_by_company_name_needs_home_exchange_and_a_clear_match():
    def search(text):
        return {"First Abu Dhabi Bank": [q("FABD.F", "First Abu Dhabi Bank"), q("FAB.AD", "First Abu Dhabi Bank P.J.S.C.")],
                "Riyad Bank": [q("1080.SR", "Arab National Bank"), q("1010.SR", "Riyad Bank")],
                "Bank AlBilad": [q("1080.SR", "Arab National Bank")]}.get(text, [])

    fab = symbols.resolve_one({"isin": "AEN000101016", "name": "First Abu Dhabi Bank PJSC", "vg_ticker": "FAB", "country": "AE"}, search)
    assert fab["symbol"] == "FAB.AD" and fab["how"] == "name"
    riyad = symbols.resolve_one({"isin": "SA0007879048", "name": "Riyad Bank", "vg_ticker": "RIBL", "country": "SA"}, search)
    assert riyad["symbol"] == "1010.SR"
    albilad = symbols.resolve_one({"isin": "SA000A0D9HK3", "name": "Bank AlBilad", "vg_ticker": "ALBI", "country": "SA"}, search)
    assert albilad["symbol"] is None and any("unähnlich" in t for t in albilad["tried"])


def test_search_text_drops_the_legal_form():
    assert symbols.search_text("First Abu Dhabi Bank PJSC") == "First Abu Dhabi Bank"
    assert symbols.search_text("Charoen Pokphand Foods PCL") == "Charoen Pokphand Foods"
    assert symbols.search_text("Richter Gedeon Nyrt") == "Richter Gedeon"


def test_old_cache_entries_are_rechecked_only_where_the_new_rules_can_help():
    today = "2026-12-02"
    assert holdings._due(None, "DE", today, 21)
    assert not holdings._due({"symbol": "SAP.DE"}, "DE", today, 21)                       # zugeordnet, alter Stand: bleibt
    assert holdings._due({"symbol": "LT.BO"}, "IN", today, 21)                            # nur Zweitbörse gefunden: neu prüfen
    assert not holdings._due({"symbol": "LT.NS"}, "IN", today, 21)
    assert not holdings._due({"symbol": "LT.BO", "v": symbols.VERSION}, "IN", today, 21)  # mit neuem Stand schon geprüft
    assert holdings._due({"symbol": None, "checked": today}, "AE", today, 21)             # offen, alter Stand: sofort neu
    assert not holdings._due({"symbol": None, "checked": today, "v": symbols.VERSION}, "AE", today, 21)


def test_unpriced_symbols_are_dropped_and_avoided_next_time():
    items = [holding("HU0000123096", "Richter Gedeon Nyrt", "RICHT", "HU", 0.004)]
    cache = {"HU0000123096": {"symbol": "RICHT.BD", "how": "kuerzel", "country": "HU", "v": symbols.VERSION, "checked": "2026-12-02"}}
    assert holdings.drop_unpriced(cache, {"SAP.DE"}) == 1
    assert cache["HU0000123096"]["symbol"] is None and cache["HU0000123096"]["nopx"] == ["RICHT.BD"]

    def search(text):
        return {"RICHT.BD": [q("RICHT.BD", "Richter Gedeon Nyrt")], "Richter Gedeon": [q("RICHTER.BD", "Richter Gedeon Vegyészeti Gyár Nyrt.")]}.get(text, [])

    stats = holdings.resolve_all(items, cache, search=search, pause=0, today="2026-12-02")
    assert stats["neu"] == 1 and cache["HU0000123096"]["symbol"] == "RICHTER.BD" and cache["HU0000123096"]["nopx"] == ["RICHT.BD"]


def test_rescue_accepts_a_rule_based_symbol_with_prices_and_matching_name():
    items = [holding("PHY411571011", "International Container Terminal Services Inc", "ICT", "PH", 0.014),
             holding("PHY000000001", "Ganz Andere Firma Inc", "XYZ", "PH", 0.001), holding("PHY000000002", "Ohne Kurs Inc", "OK", "PH", 0.001)]
    cache = {h["isin"]: {"symbol": None, "how": "offen", "country": "PH"} for h in items}
    names = {"ICT.PS": "International Container Terminal Services, Inc.", "XYZ.PS": "Something Else Corp"}
    found = holdings.rescue(items, cache, priced=lambda syms: {"ICT.PS", "XYZ.PS"}, name_of=lambda s: names.get(s, ""))
    assert found == 1 and cache["PHY411571011"]["symbol"] == "ICT.PS" and cache["PHY411571011"]["how"] == "kurs"
    assert cache["PHY000000001"]["symbol"] is None and cache["PHY000000002"]["symbol"] is None


def test_build_universe_adds_loyalty_lines_to_the_main_line_and_fixes_placeholder_names():
    items = [holding("FR0000120073", "Air Liquide SA", "AI", "FR", 0.20), holding("FR0011336254", "Air Liquide SA", "", "FR", 0.03),
             holding("INE0NEW00001", "New Issuer: BB Company ID:183206", "ITCH", "IN", 0.01), holding("FR0000000001", "Unbekannt SA", "", "FR", 0.02)]
    cache = {"FR0000120073": {"symbol": "AI.PA", "how": "isin", "yname": "L'Air Liquide S.A.", "country": "FR"},
             "FR0011336254": {"symbol": None, "how": "offen", "tried": ["ISIN: kein Treffer"]},
             "INE0NEW00001": {"symbol": "ITCHOTELS.NS", "how": "isin", "yname": "ITC Hotels Limited", "country": "IN"},
             "FR0000000001": {"symbol": None, "how": "offen", "tried": ["ISIN: kein Treffer"]}}
    rows, open_ = holdings.build_universe(items, cache, None, {})
    by = {r["ticker"]: r for r in rows}
    assert by["AI.PA"]["weight"] == pytest.approx(0.23) and by["ITCHOTELS.NS"]["name"] == "ITC Hotels Limited"
    assert [o["name"] for o in open_] == ["Unbekannt SA"]


def test_resolve_all_stops_at_the_deadline_and_saves_along_the_way(monkeypatch):
    items = [holding(f"US{i:010d}", f"Firma {i}", f"T{i}", "US", 1.0) for i in range(600)]
    cache, saved = {}, []
    clock = iter(range(10_000))
    monkeypatch.setattr(holdings.time, "time", lambda: next(clock))
    stats = holdings.resolve_all(items, cache, search=lambda text: [q("T" + str(int(text[2:])), "Firma " + str(int(text[2:])))],
                                 pause=0, today="2026-12-02", deadline=520, save=lambda: saved.append(len(cache)))
    assert stats["abgebrochen"] == 1 and 500 <= len(cache) < 600       # Zeitgrenze: der Rest bleibt für den nächsten Lauf
    assert saved == [250, 500]                                           # Zwischenstand alle 250 Titel gesichert


def test_build_universe_does_not_add_weights_of_two_funds():
    items = [{**holding("TH0016010R14", "Kasikornbank PCL", "KBANK-R", "TH", 0.02), "funds": "W"},
             {**holding("TH0016010Z18", "Kasikornbank PCL", "KBANK/F", "TH", 0.015, kind="EQ.FSH"), "funds": "A"},
             {**holding("JP3000000001", "Kleiner Wert KK", "3657", "JP", 0.002), "funds": "A"},
             {**holding("JP3000000002", "Zweiter Wert KK", "3658", "JP", 0.001), "funds": "A"},
             {**holding("JP3000000003", "Zweiter Wert KK", "", "JP", 0.0005), "funds": "A"}]       # zweite Linie, gleicher Fonds
    cache = {"TH0016010R14": {"symbol": "KBANK.BK", "how": "isin", "country": "TH"},
             "TH0016010Z18": {"symbol": "KBANK.BK", "how": "isin", "country": "TH"},
             "JP3000000001": {"symbol": "3657.T", "how": "isin", "country": "JP"},
             "JP3000000002": {"symbol": "3658.T", "how": "isin", "country": "JP"},
             "JP3000000003": {"symbol": None, "how": "offen", "tried": ["ISIN: kein Treffer"]}}
    rows, open_ = holdings.build_universe(items, cache, None, {})
    by = {r["ticker"]: r for r in rows}
    assert by["KBANK.BK"]["funds"] == "WA" and by["KBANK.BK"]["weight"] == pytest.approx(0.02)   # nicht 0,035
    assert by["3657.T"]["funds"] == "A"
    assert by["3658.T"]["weight"] == pytest.approx(0.0015) and not open_                          # Linien eines Fonds: zusammen
    rep = holdings.report(items, rows, [{**o, "weight": 0.0} for o in open_],
                          {"as_of": "2026-10-31", "funds": {"W": {"fund": "All-World"}, "A": {"fund": "All Cap"}}}, {})
    assert rep["funds"]["A"]["n_symbols"] == 3 and rep["funds"]["W"]["n_symbols"] == 1
    assert rep["weight_share"] == 100.0                                  # nur die Gewichte des ersten Fonds zählen


def test_weight_from_the_all_world_fund_wins_over_an_all_cap_line():
    items = [{**holding("TH0016010Z18", "Kasikornbank PCL", "KBANK/F", "TH", 0.03, kind="EQ.FSH"), "funds": "A"},
             {**holding("TH0016010R14", "Kasikornbank PCL", "KBANK-R", "TH", 0.02), "funds": "W"}]
    cache = {"TH0016010R14": {"symbol": "KBANK.BK", "how": "isin", "country": "TH"},
             "TH0016010Z18": {"symbol": "KBANK.BK", "how": "isin", "country": "TH"}}
    rows, _ = holdings.build_universe(items, cache, None, {})
    assert rows[0]["funds"] == "WA" and rows[0]["weight"] == pytest.approx(0.02)          # Reihenfolge wie in FUNDS
    loyalty = [{**holding("FR0000120073", "Air Liquide SA", "AI", "FR", 0.20), "funds": "WA"},
               {**holding("FR0011336254", "Air Liquide SA", "", "FR", 0.03), "funds": "W"},    # Treueaktien im All-World
               {**holding("FR0011336255", "Air Liquide SA", "", "FR", 0.02), "funds": "A"}]    # nur im All-Cap-Fonds: andere Gewichte
    cache = {"FR0000120073": {"symbol": "AI.PA", "how": "isin", "country": "FR"}}
    rows, open_ = holdings.build_universe(loyalty, cache, None, {})
    assert rows[0]["weight"] == pytest.approx(0.23) and rows[0]["funds"] == "WA" and not open_
