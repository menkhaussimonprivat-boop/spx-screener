"""Bestände zweier Vanguard-Fonds von der öffentlichen Fondsseite: FTSE All-World UCITS ETF und FTSE Global All Cap Index Fund.

Die Fondsseiten von Vanguard laden die Bestandsliste über eine öffentliche Schnittstelle (GraphQL).
Dieses Modul ruft dieselbe Liste ab: Name, Börsenkürzel, Land, Sektor und Gewicht je Titel.
Beide Fonds bilden Indizes derselben FTSE-Familie ab. Der All-Cap-Fonds hält zusätzlich die Nebenwerte, aber nicht
jeden Titel des All-World (er bildet den Index mit einer Auswahl nach), deshalb zählen die Bestände beider zusammen.
Die Liste erscheint monatlich neu; ein Abruf pro Woche genügt.
"""
from __future__ import annotations

import json
import logging
import time
from typing import Any, Callable

log = logging.getLogger("screener.holdings")

# Je Fonds zwei Anteilsklassen mit denselben Aktien; die zweite springt ein, wenn die erste nicht antwortet.
# Das Kürzel vorn steht in der Aktienliste für die Zugehörigkeit (Spalte »funds«, im Dashboard »idx«).
# Die Reihenfolge zählt: Das Gewicht eines Titels stammt aus dem ersten Fonds, der ihn hält (siehe combine).
FUNDS: dict[str, tuple[str, tuple[str, ...]]] = {
    "W": ("Vanguard FTSE All-World UCITS ETF", ("9679", "9505")),
    "A": ("Vanguard FTSE Global All Cap Index Fund", ("8617", "8618")),
}
PORT_IDS = FUNDS["W"][1]
ENDPOINTS = (
    ("https://www.de.vanguard/gpx/graphql", {"X-Consumer-ID": "de7"}),
    ("https://www.vanguard.co.uk/gpx/graphql", {"X-Consumer-ID": "uk0"}),
    ("https://www.vanguardinvestor.co.uk/gpx/graphql", {"X-Consumer-ID": "uk1"}),
)
FIELDS = ("issuerName", "securityLongDescription", "gicsSectorDescription", "icbSectorDescription",
          "icbIndustryDescription", "marketValuePercentage", "ticker", "securityType", "effectiveDate",
          "bloombergIsoCountry")
EXTRA_FIELDS = ("isin",)                         # fehlt das Feld einmal, läuft der Abruf ohne ISIN weiter
QUERY = """query FundsHoldingsQuery($portIds: [String!], $securityTypes: [String!], $lastItemKey: String) {
  funds(portIds: $portIds) { profile { fundFullName fundCurrency } }
  borHoldings(portIds: $portIds) {
    holdings(limit: 1500, securityTypes: $securityTypes, lastItemKey: $lastItemKey) {
      items { %s }
      totalHoldings
      lastItemKey
    }
  }
}"""
MAX_PAGES = 12
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"


class HoldingsError(RuntimeError):
    pass


def _post(session, url: str, headers: dict, body: dict, timeout: int = 60) -> dict:
    h = {"Content-Type": "application/json", "Accept": "application/json", "User-Agent": UA, **headers}
    last: Exception | None = None
    for attempt in range(3):
        try:
            r = session.post(url, headers=h, data=json.dumps(body), timeout=timeout)
            if r.status_code == 200:
                return r.json()
            last = HoldingsError(f"HTTP {r.status_code}")
            if r.status_code in (400, 401, 403, 404):
                break
        except Exception as exc:                  # Netzwerkfehler: kurz warten, erneut versuchen
            last = exc
        time.sleep(3 * (attempt + 1))
    raise HoldingsError(str(last))


