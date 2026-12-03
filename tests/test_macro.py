"""Makro-Indikatoren: Einlesen der Quellen, Rechnung, Ausfälle und eigene Werte. Alle Daten hier sind erfunden."""
import datetime as dt
import io
import json
import zipfile

import numpy as np
import pandas as pd
import pytest

from screener import macro

TODAY = dt.date(2026, 12, 3)


def series(start, end, freq, first, last):
    idx = pd.date_range(start, end, freq=freq)
    return pd.Series(np.linspace(first, last, len(idx)), index=idx)


def fake_data():
    """Ein vollständiger Rohstand mit gleichmäßig steigenden Reihen, passend zum Stichtag 03.12.2026."""
    weeks = lambda first, last, start="1999-01-01": series(start, "2026-11-27", "W-FRI", first, last)
    data = {
        "fred_GDP": {"value": series("1990-01-01", "2026-07-01", "QS", 6000, 33000)},
        "fred_NCBEILQ027S": {"value": series("1990-01-01", "2026-04-01", "QS", 3_000_000, 82_500_000)},
        "fred_M2SL": {"value": pd.Series([1000.0 * 1.005 ** i for i in range(360)], index=pd.date_range("1996-11-01", periods=360, freq="MS"))},
        "fred_SAHMREALTIME": {"value": series("2000-01-01", "2026-10-01", "MS", 0.0, 0.1)},
        "fred_T10Y2Y": {"value": weeks(1.0, 0.2)},
        "fred_T10Y3M": {"value": weeks(2.0, -0.3)},
        "fred_BAA10Y": {"value": weeks(3.0, 1.5)},
        "fred_BAMLH0A0HYM2": {"value": weeks(4.0, 3.5, "2024-01-01")},
        "fred_VIXCLS": {"value": weeks(10.0, 30.0)},
        "fred_DFII10": {"value": weeks(0.0, 2.5, "2003-01-01")},
        "shiller": {"cape": series("1950-01-01", "2026-11-01", "MS", 10, 40),
                    "cpi": pd.Series([100.0 * 1.0025 ** i for i in range(1043)], index=pd.date_range("1940-01-01", periods=1043, freq="MS")),
                    "rate": series("1940-01-01", "2026-11-01", "MS", 5, 5)},
        "finra": {"debit": series("1997-01-31", "2026-10-31", "ME", 100_000, 1_500_000)},
        "yahoo_W5000": {"close": weeks(10_000.0, 10_000.0)},
        "yahoo_SPY": {"close": weeks(100.0, 700.0)},
        "yahoo_RSP": {"close": weeks(100.0, 500.0, "2003-05-02")},
        "breite": {"sp500": weeks(40.0, 60.0, "2018-01-05"), "all": weeks(30.0, 55.0, "2018-01-05")},
        "top10": {"sp500": pd.Series([38.0], index=[pd.Timestamp("2026-10-31")]), "world": pd.Series([24.0], index=[pd.Timestamp("2026-10-31")])},
    }
    for i, (sym, _) in enumerate(macro.SECTORS):
        data["yahoo_" + sym] = {"close": weeks(20.0 + i, 100.0 + 10 * i)}
    data["yahoo_W5000"]["close"].iloc[-1] = 11_000.0               # seit dem Quartalsende 10 % höher
    return data


def by_key(items):
    return {i["key"]: i for i in items}


# ─────────────────────────── Einlesen ───────────────────────────

def test_fred_table_skips_gaps_and_rejects_a_bot_page():
    s = macro.parse_fred(b"observation_date,X\n2026-01-01,1.5\n2026-01-02,.\n2026-01-05,\n2026-01-06,-2\n")
    assert list(s) == [1.5, -2.0] and s.index[-1] == pd.Timestamp("2026-01-06")
    with pytest.raises(ValueError):
        macro.parse_fred(b"<!DOCTYPE html><html>Bitte warten</html>")
    with pytest.raises(ValueError):
        macro.parse_fred(b"observation_date,X\n2026-01-01,.\n")


def test_shiller_treats_empty_and_zero_as_missing():
    head = "Date,SP500,Dividend,Earnings,Consumer Price Index,Long Interest Rate,Real Price,Real Dividend,Real Earnings,PE10\n"
    rows = ["1871-01-01,4.4,0.2,0.4,12.4,5.3,1,1,1,0.0"]
    rows += [f"{1900 + i // 12}-{i % 12 + 1:02d}-01,5,,,13,4,1,,,{10 + i % 5}" for i in range(120)]
    out = macro.parse_shiller((head + "\n".join(rows)).encode())
    assert len(out["cape"]) == 120 and len(out["cpi"]) == 121 and out["cape"].min() == 10
    with pytest.raises(ValueError):
        macro.parse_shiller(b"Date,SP500\n2020-01-01,1\n")


