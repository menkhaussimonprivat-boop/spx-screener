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
NBSP = "\u00a0"
EVIDENCE = {"gestuetzt": "im Backtest gestützt", "hinweis": "im Backtest ein Hinweis, kein Beweis", "marktrisiko": "im Backtest nur Marktrisiko",
            "kein_vorteil": "im Backtest ohne Vorteil", "schadet": "im Backtest schlechter als der Durchschnitt", "zu_wenig": "im Backtest zu wenige Fälle"}


# ─────────────────────────── Text ───────────────────────────

def de(x: Any, nd: int = 1) -> str:
    if not isinstance(x, (int, float)):
        return "–"
    return f"{x:,.{nd}f}".translate(str.maketrans({",": ".", ".": ","}))


def pct(x: Any, nd: int = 0, signed: bool = False) -> str:
    if not isinstance(x, (int, float)):
        return "–"
    s = de(abs(x) if not signed else x, nd)
    if signed and x > 0:
        s = "+" + s
    return s.replace("-", "−") + NBSP + "%"


def de_date(iso: str | None, year: bool = True) -> str:
    if not iso or len(iso) < 10:
        return "–"
    return f"{iso[8:10]}.{iso[5:7]}." + (iso[0:4] if year else "")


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
        d, name = it.get("dist200"), "200-Wochen-Schnitt"
    if not isinstance(d, (int, float)):
        return ""
    return f"{pct(d)} {'unter' if d < 0 else 'über'} dem {name}"


def join_and(parts: list[str]) -> str:
    return parts[0] if len(parts) == 1 else ", ".join(parts[:-1]) + " und " + parts[-1] if parts else ""


def multi_text(it: dict) -> str:
    """Hinweis, wenn mehrere Gründe zugleich zutreffen. Leer bei einem einzigen."""
    n = it.get("n_hits")
    return f"Mehrfach-Treffer: {n} Gründe zugleich." if isinstance(n, int) and n >= 2 else ""


def quality_text(cand: dict) -> str:
    """Ein Satz zur Qualitätsschwelle und dazu, wie viele Aktien an ihr scheitern."""
    q = cand.get("min_quality")
    if not q:
        return ""
    b = cand.get("below_quality") or {}
    txt = f"Gelistet sind nur Aktien mit mindestens {q} Punkten im Qualitätsscore."
    n, none = b.get("n") or 0, b.get("no_score") or 0
    if not n:
        return txt
    rest, one = n - none, n == 1
    lead = f" {n} weitere {'erfüllt' if one else 'erfüllen'} eine Regel"
    # Nur ein Grund: gleich im Satz nennen. Die Klammer mit der Aufteilung braucht es erst bei zwei Gründen.
    if not none:
        return txt + lead + f", {'hat' if one else 'haben'} aber weniger Punkte und {'bleibt' if one else 'bleiben'} deshalb draußen."
    if not rest:
        return txt + lead + f", {'hat' if one else 'haben'} aber keinen Score, weil Bilanzdaten fehlen, und {'bleibt' if one else 'bleiben'} deshalb draußen."
    parts = [f"{rest} mit weniger Punkten", f"{none} ohne Score, weil Bilanzdaten fehlen"]
    return txt + lead + f" und {'bleibt' if one else 'bleiben'} deshalb draußen ({join_and(parts)})."



def mcap_text(cand: dict) -> str:
    """Ein Satz zum Mindest-Börsenwert und dazu, wie viele Aktien nur an ihm scheitern."""
    m = cand.get("min_mcap_musd")
    if not m:
        return ""
    b = cand.get("below_mcap") or {}
    txt = f"Der Börsenwert muss mindestens {de(m, 0)} Mio. US-Dollar betragen."
    n, unknown = b.get("n") or 0, b.get("unknown") or 0
    if not n:
        return txt
    txt += f" {n} weitere {'Aktie scheitert' if n == 1 else 'Aktien scheitern'} nur daran"
    if unknown:
        txt += (", weil ihr Börsenwert unbekannt ist" if unknown == n else f", {unknown} davon, weil der Börsenwert unbekannt ist")
    return txt + "."


