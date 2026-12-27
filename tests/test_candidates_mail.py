"""Kandidaten des Tages und die E-Mail dazu."""
import json
import os
import smtplib

import numpy as np
import pytest

from screener import candidates, config, demo, notify, run
from tests import DEMO_END


def setup(key: str, feeds: bool = True, code: str = "gestuetzt") -> dict:
    return {"key": key, "name": f"Regel {key}", "kind": "lang", "hold": "12 months", "rule": "…", "start": "2006-01-03", "end": "2026-11-27",
            "n_trades": 144, "vh": False, "verdict": {"code": code, "label": "Supported" if code == "gestuetzt" else "Indication", "feeds": feeds},
            "trades": {"avg": 37.4, "excess": 17.9, "win": 69.0, "p10": -26.5, "t": 3.4}, "stress": {"breakeven_loss_share": 13.0}}


REPORT = {"meta": {"from": "2005-01-03", "to": "2026-11-27"},
          "strategies": [setup("lt_any50"), setup("lt_200w40"), setup("sw_s1_d", feeds=False, code="kein_vorteil"), {**setup("ctl_random"), "kind": "kontrolle"}]}


@pytest.fixture(scope="module")
def world():
    """Acht erfundene Aktien; eine davon stürzt in den letzten Tagen ab."""
    uni, px, sec_cache, yh = demo.build(n_tickers=8, seed=4, end=DEMO_END)
    df = px["DEMO02"].copy()
    fall = [0.80, 0.62, 0.50, 0.42, 0.36, 0.33]
    for col in ("Open", "High", "Low", "Close"):
        df.iloc[-len(fall):, df.columns.get_loc(col)] = df[col].iloc[-len(fall) - 1] * __import__("numpy").array(fall)
    px = {**px, "DEMO02": df}
    rows = [{"ticker": t, "name": f"Firma <{t}>", "sector": "Industrials", "price": float(px[t]["Close"].iloc[-1]), "quality": 6, "q_n": 10,
             "mcap_usd": 5e9, "fc_up": 1, "fc_min": 14.0, "fv_n": 3, "upside": 20.0, "fpe1": 12.0, "n_sig": 2} for t in px]
    return uni, px, sec_cache, yh, rows


def find(world, cfg=None, report=REPORT, prev=None):
    uni, px, sec_cache, yh, rows = world
    return candidates.find(cfg or config.load_config(None), uni, px, sec_cache, yh, rows, report, prev)


def test_only_rules_the_backtest_supports_feed_the_list():
    cfg = config.load_config(None)
    assert [s["key"] for s in candidates.feeding(REPORT, cfg)] == ["lt_any50", "lt_200w40"]
    cfg["candidates"]["setups"] = ["sw_s1_d", "ctl_random"]          # von Hand gewählt; die Kontrolle bleibt draußen
    assert [s["key"] for s in candidates.feeding(REPORT, cfg)] == ["sw_s1_d"]
    assert candidates.feeding(None, cfg) == []


def test_own_rules_feed_in_addition_whatever_the_verdict():
    cfg = config.load_config(None)
    cfg["candidates"]["extra"] = ["sw_s1_d", "lt_any50", "ctl_random", "gibt_es_nicht"]
    got = candidates.feeding(REPORT, cfg)
    assert [(s["key"], bool(s.get("chosen"))) for s in got] == [("lt_any50", False), ("lt_200w40", False), ("sw_s1_d", True)]
    assert "chosen" not in REPORT["strategies"][2]                     # der Bericht selbst bleibt unverändert


# ── Eigene Regel: RSI-Divergenz auf Wochenbasis ──

def with_divergence(df):
    """Kursreihe, deren letzte volle Woche eine bullische Wochen-Divergenz bestätigt: scharfer Einbruch (RSI sehr tief),
    Erholung, langsamer Rückgang auf ein tieferes Tief (RSI bleibt höher), drei Wochen Anstieg."""
    weeks = np.concatenate([np.linspace(100, 160, 150), np.linspace(152, 110, 6), np.linspace(114, 135, 8), np.linspace(132, 106, 10),
                            [109.0, 112.0, 116.0]])
    closes = np.repeat(weeks, 5) * (1 + np.tile([0.004, 0.002, 0.0, -0.002, 0.0], len(weeks)))
    friday = max(i for i, d in enumerate(df.index) if d.weekday() == 4)
    vals = np.full(len(df), closes[0])
    vals[friday - len(closes) + 1:friday + 1] = closes
    vals[friday + 1:] = closes[-1]
    out = df.copy()
    for col, f in (("Open", 1.0), ("High", 1.004), ("Low", 0.996), ("Close", 1.0)):
        out[col] = vals * f
    return out


DIV_REPORT = {**REPORT, "strategies": REPORT["strategies"] + [
    {**setup("lt_div_w", feeds=False, code="kein_vorteil"), "name": "RSI divergence (weekly)", "hold": "6 months",
     "trades": {"avg": 7.6, "excess": 0.3, "win": 62.0, "p10": -22.0, "t": 0.4, "alpha": 0.3, "alpha_t": 0.3, "beta": 1.0}, "stress": None}]}
DIV_REPORT["strategies"][-1]["verdict"]["label"] = "No edge"


@pytest.fixture(scope="module")
def world_div(world):
    uni, px, sec_cache, yh, rows = world
    return uni, {**px, "DEMO05": with_divergence(px["DEMO05"])}, sec_cache, yh, rows


def test_fixture_really_contains_a_weekly_divergence(world_div):
    from screener import signals

    h = signals.history(world_div[1]["DEMO05"], None, config.load_config(None), with_vh=False)
    assert h["rsi_div_w"][-5:].any() and not h["rsi_div_w"][:-5].any()


