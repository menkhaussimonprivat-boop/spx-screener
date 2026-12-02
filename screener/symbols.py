"""Zuordnung der ETF-Bestände zu Yahoo-Kürzeln.

Vanguard nennt je Titel die ISIN, das Land der Börse und ein Kürzel in Bloomberg-Schreibweise. Yahoo führt
dieselbe Aktie unter eigenem Kürzel mit Börsen-Endung (7203.T, SAP.DE, 0700.HK). Zwei Wege führen dorthin:

1. Suche bei Yahoo nach der ISIN, daraus die Notierung an der Heimatbörse.
2. Findet die Suche nichts: Kürzel nach festen Regeln umschreiben und nur übernehmen, wenn Yahoo unter
   diesem Kürzel eine Firma mit passendem Namen führt.

Was sich so nicht eindeutig zuordnen lässt, bleibt draußen und steht im Bericht.
"""
from __future__ import annotations

import re
import unicodedata
from typing import Any, Callable

# Land der Börse → Endungen bei Yahoo, bevorzugte zuerst. "" = US-Börsen ohne Endung.
SUFFIX: dict[str, list[str]] = {
    "US": [""], "JP": [".T"], "CN": [".SS", ".SZ"], "HK": [".HK"], "IN": [".NS", ".BO"], "KR": [".KS", ".KQ"],
    "TW": [".TW", ".TWO"], "AU": [".AX"], "GB": [".L"], "CA": [".TO", ".NE", ".V"], "TR": [".IS"], "FR": [".PA"],
    "BR": [".SA"], "SA": [".SR"], "DE": [".DE"], "SE": [".ST"], "CH": [".SW"], "IL": [".TA"], "TH": [".BK"],
    "ZA": [".JO"], "SG": [".SI"], "MY": [".KL"], "MX": [".MX"], "ID": [".JK"], "IT": [".MI"], "AE": [".AE", ".AD"],
    "NL": [".AS"], "ES": [".MC"], "CL": [".SN"], "PH": [".PS"], "BE": [".BR"], "DK": [".CO"], "FI": [".HE"],
    "NO": [".OL"], "QA": [".QA"], "AT": [".VI"], "GR": [".AT"], "PL": [".WA"], "NZ": [".NZ"], "KW": [".KW"],
    "CO": [".CL"], "HU": [".BD"], "IS": [".IC"], "IE": [".IR", ".L"], "PT": [".LS"], "RO": [".RO"], "CZ": [".PR"],
    "EG": [".CA"], "VN": [".VN"], "PK": [".KA"], "LU": [".LU"],
}
# Die ersten beiden Zeichen der ISIN nennen das Ausgabeland; hilft, wenn Vanguard kein Börsenland angibt.
SKIP_KINDS = ("EQ.RIGHT", "EQ.WRT")
_STOP = {"inc", "corp", "corporation", "co", "company", "ltd", "limited", "plc", "sa", "ag", "nv", "se", "spa", "ab", "asa",
         "oyj", "as", "bhd", "tbk", "pt", "pjsc", "pcl", "kk", "holdings", "holding", "group", "the", "of", "and", "de",
         "cv", "sab", "class", "a", "b", "c", "publ", "abp", "sgps", "nyrt", "hf", "kscp", "qpsc", "qsc", "psc", "saog",
         "public", "joint", "stock", "ord", "shs", "adr", "gdr", "reit", "trust", "lp", "llc", "cie", "ste", "societe",
         "aktiengesellschaft", "kgaa", "gmbh", "bm", "tas", "ao", "international", "industries", "industrial"}


def suffix_of(symbol: str) -> str:
    """Börsen-Endung eines Yahoo-Kürzels (".T", ".DE"); "" für US-Titel wie AAPL oder BRK-B."""
    m = re.search(r"\.([A-Z]{1,3})$", symbol or "")
    return "." + m.group(1) if m else ""


def home_rank(symbol: str, country: str) -> int | None:
    """Rang der Börse dieses Kürzels unter den Heimatbörsen des Landes; None, wenn es keine Heimatbörse ist."""
    order = SUFFIX.get(country)
    if not order:
        return None
    suf = suffix_of(symbol)
    return order.index(suf) if suf in order else None


def _tokens(name: str) -> set[str]:
    s = unicodedata.normalize("NFKD", str(name or "")).encode("ascii", "ignore").decode("ascii").lower()
    s = s.replace("&", " and ")
    s = re.sub(r"[^a-z0-9]+", " ", s)
    out = set()
    for tok in s.split():
        if tok in _STOP or len(tok) < 2:
            continue
        tok = tok.replace("ae", "a").replace("oe", "o").replace("ue", "u")
        out.add(tok[:5])
    return out


