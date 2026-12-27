"""Tägliche E-Mail mit den Kandidaten.

Der Versand läuft über einen gewöhnlichen Mailserver (SMTP). Die Zugangsdaten kommen aus Umgebungsvariablen,
die GitHub aus den Repository-Secrets füllt:

    SMTP_USER      Anmeldename, meist die eigene Mailadresse
    SMTP_PASSWORD  Passwort; bei Gmail ein App-Passwort
    SMTP_HOST      optional, Standard smtp.gmail.com
    SMTP_PORT      optional, Standard 465 (verschlüsselt); 587 nutzt STARTTLS
    MAIL_TO        optional, Empfänger; Standard ist SMTP_USER

Fehlen SMTP_USER oder SMTP_PASSWORD, wird nichts gesendet. Adressen und Fehlermeldungen des Servers
erscheinen nie im Protokoll: Protokoll und Zusammenfassung eines öffentlichen Repositorys sind öffentlich.
"""
from __future__ import annotations

import html
import logging
import os
import smtplib
import ssl
from email.message import EmailMessage
from email.utils import formataddr, formatdate, make_msgid
from typing import Any
from urllib.parse import quote

from . import universe

log = logging.getLogger("screener.notify")
EVIDENCE = {"gestuetzt": "supported by the backtest", "hinweis": "an indication in the backtest, not proof", "marktrisiko": "market risk only in the backtest",
            "kein_vorteil": "no edge in the backtest", "schadet": "worse than the average in the backtest", "zu_wenig": "too few cases in the backtest"}
MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")


# ─────────────────────────── Text ───────────────────────────

def num(x: Any, nd: int = 1) -> str:
    if not isinstance(x, (int, float)):
        return "–"
    return f"{x:,.{nd}f}"


def pct(x: Any, nd: int = 0, signed: bool = False) -> str:
    if not isinstance(x, (int, float)):
        return "–"
    s = num(abs(x) if not signed else x, nd)
    if signed and x > 0:
        s = "+" + s
    return s.replace("-", "−") + "%"


def day(iso: str | None, year: bool = True) -> str:
    if not iso or len(iso) < 10:
        return "–"
    return f"{int(iso[8:10])} {MONTHS[int(iso[5:7]) - 1]}" + (f" {iso[0:4]}" if year else "")


def money(x: float, sym: str) -> str:
    """Währungszeichen vor dem Betrag, Kürzel und Pence dahinter: $187.50, 1,250.00 CHF, 432.10p."""
    text = num(x, 2)
    return text + sym if sym == "p" else f"{text} {sym}".rstrip() if sym.isalpha() or not sym else sym + text


def dashboard_url(cfg: dict) -> str:
    url = (cfg.get("notify") or {}).get("dashboard_url") or ""
    if not url:
        repo = os.environ.get("GITHUB_REPOSITORY", "")
        if "/" in repo:
            owner, name = repo.split("/", 1)
            url = f"https://{owner.lower()}.github.io/" + ("" if name.lower() == f"{owner.lower()}.github.io" else f"{name}/")
    return url if not url or url.endswith("/") else url + "/"


def depth_text(it: dict) -> str:
    """Abstand zu dem Durchschnitt, auf den sich der jüngste Auslöser bezieht."""
    first = (it.get("setups") or [{}])[0]
    d, name = first.get("dist"), first.get("what")
    if not isinstance(d, (int, float)) or not name:
        d, name = it.get("dist200"), "200-week average"
    if not isinstance(d, (int, float)):
        return ""
    return f"{pct(d)} {'below' if d < 0 else 'above'} the {name}"


def join_and(parts: list[str]) -> str:
    return parts[0] if len(parts) == 1 else ", ".join(parts[:-1]) + " and " + parts[-1] if parts else ""


def multi_text(it: dict) -> str:
    """Hinweis, wenn mehrere Gründe zugleich zutreffen. Leer bei einem einzigen."""
    n = it.get("n_hits")
    return f"Multiple hits: {n} reasons at once." if isinstance(n, int) and n >= 2 else ""