def test_weekly_divergence_is_a_candidate_only_when_chosen(world_div):
    cfg = config.load_config(None)
    assert "DEMO05" not in {i["ticker"] for i in find(world_div, cfg, DIV_REPORT)["items"]}      # der Backtest stützt die Regel nicht
    cfg["candidates"]["extra"] = ["lt_div_w"]
    cand = find(world_div, cfg, DIV_REPORT)
    it = next(i for i in cand["items"] if i["ticker"] == "DEMO05")
    assert [s["key"] for s in it["setups"]] == ["lt_div_w"] and it["setups"][0]["dist"] is None and it["days_ago"] <= 4
    assert 0 < it["rsi_w"] < 100
    meta = {s["key"]: s for s in cand["setups"]}
    assert meta["lt_div_w"]["chosen"] is True and meta["lt_div_w"]["verdict"] == "kein_vorteil" and meta["lt_any50"]["chosen"] is False
    assert next(i for i in cand["items"] if i["ticker"] == "DEMO02")["setups"][0]["key"] == "lt_any50"   # die anderen Regeln laufen unabhängig weiter
    assert "DEMO05" not in {n["ticker"] for n in cand["near"]}


def test_mail_states_the_verdict_of_an_own_rule(world_div, monkeypatch):
    monkeypatch.setenv("GITHUB_REPOSITORY", "jemand/spx-screener")
    cfg = config.load_config(None)
    cfg["candidates"]["extra"] = ["lt_div_w"]
    cand = run.clean(find(world_div, cfg, DIV_REPORT, prev={"date": "2000-01-01", "items": []}))
    _subject, text, body = notify.compose(cand, {}, cfg)
    block = text[text.index("DEMO05"):]
    block = block[:block.index("\n\n")]
    assert "Trigger: RSI divergence (weekly)" in block and "weekly RSI" in block
    assert "Long-term, held for 6 months in the test, no edge in the backtest. Your own rule." in block
    assert "about the same as the average stock" in text and "Your own rule: it supplies candidates because you set it up that way" in text
    assert "Your own rule" in body


def test_rule_text_says_more_less_or_the_same():
    base = {"n_trades": 100, "from": "2006", "to": "2026", "hold": "6 months", "avg": 7.6, "win": 62.0, "p10": -22.0}
    assert "18 percentage points more than" in notify.rule_text({**base, "excess": 17.9})
    assert "2 percentage points less than" in notify.rule_text({**base, "excess": -2.3})
    assert "1.2 percentage points less than" in notify.rule_text({**base, "excess": -1.2})
    same = notify.rule_text({**base, "excess": 0.3, "alpha": 0.3, "beta": 1.0})
    assert "about the same as the average stock" in same and "market risk" not in same and "own rule" not in same


def test_crash_makes_a_candidate(world):
    cand = find(world)
    assert cand["date"] == str(world[1]["DEMO02"].index[-1].date())
    it = next(i for i in cand["items"] if i["ticker"] == "DEMO02")
    first = it["setups"][0]
    assert first["key"] == "lt_any50" and first["what"] == "100-day average" and first["dist"] <= -50
    assert 0 <= it["days_ago"] < cand["window"] and it["since"] is not None
    assert cand["n_active"] == len(cand["items"]) and cand["n_new"] == sum(1 for i in cand["items"] if i["new"])
    assert {s["key"] for s in cand["setups"]} == {"lt_any50", "lt_200w40"}
    assert cand["market"]["dd_avg"] <= 0 and isinstance(cand["market"]["panic"], bool)


def test_new_means_not_in_the_previous_list(world):
    first = find(world)
    it = next(i for i in first["items"] if i["ticker"] == "DEMO02")
    assert it["new"] == (it["days_ago"] == 0)                         # ohne Vorgänger gilt nur der Auslöser von heute als neu
    again = find(world, prev=first)
    assert again["n_new"] == 0                                         # derselbe Stand noch einmal: nichts ist neu
    older = {"date": "2000-01-01", "items": []}
    assert next(i for i in find(world, prev=older)["items"] if i["ticker"] == "DEMO02")["new"] is True


def test_near_list_is_sorted_and_excludes_candidates(world):
    cfg = config.load_config(None)
    cfg["candidates"]["near_points"] = 200.0
    cand = find(world, cfg)
    gaps = [n["gap"] for n in cand["near"]]
    assert gaps and gaps == sorted(gaps) and all(g > 0 for g in gaps)
    assert not {n["ticker"] for n in cand["near"]} & {i["ticker"] for i in cand["items"]}
    assert all(n["dist"] - n["trigger"] == pytest.approx(n["gap"]) for n in cand["near"])


def test_without_report_there_are_no_candidates(world):
    cand = find(world, report=None)
    assert cand["items"] == [] and "backtest report is missing" in cand["note"]
    none_pass = {"strategies": [setup("lt_any50", feeds=False, code="kein_vorteil")]}
    assert "No rule passed" in find(world, report=none_pass)["note"]


# ── Treffer aller Regeln für eigene Suchen ──

@pytest.fixture(scope="module")
def hits(world_div):
    uni, px, sec_cache, yh, rows = world_div
    cfg = config.load_config(None)
    sv = candidates.survey(cfg, uni, px, sec_cache, yh)
    bare = [{"ticker": r["ticker"], "price": r["price"]} for r in rows if r["ticker"] != "DEMO03"]     # ohne Qualität, Börsenwert und Schätzung
    return sv, candidates.triggers(sv, cfg, bare, DIV_REPORT)


def test_hits_name_every_rule_with_its_verdict(hits):
    from screener import strategies

    _sv, found = hits
    rules = {r["key"]: r for r in found["rules"]}
    assert len(rules) == len(found["rules"]) >= 30 and "ctl_random" not in rules          # die Kontrolle ist keine Regel zum Suchen
    assert rules["lt_any50"]["chosen"] and rules["lt_any50"]["verdict"] == "gestuetzt" and rules["lt_any50"]["excess"] == 17.9
    assert not rules["lt_div_w"]["chosen"] and rules["lt_div_w"]["verdict"] == "kein_vorteil"
    unknown = rules["lt_crash100"]                                                         # steht nicht im Backtest-Bericht: ohne Urteil, aber wählbar
    assert unknown["verdict"] is None and unknown["name"] == "30% below the 100-day average" and unknown["hold"] == "6 months"
    assert all(r["name"] and r["rule"] and r["group"] and r["kind_label"] for r in found["rules"])
    assert strategies.VERDICTS[rules["lt_any50"]["verdict"]]