def name_score(a: str, b: str) -> float:
    """Ähnlichkeit zweier Firmennamen von 0 bis 1: Anteil gemeinsamer Namensteile am kürzeren Namen."""
    ta, tb = _tokens(a), _tokens(b)
    if not ta or not tb:
        return 0.0
    return len(ta & tb) / min(len(ta), len(tb))


def guesses(vg_ticker: str, country: str) -> list[str]:
    """Mögliche Yahoo-Kürzel aus dem Bloomberg-Kürzel, wahrscheinlichste zuerst."""
    t = (vg_ticker or "").strip().upper()
    if not t or country not in SUFFIX:
        return []
    t = t.replace("*", "")
    if t.endswith("/F"):                         # Thailand: Linie für Ausländer; Yahoo führt die Hauptlinie
        t = t[:-2]
    t = t.rstrip("/")
    bases = [t.replace("/", "-")]
    if country in ("SE", "DK", "FI", "NO") and re.fullmatch(r"[A-Z]{3,}[ABCR]", t):
        bases.insert(0, t[:-1] + "-" + t[-1])     # INVEB → INVE-B, NOVOB → NOVO-B
    if country == "HK" and t.isdigit():
        bases = [t.zfill(4)]
    if country == "CA":
        if re.search(r"[-/]U$", t):
            bases.insert(0, re.sub(r"[-/]U$", "-UN", t))
        if "/" in t:
            bases.append(t.split("/")[0])
    if country == "US":
        return [b.replace(".", "-") for b in bases]
    sufs = list(SUFFIX[country])
    if country == "CN" and t.isdigit():
        sufs = [".SS"] if t[0] in "69" else [".SZ"]
    out: list[str] = []
    for b in bases:
        for s in sufs:
            if b + s not in out:
                out.append(b + s)
    return out


def pick(quotes: list[dict], country: str) -> dict | None:
    """Wählt aus den Suchtreffern die Notierung an der Heimatbörse; None, wenn keine dabei ist."""
    best, best_rank = None, None
    for q in quotes or []:
        sym = str(q.get("symbol") or "")
        if not sym or str(q.get("quoteType") or "EQUITY").upper() != "EQUITY":
            continue
        rank = home_rank(sym, country)
        if rank is None:
            continue
        if best is None or rank < best_rank:
            best, best_rank = q, rank
    return best


def yahoo_name(q: dict | None) -> str:
    return str((q or {}).get("longname") or (q or {}).get("shortname") or "")


def resolve_one(h: dict, search: Callable[[str], list[dict]]) -> dict[str, Any]:
    """Ordnet einen Bestand zu. `search(text)` liefert die Suchtreffer von Yahoo (Liste von Wörterbüchern)."""
    country = h.get("country") or ""
    isin = (h.get("isin") or "").strip().upper()
    if not country and len(isin) >= 2 and isin[:2] in SUFFIX:
        country = isin[:2]
    tried: list[str] = []
    if isin:
        quotes = search(isin)
        q = pick(quotes, country)
        if q is not None:
            return {"symbol": q["symbol"], "how": "isin", "yname": yahoo_name(q), "score": round(name_score(h["name"], yahoo_name(q)), 2),
                    "country": country}
        tried.append("ISIN: " + (", ".join(str(x.get("symbol")) for x in quotes[:6]) or "kein Treffer"))
    for g in guesses(h.get("vg_ticker", ""), country)[:3]:
        hit = next((x for x in search(g) if str(x.get("symbol") or "").upper() == g), None)
        if hit is None:
            tried.append(g + ": unbekannt")
            continue
        sc = name_score(h["name"], yahoo_name(hit))
        if sc >= 0.5:
            return {"symbol": g, "how": "kuerzel", "yname": yahoo_name(hit), "score": round(sc, 2), "country": country}
        tried.append(f"{g}: anderer Name ({yahoo_name(hit)[:40]})")
    return {"symbol": None, "how": "offen", "tried": tried[:5], "country": country}


def us_display(symbol: str) -> str:
    """Yahoo schreibt Aktienklassen mit Bindestrich (BRK-B), üblich ist der Punkt (BRK.B)."""
    return symbol.replace("-", ".") if suffix_of(symbol) == "" else symbol


def file_key(symbol: str) -> str:
    """Dateiname für die Zeitreihen einer Aktie: nur Zeichen, die in Adressen unproblematisch sind."""
    return re.sub(r"[^A-Za-z0-9.\-]", "_", symbol)[:24]