def xlsx(rows):
    """Eine kleinste Excel-Datei wie die von FINRA: gemeinsame Zeichenketten und ein Blatt."""
    shared, xml_rows = [], []
    for r, row in enumerate(rows, 1):
        cells = []
        for c, value in enumerate(row):
            ref = "ABCD"[c] + str(r)
            if isinstance(value, str):
                shared.append(value)
                cells.append(f'<c r="{ref}" t="s"><v>{len(shared) - 1}</v></c>')
            elif value is not None:
                cells.append(f'<c r="{ref}"><v>{value}</v></c>')
        xml_rows.append(f'<row r="{r}">{"".join(cells)}</row>')
    ns = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("xl/sharedStrings.xml", f"<sst {ns}>" + "".join(f"<si><t>{s}</t></si>" for s in shared) + "</sst>")
        z.writestr("xl/worksheets/sheet1.xml", f"<worksheet {ns}><sheetData>{''.join(xml_rows)}</sheetData></worksheet>")
    return buf.getvalue()


def test_finra_table_is_read_without_extra_library():
    months = pd.period_range("2016-01", periods=120, freq="M")
    rows = [["Year-Month", "Debit Balances in Customers' Securities Margin Accounts", "Free Credit", "Free Credit"]]
    rows += [[str(m), 500_000 + i, None, 1] for i, m in enumerate(months)][::-1]           # neueste zuerst, wie im Original
    s = macro.parse_finra(xlsx(rows))
    assert len(s) == 120 and s.index[0] == pd.Timestamp("2016-01-31") and s.iloc[-1] == 500_119
    with pytest.raises(ValueError):
        macro.parse_finra(xlsx([["Monat", "Etwas anderes"], ["2020-01", 1]]))


def test_weekly_keeps_the_last_value_of_each_week_with_its_own_date():
    s = pd.Series([1.0, 2.0, 3.0, 4.0], index=pd.to_datetime(["2026-11-23", "2026-11-27", "2026-11-30", "2026-12-02"]))
    w = macro.weekly(s)
    assert list(w) == [2.0, 4.0] and list(w.index.day) == [27, 2]


# ─────────────────────────── Rechnen ───────────────────────────

def test_percentile_needs_a_long_enough_history():
    long = series("2000-01-01", "2020-01-01", "MS", 1, 241)
    assert macro.percentile(long, 241) == 100 and macro.percentile(long, 0) == 0 and macro.percentile(long, 121) == 50
    assert macro.percentile(series("2024-01-01", "2026-01-01", "MS", 1, 2), 2) is None      # nur zwei Jahre
    assert macro.percentile(series("2000-01-01", "2020-01-01", "YS", 1, 2), 2) is None      # zu wenige Punkte


def test_all_indicators_from_fixed_data():
    items = by_key(macro.compute(fake_data(), {}, TODAY))
    assert list(items) == [k for k, *_ in macro.INDICATORS] and len(items) == 14
    assert all(i["value"] is not None for i in items.values())
    assert [i["key"] for i in items.values() if i["stale"]] == []

    # Buffett: amtlich 82,5 Bio. zu 33 Bio. BIP des Quartals Q2, heute 10 % höherer Index und das jüngste BIP
    b = items["buffett"]
    gdp = fake_data()["fred_GDP"]["value"]
    assert b["estimated"] and b["value"] == pytest.approx(100 * 82_500 * 1.1 / gdp.iloc[-1], rel=1e-3)
    assert b["facts"][0].startswith("Letzter amtlicher Stand, Q2 2026: ") and b["date"] == "2026-11-27" and b["pctl"] == 100

    assert items["cape"]["value"] == 40 and items["cape"]["pctl"] == 100 and items["cape"]["since"] == 1950
    assert items["cape"]["charts"][0]["log"] is True

    # ECY: 1/40 minus (5 % Zins minus Inflation aus 0,25 % je Monat)
    inflation = (1.0025 ** 12 - 1) * 100
    assert items["ecy"]["value"] == pytest.approx(2.5 - (5 - inflation), abs=1e-3)

    assert items["rsp"]["value"] == pytest.approx(100 * (500 / 100) / (700 / fake_data()["yahoo_SPY"]["close"].loc["2003-05-02"]), rel=1e-3)
    assert items["breadth"]["value"] == 60 and [s["name"] for s in items["breadth"]["charts"][0]["series"]] == ["S&P 500", "alle Aktien des Screeners"]
    assert items["top10"]["value"] == 38 and items["top10"]["pctl"] is None and items["top10"]["charts"] == []

    sec = items["sectors"]
    assert len(sec["table"]["rows"]) == 11 and len(sec["small"]) == 11 and sec["table"]["cols"][2:] == ["1 Monat", "3 Monate", "1 Jahr", "5 Jahre"]
    yearly = [r[4] for r in sec["table"]["rows"]]
    assert yearly == sorted(yearly, reverse=True)

    # Margin Debt: 1,5 Bio. am 31.10. gegen den Börsenwert von Q2, bis dahin mit dem (unveränderten) Index fortgeschrieben
    m = items["margin"]
    assert m["value"] == pytest.approx(100 * 1_500_000 / 82_500_000, rel=1e-3) and m["facts"][0].startswith("Margin Debt: 1.500 Mrd. Dollar, +")
    assert [c["log"] for c in m["charts"]] == [False, True, False]

    assert items["m2"]["value"] == pytest.approx((1.005 ** 12 - 1) * 100, abs=1e-3)
    assert items["curve"]["value"] == -0.3 and items["curve"]["word"].startswith("invertiert")
    assert items["sahm"]["word"] == "unter der Schwelle von 0,5" and items["sahm"]["pctl"] is None
    assert items["vix"]["value"] == 30 and items["vix"]["pctl"] == 100 and items["real"]["since"] == 2003
    assert items["credit"]["value"] == 1.5 and items["credit"]["pctl"] == 0 and len(items["credit"]["charts"]) == 2