def test_hits_ignore_the_conditions_of_the_standard_list(hits, world_div):
    sv, found = hits
    key = [r["key"] for r in found["rules"]]
    mine = {key[h[0]]: h for h in found["hits"]["DEMO02"]}
    assert "lt_any50" in mine and "lt_crash100" in mine                                    # abgestürzt: mehrere Regeln zugleich, auch durchgefallene
    assert "lt_div_w" in {key[h[0]] for h in found["hits"]["DEMO05"]}
    assert "DEMO03" not in found["hits"]                                                   # nicht in der Ergebnisliste, also auch hier nicht
    for ticker, rows in found["hits"].items():
        assert [h[1] for h in rows] == sorted(h[1] for h in rows) and all(0 <= h[1] < candidates.HIT_WINDOW for h in rows)
        close = world_div[1][ticker]["Close"].dropna()
        for _i, ago, day, since in rows:
            assert str(close.index[-1 - ago].date()) == day
            assert since == pytest.approx((close.iloc[-1] / close.iloc[-1 - ago] - 1) * 100, abs=0.06)
    # Dieselben Auslöser wie in der Standardliste, sofern sie in deren kürzeres Fenster fallen
    it = next(i for i in find(world_div)["items"] if i["ticker"] == "DEMO02")
    first = it["setups"][0]
    assert mine[first["key"]][1:3] == [first["days_ago"], first["date"]]


def test_one_calculation_serves_both_lists(hits, world_div):
    sv, _found = hits
    uni, px, sec_cache, yh, rows = world_div
    cfg = config.load_config(None)
    assert run.clean(candidates.find(cfg, uni, px, sec_cache, yh, rows, DIV_REPORT, base_of=sv)) == run.clean(find(world_div, cfg, DIV_REPORT))


# ── E-Mail ──

def test_mail_text_and_links(world, monkeypatch):
    monkeypatch.setenv("GITHUB_REPOSITORY", "Jemand/spx-screener")
    cfg = config.load_config(None)
    cand = run.clean(find(world, prev={"date": "2000-01-01", "items": []}))
    subject, text, body = notify.compose(cand, {"n_new_signals": 7, "n_rows": 8}, cfg)
    assert "DEMO02" in subject and "new candidate" in subject
    assert "https://jemand.github.io/spx-screener/#aktie=DEMO02" in text
    assert "#ansicht=kandidaten" in body and "#ansicht=backtest" in body
    assert "Firma &lt;DEMO02&gt;" in body and "<DEMO02>" not in body          # Namen aus fremden Daten werden maskiert
    assert "Not investment advice" in text and "total loss" in text
    assert "\u00a0" not in text


def test_subject_variants():
    assert notify.subject({"date": "2026-11-27", "items": [], "n_active": 0}) == "Screener 27 Nov: no candidates"
    assert "no new candidates, 3 still active" in notify.subject({"date": "2026-11-27", "items": [{"ticker": "A", "new": False}], "n_active": 3})
    many = {"date": "2026-11-27", "items": [{"ticker": f"T{i}", "new": True} for i in range(6)], "n_active": 6}
    assert notify.subject(many) == "Screener 27 Nov: 6 new candidates"


def test_number_format():
    assert notify.num(5123.456, 2) == "5,123.46" and notify.pct(-52.3) == "52%" and notify.pct(13.9, 0, True) == "+14%"
    assert notify.pct(-4.25, 1, True) in ("−4.2%", "−4.3%")
    assert [notify.money(1250, s) for s in ("$", "CHF", "p", "")] == ["$1,250.00", "1,250.00 CHF", "1,250.00p", "1,250.00"]
    assert notify.day("2026-11-07") == "7 Nov 2026" and notify.day(None) == "–"


class FakeServer:
    sent: list = []
    fail: Exception | None = None

    def __init__(self, host, port, **kw):
        self.host, self.port = host, port

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def starttls(self, **kw):
        self.tls = True

    def login(self, user, password):
        if FakeServer.fail:
            raise FakeServer.fail
        self.user, self.password = user, password

    def send_message(self, msg, from_addr=None, to_addrs=None):
        FakeServer.sent.append((self, msg, from_addr, to_addrs))


@pytest.fixture()
def smtp(monkeypatch):
    FakeServer.sent, FakeServer.fail = [], None
    monkeypatch.setattr(smtplib, "SMTP_SSL", FakeServer)
    monkeypatch.setattr(smtplib, "SMTP", FakeServer)
    for k in ("SMTP_USER", "SMTP_PASSWORD", "SMTP_HOST", "SMTP_PORT", "MAIL_TO"):
        monkeypatch.delenv(k, raising=False)
    return FakeServer


def test_no_secrets_means_no_mail(smtp):
    ok, status = notify.send("Betreff", "Text", "<p>Text</p>")
    assert ok is None and "not set up" in status and smtp.sent == []


def test_send_uses_gmail_defaults_and_strips_spaces(smtp, monkeypatch):
    monkeypatch.setenv("SMTP_USER", "ich@example.com")
    monkeypatch.setenv("SMTP_PASSWORD", "abcd efgh ijkl mnop")
    ok, status = notify.send("Betreff", "Text", "<p>Text</p>")
    server, msg, sender, to = smtp.sent[0]
    assert ok is True and status == "sent"
    assert (server.host, server.port, server.password) == ("smtp.gmail.com", 465, "abcdefghijklmnop")
    assert to == ["ich@example.com"] and sender == "ich@example.com" and msg["Subject"] == "Betreff"
    assert msg.get_body(("html",)) is not None and msg.get_body(("plain",)) is not None


def test_other_server_and_recipients(smtp, monkeypatch):
    monkeypatch.setenv("SMTP_USER", "ich@example.com")
    monkeypatch.setenv("SMTP_PASSWORD", "ein passwort")
    monkeypatch.setenv("SMTP_HOST", "mail.example.org")
    monkeypatch.setenv("SMTP_PORT", "587")
    monkeypatch.setenv("MAIL_TO", "a@example.com; b@example.com")
    ok, _ = notify.send("B", "T", "<p>T</p>")
    server, _msg, _sender, to = smtp.sent[0]
    assert ok and server.port == 587 and server.tls and server.password == "ein passwort" and to == ["a@example.com", "b@example.com"]