def parse_page(data: dict) -> tuple[list[dict], Any, int, dict]:
    """Zerlegt eine Antwortseite in Titel, Schlüssel der nächsten Seite, Gesamtzahl und Fondsprofil."""
    if not isinstance(data, dict) or data.get("errors") or not isinstance(data.get("data"), dict):
        msg = ""
        if isinstance(data, dict) and data.get("errors"):
            msg = str(data["errors"][0].get("message", ""))[:200]
        raise HoldingsError(f"Antwort mit Fehler: {msg}")
    d = data["data"]
    blocks = d.get("borHoldings") or []
    block = (blocks[0] or {}).get("holdings") if blocks else None
    if not isinstance(block, dict) or not isinstance(block.get("items"), list):
        raise HoldingsError("Bestandsliste fehlt in der Antwort")
    funds = d.get("funds") or []
    profile = ((funds[0] or {}).get("profile") or {}) if funds else {}
    return block["items"], block.get("lastItemKey"), int(block.get("totalHoldings") or 0), profile


def fetch(session=None, port_ids: tuple[str, ...] = PORT_IDS, fields: tuple[str, ...] = FIELDS) -> dict:
    """Lädt alle Bestände. Gibt {"fund", "as_of", "endpoint", "total", "items"} zurück."""
    import requests

    sess = session or requests.Session()
    errors: list[str] = []
    variants = [fields + EXTRA_FIELDS, fields] if fields == FIELDS else [fields]
    for url, headers in ENDPOINTS:
        for port, field_set in [(p, f) for p in port_ids for f in variants]:
            query = QUERY % " ".join(field_set)
            try:
                items: list[dict] = []
                key, total, profile = None, 0, {}
                for _ in range(MAX_PAGES):
                    body = {"operationName": "FundsHoldingsQuery", "query": query,
                            "variables": {"portIds": [port], "lastItemKey": key}}
                    page, key, total, prof = parse_page(_post(sess, url, headers, body))
                    profile = profile or prof
                    items.extend(x for x in page if isinstance(x, dict))
                    if not key or not page:
                        break
                    time.sleep(1.0)
                if len(items) < 1000:
                    raise HoldingsError(f"nur {len(items)} Titel")
                dates = sorted({str(x.get("effectiveDate"))[:10] for x in items if x.get("effectiveDate")})
                return {"fund": profile.get("fundFullName"), "currency": profile.get("fundCurrency"),
                        "as_of": dates[-1] if dates else None, "endpoint": url.split("/")[2], "port_id": port,
                        "total": total, "items": items}
            except HoldingsError as exc:
                errors.append(f"{url.split('/')[2]}/{port}: {exc}")
                log.warning("Bestände nicht abrufbar (%s)", errors[-1])
    raise HoldingsError("; ".join(errors))


def probe_fields(session=None, candidates: tuple[str, ...] = ()) -> dict[str, str]:
    """Prüft, welche weiteren Felder die Schnittstelle kennt (einmalige Erkundung, etwa für die ISIN)."""
    import requests

    sess = session or requests.Session()
    url, headers = ENDPOINTS[0]
    out: dict[str, str] = {}
    q = """query Q($portIds: [String!]) { borHoldings(portIds: $portIds) { holdings(limit: 2) { items { __typename %s } } } }"""
    for name in candidates:
        try:
            data = _post(sess, url, headers, {"query": q % name, "variables": {"portIds": [PORT_IDS[0]]}})
            if data.get("errors"):
                out[name] = "Fehler: " + str(data["errors"][0].get("message", ""))[:160]
            else:
                items = data["data"]["borHoldings"][0]["holdings"]["items"]
                out[name] = "ok: " + json.dumps([{k: v for k, v in it.items()} for it in items[:2]])[:200]
        except Exception as exc:
            out[name] = f"Fehler: {exc}"[:200]
        time.sleep(0.5)
    return out