def quality_text(cand: dict) -> str:
    """Ein Satz zur Qualitätsschwelle und dazu, wie viele Aktien an ihr scheitern."""
    q = cand.get("min_quality")
    if not q:
        return ""
    b = cand.get("below_quality") or {}
    txt = f"Only stocks with a quality score of at least {q} are listed."
    n, none = b.get("n") or 0, b.get("no_score") or 0
    if not n:
        return txt
    rest, one = n - none, n == 1
    lead = f" {num(n, 0)} more {'meets' if one else 'meet'} a rule but {'is' if one else 'are'} left out"
    # Nur ein Grund: gleich im Satz nennen. Die Klammer mit der Aufteilung braucht es erst bei zwei Gründen.
    if not none:
        return txt + lead + f" because {'its score is' if one else 'their scores are'} lower."
    if not rest:
        return txt + lead + f" because {'it has' if one else 'they have'} no score (financial statements are missing)."
    return txt + lead + f" ({num(rest, 0)} with a lower score, {num(none, 0)} without a score because financial statements are missing)."


def only_here(b: dict, what: str) -> str:
    """Nachsatz: Wie viele Aktien scheitern allein an dieser Bedingung, und bei wie vielen fehlt nur die Angabe dazu?"""
    n, unknown = b.get("n") or 0, b.get("unknown") or 0
    if not n:
        return ""
    txt = f" {num(n, 0)} more {'stock fails' if n == 1 else 'stocks fail'} on this alone"
    if unknown:
        txt += f" because {what}" if unknown == n else f", {num(unknown, 0)} of them because {what}"
    return txt + "."


def mcap_text(cand: dict) -> str:
    """Ein Satz zum Mindest-Börsenwert und dazu, wie viele Aktien nur an ihm scheitern."""
    m = cand.get("min_mcap_musd")
    if not m:
        return ""
    size = f"${num(m / 1000, 0 if m % 1000 == 0 else 1)}bn" if m >= 1000 else f"${num(m, 0)}m"
    return f"The market cap has to be at least {size}." + only_here(cand.get("below_mcap") or {}, "the market cap is unknown")


def growth_text(cand: dict) -> str:
    """Ein Satz zum verlangten Wachstum laut Prognose und dazu, wie viele Aktien nur daran scheitern."""
    least, up = cand.get("min_growth"), cand.get("forecast_growth")
    if not least and not up:
        return ""
    txt = "Revenue and EPS "
    if least:
        txt += f"are expected to grow by at least {num(least, 0 if least % 1 == 0 else 1)}% in each of the next two fiscal years (analyst estimates)"
        txt += " and to keep growing in the third (projected)." if up else "."
    else:
        txt += "are expected to grow in each of the next three fiscal years (two years of analyst estimates, the third projected)."
    return txt + only_here(cand.get("below_growth") or {}, "estimates are missing")


def facts(it: dict) -> list[str]:
    out = [depth_text(it)]
    if it.get("quality") is not None and it.get("q_n"):
        out.append(f"quality {it['quality']}/{it['q_n']}")
    if isinstance(it.get("fpe1"), (int, float)) and it["fpe1"] > 0:
        out.append(f"forward P/E {num(it['fpe1'])}")
    if isinstance(it.get("upside"), (int, float)):
        out.append(f"{pct(it['upside'], 0, True)} to fair value")
    # Regeln ohne Abstand zu einem Durchschnitt (etwa die RSI-Divergenz): den Wochen-RSI dazuschreiben
    if isinstance(it.get("rsi_w"), (int, float)) and any(not isinstance(s.get("dist"), (int, float)) for s in it.get("setups") or []):
        out.insert(1, f"weekly RSI {num(it['rsi_w'], 0)}")
    return [x for x in out if x]


def days_text(n: int) -> str:
    return "today" if n == 0 else "1 trading day ago" if n == 1 else f"{n} trading days ago"


