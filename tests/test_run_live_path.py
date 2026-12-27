"""Der echte Ablauf (nicht der Demo-Modus) mit ersetzten Netzwerkzugriffen.

Kurse, SEC-Daten und Yahoo-Kennzahlen kommen hier aus Attrappen. Geprüft wird das Zusammenspiel:
Zwischenspeicher, Abdeckungsprüfung, Ausgabe und die Liste neuer Signale.
"""
import json
import os

import pandas as pd
import pytest

from screener import demo, estimates, prices, run, sec, universe
from tests import DEMO_END

FIX = os.path.join(os.path.dirname(__file__), "fixtures")


@pytest.fixture()
def fake_world(monkeypatch, tmp_path):
    uni, px, sec_cache, yh_cache = demo.build(n_tickers=12, seed=5, end=DEMO_END)
    uni["cik"] = range(1000, 1000 + len(uni))
    calls = {"sec": 0, "yahoo": 0, "prices": 0}
    with open(os.path.join(FIX, "sec_AAPL.json")) as fh:
        facts = json.load(fh)

    def fake_download(symbols, cfg, report=None):
        calls["prices"] += 1
        return {s: px[s] for s in symbols if s in px and s != "DEMO03"}     # eine Aktie ohne Kurse

    def fake_facts(cik, ua, session=None, **kw):
        calls["sec"] += 1
        assert "@" in ua                                                     # Kennung mit Kontaktadresse
        return None if cik == 1004 else facts                                # ein Unternehmen ohne SEC-Daten

    def fake_estimates(symbol, pause=0.0, retries=0, diag=None):
        calls["yahoo"] += 1
        if symbol == "DEMO06" and diag is not None:
            diag["ohne Kennzahlen"] = diag.get("ohne Kennzahlen", 0) + 1
        return None if symbol == "DEMO06" else dict(yh_cache[symbol])

    monkeypatch.setattr(universe, "load", lambda cfg, offline=False: uni.copy())
    monkeypatch.setattr(prices, "download", fake_download)
    monkeypatch.setattr(sec, "fetch_companyfacts", fake_facts)
    monkeypatch.setattr(estimates, "fetch", fake_estimates)
    monkeypatch.setattr(run.time, "sleep", lambda s: None)
    cfg_path = tmp_path / "config.yaml"
    cfg_path.write_text(f"output:\n  dir: {tmp_path / 'out'}\n  cache_dir: {tmp_path / 'cache'}\n", encoding="utf-8")
    return {"cfg": str(cfg_path), "tmp": tmp_path, "calls": calls, "uni": uni, "px": px}


def test_live_path_writes_caches_and_outputs(fake_world):
    w = fake_world
    assert run.main(["--config", w["cfg"]]) == 0
    data = run.read_latest(str(w["tmp"] / "out" / "latest.json"))
    meta, rows = data["meta"], data["rows"]
    assert meta["demo"] is False and meta["missing"] == ["DEMO03"] and meta["n_rows"] == 11
    assert meta["refresh"]["sec"] == {"fällig": 12, "ok": 11, "fehler": 1}
    assert meta["refresh"]["yahoo"] == {"fällig": 12, "ok": 11, "fehler": 1, "abschlüsse": 0, "gründe": {"ohne Kennzahlen": 1}}
    index = json.loads((w["tmp"] / "cache" / "sec" / "_index.json").read_text(encoding="utf-8"))
    assert len(index) == 11 and all(index.values())                           # eine Datei je Aktie, Abrufdatum im Verzeichnis
    one = json.loads((w["tmp"] / "cache" / "sec" / "DEMO01.json").read_text(encoding="utf-8"))
    assert "fetched_at" not in one and one["years"]
    by = {r["ticker"]: r for r in rows}
    assert by["DEMO06"]["fpe1"] is None                                      # ohne Schätzungen kein erwartetes KGV
    assert by["DEMO05"]["quality"] is None or by["DEMO05"]["hist_years"] == 0  # ohne SEC-Daten kein Score
    assert all(r["new_sig"] == [] for r in rows)                             # erster Lauf: keine Vergleichsbasis

    # Zweiter Lauf am selben Tag: nichts ist veraltet. Der SEC-Fehlschlag wird erneut versucht; dass Yahoo für eine
    # Aktie nichts hatte, ist vermerkt und wird erst nach einigen Tagen wieder geprüft.
    before = dict(w["calls"])
    assert run.main(["--config", w["cfg"]]) == 0
    assert w["calls"]["sec"] - before["sec"] == 1 and w["calls"]["yahoo"] - before["yahoo"] == 0