def growth_text(cand: dict) -> str:
    """Ein Satz zum verlangten Wachstum laut Prognose und dazu, wie viele Aktien nur daran scheitern."""
    if not cand.get("forecast_growth"):
        return ""
    b = cand.get("below_growth") or {}
    txt = ("Umsatz und Gewinn je Aktie müssen laut Prognose in jedem der nächsten drei Geschäftsjahre wachsen "
           "(zwei Jahre Analystenschätzung, das dritte fortgeschrieben).")
    n, unknown = b.get("n") or 0, b.get("unknown") or 0
    if not n:
        return txt
    txt += f" {n} weitere {'Aktie scheitert' if n == 1 else 'Aktien scheitern'} nur daran"
    if unknown:
        txt += ", weil Schätzungen fehlen" if unknown == n else f", {unknown} davon, weil Schätzungen fehlen"
    return txt + "."


def facts(it: dict) -> list[str]:
    out = [depth_text(it)]
    if it.get("quality") is not None and it.get("q_n"):
        out.append(f"Qualität {it['quality']}/{it['q_n']}")
    if isinstance(it.get("fpe1"), (int, float)) and it["fpe1"] > 0:
        out.append(f"KGV nächstes Jahr {de(it['fpe1'])}")
    if isinstance(it.get("upside"), (int, float)):
        out.append(f"zum Fair Value {pct(it['upside'], 0, True)}")
    # Regeln ohne Abstand zu einem Durchschnitt (etwa die RSI-Divergenz): den Wochen-RSI dazuschreiben
    if isinstance(it.get("rsi_w"), (int, float)) and any(not isinstance(s.get("dist"), (int, float)) for s in it.get("setups") or []):
        out.insert(1, f"Wochen-RSI {de(it['rsi_w'], 0)}")
    return [x for x in out if x]


def days_text(n: int) -> str:
    return "heute" if n == 0 else "seit 1 Handelstag" if n == 1 else f"seit {n} Handelstagen"


def market_text(m: dict | None) -> str:
    if not m or not isinstance(m.get("dd_avg"), (int, float)):
        return ""
    state = "Panik" if m.get("panic") else "ruhig" if m["dd_avg"] > -12 else "angespannt"
    who = "Die Durchschnittsaktie im S&P 500" if m.get("basis") == "sp500" else "Die Durchschnittsaktie"
    return f"Marktlage: {state}. {who} steht {pct(m['dd_avg'])} unter ihrem 1-Jahres-Hoch."


def rule_text(s: dict) -> str:
    """Ein Absatz je Regel: Was hat der Backtest ergeben?"""
    if not s.get("n_trades") or not isinstance(s.get("avg"), (int, float)):
        return ""
    lost = 100 - s["win"] if isinstance(s.get("win"), (int, float)) else None
    x = s.get("excess") if isinstance(s.get("excess"), (int, float)) else 0.0
    if abs(x) < 0.5:
        versus = "etwa so viel wie die Durchschnittsaktie im selben Zeitraum"
    else:
        versus = f"das sind {de(abs(x), 0 if abs(x) >= 2 else 1)} Prozentpunkte {'mehr' if x > 0 else 'weniger'} als die Durchschnittsaktie im selben Zeitraum"
    txt = f"{s['n_trades']} Käufe von {s['from']} bis {s['to']}, gehalten {s['hold']}: im Schnitt {pct(s['avg'], 0, True)}, {versus}."
    if x >= 0.5 and isinstance(s.get("alpha"), (int, float)) and isinstance(s.get("beta"), (int, float)):
        sure = isinstance(s.get("alpha_t"), (int, float)) and s["alpha_t"] >= 2
        txt += (f" Ein Teil davon ist höheres Marktrisiko: Diese Aktien schwingen etwa {de(s['beta'], 1)}-mal so stark wie der Markt. "
                f"Rechnet man das heraus, bleiben {de(s['alpha'], 0)} Punkte, {'auch das ist statistisch auffällig' if sure else 'statistisch nicht gesichert'}.")
    if lost is not None and isinstance(s.get("p10"), (int, float)):
        txt += f" {pct(lost)} der Käufe endeten im Minus, jeder zehnte verlor mehr als {pct(s['p10'])}."
    if isinstance(s.get("breakeven"), (int, float)):
        txt += (f" Der Vorteil wäre aufgebraucht, wenn {pct(s['breakeven'])} aller Fälle ein Totalverlust gewesen wären, "
                "den der Test nicht sehen kann.")
    if s.get("chosen"):
        txt += " Eigene Regel: Sie liefert Kandidaten, weil du es so eingestellt hast, unabhängig vom Urteil des Backtests."
    return txt