def market_text(m: dict | None) -> str:
    if not m or not isinstance(m.get("dd_avg"), (int, float)):
        return ""
    state = "panic" if m.get("panic") else "calm" if m["dd_avg"] > -12 else "tense"
    who = "The average S&P 500 stock" if m.get("basis") == "sp500" else "The average stock"
    return f"Market: {state}. {who} is {pct(m['dd_avg'])} below its 1-year high."


def held(hold: str) -> str:
    """»held for 6 months«, aber »held until the sell signal« und »held up to 24 months«."""
    return f"held {'for ' if hold[:1].isdigit() else ''}{hold}"


def rule_text(s: dict) -> str:
    """Ein Absatz je Regel: Was hat der Backtest ergeben?"""
    if not s.get("n_trades") or not isinstance(s.get("avg"), (int, float)):
        return ""
    lost = 100 - s["win"] if isinstance(s.get("win"), (int, float)) else None
    x = s.get("excess") if isinstance(s.get("excess"), (int, float)) else 0.0
    if abs(x) < 0.5:
        versus = "about the same as the average stock over the same period"
    else:
        versus = f"which is {num(abs(x), 0 if abs(x) >= 2 else 1)} percentage points {'more' if x > 0 else 'less'} than the average stock over the same period"
    txt = f"{s['n_trades']} purchases from {s['from']} to {s['to']}, {held(s['hold'])}: {pct(s['avg'], 0, True)} on average, {versus}."
    if x >= 0.5 and isinstance(s.get("alpha"), (int, float)) and isinstance(s.get("beta"), (int, float)):
        sure = isinstance(s.get("alpha_t"), (int, float)) and s["alpha_t"] >= 2
        txt += (f" Part of this is higher market risk: these stocks swing about {num(s['beta'], 1)} times as much as the market. "
                f"After accounting for that, {num(s['alpha'], 0)} points remain, {'which is also statistically significant' if sure else 'which is not statistically confirmed'}.")
    if lost is not None and isinstance(s.get("p10"), (int, float)):
        txt += f" {pct(lost)} of the purchases ended in a loss, and one in ten lost more than {pct(s['p10'])}."
    if isinstance(s.get("breakeven"), (int, float)):
        txt += (f" The edge would be gone if {pct(s['breakeven'])} of all cases had been a total loss "
                "that the test cannot see.")
    if s.get("chosen"):
        txt += " Your own rule: it supplies candidates because you set it up that way, regardless of the backtest’s verdict."
    return txt


def subject(cand: dict) -> str:
    lead = f"Screener {day(cand.get('date'), year=False)}: "
    new = [it["ticker"] for it in cand.get("items", []) if it.get("new")]
    if new:
        names = f" ({', '.join(new)})" if len(new) <= 4 else ""
        return lead + f"{len(new)} new {'candidate' if len(new) == 1 else 'candidates'}{names}"
    if cand.get("n_active"):
        return lead + f"no new candidates, {cand['n_active']} still active"
    return lead + "no candidates"