def test_failure_status_never_contains_an_address(smtp, monkeypatch, caplog):
    monkeypatch.setenv("SMTP_USER", "geheim@example.com")
    monkeypatch.setenv("SMTP_PASSWORD", "x")
    smtp.fail = smtplib.SMTPAuthenticationError(535, b"geheim@example.com rejected")
    ok, status = notify.send("B", "T", "<p>T</p>")
    assert ok is False and "rejected" in status and "@" not in status
    smtp.fail = OSError("connect to geheim@example.com failed")
    ok, status = notify.send("B", "T", "<p>T</p>")
    assert ok is False and "@" not in status
    with caplog.at_level("INFO"):
        notify.daily({"items": [], "setups": [], "near": [], "n_new": 0, "n_active": 0, "date": "2026-11-27"}, {}, config.load_config(None))
    assert "geheim" not in caplog.text


def test_when_a_mail_is_due(smtp, monkeypatch):
    monkeypatch.setenv("SMTP_USER", "ich@example.com")
    monkeypatch.setenv("SMTP_PASSWORD", "x")
    cfg = config.load_config(None)
    empty = {"items": [], "setups": [], "near": [], "n_new": 0, "n_active": 0, "date": "2026-11-27"}
    assert "test or demo run" in notify.daily(empty, {"partial": True}, cfg) and "test or demo run" in notify.daily(empty, {"demo": True}, cfg)
    assert smtp.sent == []
    assert notify.daily(empty, {}, cfg) == "sent" and len(smtp.sent) == 1      # Standard: nach jedem vollen Lauf
    cfg["notify"]["send"] = "new"
    assert "no new candidates" in notify.daily(empty, {}, cfg) and len(smtp.sent) == 1
    assert notify.daily({**empty, "n_new": 1}, {}, cfg) == "sent"
    cfg["notify"]["send"] = "never"
    assert "switched off" in notify.daily({**empty, "n_new": 1}, {}, cfg) and len(smtp.sent) == 2


# ── Zusammenspiel im Lauf ──

def test_demo_run_writes_candidates_and_summary(tmp_path, monkeypatch, smtp):
    report = tmp_path / "backtest.json"
    report.write_text(json.dumps(REPORT), encoding="utf-8")
    cfg_file = tmp_path / "config.yaml"
    cfg_file.write_text(f"candidates:\n  backtest: {report}\n  near_points: 200\n", encoding="utf-8")
    summary = tmp_path / "summary.md"
    monkeypatch.setenv("GITHUB_STEP_SUMMARY", str(summary))
    monkeypatch.setenv("SMTP_USER", "ich@example.com")
    monkeypatch.setenv("SMTP_PASSWORD", "x")
    out = tmp_path / "out"
    assert run.main(["--demo", "--config", str(cfg_file), "--out", str(out)]) == 0
    cand = json.loads((out / "candidates.json").read_text(encoding="utf-8"))
    assert cand["v"] == 1 and cand["generated_at"] and len(cand["setups"]) == 2 and cand["near"]
    assert cand["mail"].startswith("not sent") and "@" not in cand["mail"]      # der Stand der Mail steht auch im Dashboard
    found = json.loads((out / "hits.json").read_text(encoding="utf-8"))
    assert found["v"] == 1 and found["date"] == cand["date"] and found["generated_at"] == cand["generated_at"] and found["rules"]
    text = summary.read_text(encoding="utf-8")
    assert "### Candidates" in text and "Email: not sent" in text and "@" not in text
    assert smtp.sent == []                                             # Beispieldaten lösen nie eine Mail aus


def test_candidate_failure_does_not_break_the_run(tmp_path, monkeypatch):
    monkeypatch.setattr(candidates, "find", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("kaputt")))
    summary = tmp_path / "summary.md"
    monkeypatch.setenv("GITHUB_STEP_SUMMARY", str(summary))
    out = tmp_path / "out"
    assert run.main(["--demo", "--config", str(tmp_path / "fehlt.yaml"), "--out", str(out)]) == 0
    assert os.path.exists(out / "latest.json") and "Error in the candidates" in summary.read_text(encoding="utf-8")


def test_failing_hits_do_not_touch_the_standard_list(tmp_path, monkeypatch):
    monkeypatch.setattr(candidates, "triggers", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("kaputt")))
    report, cfg_file, out = tmp_path / "backtest.json", tmp_path / "config.yaml", tmp_path / "out"
    report.write_text(json.dumps(REPORT), encoding="utf-8")
    cfg_file.write_text(f"candidates:\n  backtest: {report}\n", encoding="utf-8")
    assert run.main(["--demo", "--config", str(cfg_file), "--out", str(out)]) == 0
    assert json.loads((out / "candidates.json").read_text(encoding="utf-8"))["setups"] and not (out / "hits.json").exists()


# ── Qualitätsschwelle und mehrere Auslöser zugleich ──

def test_only_stocks_with_enough_quality_points_are_listed(world):
    uni, px, sec_cache, yh, rows = world
    cfg = config.load_config(None)
    assert cfg["candidates"]["min_quality"] == 6
    full = candidates.find(cfg, uni, px, sec_cache, yh, rows, REPORT, None)
    assert "DEMO02" in {i["ticker"] for i in full["items"]} and full["min_quality"] == 6 and full["below_quality"] == {"n": 0, "no_score": 0}
    near = {n["ticker"] for n in full["near"]}
    assert near                                                                    # sonst prüft der Rest nichts

    def with_quality(q):
        return [dict(r, quality=q) if r["ticker"] == "DEMO02" or r["ticker"] in near else r for r in rows]

    low = candidates.find(cfg, uni, px, sec_cache, yh, with_quality(5), REPORT, None)
    assert "DEMO02" not in {i["ticker"] for i in low["items"]} and low["below_quality"] == {"n": 1, "no_score": 0}
    assert not near & {n["ticker"] for n in low["near"]}                           # auch »nah am Auslöser« zeigt nur Aktien über der Schwelle
    assert low["n_active"] == len(low["items"])
    none = candidates.find(cfg, uni, px, sec_cache, yh, with_quality(None), REPORT, None)
    assert "DEMO02" not in {i["ticker"] for i in none["items"]} and none["below_quality"] == {"n": 1, "no_score": 1}
    cfg["candidates"]["min_quality"] = 0                                           # Schwelle abgeschaltet: alles wie zuvor
    off = candidates.find(cfg, uni, px, sec_cache, yh, with_quality(None), REPORT, None)
    assert "DEMO02" in {i["ticker"] for i in off["items"]} and off["min_quality"] is None and off["below_quality"]["n"] == 0