def normalise(items: list[dict]) -> list[dict]:
    """Einheitliche, schlanke Zeilen. Nur Aktien; Kasse, Terminkontrakte und Bezugsrechte fallen weg."""
    out: list[dict] = []
    for it in items:
        kind = str(it.get("securityType") or "")
        name = str(it.get("issuerName") or it.get("securityLongDescription") or "").strip()
        ticker = str(it.get("ticker") or "").strip()
        try:
            weight = float(it.get("marketValuePercentage"))
        except (TypeError, ValueError):
            weight = float("nan")
        if not name or not kind.upper().startswith("EQ"):
            continue
        out.append({
            "isin": str(it.get("isin") or "").strip().upper(),
            "name": name, "desc": str(it.get("securityLongDescription") or "").strip(), "vg_ticker": ticker,
            "country": str(it.get("bloombergIsoCountry") or "").strip().upper(), "kind": kind,
            "sector": str(it.get("gicsSectorDescription") or "").strip(),
            "icb_industry": str(it.get("icbIndustryDescription") or "").strip(),
            "icb_sector": str(it.get("icbSectorDescription") or "").strip(),
            "weight": weight,
        })
    out.sort(key=lambda r: (-(r["weight"] if r["weight"] == r["weight"] else -1.0), r["name"]))
    return out


def combine(lists: dict[str, list[dict]]) -> list[dict]:
    """Legt die normalisierten Bestände mehrerer Fonds zusammen. `funds` nennt die Fonds, die einen Titel halten.

    Gleich ist ein Titel bei gleichem Schlüssel wie in der Zuordnung (ISIN). Das Gewicht kommt aus dem ersten Fonds
    in `lists`, der ihn hält: So bleiben die Gewichte des All-World-ETF unverändert, auf denen die Makro-Kennzahl der
    zehn größten Firmen beruht. Zwei Zeilen mit derselben ISIN innerhalb eines Fonds bleiben beide stehen, wie bisher;
    die Aktienliste zählt ihre Gewichte später zusammen.
    """
    rows: list[dict] = []
    by_key: dict[str, list[dict]] = {}
    for code, items in lists.items():
        new: dict[str, list[dict]] = {}
        for h in items:
            key = cache_key(h)
            if key in by_key:                     # schon aus einem früheren Fonds bekannt: nur die Zugehörigkeit vermerken
                for r in by_key[key]:
                    if code not in r["funds"]:
                        r["funds"] += code
                continue
            r = {**h, "funds": code}
            rows.append(r)
            new.setdefault(key, []).append(r)
        by_key.update(new)
    rows.sort(key=lambda r: (-(r["weight"] if r["weight"] == r["weight"] else -1.0), r["name"]))
    return rows



# ─────────────────────────── Zuordnung zu Yahoo-Kürzeln ───────────────────────────

class StopLookups(RuntimeError):
    """Yahoo bremst die Suche: für diesen Lauf aufhören, der nächste Lauf macht weiter."""


def yahoo_search(text: str, tries: int = 3) -> list[dict]:
    import yfinance as yf

    last: Exception | None = None
    for attempt in range(tries):
        try:
            s = yf.Search(text, max_results=15, news_count=0, lists_count=0, include_cb=False, recommended=0, raise_errors=True)
            return [dict(q) for q in s.quotes]
        except Exception as exc:
            last = exc
            time.sleep(45 * (attempt + 1) if exc.__class__.__name__ == "YFRateLimitError" else 3 * (attempt + 1))
    raise StopLookups(f"{last.__class__.__name__}: {last}"[:200])


def cache_key(h: dict) -> str:
    return h.get("isin") or f"{h.get('country')}|{h.get('vg_ticker')}|{h.get('name')}"


def _due(old: dict | None, country: str, today: str, retry_days: int) -> bool:
    """Muss dieser Bestand (erneut) gesucht werden?"""
    import datetime as dt

    from . import symbols

    if not old:
        return True
    current = old.get("v") == symbols.VERSION
    if old.get("symbol"):
        # zugeordnet: nur nach einer Regeländerung neu prüfen, wenn bisher bloß die Zweitbörse gefunden wurde
        return not current and country in symbols.DUAL and bool(symbols.home_rank(old["symbol"], country))
    if not current:
        return True
    try:
        return (dt.date.fromisoformat(today) - dt.date.fromisoformat(old.get("checked") or "")).days >= retry_days
    except ValueError:
        return True


