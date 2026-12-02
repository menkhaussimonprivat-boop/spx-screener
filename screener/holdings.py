"""Bestände des Vanguard FTSE All-World UCITS ETF von der öffentlichen Fondsseite.

Die Fondsseiten von Vanguard laden die Bestandsliste über eine öffentliche Schnittstelle (GraphQL).
Dieses Modul ruft dieselbe Liste ab: Name, Börsenkürzel, Land, Sektor und Gewicht je Titel.
Die Liste erscheint monatlich neu; ein Abruf pro Woche genügt.
"""
from __future__ import annotations

import json
import logging
import time
from typing import Any

log = logging.getLogger("screener.holdings")

# Beide Anteilsklassen (ausschüttend VWRL, thesaurierend VWCE) halten dieselben Aktien.
PORT_IDS = ("9679", "9505")
ENDPOINTS = (
    ("https://www.de.vanguard/gpx/graphql", {"X-Consumer-ID": "de7"}),
    ("https://www.vanguard.co.uk/gpx/graphql", {"X-Consumer-ID": "uk0"}),
    ("https://www.vanguardinvestor.co.uk/gpx/graphql", {"X-Consumer-ID": "uk1"}),
)
FIELDS = ("issuerName", "securityLongDescription", "gicsSectorDescription", "icbSectorDescription",
          "icbIndustryDescription", "marketValuePercentage", "ticker", "securityType", "effectiveDate",
          "bloombergIsoCountry")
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
    query = QUERY % " ".join(fields)
    errors: list[str] = []
    for url, headers in ENDPOINTS:
        for port in port_ids:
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
            "name": name, "desc": str(it.get("securityLongDescription") or "").strip(), "vg_ticker": ticker,
            "country": str(it.get("bloombergIsoCountry") or "").strip().upper(), "kind": kind,
            "sector": str(it.get("gicsSectorDescription") or "").strip(),
            "icb_industry": str(it.get("icbIndustryDescription") or "").strip(),
            "icb_sector": str(it.get("icbSectorDescription") or "").strip(),
            "weight": weight,
        })
    out.sort(key=lambda r: (-(r["weight"] if r["weight"] == r["weight"] else -1.0), r["name"]))
    return out


def write(items: list[dict], meta: dict, folder: str) -> None:
    import csv
    import os

    os.makedirs(folder, exist_ok=True)
    cols = ["name", "desc", "vg_ticker", "country", "kind", "sector", "icb_industry", "icb_sector", "weight"]
    with open(os.path.join(folder, "holdings.csv"), "w", encoding="utf-8", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=cols)
        w.writeheader()
        for r in items:
            w.writerow({c: r.get(c, "") for c in cols})
    with open(os.path.join(folder, "holdings_meta.json"), "w", encoding="utf-8") as fh:
        json.dump(meta, fh, ensure_ascii=False, indent=1)


def main(argv: list[str] | None = None) -> int:
    import argparse
    import collections

    ap = argparse.ArgumentParser(description="Bestände des Vanguard FTSE All-World UCITS ETF laden")
    ap.add_argument("--out", default="data/universe")
    ap.add_argument("--probe", default="", help="weitere Feldnamen testen, durch Komma getrennt")
    args = ap.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s", datefmt="%H:%M:%S")
    import os

    err_path = os.path.join(args.out, "holdings_error.json")
    try:
        raw = fetch()
    except HoldingsError as exc:                  # Grund festhalten, damit er ohne Blick ins Protokoll sichtbar ist
        os.makedirs(args.out, exist_ok=True)
        with open(err_path, "w", encoding="utf-8") as fh:
            json.dump({"when": time.strftime("%Y-%m-%d %H:%M UTC", time.gmtime()), "error": str(exc)[:1500]}, fh, ensure_ascii=False, indent=1)
        log.error("Bestände nicht abrufbar: %s", exc)
        return 1
    if os.path.exists(err_path):
        os.remove(err_path)
    items = normalise(raw["items"])
    kinds = collections.Counter(str(x.get("securityType")) for x in raw["items"])
    meta = {k: raw[k] for k in ("fund", "currency", "as_of", "endpoint", "port_id", "total")}
    meta.update({"n_items": len(raw["items"]), "n_stocks": len(items), "kinds": dict(kinds),
                 "countries": dict(collections.Counter(r["country"] for r in items).most_common()),
                 "weight_sum": round(sum(r["weight"] for r in items if r["weight"] == r["weight"]), 3)})
    if args.probe:
        meta["probe"] = probe_fields(candidates=tuple(x.strip() for x in args.probe.split(",") if x.strip()))
    write(items, meta, args.out)
    log.info("Bestände vom %s: %d Aktien aus %d Positionen", meta["as_of"], len(items), meta["n_items"])
    return 0


if __name__ == "__main__":
    import sys

    sys.exit(main())