def compose(cand: dict, meta: dict, cfg: dict) -> tuple[str, str, str]:
    """Betreff, Textfassung und HTML-Fassung der Mail."""
    url = dashboard_url(cfg)
    setups = {s["key"]: s for s in cand.get("setups", [])}
    items = cand.get("items", [])
    limit = int((cfg.get("notify") or {}).get("max_items", 12))
    new, active = [it for it in items if it.get("new")], [it for it in items if not it.get("new")]
    rank = {"gestuetzt": 0, "hinweis": 1}

    def link(ticker: str) -> str:
        return f"{url}#aktie={quote(str(ticker), safe='')}" if url else ""

    def setup_line(it: dict) -> str:
        parts = []
        for s in it["setups"]:
            if s["key"] not in setups:
                continue
            part = f"{setups[s['key']]['name']} ({day(s['date'], year=False)})"
            hits = [h for h in s.get("hits") or [] if isinstance(h[1], (int, float))]
            if len(hits) >= 2:                      # eine Regel über mehrere Durchschnitte: alle nennen, die unter der Schwelle liegen
                part += ": " + join_and([f"{pct(d)} below the {name}" for name, d in hits])
            parts.append(part)
        return "Trigger: " + "; ".join(parts)

    def also_line(it: dict) -> str:
        """Regeln, deren Bedingung heute ebenfalls erfüllt ist, obwohl ihr Auslöser länger zurückliegt."""
        names = [setups[a["key"]]["name"] for a in it.get("also") or [] if a["key"] in setups]
        return "Also still met: " + join_and(names) + "." if names else ""

    def type_line(it: dict) -> str:
        ss = sorted((setups[s["key"]] for s in it["setups"] if s["key"] in setups), key=lambda s: rank.get(s["verdict"], 9))
        if not ss:
            return ""
        s = ss[0]
        return (f"{s['kind_label']}, {held(s['hold'])} in the test, {EVIDENCE.get(s['verdict'], 'unproven in the backtest')}."
                + (" Your own rule." if s.get("chosen") else ""))

    head = "No new candidates" if not new else "1 new candidate" if len(new) == 1 else f"{len(new)} new candidates"
    stand = f"Stock Screener, prices as of {day(cand.get('date') or meta.get('data_date'))}"
    T: list[str] = [stand, head, ""]            # Textfassung
    H: list[str] = []                           # HTML-Fassung
    e = html.escape
    P = 'style="margin:8px 0 0;"'
    H2 = 'style="font-size:17px;line-height:1.3;margin:28px 0 4px;"'
    ROW = 'style="border-top:1px solid rgba(128,128,128,.4);padding:12px 0;"'
    SMALL = 'style="margin:6px 0 0;font-size:14px;opacity:.8;"'

    def a(href: str, text: str) -> str:
        return f'<a href="{e(href, quote=True)}">{e(text)}</a>' if href else e(text)

    H.append(f'<p style="margin:0 0 4px;font-size:14px;opacity:.8;">{e(stand)}</p>')
    H.append(f'<h1 style="margin:0 0 10px;font-size:23px;line-height:1.25;">{e(head)}</h1>')
    mt = market_text(cand.get("market"))
    if mt:
        T += [mt, ""]
        H.append(f'<p style="margin:0;">{e(mt)}</p>')
    qt = " ".join(x for x in (quality_text(cand), mcap_text(cand), growth_text(cand)) if x)
    if qt:
        T += [qt, ""]
        H.append(f"<p {P}>{e(qt)}</p>")
    if cand.get("note"):
        T += [cand["note"], ""]
        H.append(f"<p {P}>{e(cand['note'])}</p>")

    def block(title: str, group: list[dict], compact: bool) -> None:
        if not group:
            return
        T.extend([f"{title} ({len(group)})", "-" * 28])
        H.append(f"<h2 {H2}>{e(title)} ({len(group)})</h2>")
        for it in group[:limit]:
            sym = universe.cur_sym(it.get("cur"), it.get("ctry"))
            price = money(it.get("price"), sym) if isinstance(it.get("price"), (int, float)) else ""
            land = universe.COUNTRY.get(it.get("ctry") or "US", it.get("ctry") or "") if (it.get("ctry") or "US") != "US" else ""
            sub = ", ".join(x for x in (price, it.get("sector") or "", land) if x)
            if compact:                          # schon bekannte Kandidaten: zwei Zeilen genügen
                names = "; ".join(setups[s["key"]]["name"] for s in it["setups"] if s["key"] in setups)
                when = days_text(it["days_ago"]) + (f", {pct(it['since'], 0, True)} since" if isinstance(it.get("since"), (int, float)) else "")
                lines = [x for x in (multi_text(it), f"{names}, {when}", also_line(it), ", ".join(facts(it))) if x]
            else:
                lines = [x for x in (multi_text(it), setup_line(it), also_line(it), ", ".join(facts(it)), type_line(it)) if x]
            T.extend([f"{it['ticker']}, {it['name']}", sub, *lines] + ([link(it["ticker"])] if url else []) + [""])
            H.append(f'<div {ROW}><p style="margin:0;font-size:18px;line-height:1.3;"><b>{a(link(it["ticker"]), it["ticker"])}</b> {e(it["name"])}</p>'
                     f'<p style="margin:2px 0 0;font-size:14px;opacity:.8;">{e(sub)}</p>'
                     + "".join(f"<p {P}>{'<b>' + e(x) + '</b>' if x == multi_text(it) else e(x)}</p>" for x in lines) + "</div>")
        if len(group) > limit:
            more = f"and {len(group) - limit} more in the dashboard"
            T.extend([more, ""])
            H.append(f"<p {P}>{a(url + '#ansicht=kandidaten' if url else '', more)}</p>")

    block("New", new, False)
    block("Still active", active, True)

    near = cand.get("near", [])
    if near:
        T.extend(["Near the trigger", "-" * 28])
        H.append(f"<h2 {H2}>Near the trigger</h2>")
        for n in near:
            if not isinstance(n.get("dist"), (int, float)) or not isinstance(n.get("trigger"), (int, float)):
                continue
            line = f"{pct(n['dist'], 1)} below the {n['what']}, trigger at {pct(n['trigger'])}"
            if n.get("quality") is not None and n.get("q_n"):
                line += f", quality {n['quality']}/{n['q_n']}"
            T.append(f"{n['ticker']}, {n['name']}: {line}")
            H.append(f'<p {P}><b>{a(link(n["ticker"]), n["ticker"])}</b> {e(n["name"])}<br>{e(line)}</p>')
        T.append("")

    rules = [(s, rule_text(s)) for s in cand.get("setups", [])]
    rules = [(s, t) for s, t in rules if t]
    if rules:
        T.extend(["What the backtest says about the rules", "-" * 28])
        H.append(f"<h2 {H2}>What the backtest says about the rules</h2>")
        for s, t in rules:
            T.extend([f"{s['name']} ({s['verdict_label']}): {t}", ""])
            H.append(f"<p {P}><b>{e(s['name'])}</b> ({e(str(s['verdict_label']))}): {e(t)}</p>")
        warn = ("The test only knows companies that are in the index today. Companies that dropped out of the index after a crash or "
                "went under are missing, so the measured edge is too high.")
        bt = cand.get("backtest") or {}
        n_now, n_bt = cand.get("n_stocks"), bt.get("n_tickers")
        if isinstance(n_now, int) and isinstance(n_bt, int) and n_now > 1.5 * n_bt:
            warn += (f" The search covers {num(n_now, 0)} stocks worldwide, the rules were tested on {n_bt} stocks in the S&P 500: "
                     "the backtest did not examine whether they work the same way on other exchanges.")
        if cand.get("min_quality"):
            warn += " The quality score threshold is your own requirement. The rules were tested without it."
        if cand.get("min_mcap_musd"):
            warn += " The minimum market cap is also your requirement and not part of the backtest."
        if cand.get("forecast_growth") or cand.get("min_growth"):
            warn += " The required growth forecast is your requirement too and was not tested in the backtest."
        T.extend([warn, ""])
        H.append(f"<p {P}>{e(warn)}</p>")

    foot = []
    if isinstance(meta.get("n_new_signals"), int):
        foot.append(f"In the screener today: {num(meta['n_new_signals'], 0)} new signals across {num(meta.get('n_rows'), 0)} stocks.")
    foot.append("Automated analysis of public data, which may contain errors. Not investment advice.")
    T.extend(foot)
    if url:
        T.extend(["", f"Candidates: {url}#ansicht=kandidaten", f"Backtest: {url}#ansicht=backtest"])
        H.append(f'<p style="margin:28px 0 0;">{a(url + "#ansicht=kandidaten", "Candidates in the dashboard")} &nbsp; {a(url + "#ansicht=backtest", "View the backtest")}</p>')
    H.append("".join(f"<p {SMALL}>{e(x)}</p>" for x in foot))
    body = ('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
            '<meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"></head>'
            '<body style="margin:0;padding:0;"><div style="max-width:600px;margin:0 auto;padding:16px;'
            "font:16px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;\">" + "".join(H) + "</div></body></html>")
    return subject(cand), "\n".join(T) + "\n", body