def resolve_all(items: list[dict], cache: dict, search=yahoo_search, max_lookups: int = 5000, pause: float = 0.25,
                today: str | None = None, retry_days: int = 21, deadline: float | None = None,
                save: Callable[[], None] | None = None) -> dict[str, int]:
    """Füllt `cache` (Schlüssel: ISIN) mit dem Yahoo-Kürzel je Bestand. Bereits Zugeordnetes bleibt, Offenes wird nach
    `retry_days` Tagen oder nach einer Änderung der Regeln erneut versucht. Bricht ab, wenn Yahoo die Suche bremst.

    Viele neue Titel auf einmal (etwa nach dem Hinzukommen eines Fonds) brauchen mehr Suchen, als in einen Lauf passen.
    Deshalb endet die Suche zur Zeit `deadline` (Sekunden wie time.time()), und `save` sichert den Stand alle 250
    Titel: Bricht der Ablauf trotzdem ab, ist die Arbeit bis dahin nicht verloren. Der nächste Lauf macht weiter."""
    import datetime as dt

    from . import symbols

    today = today or dt.date.today().isoformat()
    stats = {"neu": 0, "offen": 0, "abgebrochen": 0}
    calls = [0]

    def counted(text: str) -> list[dict]:
        calls[0] += 1
        res = search(text)
        if pause:
            time.sleep(pause)
        return res

    for h in items:
        if h.get("kind") in symbols.SKIP_KINDS:
            continue
        key = cache_key(h)
        old = cache.get(key)
        if not _due(old, h.get("country") or (old or {}).get("country") or "", today, retry_days):
            continue
        if calls[0] >= max_lookups or (deadline is not None and time.time() > deadline):
            stats["abgebrochen"] = 1
            break
        avoid = frozenset((old or {}).get("nopx") or [])
        try:
            res = symbols.resolve_one(h, counted, avoid)
        except StopLookups as exc:
            log.warning("Yahoo-Suche gebremst (%s). Der Rest folgt beim nächsten Lauf.", exc)
            stats["abgebrochen"] = 1
            break
        res["checked"] = today
        if avoid:
            res["nopx"] = sorted(avoid)
        if old and old.get("symbol") and not res.get("symbol"):
            res = {**old, "v": symbols.VERSION, "checked": today}       # nichts Besseres gefunden: bisherige Zuordnung behalten
        cache[key] = res
        stats["neu" if res.get("symbol") else "offen"] += 1
        if (stats["neu"] + stats["offen"]) % 250 == 0:
            log.info("Zuordnung: %d neu, %d offen, %d Suchen", stats["neu"], stats["offen"], calls[0])
            if save:
                save()
    stats["suchen"] = calls[0]
    return stats


def price_check(symbols_: list[str], chunk: int = 120, pause: float = 1.5) -> set[str]:
    """Kürzel, für die Yahoo in den letzten Wochen Kurse liefert. Fehlende werden einmal in kleinen Gruppen nachgeprüft."""
    import yfinance as yf

    from .prices import split_frames

    ok: set[str] = set()
    todo = list(symbols_)
    for size in (chunk, 15):
        for i in range(0, len(todo), size):
            part = todo[i:i + size]
            try:
                raw = yf.download(part, period="1mo", interval="1d", auto_adjust=False, group_by="ticker", threads=True, progress=False)
                ok.update(k for k, df in split_frames(raw, part).items() if len(df) >= 3)
            except Exception as exc:
                log.warning("Kursprüfung fehlgeschlagen (%s …): %s", part[0], exc.__class__.__name__)
            time.sleep(pause)
        todo = [x for x in symbols_ if x not in ok]
        if not todo:
            break
    return ok


def info_name(symbol: str) -> str:
    """Firmenname, unter dem Yahoo ein Kürzel führt."""
    import yfinance as yf

    try:
        info = yf.Ticker(symbol).info or {}
    except Exception:
        return ""
    time.sleep(1.0)
    return str(info.get("longName") or info.get("shortName") or "")