def test_only_stocks_above_the_minimum_market_cap_are_listed(world):
    uni, px, sec_cache, yh, rows = world
    cfg = config.load_config(None)
    assert cfg["candidates"]["min_mcap_musd"] == 500 == config.load_config("config.yaml")["candidates"]["min_mcap_musd"]
    near = {n["ticker"] for n in find(world)["near"]}
    assert near

    def with_mcap(value, **more):
        changed = [dict(r, mcap_usd=value, **more) if r["ticker"] == "DEMO02" or r["ticker"] in near else r for r in rows]
        return candidates.find(cfg, uni, px, sec_cache, yh, changed, REPORT, None)

    edge = with_mcap(500e6)                                                        # genau an der Grenze zählt mit
    assert "DEMO02" in {i["ticker"] for i in edge["items"]} and edge["below_mcap"] == {"n": 0, "unknown": 0} and edge["min_mcap_musd"] == 500
    small = with_mcap(499.9e6)
    assert "DEMO02" not in {i["ticker"] for i in small["items"]} and small["below_mcap"] == {"n": 1, "unknown": 0}
    assert not near & {n["ticker"] for n in small["near"]} and small["n_active"] == len(small["items"])
    unknown = with_mcap(None)
    assert "DEMO02" not in {i["ticker"] for i in unknown["items"]} and unknown["below_mcap"] == {"n": 1, "unknown": 1}
    both = with_mcap(1e6, quality=5)                                               # scheitert schon an der Qualität: nicht doppelt gezählt
    assert both["below_quality"]["n"] == 1 and both["below_mcap"]["n"] == 0
    cfg["candidates"]["min_mcap_musd"] = 0
    off = with_mcap(None)
    assert "DEMO02" in {i["ticker"] for i in off["items"]} and off["min_mcap_musd"] is None and notify.mcap_text(off) == ""


def test_only_stocks_with_growing_forecasts_are_listed(world):
    uni, px, sec_cache, yh, rows = world
    cfg = config.load_config(None)
    assert cfg["candidates"]["forecast_growth"] is True is config.load_config("config.yaml")["candidates"]["forecast_growth"]
    full = find(world)
    near = {n["ticker"] for n in full["near"]}
    assert near and "DEMO02" in {i["ticker"] for i in full["items"]}
    assert full["forecast_growth"] is True and full["below_growth"] == {"n": 0, "unknown": 0}

    def with_growth(value, **more):
        changed = [dict(r, fc_up=value, **more) if r["ticker"] == "DEMO02" or r["ticker"] in near else r for r in rows]
        return candidates.find(cfg, uni, px, sec_cache, yh, changed, REPORT, None)

    falls = with_growth(0)
    assert "DEMO02" not in {i["ticker"] for i in falls["items"]} and falls["below_growth"] == {"n": 1, "unknown": 0}
    assert not near & {n["ticker"] for n in falls["near"]} and falls["n_active"] == len(falls["items"])
    unknown = with_growth(None)                                                    # ohne Schätzung ist das Wachstum nicht belegt
    assert "DEMO02" not in {i["ticker"] for i in unknown["items"]} and unknown["below_growth"] == {"n": 1, "unknown": 1}
    both = with_growth(0, mcap_usd=1e6)                                            # scheitert an beidem: an keinem »nur«
    assert "DEMO02" not in {i["ticker"] for i in both["items"]} and both["below_growth"]["n"] == both["below_mcap"]["n"] == 0
    cfg["candidates"]["forecast_growth"] = False
    off = with_growth(None)                                                        # die beiden Bedingungen sind einzeln abschaltbar
    assert "DEMO02" in {i["ticker"] for i in off["items"]} and off["forecast_growth"] is False and "third" not in notify.growth_text(off)
    cfg["candidates"]["min_growth"] = 0
    assert notify.growth_text(with_growth(None)) == ""


def test_only_stocks_growing_ten_percent_in_both_years_are_listed(world):
    uni, px, sec_cache, yh, rows = world
    cfg = config.load_config(None)
    assert cfg["candidates"]["min_growth"] == 10 == config.load_config("config.yaml")["candidates"]["min_growth"]
    near = {n["ticker"] for n in find(world)["near"]}

    def with_least(value, **more):
        changed = [dict(r, fc_min=value, **more) if r["ticker"] == "DEMO02" or r["ticker"] in near else r for r in rows]
        return candidates.find(cfg, uni, px, sec_cache, yh, changed, REPORT, None)

    edge = with_least(10.0)                                                        # genau an der Grenze zählt mit
    assert "DEMO02" in {i["ticker"] for i in edge["items"]} and edge["min_growth"] == 10 and edge["below_growth"] == {"n": 0, "unknown": 0}
    slow = with_least(9.9)
    assert "DEMO02" not in {i["ticker"] for i in slow["items"]} and slow["below_growth"] == {"n": 1, "unknown": 0}
    assert not near & {n["ticker"] for n in slow["near"]}                          # gilt auch für »nah am Auslöser«
    unknown = with_least(None)                                                     # ohne Schätzung ist das Wachstum nicht belegt
    assert "DEMO02" not in {i["ticker"] for i in unknown["items"]} and unknown["below_growth"] == {"n": 1, "unknown": 1}
    twice = with_least(5.0, fc_up=0)                                               # beide Wachstumsbedingungen verfehlt: eine Aktie, einmal gezählt
    assert twice["below_growth"] == {"n": 1, "unknown": 0}
    cfg["candidates"]["min_growth"] = 0
    off = with_least(None)
    assert "DEMO02" in {i["ticker"] for i in off["items"]} and not off["min_growth"]