# ─────────────────────────── Versand ───────────────────────────

def configured() -> bool:
    return bool(os.environ.get("SMTP_USER", "").strip() and os.environ.get("SMTP_PASSWORD", "").strip())


def send(subject_line: str, text: str, body_html: str) -> tuple[bool | None, str]:
    """Sendet die Mail. Rückgabe: (True/False/None für »nicht eingerichtet«, kurzer Status ohne Adressen)."""
    if not configured():
        return None, "not set up (the secrets SMTP_USER and SMTP_PASSWORD are missing)"
    user, password = os.environ["SMTP_USER"].strip(), os.environ["SMTP_PASSWORD"].strip()
    host = os.environ.get("SMTP_HOST", "").strip() or "smtp.gmail.com"
    try:
        port = int(os.environ.get("SMTP_PORT", "").strip() or 465)
    except ValueError:
        return False, "SMTP_PORT is not a number"
    if host.endswith("gmail.com") or host.endswith("googlemail.com"):
        password = password.replace(" ", "")          # Google zeigt App-Passwörter in Vierergruppen mit Leerzeichen
    to = [x.strip() for x in (os.environ.get("MAIL_TO", "").strip() or user).replace(";", ",").split(",") if x.strip()]
    sender = user if "@" in user else (to[0] if to else user)
    msg = EmailMessage()
    msg["Subject"] = subject_line
    msg["From"] = formataddr(("Stock Screener", sender))
    msg["To"] = ", ".join(to)
    msg["Date"] = formatdate(localtime=False)
    msg["Message-ID"] = make_msgid(domain=sender.rsplit("@", 1)[-1] if "@" in sender else None)
    msg.set_content(text)
    msg.add_alternative(body_html, subtype="html")
    try:
        ctx = ssl.create_default_context()
        if port == 465:
            server: smtplib.SMTP = smtplib.SMTP_SSL(host, port, timeout=30, context=ctx)
        else:
            server = smtplib.SMTP(host, port, timeout=30)
        with server:
            if port != 465:
                server.starttls(context=ctx)
            server.login(user, password)
            server.send_message(msg, from_addr=sender, to_addrs=to)
    except smtplib.SMTPAuthenticationError:
        return False, "The mail server rejected the sign-in. Check SMTP_USER and SMTP_PASSWORD (Gmail needs an app password)."
    except smtplib.SMTPRecipientsRefused:
        return False, "The mail server rejected the recipient. Check MAIL_TO."
    except (smtplib.SMTPException, OSError) as exc:      # Meldung des Servers nicht ausgeben: Sie kann Adressen enthalten
        return False, f"Sending failed ({type(exc).__name__}). Check SMTP_HOST and SMTP_PORT."
    return True, "sent"


def daily(cand: dict, meta: dict, cfg: dict) -> str:
    """Entscheidet, ob heute eine Mail fällig ist, und sendet sie. Rückgabe: Status für die Zusammenfassung."""
    mode = str((cfg.get("notify") or {}).get("send", "always")).lower()
    if meta.get("demo") or meta.get("partial"):
        return "not sent (test or demo run)"
    if mode == "never":
        return "switched off (notify.send: never)"
    if mode == "new" and not cand.get("n_new"):
        return "not sent (no new candidates)"
    ok, status = send(*compose(cand, meta, cfg))
    (log.info if ok or ok is None else log.warning)("E-Mail: %s", status)
    return status