def rescue(items: list[dict], cache: dict, priced=price_check, name_of=info_name, limit: int = 150) -> int:
    """Letzter Versuch für offene Bestände: Die Suche von Yahoo kennt manche Kürzel nicht, obwohl es Kurse dafür gibt.
    Ein nach den festen Regeln gebildetes Kürzel gilt, wenn Yahoo Kurse liefert und die Firma dort passend heißt."""
    from . import symbols

    cand: list[tuple[str, dict, list[str]]] = []
    for h in items:
        if h.get("kind") in symbols.SKIP_KINDS:
            continue
        key = cache_key(h)
        res = cache.get(key) or {}
        if res.get("symbol"):
            continue
        g = [x for x in symbols.guesses(h.get("vg_ticker", ""), res.get("country") or h.get("country") or "") if x not in (res.get("nopx") or [])]
        if g:
            cand.append((key, h, g[:2]))
    cand = cand[:limit]
    if not cand:
        return 0
    ok = priced(sorted({x for _, _, g in cand for x in g}))
    found = 0
    for key, h, g in cand:
        for sym in g:
            if sym not in ok:
                continue
            name = name_of(sym)
            sc = symbols.name_score(h["name"], name)
            if sc >= 0.5:
                cache[key] = {**(cache.get(key) or {}), "symbol": sym, "how": "kurs", "yname": name, "score": round(sc, 2), "v": symbols.VERSION}
                found += 1
                break
    return found


def drop_unpriced(cache: dict, priced: set[str]) -> int:
    """Zuordnungen ohne Kurse zurücknehmen und das Kürzel merken, damit die nächste Suche ein anderes wählt."""
    n = 0
    for key, res in cache.items():
        sym = res.get("symbol")
        if sym and sym not in priced:
            res["nopx"] = sorted(set(res.get("nopx") or []) | {sym})
            res["symbol"], res["how"], res["v"] = None, "offen", 0     # v = 0: beim nächsten Durchgang sofort neu suchen
            res["tried"] = [f"Yahoo liefert für {sym} keine Kurse"]
            n += 1
    return n


def sec_ciks(user_agent: str) -> dict[str, int]:
    """Kürzel → SEC-Kennung (CIK) für alle bei der SEC gemeldeten Firmen."""
    import requests

    try:
        r = requests.get("https://www.sec.gov/files/company_tickers.json", headers={"User-Agent": user_agent}, timeout=60)
        r.raise_for_status()
        return {str(v["ticker"]).upper(): int(v["cik_str"]) for v in r.json().values()}
    except Exception as exc:
        log.warning("SEC-Liste nicht abrufbar: %s", exc.__class__.__name__)
        return {}


def _weight_fund(funds: str) -> str:
    """Aus welchem Fonds das Gewicht einer Zeile stammt: dem ersten in FUNDS, der sie hält (siehe combine)."""
    return next((c for c in FUNDS if c in funds), funds[:1])


def _add_line(row: dict, h: dict, w: float) -> None:
    """Weitere Zeile derselben Aktie. Stammt ihr Gewicht aus demselben Fonds wie das der Aktie (zweite Linie,
    Treueaktien), zählt es dazu. Sonst nicht, denn die Gewichte zweier Fonds lassen sich nicht addieren: Dann zählt nur
    die Zugehörigkeit, und das Gewicht des früheren Fonds in FUNDS (des All-World-ETF) hat Vorrang."""
    funds = h.get("funds") or "W"
    mine, theirs = _weight_fund(row["funds"]), _weight_fund(funds)
    order = list(FUNDS)
    if mine == theirs:
        row["weight"] = round(row["weight"] + w, 5)
    elif theirs in order and (mine not in order or order.index(theirs) < order.index(mine)):
        row["weight"] = w
    both = row["funds"] + funds
    row["funds"] = "".join(c for c in FUNDS if c in both) + "".join(sorted({c for c in both if c not in FUNDS}))