def test_mail_states_the_growth_condition(world):
    lead = ("Revenue and EPS are expected to grow by at least 10% in each of the next two fiscal years (analyst estimates) "
            "and to keep growing in the third (projected).")
    _subject, text, body = notify.compose(run.clean(find(world)), {}, config.load_config(None))
    assert lead in text and lead in body and "was not tested in the backtest" in text

    def sentence(n, unknown):
        return notify.growth_text({"forecast_growth": True, "min_growth": 10, "below_growth": {"n": n, "unknown": unknown}})

    assert sentence(1, 0) == lead + " 1 more stock fails on this alone."
    assert sentence(9, 2) == lead + " 9 more stocks fail on this alone, 2 of them because estimates are missing."
    assert sentence(3, 3) == lead + " 3 more stocks fail on this alone because estimates are missing."
    assert notify.growth_text({"min_growth": 7.5}) == "Revenue and EPS are expected to grow by at least 7.5% in each of the next two fiscal years (analyst estimates)."
    assert "in each of the next three fiscal years" in notify.growth_text({"forecast_growth": True})
    assert notify.growth_text({}) == ""                                            # ältere Kandidatenliste ohne die Bedingung


def test_mail_states_the_minimum_market_cap(world):
    cand = run.clean(find(world))
    _subject, text, body = notify.compose(cand, {}, config.load_config(None))
    assert "The market cap has to be at least $500m." in text and "at least $500m" in body
    assert "The minimum market cap is also your requirement and not part of the backtest." in text
    lead = "The market cap has to be at least $500m."
    assert notify.mcap_text({"min_mcap_musd": 500, "below_mcap": {"n": 1, "unknown": 0}}) == lead + " 1 more stock fails on this alone."
    assert notify.mcap_text({"min_mcap_musd": 500, "below_mcap": {"n": 9, "unknown": 2}}) == lead + " 9 more stocks fail on this alone, 2 of them because the market cap is unknown."
    assert notify.mcap_text({"min_mcap_musd": 500, "below_mcap": {"n": 3, "unknown": 3}}) == lead + " 3 more stocks fail on this alone because the market cap is unknown."


def test_several_triggers_at_once_are_counted_and_listed_first(world_div):
    """Ein Absturz unter alle drei Durchschnitte und unter die 40-%-Schwelle: vier Auslöser. Die Aktie steht vor denen mit einem."""
    uni, px, sec_cache, yh, rows = world_div
    px = dict(px)
    deep = px["DEMO02"].copy()
    fall = np.array([0.80, 0.62, 0.50, 0.42, 0.36, 0.33])
    for col in ("Open", "High", "Low", "Close"):                                   # derselbe Absturz wie in der Vorlage, nur tiefer
        deep.iloc[-len(fall):, deep.columns.get_loc(col)] = deep[col].iloc[-len(fall):] * 0.45
    px["DEMO02"] = deep
    cfg = config.load_config(None)
    cfg["candidates"]["extra"] = ["lt_div_w"]
    cand = candidates.find(cfg, uni, px, sec_cache, yh, rows, DIV_REPORT, None)
    by = {i["ticker"]: i for i in cand["items"]}
    it = by["DEMO02"]
    any50 = next(s for s in it["setups"] if s["key"] == "lt_any50")
    assert [h[0] for h in any50["hits"]] == ["100-day average", "50-week average", "200-week average"]      # der tiefste zuerst
    assert all(h[1] <= -50 for h in any50["hits"]) and any50["hits"][0][1] == any50["dist"]
    assert it["n_hits"] == sum(max(1, len(s["hits"])) for s in it["setups"]) >= 3 and it["also"] == []
    assert by["DEMO05"]["n_hits"] == 1 and by["DEMO05"]["setups"][0]["hits"] == []   # die Divergenz allein: ein Auslöser, kein Durchschnitt
    same_group = [i for i in cand["items"] if i["new"] == it["new"]]
    assert same_group[0]["ticker"] == "DEMO02" and cand["n_multi"] == 1             # Mehrfach-Treffer stehen in ihrer Gruppe vorn

    # Die Mail nennt die Schwelle, den Mehrfach-Treffer und alle Durchschnitte, unter denen der Kurs liegt
    low_rows = [dict(r, quality=4) if r["ticker"] == "DEMO05" else r for r in rows]
    cand = run.clean(candidates.find(cfg, uni, px, sec_cache, yh, low_rows, DIV_REPORT, prev={"date": "2000-01-01", "items": []}))
    _subject, text, body = notify.compose(cand, {}, cfg)
    assert "Only stocks with a quality score of at least 6 are listed. 1 more meets a rule but is left out because its score is lower." in text
    block = text[text.index("DEMO02, "):]
    block = block[:block.index("\n\n")]
    assert f"Multiple hits: {it['n_hits']} reasons at once." in block and "Also still met" not in block
    assert "below the 100-day average, " in block and " and " in block and "below the 200-week average" in block
    assert "<b>Multiple hits:" in body and "DEMO05" not in text
    assert "The quality score threshold is your own requirement. The rules were tested without it." in text
    assert notify.multi_text({"n_hits": 1}) == "" and notify.quality_text({"min_quality": None}) == ""
    assert notify.quality_text({"min_quality": 6, "below_quality": {"n": 7, "no_score": 5}}).endswith("(2 with a lower score, 5 without a score because financial statements are missing).")
    assert notify.quality_text({"min_quality": 6, "below_quality": {"n": 95, "no_score": 0}}).endswith(" 95 more meet a rule but are left out because their scores are lower.")
    assert notify.quality_text({"min_quality": 6, "below_quality": {"n": 3, "no_score": 3}}).endswith(" 3 more meet a rule but are left out because they have no score (financial statements are missing).")


# ── Aktien von Börsen mit anderen Handelstagen ──

def test_each_stock_counts_its_own_trading_days(world):
    """Zwei Börsen mit verschiedenen Feiertagen und eine, die auch sonntags handelt: Der Absturz zählt am letzten
    eigenen Handelstag der Aktie, und die Tage seit dem Auslöser sind ihre eigenen Handelstage."""
    import pandas as pd

    uni, px, sec_cache, yh, rows = world
    px = dict(px)
    crash = px["DEMO02"]
    px["DEMO02"] = crash.iloc[:-1]                                    # diese Börse hatte am letzten Tag zu
    sunday = px["DEMO05"].copy()                                      # diese handelt zusätzlich an einem Sonntag danach
    extra = sunday.iloc[[-1]].copy()
    extra.index = [sunday.index[-1] + pd.Timedelta(days=(6 - sunday.index[-1].weekday()) % 7 or 7)]
    px["DEMO05"] = pd.concat([sunday, extra])
    got = candidates.find(config.load_config(None), uni, px, sec_cache, yh, rows, REPORT, None)
    assert got["date"] == str(extra.index[0].date())                  # letzter Tag über alle Börsen
    it = next(i for i in got["items"] if i["ticker"] == "DEMO02")
    hit = it["setups"][0]
    assert hit["date"] <= str(px["DEMO02"].index[-1].date())
    own_days_since = int((px["DEMO02"].index > pd.Timestamp(hit["date"])).sum())
    assert hit["days_ago"] == own_days_since == 0                     # nicht die Tage des gemeinsamen Kalenders (dort wären es zwei)
    assert it["dist100"] is not None and it["dist100"] < -30          # Abstand vom eigenen letzten Handelstag, nicht leer
    assert got["market"]["dd_avg"] is not None and got["n_stocks"] == 8