def subject(cand: dict) -> str:
    day = de_date(cand.get("date"), year=False)
    new = [it["ticker"] for it in cand.get("items", []) if it.get("new")]
    if new:
        names = ": " + ", ".join(new) if len(new) <= 4 else ""
        return f"Screener {day} – {len(new)} {'neuer Kandidat' if len(new) == 1 else 'neue Kandidaten'}{names}"
    if cand.get("n_active"):
        return f"Screener {day} – keine neuen Kandidaten, {cand['n_active']} weiter aktiv"
    return f"Screener {day} – keine Kandidaten"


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
            part = f"{setups[s['key']]['name']} ({de_date(s['date'], year=False)})"
            hits = [h for h in s.get("hits") or [] if isinstance(h[1], (int, float))]
            if len(hits) >= 2:                      # eine Regel über mehrere Durchschnitte: alle nennen, die unter der Schwelle liegen
                part += ": " + join_and([f"{pct(d)} unter dem {name}" for name, d in hits])
            parts.append(part)
        return "Auslöser: " + "; ".join(parts)

    def also_line(it: dict) -> str:
        """Regeln, deren Bedingung heute ebenfalls erfüllt ist, obwohl ihr Auslöser länger zurückliegt."""
        names = [setups[a["key"]]["name"] for a in it.get("also") or [] if a["key"] in setups]
        return "Weiter erfüllt: " + join_and(names) + "." if names else ""

    def type_line(it: dict) -> str:
        ss = sorted((setups[s["key"]] for s in it["setups"] if s["key"] in setups), key=lambda s: rank.get(s["verdict"], 9))
        if not ss:
            return ""
        s = ss[0]
        return (f"{s['kind_label']}, im Test {s['hold']} gehalten, {EVIDENCE.get(s['verdict'], 'im Backtest ohne Beleg')}."
                + (" Eigene Regel." if s.get("chosen") else ""))

    head = "Keine neuen Kandidaten" if not new else "1 neuer Kandidat" if len(new) == 1 else f"{len(new)} neue Kandidaten"
    stand = f"Aktien-Screener · Kurse vom {de_date(cand.get('date') or meta.get('data_date'))}"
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
            price = f"{de(it.get('price'), 2)}{NBSP}{sym}".rstrip() if isinstance(it.get("price"), (int, float)) else ""
            land = universe.COUNTRY.get(it.get("ctry") or "US", it.get("ctry") or "") if (it.get("ctry") or "US") != "US" else ""
            sub = " · ".join(x for x in (price, it.get("sector") or "", land) if x)
            if compact:                          # schon bekannte Kandidaten: zwei Zeilen genügen
                names = "; ".join(setups[s["key"]]["name"] for s in it["setups"] if s["key"] in setups)
                when = days_text(it["days_ago"]) + (f", seither {pct(it['since'], 0, True)}" if isinstance(it.get("since"), (int, float)) else "")
                lines = [x for x in (multi_text(it), f"{names}, {when}", also_line(it), " · ".join(facts(it))) if x]
            else:
                lines = [x for x in (multi_text(it), setup_line(it), also_line(it), " · ".join(facts(it)), type_line(it)) if x]
            T.extend([f"{it['ticker']} · {it['name']}", sub, *lines] + ([link(it["ticker"])] if url else []) + [""])
            H.append(f'<div {ROW}><p style="margin:0;font-size:18px;line-height:1.3;"><b>{a(link(it["ticker"]), it["ticker"])}</b> · {e(it["name"])}</p>'
                     f'<p style="margin:2px 0 0;font-size:14px;opacity:.8;">{e(sub)}</p>'
                     + "".join(f"<p {P}>{'<b>' + e(x) + '</b>' if x == multi_text(it) else e(x)}</p>" for x in lines) + "</div>")
        if len(group) > limit:
            more = f"und {len(group) - limit} weitere im Dashboard"
            T.extend([more, ""])
            H.append(f"<p {P}>{a(url + '#ansicht=kandidaten' if url else '', more)}</p>")

    block("Neu", new, False)
    block("Weiter aktiv", active, True)

    near = cand.get("near", [])
    if near:
        T.extend(["Nah am Auslöser", "-" * 28])
        H.append(f"<h2 {H2}>Nah am Auslöser</h2>")
        for n in near:
            if not isinstance(n.get("dist"), (int, float)) or not isinstance(n.get("trigger"), (int, float)):
                continue
            line = f"{pct(n['dist'], 1)} unter dem {n['what']}, Auslöser bei {pct(n['trigger'])}"
            if n.get("quality") is not None and n.get("q_n"):
                line += f" · Qualität {n['quality']}/{n['q_n']}"
            T.append(f"{n['ticker']} · {n['name']}: {line}")
            H.append(f'<p {P}><b>{a(link(n["ticker"]), n["ticker"])}</b> · {e(n["name"])}<br>{e(line)}</p>')
        T.append("")

    rules = [(s, rule_text(s)) for s in cand.get("setups", [])]
    rules = [(s, t) for s, t in rules if t]
    if rules:
        T.extend(["Was der Backtest zu den Regeln sagt", "-" * 28])
        H.append(f"<h2 {H2}>Was der Backtest zu den Regeln sagt</h2>")
        for s, t in rules:
            T.extend([f"{s['name']} ({s['verdict_label']}): {t}", ""])
            H.append(f"<p {P}><b>{e(s['name'])}</b> ({e(str(s['verdict_label']))}): {e(t)}</p>")
        warn = ("Der Test kennt nur Firmen, die heute im Index sind. Firmen, die nach einem Absturz aus dem Index fielen oder "
                "untergingen, fehlen. Der gemessene Vorteil ist deshalb zu hoch.")
        bt = cand.get("backtest") or {}
        n_now, n_bt = cand.get("n_stocks"), bt.get("n_tickers")
        if isinstance(n_now, int) and isinstance(n_bt, int) and n_now > 1.5 * n_bt:
            warn += (f" Gesucht wird in {n_now} Aktien weltweit, geprüft wurden die Regeln an {n_bt} Aktien des S&P 500: "
                     "Ob sie an anderen Börsen genauso wirken, hat der Backtest nicht untersucht.")
        if cand.get("min_quality"):
            warn += " Die Schwelle beim Qualitätsscore ist deine Vorgabe. Geprüft wurden die Regeln ohne sie."
        if cand.get("min_mcap_musd"):
            warn += " Der Mindest-Börsenwert ist ebenfalls deine Vorgabe und nicht Teil des Backtests."
        if cand.get("forecast_growth"):
            warn += " Auch das verlangte Wachstum laut Prognose ist deine Vorgabe und wurde nicht im Backtest geprüft."
        T.extend([warn, ""])
        H.append(f"<p {P}>{e(warn)}</p>")

    foot = []
    if isinstance(meta.get("n_new_signals"), int):
        foot.append(f"Im Screener heute: {meta['n_new_signals']} neue Signale bei {meta.get('n_rows', '–')} Aktien.")
    foot.append("Automatische Auswertung öffentlicher Daten, sie kann Fehler enthalten. Keine Anlageberatung.")
    T.extend(foot)
    if url:
        T.extend(["", f"Kandidaten: {url}#ansicht=kandidaten", f"Backtest: {url}#ansicht=backtest"])
        H.append(f'<p style="margin:28px 0 0;">{a(url + "#ansicht=kandidaten", "Kandidaten im Dashboard")} · {a(url + "#ansicht=backtest", "Backtest ansehen")}</p>')
    H.append("".join(f"<p {SMALL}>{e(x)}</p>" for x in foot))
    body = ('<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
            '<meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"></head>'
            '<body style="margin:0;padding:0;"><div style="max-width:600px;margin:0 auto;padding:16px;'
            "font:16px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;\">" + "".join(H) + "</div></body></html>")
    return subject(cand), "\n".join(T).replace(NBSP, " ") + "\n", body