def build_universe(items: list[dict], cache: dict, priced: set[str] | None, ciks: dict[str, int]) -> tuple[list[dict], list[dict]]:
    """Fertige Liste (eine Zeile je Yahoo-Kürzel) und die Liste der nicht zugeordneten Bestände."""
    from . import symbols

    rows: dict[str, dict] = {}
    by_name: dict[tuple[str, str], str] = {}
    pending: list[tuple[dict, str]] = []
    for h in items:
        if h.get("kind") in symbols.SKIP_KINDS:
            continue
        res = cache.get(cache_key(h)) or {}
        sym = res.get("symbol")
        w = h["weight"] if h["weight"] == h["weight"] else 0.0
        why = None
        if not sym:
            why = "kein Yahoo-Kürzel: " + "; ".join(res.get("tried") or ["noch nicht gesucht"])
        elif priced is not None and sym not in priced:
            why = f"Yahoo liefert für {sym} keine Kurse"
        if why:
            pending.append((h, why))
            continue
        if sym in rows:                           # zwei Linien derselben Aktie (z. B. Thailand)
            _add_line(rows[sym], h, w)
            continue
        us = symbols.suffix_of(sym) == ""
        name = h["name"]
        if name.startswith("New Issuer") and res.get("yname"):       # Platzhalter von Vanguard für neue Titel
            name = res["yname"]
        rows[sym] = {"ticker": sym, "symbol": symbols.us_display(sym), "name": name, "sector": h["sector"],
                     "sub_industry": h["icb_sector"], "country": res.get("country") or h["country"], "weight": w,
                     "isin": h.get("isin", ""), "kind": h["kind"], "how": res.get("how", ""), "yname": res.get("yname", ""),
                     "score": res.get("score", ""), "cik": ciks.get(sym.upper(), "") if us else "", "funds": h.get("funds") or "W"}
        by_name.setdefault((h["name"], h["country"]), sym)
    open_: list[dict] = []
    for h, why in pending:                        # weitere Linie einer schon zugeordneten Aktie (z. B. Treueaktien in Frankreich)
        sym = by_name.get((h["name"], h["country"]))
        if sym:
            _add_line(rows[sym], h, h["weight"] if h["weight"] == h["weight"] else 0.0)
            continue
        open_.append({"name": h["name"], "country": h["country"], "vg_ticker": h["vg_ticker"], "kind": h["kind"],
                      "weight": h["weight"], "funds": h.get("funds") or "W", "reason": why[:240]})
    return list(rows.values()), open_


UNIVERSE_COLS = ["ticker", "symbol", "name", "sector", "sub_industry", "country", "weight", "isin", "kind", "how", "yname", "score", "cik",
                 "funds"]


def _write_csv(path: str, rows: list[dict], cols: list[str]) -> None:
    import csv

    with open(path + ".tmp", "w", encoding="utf-8", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=cols)
        w.writeheader()
        for r in rows:
            w.writerow({c: r.get(c, "") for c in cols})
    import os

    os.replace(path + ".tmp", path)


def report(items: list[dict], rows: list[dict], open_: list[dict], meta: dict, stats: dict) -> dict:
    """Übersicht für report.json: je Land Titel und Gewicht, gesamt und davon zugeordnet, dazu die Zahlen je Fonds.

    Der Anteil am Fondsgewicht (`weight_share`) gilt für den ersten Fonds (den All-World-ETF), wie vor dem Hinzukommen
    des zweiten. Die Gewichte zweier Fonds lassen sich nicht zusammenzählen; für die übrigen zählen die Titel.
    """
    import collections

    tot = collections.defaultdict(lambda: [0, 0, 0.0, 0.0])        # Land: Titel, zugeordnet, Gewicht, zugeordnetes Gewicht
    from . import symbols

    items = [h for h in items if h.get("kind") not in symbols.SKIP_KINDS]
    for h in items:
        w = h["weight"] if h["weight"] == h["weight"] else 0.0
        tot[h["country"] or "?"][0] += 1
        tot[h["country"] or "?"][2] += w
    for o in open_:
        tot[o["country"] or "?"][1] -= 1
        tot[o["country"] or "?"][3] -= o["weight"] if o["weight"] == o["weight"] else 0.0
    for c, v in tot.items():
        v[1] += v[0]
        v[3] = round(v[3] + v[2], 3)
        v[2] = round(v[2], 3)
    main = next(iter(meta.get("funds") or {}), "W")

    def weight(h: dict) -> float:
        return h["weight"] if main in (h.get("funds") or "W") and h["weight"] == h["weight"] else 0.0

    weight_all = sum(weight(h) for h in items)
    weight_ok = weight_all - sum(weight(o) for o in open_)
    per_fund = {}                                 # je Fonds: Titel, zugeordnete Aktien, offene Titel
    for code, m in (meta.get("funds") or {}).items():
        per_fund[code] = {"fund": m.get("fund"), "as_of": m.get("as_of"),
                          "n_holdings": sum(1 for h in items if code in (h.get("funds") or "W")),
                          "n_symbols": sum(1 for r in rows if code in (r.get("funds") or "W")),
                          "n_open": sum(1 for o in open_ if code in (o.get("funds") or "W"))}
    return {"as_of": meta.get("as_of"), "fund": meta.get("fund"), "funds": per_fund,
            "n_holdings": len(items), "n_symbols": len(rows), "n_open": len(open_),
            "weight_share": round(100.0 * weight_ok / weight_all, 2) if weight_all else None, "lookups": stats,
            "how": dict(collections.Counter(r["how"] for r in rows)),
            "countries": {c: v for c, v in sorted(tot.items(), key=lambda kv: -kv[1][2])},
            "low_score": [{"ticker": r["ticker"], "name": r["name"], "yname": r["yname"], "score": r["score"]} for r in rows
                          if isinstance(r["score"], (int, float)) and r["score"] < 0.34][:150]}