def test_charts_share_one_time_axis_in_days_since_1970():
    items = macro.compute(fake_data(), {}, TODAY)
    charts = [c for i in items for c in i.get("charts", []) + i.get("small", [])]
    assert charts
    for c in charts:
        assert c["t"] == sorted(c["t"]) and all(len(s["y"]) == len(c["t"]) for s in c["series"]), c["title"]
    assert items[1]["charts"][0]["t"][0] == (dt.date(1950, 1, 1) - dt.date(1970, 1, 1)).days
    json.dumps(items, allow_nan=False)                                     # keine NaN in der Ausgabe


def test_failed_source_keeps_the_last_value_and_says_so():
    items = by_key(macro.compute(fake_data(), {"fred_VIXCLS": "Abruf fehlgeschlagen"}, TODAY))
    assert items["vix"]["stale"] and items["vix"]["value"] == 30 and "VIXCLS" in items["vix"]["note"] and "letzte Stand" in items["vix"]["note"]
    assert not items["cape"]["stale"]


def test_old_data_is_flagged_but_normal_publication_lag_is_not():
    items = by_key(macro.compute(fake_data(), {}, dt.date(2027, 3, 1)))
    assert items["vix"]["stale"] and "ungewöhnlich alt" in items["vix"]["note"]
    assert items["buffett"]["stale"]
    fresh = by_key(macro.compute(fake_data(), {}, TODAY))
    assert not fresh["buffett"]["stale"] and not fresh["m2"]["stale"]       # Z.1 und M2 hinken immer Monate nach


def test_missing_source_leaves_the_other_indicators_alone():
    data = fake_data()
    data["shiller"] = {}
    del data["top10"]
    items = by_key(macro.compute(data, {"shiller": "Antwort ohne Werte"}, TODAY))
    assert items["cape"]["value"] is None and "Noch keine Daten" in items["cape"]["note"] and items["ecy"]["value"] is None
    assert items["top10"]["value"] is None and "vollen Lauf" in items["top10"]["note"]
    assert items["buffett"]["value"] is not None


def test_buffett_without_index_shows_the_official_quarter():
    data = fake_data()
    data["yahoo_W5000"] = {}
    b = by_key(macro.compute(data, {}, TODAY))["buffett"]
    assert b["estimated"] is False and b["freq"] == "q" and b["date"] == "2026-06-30"


# ─────────────────────────── Rohstand und Ausfälle ───────────────────────────

def test_collect_stores_fresh_data_and_falls_back_to_the_last_state(tmp_path, monkeypatch):
    good = series("2020-01-03", "2026-11-27", "W-FRI", 1, 2)
    answers = {"a": lambda: {"value": good}}
    monkeypatch.setattr(macro, "fetchers", lambda: answers)
    data, failed = macro.collect(str(tmp_path))
    assert not failed and len(data["a"]["value"]) == len(good)
    lines = (tmp_path / "a.json").read_text(encoding="utf-8").splitlines()
    assert len(lines) > len(good)                                          # ein Wertepaar je Zeile

    def down():
        raise RuntimeError("Abruf fehlgeschlagen (Timeout)")

    for broken in (down, lambda: {"value": good.iloc[:10]}, lambda: {"value": good.iloc[:-8]}, lambda: {"value": good.iloc[:0]}):
        answers["a"] = broken                                              # Ausfall, zu kurz, zu alt, leer
        data, failed = macro.collect(str(tmp_path))
        assert list(failed) == ["a"] and data["a"]["value"].index[-1] == good.index[-1] and len(data["a"]["value"]) == len(good)

    data, failed = macro.collect(str(tmp_path), fetch=False)
    assert not failed and len(data["a"]["value"]) == len(good)