# ─────────────────────────── Versand ───────────────────────────

def configured() -> bool:
    return bool(os.environ.get("SMTP_USER", "").strip() and os.environ.get("SMTP_PASSWORD", "").strip())


def send(subject_line: str, text: str, body_html: str) -> tuple[bool | None, str]:
    """Sendet die Mail. Rückgabe: (True/False/None für »nicht eingerichtet«, kurzer Status ohne Adressen)."""
    if not configured():
        return None, "nicht eingerichtet (Secrets SMTP_USER und SMTP_PASSWORD fehlen)"
    user, password = os.environ["SMTP_USER"].strip(), os.environ["SMTP_PASSWORD"].strip()
    host = os.environ.get("SMTP_HOST", "").strip() or "smtp.gmail.com"
    try:
        port = int(os.environ.get("SMTP_PORT", "").strip() or 465)
    except ValueError:
        return False, "SMTP_PORT ist keine Zahl"
    if host.endswith("gmail.com") or host.endswith("googlemail.com"):
        password = password.replace(" ", "")          # Google zeigt App-Passwörter in Vierergruppen mit Leerzeichen
    to = [x.strip() for x in (os.environ.get("MAIL_TO", "").strip() or user).replace(";", ",").split(",") if x.strip()]
    sender = user if "@" in user else (to[0] if to else user)
    msg = EmailMessage()
    msg["Subject"] = subject_line
    msg["From"] = formataddr(("Aktien-Screener", sender))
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
        return False, "Anmeldung am Mailserver abgelehnt. SMTP_USER und SMTP_PASSWORD prüfen (bei Gmail: App-Passwort)."
    except smtplib.SMTPRecipientsRefused:
        return False, "Der Mailserver lehnt den Empfänger ab. MAIL_TO prüfen."
    except (smtplib.SMTPException, OSError) as exc:      # Meldung des Servers nicht ausgeben: Sie kann Adressen enthalten
        return False, f"Versand fehlgeschlagen ({type(exc).__name__}). SMTP_HOST und SMTP_PORT prüfen."
    return True, "gesendet"


def daily(cand: dict, meta: dict, cfg: dict) -> str:
    """Entscheidet, ob heute eine Mail fällig ist, und sendet sie. Rückgabe: Status für die Zusammenfassung."""
    mode = str((cfg.get("notify") or {}).get("send", "always")).lower()
    if meta.get("demo") or meta.get("partial"):
        return "nicht gesendet (Test- oder Beispiellauf)"
    if mode == "never":
        return "abgeschaltet (notify.send: never)"
    if mode == "new" and not cand.get("n_new"):
        return "nicht gesendet (keine neuen Kandidaten)"
    ok, status = send(*compose(cand, meta, cfg))
    (log.info if ok or ok is None else log.warning)("E-Mail: %s", status)
    return status