def write(items: list[dict], meta: dict, folder: str) -> None:
    import os

    os.makedirs(folder, exist_ok=True)
    _write_csv(os.path.join(folder, "holdings.csv"), items,
               ["isin", "name", "desc", "vg_ticker", "country", "kind", "sector", "icb_industry", "icb_sector", "weight", "funds"])
    with open(os.path.join(folder, "holdings_meta.json"), "w", encoding="utf-8") as fh:
        json.dump(meta, fh, ensure_ascii=False, indent=1)


def _load(path: str, default: Any) -> Any:
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, json.JSONDecodeError):
        return default


def main(argv: list[str] | None = None) -> int:
    import argparse
    import collections
    import os

    ap = argparse.ArgumentParser(description="Aktienliste aus den Beständen der Vanguard-Fonds aufbauen (FTSE All-World und Global All Cap)")
    ap.add_argument("--out", default="data/universe")
    ap.add_argument("--funds", default="".join(FUNDS), help="Kürzel der Fonds aus FUNDS, z. B. W oder WA")
    ap.add_argument("--max-lookups", type=int, default=6000, help="höchstens so viele Suchen bei Yahoo in diesem Lauf")
    ap.add_argument("--minutes", type=float, default=75.0,
                    help="nach so vielen Minuten endet die Suche bei Yahoo, der Rest folgt im nächsten Lauf (0 = ohne Grenze)")
    ap.add_argument("--no-resolve", action="store_true", help="nur die Bestände laden, keine Kürzel zuordnen")
    ap.add_argument("--no-price-check", action="store_true")
    args = ap.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s", datefmt="%H:%M:%S")
    deadline = time.time() + 60.0 * args.minutes if args.minutes > 0 else None
    err_path = os.path.join(args.out, "holdings_error.json")
    codes = [c for c in FUNDS if c in args.funds.upper()] or ["W"]
    raws: dict[str, dict] = {}
    try:
        for code in codes:
            raws[code] = fetch(port_ids=FUNDS[code][1])
    except HoldingsError as exc:                  # Grund festhalten, damit er ohne Blick ins Protokoll sichtbar ist
        # Fehlt ein Fonds, bleibt die bisherige Liste stehen: Ohne ihn fielen Tausende Aktien heraus.
        os.makedirs(args.out, exist_ok=True)
        with open(err_path, "w", encoding="utf-8") as fh:
            json.dump({"when": time.strftime("%Y-%m-%d %H:%M UTC", time.gmtime()), "fund": FUNDS[code][0], "error": str(exc)[:1500]},
                      fh, ensure_ascii=False, indent=1)
        log.error("Bestände von %s nicht abrufbar: %s", FUNDS[code][0], exc)
        return 1
    if os.path.exists(err_path):
        os.remove(err_path)
    per_fund: dict[str, dict] = {}
    lists: dict[str, list[dict]] = {}
    for code, raw in raws.items():
        lists[code] = normalise(raw["items"])
        m = {k: raw[k] for k in ("fund", "currency", "as_of", "endpoint", "port_id", "total")}
        m.update({"n_items": len(raw["items"]), "n_stocks": len(lists[code]),
                  "kinds": dict(collections.Counter(str(x.get("securityType")) for x in raw["items"])),
                  "with_isin": sum(1 for r in lists[code] if r["isin"]),
                  "weight_sum": round(sum(r["weight"] for r in lists[code] if r["weight"] == r["weight"]), 3)})
        per_fund[code] = m
        log.info("%s, Bestände vom %s: %d Aktien aus %d Positionen, %d mit ISIN", m["fund"], m["as_of"], m["n_stocks"], m["n_items"], m["with_isin"])
    items = combine(lists)
    # Oben die Angaben des ersten Fonds wie bisher (Stand, Name), darunter alle Fonds einzeln.
    meta = {**per_fund[codes[0]], "n_stocks": len(items), "funds": per_fund}
    write(items, meta, args.out)
    log.info("Zusammen: %d Titel", len(items))
    if args.no_resolve:
        return 0

    cache_path = os.path.join(args.out, "symbol_cache.json")
    cache = _load(cache_path, {})

    def save_cache() -> None:
        with open(cache_path, "w", encoding="utf-8") as fh:
            json.dump(cache, fh, ensure_ascii=False, indent=0, sort_keys=True)

    stats = resolve_all(items, cache, max_lookups=args.max_lookups, deadline=deadline, save=save_cache)
    save_cache()
    priced = None
    if not args.no_price_check:
        mapped = sorted({v["symbol"] for v in cache.values() if v.get("symbol")})
        priced = price_check(mapped) if mapped else set()
        if len(priced) < 0.5 * len(mapped):       # Yahoo gebremst: Prüfung ist nicht aussagekräftig, niemanden deshalb streichen
            log.warning("Kursprüfung unvollständig (%d von %d): wird diesmal nicht angewendet", len(priced), len(mapped))
            priced = None
        else:
            stats["ohne_kurse"] = drop_unpriced(cache, priced)
            if stats["ohne_kurse"] and not stats["abgebrochen"]:        # zweiter Durchgang: anderes Kürzel für die ohne Kurse
                again = resolve_all(items, cache, max_lookups=1500, deadline=deadline, save=save_cache)
                stats["zweiter_durchgang"] = again["neu"]
            stats["gerettet"] = rescue(items, cache)
            fresh = sorted({v["symbol"] for v in cache.values() if v.get("symbol")} - priced)
            if fresh:
                priced |= price_check(fresh)
        save_cache()
    mapped = sorted({v["symbol"] for v in cache.values() if v.get("symbol")})
    from .run import sec_user_agent

    rows, open_ = build_universe(items, cache, priced, sec_ciks(sec_user_agent()))
    rep = report(items, rows, open_, meta, stats)
    rep["price_check"] = None if priced is None else {"geprueft": len(mapped), "mit_kursen": len(priced)}
    if len(rows) >= 1500:                         # eine halbe Liste ersetzt die gute nicht
        _write_csv(os.path.join(args.out, "ftse_all_world.csv"), rows, UNIVERSE_COLS)
    else:
        log.warning("Erst %d Titel zugeordnet: Die Aktienliste wird noch nicht geschrieben.", len(rows))
    _write_csv(os.path.join(args.out, "unmapped.csv"), open_, ["name", "country", "vg_ticker", "kind", "weight", "funds", "reason"])
    with open(os.path.join(args.out, "report.json"), "w", encoding="utf-8") as fh:
        json.dump(rep, fh, ensure_ascii=False, indent=1)
    log.info("Aktienliste: %d Kürzel, %d offen, %.1f %% des Fondsgewichts zugeordnet", len(rows), len(open_), rep["weight_share"] or 0.0)
    return 0


if __name__ == "__main__":
    import sys

    sys.exit(main())