def test_market_state_is_measured_on_the_sp500_members_of_a_worldwide_list(world, monkeypatch):
    """Die Schwelle für »Panik« stammt aus dem Backtest am S&P 500. In der weltweiten Liste stehen Aktien im Schnitt
    tiefer unter ihrem Hoch; gemessen an allen wäre der Markt ständig in Panik."""
    import numpy as np

    uni, px, sec_cache, yh, rows = world
    uni = uni.copy()
    names = list(px)
    world_only = names[4:]
    uni["idx"] = ["W" if t in world_only else "SW" for t in uni["ticker"]]
    px = dict(px)
    for t in world_only:                                              # die Aktien außerhalb des S&P 500 halbieren sich
        df = px[t].copy()
        for col in ("Open", "High", "Low", "Close"):
            df.iloc[-30:, df.columns.get_loc(col)] = df[col].iloc[-31] * np.linspace(0.9, 0.45, 30)
        px[t] = df
    cfg = config.load_config(None)
    monkeypatch.setattr(candidates, "MARKET_MIN", 2)
    got = candidates.find(cfg, uni, px, sec_cache, yh, rows, REPORT, None)
    everyone = candidates.find(cfg, uni.assign(idx="W"), px, sec_cache, yh, rows, REPORT, None)
    assert got["market"]["basis"] == "sp500" and everyone["market"]["basis"] == "all"
    assert everyone["market"]["dd_avg"] < got["market"]["dd_avg"] - 10          # über alle gemessen läge der Wert viel tiefer
    assert everyone["market"]["panic"] is True
    only_sp = candidates.find(cfg, uni.assign(idx="S"), px, sec_cache, yh, rows, REPORT, None)
    assert only_sp["market"]["basis"] == "sp500"                                 # Liste nur aus dem S&P 500: alle zählen
    assert only_sp["market"]["dd_avg"] == pytest.approx(everyone["market"]["dd_avg"])
    assert "average S&P 500 stock" in notify.market_text(got["market"]) and "S&P 500" not in notify.market_text(everyone["market"])


def test_stocks_without_recent_prices_are_left_out(world):
    uni, px, sec_cache, yh, rows = world
    px = dict(px)
    px["DEMO02"] = px["DEMO02"].iloc[:-12]                            # seit über einer Woche kein Kurs: Handel ausgesetzt
    got = candidates.find(config.load_config(None), uni, px, sec_cache, yh, rows, REPORT, None)
    assert all(i["ticker"] != "DEMO02" for i in got["items"]) and got["n_stocks"] == 7


def test_rules_whose_condition_still_holds_count_as_further_hits(world_div):
    """Neue RSI-Divergenz bei einer Aktie, die seit Monaten tief unter ihrem 200-Wochen-Schnitt steht: Der Auslöser der
    Abstandsregeln liegt weit außerhalb des Fensters, ihre Bedingung ist aber heute erfüllt."""
    uni, px, sec_cache, yh, rows = world_div
    low = px["DEMO05"].copy()
    for col in ("Open", "High", "Low", "Close"):
        low.iloc[-200:, low.columns.get_loc(col)] = low[col].iloc[-200:] * 0.3
    cfg = config.load_config(None)
    cfg["candidates"]["extra"] = ["lt_div_w"]
    cand = candidates.find(cfg, uni, {**px, "DEMO05": low}, sec_cache, yh, rows, DIV_REPORT, prev={"date": "2000-01-01", "items": []})
    it = {i["ticker"]: i for i in cand["items"]}["DEMO05"]
    assert [s["key"] for s in it["setups"]] == ["lt_div_w"]                         # nur die Divergenz hat im Fenster ausgelöst
    assert [a["key"] for a in it["also"]] == ["lt_any50", "lt_200w40"]               # beide Abstandsregeln gelten weiter
    assert all(a["what"] == "200-week average" and a["dist"] <= -50 and a["hits"] for a in it["also"])
    assert it["n_hits"] == 3 and cand["n_multi"] == 1

    _subject, text, body = notify.compose(run.clean(cand), {}, cfg)
    block = text[text.index("DEMO05, "):]
    block = block[:block.index("\n\n")]
    assert "Multiple hits: 3 reasons at once." in block
    assert "Trigger: RSI divergence (weekly)" in block
    assert "Also still met: Regel lt_any50 and Regel lt_200w40." in block          # die Namen der Regeln aus dem Bericht
    assert "<b>Multiple hits: 3 reasons at once.</b>" in body

    # Ohne die Divergenz ist die Aktie kein Kandidat: Eine Bedingung, die nur weiter gilt, löst nichts aus.
    cfg["candidates"]["extra"] = []
    plain = candidates.find(cfg, uni, {**px, "DEMO05": low}, sec_cache, yh, rows, REPORT, None)
    assert "DEMO05" not in {i["ticker"] for i in plain["items"]}


# ── Eigene Regeln am 200-Wochen-Schnitt: Fair Value und Sweep ──

NEW_RULES = [{**setup("lt_200w_value", feeds=False, code="kein_vorteil"), "name": "Near the 200-week average, 30% below fair value"},
             {**setup("lt_200w_sweep", feeds=False, code="kein_vorteil"), "name": "Near the 200-week average with a downward sweep", "vh": True}]
NEW_REPORT = {**DIV_REPORT, "strategies": DIV_REPORT["strategies"] + NEW_RULES}