def test_new_signals_are_logged_on_later_runs(fake_world):
    w = fake_world
    assert run.main(["--config", w["cfg"]]) == 0
    latest = w["tmp"] / "out" / "latest.json"
    data = run.read_latest(str(latest))
    target = next(r for r in data["rows"] if r["signals"])
    removed = target["signals"][0]
    state_path = w["tmp"] / "state" / "signals.json"                         # der Stand je Aktie liegt neben dem Zwischenspeicher
    state = json.loads(state_path.read_text(encoding="utf-8"))
    assert state["signals"][target["ticker"]] == sorted(target["signals"])
    state["signals"][target["ticker"]] = [x for x in state["signals"][target["ticker"]] if x != removed]   # gestern noch nicht aktiv
    state_path.write_text(json.dumps(state), encoding="utf-8")
    assert run.main(["--config", w["cfg"], "--no-refresh"]) == 0
    data2 = run.read_latest(str(latest))
    row = next(r for r in data2["rows"] if r["ticker"] == target["ticker"])
    assert row["new_sig"] == [removed]
    hist = pd.read_csv(w["tmp"] / "out" / "signals_history.csv")
    assert hist[["ticker", "signal"]].values.tolist() == [[target["ticker"], removed]]


def test_low_coverage_keeps_previous_result(fake_world, monkeypatch):
    w = fake_world
    assert run.main(["--config", w["cfg"]]) == 0
    latest = w["tmp"] / "out" / "latest.json"
    stamp = latest.read_text(encoding="utf-8")
    monkeypatch.setattr(prices, "download", lambda symbols, cfg, report=None: {s: w["px"][s] for s in symbols[:3]})
    assert run.main(["--config", w["cfg"]]) == 2                             # nur 25 % Abdeckung
    assert latest.read_text(encoding="utf-8") == stamp


def test_ticker_selection(fake_world):
    w = fake_world
    assert run.main(["--config", w["cfg"], "--tickers", "demo01,DEMO02"]) == 0
    data = run.read_latest(str(w["tmp"] / "out" / "latest.json"))
    assert sorted(r["ticker"] for r in data["rows"]) == ["DEMO01", "DEMO02"]


def test_signal_labels_carry_thresholds():
    from screener import signals
    from screener.config import DEFAULTS

    labels = {s["code"]: s["label"] for s in signals.signal_list(DEFAULTS)}
    assert labels["u_sma200w"] == "50% below the 200-week SMA" and labels["rsi_w_os"] == "Weekly RSI below 30"
    assert len(labels) == 16


def test_partial_run_is_marked_and_does_not_flood_new_signals(fake_world):
    w = fake_world
    latest = w["tmp"] / "out" / "latest.json"
    assert run.main(["--config", w["cfg"]]) == 0
    assert run.read_latest(str(latest))["meta"]["partial"] is False
    assert run.main(["--config", w["cfg"], "--tickers", "DEMO01,DEMO02", "--no-refresh"]) == 0
    assert run.read_latest(str(latest))["meta"]["partial"] is True
    # Voller Lauf nach dem Testlauf: die zehn anderen Aktien fehlten im Vergleich und gelten nicht als neu
    assert run.main(["--config", w["cfg"], "--no-refresh"]) == 0
    data = run.read_latest(str(latest))
    assert data["meta"]["partial"] is False and len(data["rows"]) == 11
    assert any(r["signals"] for r in data["rows"])
    assert all(r["new_sig"] == [] for r in data["rows"])
    assert not (w["tmp"] / "out" / "signals_history.csv").exists()


def test_contact_address_stays_out_of_the_log(fake_world, monkeypatch, caplog):
    monkeypatch.setenv("SEC_USER_AGENT", "Max Muster max.muster@example.com")
    with caplog.at_level("INFO"):
        assert run.main(["--config", fake_world["cfg"]]) == 0
    assert "SEC: 12 Unternehmen auffrischen" in caplog.text
    assert "max.muster" not in caplog.text and "example.com" not in caplog.text


def test_summary_shows_values_per_stock_for_small_runs(fake_world):
    w = fake_world
    assert run.main(["--config", w["cfg"], "--tickers", "DEMO01,DEMO02"]) == 0
    data = run.read_latest(str(w["tmp"] / "out" / "latest.json"))
    md = run.summary_markdown(data["meta"], data["rows"])
    assert "**Test run**" in md and "| DEMO01 |" in md and "| DEMO02 |" in md
    assert md.count("\n| DEMO") == 2
    big = run.summary_markdown(dict(data["meta"], partial=False), data["rows"] * 20)
    assert "| DEMO01 |" not in big and "Test run" not in big


def test_full_run_writes_macro_file_even_without_sources(fake_world):
    """Die Makro-Indikatoren laufen mit; sind alle Quellen weg (hier sperrt conftest das Internet), bricht nichts ab."""
    w = fake_world
    assert run.main(["--config", w["cfg"]]) == 0
    macro = json.loads((w["tmp"] / "out" / "macro.json").read_text(encoding="utf-8"))
    assert len(macro["indicators"]) == 14
    (w["tmp"] / "out" / "macro.json").unlink()
    assert run.main(["--config", w["cfg"], "--tickers", "DEMO01,DEMO02", "--no-refresh"]) == 0      # Testlauf: keine Makrodaten
    assert not (w["tmp"] / "out" / "macro.json").exists()