def test_run_without_any_source_does_not_fail(tmp_path):
    res = macro.run({"universe": {}}, out=str(tmp_path / "out"), state=str(tmp_path / "state"))   # conftest sperrt das Internet
    assert res["ok"] == 0 and res["n"] == 14 and len(res["missing"]) == 14 and res["failed"]
    d = json.loads((tmp_path / "out" / "macro.json").read_text(encoding="utf-8"))
    assert d["v"] == 1 and len(d["indicators"]) == 14 and all(i["sources"] for i in d["indicators"])
    assert {i["group"] for i in d["indicators"]} == {g for g, _ in d["groups"]}


def test_run_keeps_the_last_state_when_everything_is_down(tmp_path):
    state = tmp_path / "state"
    for key, group in fake_data().items():
        macro.save_state(str(state), key, group)
    res = macro.run({"universe": {}}, out=str(tmp_path / "out"), state=str(state))
    assert res["ok"] == 14
    d = by_key(json.loads((tmp_path / "out" / "macro.json").read_text(encoding="utf-8"))["indicators"])
    assert d["vix"]["value"] == 30 and d["vix"]["stale"] and d["vix"]["date"] == "2026-11-27"


# ─────────────────────────── eigene Daten ───────────────────────────

def frame(values, end="2026-12-02"):
    return pd.DataFrame({"Close": values}, index=pd.bdate_range(end=end, periods=len(values)))


def test_breadth_counts_stocks_above_their_200_day_average():
    up, down = np.linspace(50, 100, 260), np.linspace(100, 50, 260)
    px = {"A": frame(up), "B": frame(down), "C": frame(up), "NEU": frame(up[:100]), "X.T": frame(down)}
    uni = pd.DataFrame({"ticker": ["A", "B", "C", "NEU", "X.T"], "idx": ["S", "SW", "S", "S", "W"]})
    out = macro.breadth(uni, px)
    assert out["sp500"].iloc[-1] == pytest.approx(66.67)                   # 2 von 3, die junge Aktie zählt noch nicht
    assert out["all"].iloc[-1] == 50 and out["sp500"].index[-1] == pd.Timestamp("2026-12-02")
    assert (out["sp500"].index[0] - frame(up).index[0]).days > 270         # erst ab 200 Handelstagen
    assert macro.breadth(uni, {}) == {}


def holdings():
    names = [f"Firma {i}" for i in range(1200)]
    uni = pd.DataFrame({"ticker": [f"T{i}" for i in range(1200)], "name": names, "cik": [float(i + 1) for i in range(1200)],
                        "idx": ["SW"] * 500 + ["W"] * 700, "weight": [0.05] * 1200})
    uni.loc[0:10, "weight"] = 2.0                                          # elf große Zeilen …
    uni.loc[1, "cik"] = 1.0                                                # … zwei davon sind Gattungen derselben Firma
    return uni


def test_top10_counts_share_classes_once():
    out = macro.top10(holdings())
    assert out["world"] == pytest.approx(4.0 + 9 * 2.0)                    # 4 % (zusammengefasst) und neun mal 2 %
    sp_total = 11 * 2.0 + 489 * 0.05
    assert out["sp500"] == pytest.approx(100 * 22.0 / sp_total, abs=0.01)
    few = holdings().iloc[:300]
    assert macro.top10(few) == {}                                          # zu wenige Mitglieder mit Gewicht


def test_own_values_accumulate_from_run_to_run(tmp_path):
    state, data = str(tmp_path), {}
    macro.update_own(state, data, holdings(), None, "2026-10-31")
    macro.update_own(state, data, holdings(), None, "2026-10-31")          # gleicher Bestandsstand: kein neuer Punkt
    assert len(data["top10"]["sp500"]) == 1
    macro.update_own(state, data, holdings(), None, "2026-11-30")
    assert len(data["top10"]["sp500"]) == 2 and data["breite"] == {}
    later: dict = {}
    macro.update_own(state, later, None, None, None)                       # Einzelaufruf: alter Stand bleibt
    assert len(later["top10"]["world"]) == 2