def force_signals(monkeypatch, ticker: str, fair_value: bool = True, sweep_back: int | None = None):
    """Die erfundenen Bilanzen liefern keinen Fair Value und der Kurs keinen Sweep zur rechten Zeit: beides für eine Aktie von Hand setzen."""
    from screener import backtest as bt

    real = bt.build_features

    def patched(D, *args, **kwargs):
        F = real(D, *args, **kwargs)
        j = list(D.tickers).index(ticker)
        if fair_value:
            F["fv_m"][:, j], F["fv_m_n"][:, j] = 1.0e6, 3             # Fair Value weit über dem Kurs, drei Methoden
        if sweep_back is not None:
            F["sweep_d"][-sweep_back, j] = True
        return F

    monkeypatch.setattr(bt, "build_features", patched)


def test_two_new_rules_and_an_old_one_at_once_are_counted_and_named(world, monkeypatch):
    """Absturz unter den 200-Wochen-Schnitt, dabei ein Sweep, und weit unter dem Fair Value: Alle drei Gründe stehen bei der Aktie."""
    force_signals(monkeypatch, "DEMO02", sweep_back=1)       # der Abstand zum Wochen-Schnitt ändert sich nur freitags, hier am letzten Tag
    cfg = config.load_config(None)
    cfg["candidates"]["extra"] = ["lt_200w_value", "lt_200w_sweep"]
    cand = find(world, cfg, NEW_REPORT, prev={"date": "2000-01-01", "items": []})
    it = {i["ticker"]: i for i in cand["items"]}["DEMO02"]
    got = {s["key"]: s for s in it["setups"]}
    assert {"lt_any50", "lt_200w_value", "lt_200w_sweep"} <= set(got)
    assert all(got[k]["what"] == "200-week average" and got[k]["dist"] < 0 and got[k]["hits"] == [] for k in ("lt_200w_value", "lt_200w_sweep"))
    assert it["n_hits"] == sum(max(1, len(s["hits"])) for s in it["setups"]) + len(it["also"]) >= 3 and cand["n_multi"] >= 1
    assert {"lt_200w_value", "lt_200w_sweep"} <= {s["key"] for s in cand["setups"] if s["chosen"]}
    assert cand["items"][0]["ticker"] == "DEMO02"                                    # Mehrfach-Treffer stehen vorn

    _subject, text, body = notify.compose(run.clean(cand), {}, cfg)
    block = text[text.index("DEMO02, "):]
    block = block[:block.index("\n\n")]
    assert f"Multiple hits: {it['n_hits']} reasons at once." in block
    assert "Near the 200-week average, 30% below fair value" in block and "Near the 200-week average with a downward sweep" in block
    assert "weekly RSI" not in block                                                 # die neuen Regeln haben einen Abstand zum Schnitt
    assert "<b>Multiple hits:" in body


def test_sweep_far_from_the_average_is_no_candidate(world, monkeypatch):
    """Ein Sweep allein genügt nicht: Dieselbe Bedingung löst bei einer Aktie nahe am 200-Wochen-Schnitt aus, bei einer hoch darüber nicht."""
    force_signals(monkeypatch, "DEMO01", fair_value=False, sweep_back=1)       # nahe am Schnitt (siehe near200 in der Vorlage)
    force_signals(monkeypatch, "DEMO06", fair_value=False, sweep_back=1)       # weit darüber
    cfg = config.load_config(None)
    cfg["candidates"]["extra"] = ["lt_200w_sweep"]
    cand = find(world, cfg, NEW_REPORT)
    keys = {i["ticker"]: {s["key"] for s in i["setups"]} for i in cand["items"]}
    assert "lt_200w_sweep" in keys["DEMO01"] and "DEMO06" not in keys
    assert next(i for i in cand["items"] if i["ticker"] == "DEMO01")["dist200"] <= cfg["signals"]["near_sma_pct"]


def test_fair_value_rule_still_holding_counts_as_further_hit(world_div, monkeypatch):
    """Der Auslöser der Regel liegt Monate zurück, ihre Bedingung gilt heute noch: Sie steht unter »Weiter erfüllt«, ohne eine Schwelle zu brauchen."""
    uni, px, sec_cache, yh, rows = world_div
    low = px["DEMO05"].copy()
    for col in ("Open", "High", "Low", "Close"):
        low.iloc[-200:, low.columns.get_loc(col)] = low[col].iloc[-200:] * 0.3
    force_signals(monkeypatch, "DEMO05")
    cfg = config.load_config(None)
    cfg["candidates"]["extra"] = ["lt_div_w", "lt_200w_value"]
    cand = candidates.find(cfg, uni, {**px, "DEMO05": low}, sec_cache, yh, rows, NEW_REPORT, prev={"date": "2000-01-01", "items": []})
    it = {i["ticker"]: i for i in cand["items"]}["DEMO05"]
    assert [s["key"] for s in it["setups"]] == ["lt_div_w"]
    also = {a["key"]: a for a in it["also"]}
    assert list(also) == ["lt_any50", "lt_200w40", "lt_200w_value"]
    assert also["lt_200w_value"]["hits"] == [] and also["lt_200w_value"]["what"] == "200-week average" and also["lt_200w_value"]["dist"] < 0
    assert it["n_hits"] == 4
    _subject, text, _body = notify.compose(run.clean(cand), {}, cfg)
    block = text[text.index("DEMO05, "):]
    assert "Also still met: Regel lt_any50, Regel lt_200w40 and Near the 200-week average, 30% below fair value." in block[:block.index("\n\n")]


def test_rules_without_a_trigger_level_stay_out_of_the_near_list(world, monkeypatch):
    force_signals(monkeypatch, "DEMO01")
    cfg = config.load_config(None)
    cfg["candidates"]["extra"] = ["lt_200w_value", "lt_200w_sweep"]
    cand = find(world, cfg, NEW_REPORT)
    assert not {n["key"] for n in cand["near"]} & {"lt_200w_value", "lt_200w_sweep"}


def test_a_rule_missing_in_the_report_is_reported_in_the_log(caplog):
    cfg = config.load_config(None)
    cfg["candidates"]["extra"] = ["lt_200w_value"]
    with caplog.at_level("WARNING", logger="screener.candidates"):
        assert [s["key"] for s in candidates.feeding(REPORT, cfg)] == ["lt_any50", "lt_200w40"]
    assert "lt_200w_value" in caplog.text and "Backtest neu rechnen" in caplog.text
