"""Makro-Indikatoren zur Marktlage für den Reiter »Makro« des Dashboards, Ergebnis in docs/data/macro.json.

Drei Schichten: Abruf je Quelle (alles ohne API-Schlüssel), Rohstand je Quelle im Ordner data/state/macro und die
Rechnung, die nur aus diesem Rohstand arbeitet. Fällt eine Quelle aus, rechnet der Lauf mit ihrem letzten
gespeicherten Stand weiter und kennzeichnet die betroffenen Werte als »veraltet«. macro.json selbst wird wie
latest.json veröffentlicht, aber nicht gespeichert.

Aufruf ohne den großen Lauf (Anteil über dem 200-Tage-Schnitt und Top-10-Gewicht kommen dann aus dem gespeicherten Stand):
    python -m screener.macro --out /tmp/makro
"""
from __future__ import annotations

import argparse
import datetime as dt
import io
import json
import logging
import math
import os
import re
import sys
import time
import xml.etree.ElementTree as ET
import zipfile
from typing import Any, Callable

import pandas as pd

from . import config as config_mod

log = logging.getLogger("screener.macro")

FRED_CSV = "https://fred.stlouisfed.org/graph/fredgraph.csv?id={}"
FRED_PAGE = "https://fred.stlouisfed.org/series/{}"
SHILLER_CSV = "https://raw.githubusercontent.com/datasets/s-and-p-500/main/data/data.csv"
SHILLER_PAGE = "https://shillerdata.com/"
FINRA_XLSX = "https://www.finra.org/sites/default/files/2021-03/margin-statistics.xlsx"
FINRA_PAGE = "https://www.finra.org/rules-guidance/key-topics/margin-accounts/margin-statistics"

# FRED-Reihen. »d« = Tageswerte: gespeichert wird je Woche nur der letzte, das hält den Rohstand klein.
FRED = {"GDP": "q", "NCBEILQ027S": "q", "M2SL": "m", "SAHMREALTIME": "m", "T10Y2Y": "d", "T10Y3M": "d",
        "BAA10Y": "d", "BAMLH0A0HYM2": "d", "VIXCLS": "d", "DFII10": "d"}

SECTORS = [("XLK", "Technologie"), ("XLC", "Kommunikation"), ("XLY", "Zyklischer Konsum"), ("XLP", "Basiskonsum"),
           ("XLV", "Gesundheit"), ("XLF", "Finanzen"), ("XLI", "Industrie"), ("XLB", "Grundstoffe"), ("XLE", "Energie"),
           ("XLU", "Versorger"), ("XLRE", "Immobilien")]
CYCLICAL, DEFENSIVE = ["XLY", "XLI", "XLF", "XLB"], ["XLP", "XLV", "XLU"]
YAHOO = {"W5000": "^W5000", "RSP": "RSP", "SPY": "SPY", **{s: s for s, _ in SECTORS}}

GROUPS = [("bewertung", "Bewertung"), ("breite", "Breite und Konzentration"), ("sektoren", "Sektoren"),
          ("geld", "Hebel und Geldmenge"), ("zinsen", "Zinsen und Kredit"), ("lage", "Stimmung und Konjunktur")]

BREADTH_DAYS = 200
BREADTH_COVERAGE = 0.6              # an so vielen der Aktien muss ein Tag Werte haben, sonst zählt er nicht
TOP10_MIN_MEMBERS = 400             # so viele S&P-Aktien brauchen ein ETF-Gewicht (der Fonds hält die kleinsten nicht)
PCTL_MIN_POINTS, PCTL_MIN_YEARS = 24, 5.0

Data = dict[str, dict[str, pd.Series]]


# ─────────────────────────── Abruf ───────────────────────────

def _get(url: str, tries: int = 2, timeout: int = 40) -> bytes:
    """Lädt eine Datei. Ohne eigene Kennung: Auf unbekannte User-Agents antwortet FRED gar nicht."""
    import requests

    last: Exception | None = None
    for attempt in range(tries):
        try:
            r = requests.get(url, timeout=timeout)
            r.raise_for_status()
            return r.content
        except Exception as exc:
            last = exc
            if attempt + 1 < tries:
                time.sleep(3)
    raise RuntimeError(f"Abruf fehlgeschlagen ({last.__class__.__name__})")


def _yahoo(symbols: list[str]) -> dict[str, pd.Series]:
    """Dividendenbereinigte Tagesschlüsse, damit Verhältnisse von ETFs die Gesamtrendite vergleichen."""
    import yfinance as yf

    raw = yf.download(symbols, period="max", interval="1d", auto_adjust=False, progress=False, group_by="ticker", threads=True)
    out: dict[str, pd.Series] = {}
    for sym in symbols:
        try:
            s = raw[sym]["Adj Close"].dropna()
        except KeyError:
            continue
        if len(s):
            idx = pd.DatetimeIndex(s.index)
            s.index = (idx.tz_localize(None) if idx.tz is not None else idx).normalize()
            out[sym] = s[s > 0].astype(float)
    return out


def _series(pairs: list[tuple[Any, Any]]) -> pd.Series:
    s = pd.Series({pd.Timestamp(d): float(v) for d, v in pairs}, dtype=float)
    return s.sort_index()


def parse_fred(content: bytes) -> pd.Series:
    """CSV von FRED. Statt der Datei kommt manchmal eine HTML-Seite zur Bot-Abwehr, deshalb zählt der Kopf der Datei."""
    text = content.decode("utf-8", errors="replace")
    if not text.startswith("observation_date,"):
        raise ValueError("Antwort ist keine FRED-Tabelle")
    pairs = []
    for line in text.splitlines()[1:]:
        day, _, val = line.partition(",")
        if val.strip() not in ("", "."):
            pairs.append((day, val))
    if not pairs:
        raise ValueError("FRED-Tabelle ohne Werte")
    return _series(pairs)


def parse_shiller(content: bytes) -> dict[str, pd.Series]:
    """Monatsreihen aus Shillers Daten: CAPE, Verbraucherpreise und 10-jähriger Zins. 0 oder leer heißt »fehlt«."""
    df = pd.read_csv(io.BytesIO(content))
    cols = {"cape": "PE10", "cpi": "Consumer Price Index", "rate": "Long Interest Rate"}
    if "Date" not in df.columns or any(c not in df.columns for c in cols.values()):
        raise ValueError("Spalten in Shillers Daten fehlen")
    df.index = pd.to_datetime(df["Date"])
    out = {}
    for name, col in cols.items():
        s = pd.to_numeric(df[col], errors="coerce").dropna()
        out[name] = s[s > 0]
    if len(out["cape"]) < 100:
        raise ValueError("Shillers Daten sind unplausibel kurz")
    return out


def _xlsx_rows(content: bytes) -> list[list[str]]:
    """Das erste Blatt einer Excel-Datei als Textzellen, ohne Zusatzbibliothek (eine xlsx-Datei ist ein Zip mit XML)."""
    ns = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
    with zipfile.ZipFile(io.BytesIO(content)) as z:
        shared = []
        if "xl/sharedStrings.xml" in z.namelist():
            for si in ET.fromstring(z.read("xl/sharedStrings.xml")).findall("m:si", ns):
                shared.append("".join(t.text or "" for t in si.iter("{%s}t" % ns["m"])))
        sheet = ET.fromstring(z.read("xl/worksheets/sheet1.xml"))
    rows = []
    for row in sheet.iter("{%s}row" % ns["m"]):
        cells: dict[int, str] = {}
        for c in row.findall("m:c", ns):
            col = 0
            for ch in re.match(r"[A-Z]+", c.get("r", "A")).group(0):
                col = col * 26 + ord(ch) - 64
            if c.get("t") == "inlineStr":
                text = "".join(t.text or "" for t in c.iter("{%s}t" % ns["m"]))
            else:
                v = c.find("m:v", ns)
                text = "" if v is None else v.text or ""
                if c.get("t") == "s" and text:
                    text = shared[int(text)]
            cells[col - 1] = text
        rows.append([cells.get(i, "") for i in range(max(cells, default=-1) + 1)])
    return rows


def parse_finra(content: bytes) -> pd.Series:
    """Margin Debt (Debit Balances) in Millionen Dollar je Monatsende."""
    rows = _xlsx_rows(content)
    if not rows or len(rows[0]) < 2 or "Debit Balances" not in rows[0][1]:
        raise ValueError("Aufbau der FINRA-Tabelle hat sich geändert")
    pairs = []
    for row in rows[1:]:
        if len(row) >= 2 and re.fullmatch(r"\d{4}-\d{2}", row[0]) and row[1]:
            pairs.append((pd.Timestamp(row[0] + "-01") + pd.offsets.MonthEnd(0), row[1].replace(",", "")))
    if len(pairs) < 100:
        raise ValueError("FINRA-Tabelle ist unplausibel kurz")
    return _series(pairs)


def weekly(s: pd.Series) -> pd.Series:
    """Je Woche (bis Freitag) der letzte vorhandene Wert, mit seinem eigenen Datum."""
    s = s.dropna()
    return s[~s.index.to_period("W-FRI").duplicated(keep="last")] if len(s) else s


def fetchers() -> dict[str, Callable[[], dict[str, pd.Series]]]:
    """Je Quelle eine Funktion, die ihre Reihen liefert. Yahoo wird einmal für alle Kürzel abgerufen."""
    out: dict[str, Callable[[], dict[str, pd.Series]]] = {}
    for sid, freq in FRED.items():
        def fred(sid: str = sid, freq: str = freq) -> dict[str, pd.Series]:
            s = parse_fred(_get(FRED_CSV.format(sid)))
            return {"value": weekly(s) if freq == "d" else s}
        out["fred_" + sid] = fred
    out["shiller"] = lambda: parse_shiller(_get(SHILLER_CSV))
    out["finra"] = lambda: {"debit": parse_finra(_get(FINRA_XLSX))}
    bulk: dict[str, Any] = {}

    def yahoo(name: str) -> dict[str, pd.Series]:
        if not bulk:
            try:
                bulk["data"] = _yahoo(list(YAHOO.values()))
            except Exception as exc:
                bulk["data"], bulk["error"] = {}, exc.__class__.__name__
        s = bulk["data"].get(YAHOO[name])
        if s is None or not len(s):
            raise RuntimeError("Yahoo lieferte keine Kurse" + (f" ({bulk['error']})" if bulk.get("error") else ""))
        return {"close": weekly(s)}

    for name in YAHOO:
        out["yahoo_" + name] = lambda name=name: yahoo(name)
    return out


# ─────────────────────────── Rohstand ───────────────────────────

def _num(v: float) -> float:
    return float(f"{v:.6g}")


def load_state(folder: str, key: str) -> dict[str, pd.Series]:
    try:
        with open(os.path.join(folder, key + ".json"), encoding="utf-8") as fh:
            raw = json.load(fh)
        return {name: _series(pairs) for name, pairs in raw["series"].items()}
    except (OSError, ValueError, KeyError, TypeError):
        return {}


def save_state(folder: str, key: str, series: dict[str, pd.Series]) -> None:
    """Ein Wertepaar je Zeile: So ändern sich im Repository von Lauf zu Lauf nur die neuen Zeilen."""
    os.makedirs(folder, exist_ok=True)
    blocks = []
    for name, s in series.items():
        lines = ",\n".join(json.dumps([d.strftime("%Y-%m-%d"), _num(v)]) for d, v in s.dropna().items())
        blocks.append(f"{json.dumps(name)}:[\n{lines}\n]")
    path = os.path.join(folder, key + ".json")
    with open(path + ".tmp", "w", encoding="utf-8") as fh:
        fh.write('{"series":{\n' + ",\n".join(blocks) + "\n}}\n")
    os.replace(path + ".tmp", path)


def _check(new: dict[str, pd.Series], old: dict[str, pd.Series]) -> None:
    """Eine deutlich kürzere oder ältere Antwort als der gespeicherte Stand gilt als Ausfall, nicht als neue Wahrheit."""
    if not new or any(not len(s) for s in new.values()):
        raise ValueError("Antwort ohne Werte")
    for name, prev in old.items():
        s = new.get(name)
        if s is None or len(s) < 0.8 * len(prev):
            raise ValueError("Antwort deutlich kürzer als der gespeicherte Stand")
        if s.index[-1] < prev.index[-1] - pd.Timedelta(days=10):
            raise ValueError("Antwort älter als der gespeicherte Stand")


def collect(folder: str, fetch: bool = True) -> tuple[Data, dict[str, str]]:
    """Alle Quellen: frisch abrufen, wo es geht, sonst den gespeicherten Stand nehmen. Zweiter Rückgabewert: Ausfälle."""
    data: Data = {}
    failed: dict[str, str] = {}
    for key, fn in fetchers().items():
        old = load_state(folder, key)
        data[key] = old
        if not fetch:
            continue
        try:
            new = fn()
            _check(new, old)
            save_state(folder, key, new)
            data[key] = new
        except Exception as exc:                 # eine Quelle darf den Lauf nicht stoppen
            failed[key] = str(exc) if isinstance(exc, (ValueError, RuntimeError)) else exc.__class__.__name__
            log.warning("Makro: Quelle %s nicht verfügbar (%s)%s", key, failed[key], ", nehme den letzten Stand" if old else "")
    return data, failed


# ─────────────────────────── eigene Daten ───────────────────────────

def breadth(uni: pd.DataFrame, px: dict[str, pd.DataFrame]) -> dict[str, pd.Series]:
    """Anteil der Aktien über ihrem 200-Tage-Schnitt je Tag, für den S&P 500 und alle Aktien des Screeners.

    Gerechnet mit den heutigen Mitgliedern: Wer früher aus der Liste fiel, fehlt auch in der Vergangenheit.
    """
    idx = dict(zip(uni["ticker"], uni["idx"] if "idx" in uni.columns else ["S"] * len(uni)))
    flags = {}
    for t, df in px.items():
        c = df["Close"].dropna()
        if t in idx and len(c) >= BREADTH_DAYS:
            ma = c.rolling(BREADTH_DAYS).mean()
            flags[t] = (c > ma).astype("float32").where(ma.notna())
    if not flags:
        return {}
    frame = pd.DataFrame(flags).sort_index()
    sp = [t for t in frame.columns if "S" in str(idx[t])]
    if not sp:
        return {}
    # Handelstage laut S&P 500: Feiertage anderer Börsen überbrückt der letzte Stand, höchstens fünf Tage lang.
    days = frame.index[frame[sp].notna().sum(axis=1) >= BREADTH_COVERAGE * len(sp)]
    frame = frame.ffill(limit=5).loc[days]
    out = {}
    for name, cols in (("sp500", sp), ("all", list(frame.columns))):
        valid = frame[cols].notna().sum(axis=1)
        share = (100.0 * frame[cols].sum(axis=1) / valid)[valid >= BREADTH_COVERAGE * len(cols)]
        out[name] = weekly(share.astype(float).round(2))
    return out


def top10(uni: pd.DataFrame) -> dict[str, float]:
    """Gewicht der zehn größten Firmen laut den Beständen des FTSE-All-World-ETF.

    »sp500«: Anteil innerhalb des S&P 500 (die Gewichte seiner Mitglieder auf 100 % gebracht). »world«: Anteil am Fonds.
    Mehrere Aktiengattungen einer Firma (etwa GOOGL und GOOG) zählen zusammen.
    """
    if "weight" not in uni.columns:
        return {}
    df = uni.copy()
    df["weight"] = pd.to_numeric(df["weight"], errors="coerce")
    df = df[df["weight"] > 0]
    if not len(df):
        return {}

    def company(r: Any) -> str:
        cik = getattr(r, "cik", float("nan"))
        return f"cik{int(cik)}" if pd.notna(cik) else str(r.name_).strip().lower()

    df = df.rename(columns={"name": "name_"})
    df["company"] = [company(r) for r in df.itertuples()]
    out: dict[str, float] = {}
    sp = df[df["idx"].astype(str).str.contains("S")]
    if len(sp) >= TOP10_MIN_MEMBERS:
        g = sp.groupby("company")["weight"].sum()
        out["sp500"] = round(float(100.0 * g.nlargest(10).sum() / g.sum()), 2)
    world = df[df["idx"].astype(str).str.contains("W")]
    if len(world) >= 1000:
        out["world"] = round(float(world.groupby("company")["weight"].sum().nlargest(10).sum()), 2)
    return out


def update_own(folder: str, data: Data, uni: pd.DataFrame | None, px: dict[str, pd.DataFrame] | None, etf_as_of: str | None) -> None:
    """Übernimmt die Werte aus den eigenen Daten in den Rohstand. Ohne Kurse (Einzelaufruf) bleibt der alte Stand."""
    data["breite"] = load_state(folder, "breite")
    data["top10"] = load_state(folder, "top10")
    if uni is None:
        return
    if px:
        new = breadth(uni, px)
        if new:
            save_state(folder, "breite", new)
            data["breite"] = new
    shares = top10(uni)
    if shares and etf_as_of:
        # Die Historie wächst mit jedem neuen Bestandsstand des ETF um einen Punkt, rückwirkend gibt es sie nicht.
        hist = dict(data["top10"])
        for name, value in shares.items():
            s = hist.get(name, pd.Series(dtype=float)).copy()
            s.loc[pd.Timestamp(etf_as_of)] = value
            hist[name] = s.sort_index()
        save_state(folder, "top10", hist)
        data["top10"] = hist


# ─────────────────────────── Rechnen ───────────────────────────

class Missing(Exception):
    """Für einen Indikator fehlt eine Quelle ganz (noch nie abgerufen)."""


def _need(data: Data, key: str, name: str = "value") -> pd.Series:
    s = data.get(key, {}).get(name)
    if s is None or not len(s):
        raise Missing(key)
    return s


def percentile(history: pd.Series, value: float) -> int | None:
    """Anteil der früheren Werte, die höchstens so hoch waren wie der heutige. Kurze Historien bekommen keinen."""
    h = history.dropna()
    if len(h) < PCTL_MIN_POINTS or (h.index[-1] - h.index[0]).days < PCTL_MIN_YEARS * 365.25:
        return None
    return int(round(100.0 * float((h <= value).mean())))


def _round(v: Any, digits: int = 4) -> float | None:
    if v is None or not math.isfinite(float(v)):
        return None
    f = float(v)
    return float(round(f)) if abs(f) >= 1000 else round(f, digits)


def chart(title: str, series: list[tuple[str, pd.Series]], unit: str = "", digits: int = 1, log_scale: bool = False,
          sub: str = "", refs: list[tuple[float, str]] | None = None, bounds: tuple[float, float] | None = None) -> dict[str, Any]:
    """Ein Diagramm mit gemeinsamer Zeitachse (Tage seit 1970, wie charts.js sie erwartet)."""
    frame = pd.concat([s.dropna().rename(i) for i, (_, s) in enumerate(series)], axis=1, sort=True).sort_index()
    if len(series) > 1:                              # Reihen mit versetzten Wochentagen: kurze Lücken schließen
        frame = frame.ffill(limit=1)
    epoch = pd.Timestamp("1970-01-01")
    out = {"bounds": list(bounds)} if bounds else {}              # feste Achse, etwa 0 bis 100 bei Anteilen
    return {**out, "title": title, "sub": sub, "unit": unit, "digits": digits, "log": log_scale,
            "t": [int((d - epoch).days) for d in frame.index],
            "series": [{"name": name, "y": [_round(v) for v in frame[i]]} for i, (name, _) in enumerate(series)],
            "refs": [{"y": _round(y), "label": label} for y, label in (refs or []) if _round(y) is not None]}


def _de(v: float, digits: int = 1, signed: bool = False) -> str:
    s = f"{abs(v):,.{digits}f}".replace(",", " ").replace(".", ",").replace(" ", ".")
    sign = "−" if v < 0 and float(f"{abs(v):.{digits}f}") != 0 else "+" if signed and v > 0 else ""
    return sign + s


def _quarter(d: pd.Timestamp) -> str:
    return f"Q{(d.month - 1) // 3 + 1} {d.year}"


def _quarter_end(s: pd.Series) -> pd.Series:
    """FRED datiert Quartale auf ihren ersten Tag; Bestände gelten zum Quartalsende."""
    out = s.copy()
    out.index = out.index + pd.offsets.QuarterEnd(0)
    return out


def _at(s: pd.Series, day: pd.Timestamp, slack: int = 14) -> float:
    """Der letzte Wert bis zu diesem Tag; NaN, wenn der nächste davor mehr als `slack` Tage zurückliegt."""
    sub = s.loc[:day]
    if not len(sub) or (day - sub.index[-1]).days > slack:
        return float("nan")
    return float(sub.iloc[-1])


def market_cap(data: Data, days: pd.DatetimeIndex) -> pd.Series:
    """Börsenwert der US-Aktien (Millionen Dollar) an beliebigen Tagen.

    Letzter amtlicher Quartalswert (Z.1, ohne Finanzfirmen), seither mit dem Wilshire-5000-Index fortgeschrieben.
    """
    equity = _quarter_end(_need(data, "fred_NCBEILQ027S"))
    index = _need(data, "yahoo_W5000", "close")
    out = {}
    for day in days:
        known = equity.loc[:day]
        if not len(known):
            continue
        q_end = known.index[-1]
        if day == q_end:
            out[day] = float(known.iloc[-1])
            continue
        base, now = _at(index, q_end), _at(index, day)
        if math.isfinite(base) and math.isfinite(now):
            out[day] = float(known.iloc[-1]) * now / base
    return pd.Series(out, dtype=float)


def _result(value: float, day: pd.Timestamp, history: pd.Series | None, unit: str, digits: int, **extra: Any) -> dict[str, Any]:
    out = {"value": _round(value), "unit": unit, "digits": digits, "date": day.strftime("%Y-%m-%d"), "freq": "d",
           "pctl": None, "median": None, "since": None}
    if history is not None and len(history.dropna()):
        h = history.dropna()
        out["pctl"] = percentile(h, value)
        out["median"] = _round(h.median()) if out["pctl"] is not None else None
        out["since"] = int(h.index[0].year)
    out.update(extra)
    return out


def _median_ref(s: pd.Series) -> list[tuple[float, str]]:
    return [(float(s.median()), "Median")]


def ind_buffett(data: Data) -> dict[str, Any]:
    equity = _quarter_end(_need(data, "fred_NCBEILQ027S"))          # Millionen
    gdp = _quarter_end(_need(data, "fred_GDP"))                      # Milliarden, aufs Jahr hochgerechnet
    ratio = (100.0 * equity / 1000.0 / gdp).dropna()
    if not len(ratio):
        raise Missing("fred_GDP")
    q_end, official = ratio.index[-1], float(ratio.iloc[-1])
    value, day, estimated = official, q_end, False
    facts = [f"Letzter amtlicher Stand, {_quarter(q_end)}: {_de(official, 0)} %."]
    index = data.get("yahoo_W5000", {}).get("close")
    if index is not None and len(index) and index.index[-1] > q_end:
        base = _at(index, equity.index[-1])
        if math.isfinite(base):
            day, estimated = index.index[-1], True
            value = 100.0 * float(equity.iloc[-1]) * float(index.iloc[-1]) / base / 1000.0 / float(gdp.iloc[-1])
            facts.append(f"Heutiger Wert geschätzt: Börsenwert vom Ende {_quarter(equity.index[-1])}, mit dem Wilshire 5000 fortgeschrieben, "
                         f"geteilt durch das BIP von {_quarter(gdp.index[-1])}.")
    line = ratio.copy()
    if estimated:
        line.loc[day] = value
    return _result(value, day, ratio, "%", 0, estimated=estimated, facts=facts, freq="d" if estimated else "q",
                   charts=[chart("Börsenwert zu BIP", [("Buffett-Indikator", line)], "%", 0, True, "Quartalswerte, logarithmisch",
                                 _median_ref(ratio))],
                   checks=[("Z.1-Börsenwert", equity.index[-1], 200)] + ([("Wilshire 5000", day, 10)] if estimated else []))


def ind_cape(data: Data) -> dict[str, Any]:
    cape = _need(data, "shiller", "cape")
    value, day = float(cape.iloc[-1]), cape.index[-1]
    recent = cape.loc[day - pd.DateOffset(years=30):]
    return _result(value, day, cape, "", 1, freq="m",
                   facts=[f"Median der letzten 30 Jahre: {_de(float(recent.median()))}; dort liegt der heutige Wert im Perzentil {percentile(recent, value)}."],
                   charts=[chart("Shiller-KGV (CAPE)", [("CAPE", cape)], "", 1, True, "Monatswerte, logarithmisch", _median_ref(cape))],
                   checks=[("Shiller-Daten", day, 75)])


def ind_ecy(data: Data) -> dict[str, Any]:
    cape, cpi, rate = (_need(data, "shiller", n) for n in ("cape", "cpi", "rate"))
    before = cpi.copy()
    before.index = before.index + pd.DateOffset(years=10)
    inflation = (cpi / before.reindex(cpi.index)) ** 0.1 - 1.0           # Preisanstieg pro Jahr über zehn Jahre
    ecy = (100.0 / cape - (rate - 100.0 * inflation)).dropna()
    if not len(ecy):
        raise Missing("shiller")
    value, day = float(ecy.iloc[-1]), ecy.index[-1]
    return _result(value, day, ecy, "%", 2, freq="m",
                   facts=[f"Gewinnrendite (1 / CAPE): {_de(100.0 / float(cape.loc[day]), 2)} %, realer 10-Jahres-Zins nach Shiller: "
                          f"{_de(100.0 / float(cape.loc[day]) - value, 2)} %."],
                   charts=[chart("Excess CAPE Yield", [("Risikoprämie", ecy)], "%", 2, False, "Monatswerte",
                                 [(0.0, "null"), (float(ecy.median()), "Median")])],
                   checks=[("Shiller-Daten", day, 75)])


def ind_rsp(data: Data) -> dict[str, Any]:
    rsp, spy = _need(data, "yahoo_RSP", "close"), _need(data, "yahoo_SPY", "close")
    ratio = (rsp / spy).dropna()
    if not len(ratio):
        raise Missing("yahoo_RSP")
    ratio = 100.0 * ratio / float(ratio.iloc[0])
    value, day = float(ratio.iloc[-1]), ratio.index[-1]
    facts = []
    for years, word in ((1, "einem Jahr"), (5, "fünf Jahren")):
        past = _at(ratio, day - pd.DateOffset(years=years))
        if math.isfinite(past):
            facts.append(f"Gleichgewichtet gegen Börsenwert-gewichtet seit {word}: {_de(100.0 * (value / past - 1.0), 1, True)} %.")
    return _result(value, day, ratio, "", 1, facts=facts,
                   charts=[chart("Gleichgewichtet zu Börsenwert-gewichtet (RSP / SPY)", [("RSP / SPY", ratio)], "", 1, False,
                                 "Start = 100, mit Dividenden", _median_ref(ratio))],
                   checks=[("RSP und SPY", day, 10)])


def ind_breadth(data: Data) -> dict[str, Any]:
    sp = _need(data, "breite", "sp500")
    value, day = float(sp.iloc[-1]), sp.index[-1]
    series = [("S&P 500", sp)]
    facts = []
    every = data["breite"].get("all")
    if every is not None and len(every):
        series.append(("alle Aktien des Screeners", every))
        facts.append(f"Alle Aktien des Screeners: {_de(float(every.iloc[-1]), 0)} %.")
    return _result(value, day, sp, "%", 0, facts=facts,
                   charts=[chart("Aktien über ihrem 200-Tage-Schnitt", series, "%", 0, False, "Wochenwerte, heutige Mitglieder",
                                 [(50.0, "Hälfte")], bounds=(0.0, 100.0))],
                   checks=[("eigene Kursdaten", day, 10)])


def ind_top10(data: Data) -> dict[str, Any]:
    hist = data.get("top10", {})
    sp = hist.get("sp500")
    if sp is None or not len(sp):
        raise Missing("top10")
    value, day = float(sp.iloc[-1]), sp.index[-1]
    series = [("S&P 500", sp)]
    facts = [f"Stand der ETF-Bestände: {day.strftime('%d.%m.%Y')}."]
    world = hist.get("world")
    if world is not None and len(world):
        series.append(("FTSE All-World", world))
        facts.append(f"Anteil der zehn größten Firmen am FTSE All-World: {_de(float(world.iloc[-1]))} %.")
    charts = []
    if len(sp) >= 2:
        charts.append(chart("Gewicht der zehn größten Firmen", series, "%", 1, False, "je Stand der ETF-Bestände"))
    else:
        facts.append("Die Historie beginnt mit diesem Stand; ein Diagramm erscheint ab dem zweiten.")
    return _result(value, day, sp, "%", 1, facts=facts, charts=charts, checks=[("ETF-Bestände", day, 100)])


def _basket(data: Data, symbols: list[str]) -> pd.Series:
    """Gleichgewichteter Korb, wöchentlich auf gleiche Anteile zurückgesetzt."""
    frame = pd.concat([_need(data, "yahoo_" + s, "close").rename(s) for s in symbols], axis=1, sort=True).sort_index().ffill(limit=1).dropna()
    return (1.0 + frame.pct_change().mean(axis=1).fillna(0.0)).cumprod()


def _relative(a: pd.Series, b: pd.Series) -> pd.Series:
    r = (a / b).dropna()
    return 100.0 * r / float(r.iloc[0]) if len(r) else r


def _change(s: pd.Series, offset: pd.DateOffset) -> float:
    past = _at(s, s.index[-1] - offset)
    return 100.0 * (float(s.iloc[-1]) / past - 1.0) if math.isfinite(past) else float("nan")


def ind_sectors(data: Data) -> dict[str, Any]:
    spy = _need(data, "yahoo_SPY", "close")
    cyc = _relative(_basket(data, CYCLICAL), _basket(data, DEFENSIVE))
    past = cyc.reindex(cyc.index - pd.DateOffset(years=1), method="ffill")
    yearly = pd.Series(100.0 * (cyc.values / past.values - 1.0), index=cyc.index).dropna()
    if not len(yearly):
        raise Missing("yahoo_XLY")
    value, day = float(yearly.iloc[-1]), cyc.index[-1]

    spans = [("1 Monat", pd.DateOffset(months=1)), ("3 Monate", pd.DateOffset(months=3)), ("1 Jahr", pd.DateOffset(years=1)),
             ("5 Jahre", pd.DateOffset(years=5))]
    rows, small = [], []
    for sym, name in SECTORS:
        s = data.get("yahoo_" + sym, {}).get("close")
        if s is None or not len(s):
            continue
        rel = _relative(s, spy)
        if not len(rel):
            continue
        rows.append([name, sym] + [_round(_change(rel, off), 2) for _, off in spans])
        small.append(chart(name, [(f"{sym} / SPY", rel)], "", 0, True, "gegen den S&P 500, Start = 100"))
    rows.sort(key=lambda r: -(r[4] if r[4] is not None else -1e9))

    main = [chart("Zyklische gegen defensive Sektoren", [("zyklisch / defensiv", cyc)], "", 0, True,
                  "Konsum, Industrie, Finanzen, Grundstoffe gegen Basiskonsum, Gesundheit, Versorger; Start = 100", _median_ref(cyc))]
    tech, health = data.get("yahoo_XLK", {}).get("close"), data.get("yahoo_XLV", {}).get("close")
    if tech is not None and health is not None:
        main.append(chart("Technologie gegen Gesundheit", [("XLK / XLV", _relative(tech, health))], "", 0, True, "Start = 100"))
    return _result(value, day, yearly, "%", 1, signed=True, facts=[], charts=main, small=small,
                   table={"cols": ["Sektor", "ETF"] + [n for n, _ in spans], "rows": rows,
                          "note": "Mehr (+) oder weniger (−) als der S&P 500 im selben Zeitraum, in Prozent."},
                   checks=[("Sektor-ETFs", day, 10)])


def ind_margin(data: Data) -> dict[str, Any]:
    debit = _need(data, "finra", "debit")                     # Millionen Dollar je Monatsende
    cap = market_cap(data, debit.index)
    ratio = (100.0 * debit / cap).dropna()
    if not len(ratio):
        raise Missing("yahoo_W5000")
    value, day = float(ratio.iloc[-1]), ratio.index[-1]
    absolute = debit / 1000.0                                  # Milliarden
    yearly = (100.0 * (debit / debit.shift(12) - 1.0)).dropna()
    facts = [f"Margin Debt: {_de(float(absolute.iloc[-1]), 0)} Mrd. Dollar" +
             (f", {_de(float(yearly.iloc[-1]), 1, True)} % zum Vorjahr." if len(yearly) else ".")]
    return _result(value, day, ratio, "%", 2, freq="m", facts=facts,
                   charts=[chart("Margin Debt zum Börsenwert", [("Anteil", ratio)], "%", 2, False, "Monatswerte", _median_ref(ratio)),
                           chart("Margin Debt in Milliarden Dollar", [("Margin Debt", absolute)], "Mrd.", 0, True, "Monatswerte, logarithmisch"),
                           chart("Margin Debt zum Vorjahr", [("Veränderung", yearly)], "%", 0, False, "", [(0.0, "null")])],
                   checks=[("FINRA", debit.index[-1], 75), ("Z.1-Börsenwert", _quarter_end(_need(data, "fred_NCBEILQ027S")).index[-1], 200)])


def ind_m2(data: Data) -> dict[str, Any]:
    m2 = _need(data, "fred_M2SL")
    before = m2.copy()
    before.index = before.index + pd.DateOffset(years=1)
    yoy = (100.0 * (m2 / before.reindex(m2.index) - 1.0)).dropna()
    value, day = float(yoy.iloc[-1]), yoy.index[-1]
    return _result(value, day, yoy, "%", 1, freq="m", signed=True,
                   facts=[f"Stand: {_de(float(m2.iloc[-1]) / 1000.0, 2)} Bio. Dollar."],
                   charts=[chart("M2: Wachstum zum Vorjahr", [("M2 zum Vorjahr", yoy)], "%", 1, False, "Monatswerte",
                                 [(0.0, "null"), (float(yoy.median()), "Median")]),
                           chart("M2: Stand in Milliarden Dollar", [("M2", m2)], "Mrd.", 0, True, "saisonbereinigt, logarithmisch")],
                   checks=[("M2", day, 100)])


def ind_curve(data: Data) -> dict[str, Any]:
    short, mid = _need(data, "fred_T10Y3M"), _need(data, "fred_T10Y2Y")
    value, day = float(short.iloc[-1]), short.index[-1]
    word = "invertiert: kurze Zinsen über den langen" if value < 0 else "flach" if value < 0.5 else "normal: lange Zinsen über den kurzen"
    return _result(value, day, short, "Pkt.", 2, signed=True, word=word,
                   facts=[f"10 Jahre minus 2 Jahre: {_de(float(mid.iloc[-1]), 2, True)} Prozentpunkte."],
                   charts=[chart("Zinsabstand US-Staatsanleihen", [("10 J − 3 M", short), ("10 J − 2 J", mid)], "Pkt.", 2, False,
                                 "Wochenwerte in Prozentpunkten", [(0.0, "invertiert darunter")])],
                   checks=[("Zinsabstände", day, 10)])


def _simple(key: str, title: str, name: str, unit: str, digits: int, log_scale: bool = False) -> Callable[[Data], dict[str, Any]]:
    """Indikator, der genau eine FRED-Reihe zeigt."""
    def build(data: Data) -> dict[str, Any]:
        s = _need(data, "fred_" + key)
        value, day = float(s.iloc[-1]), s.index[-1]
        return _result(value, day, s, unit, digits, facts=[],
                       charts=[chart(title, [(name, s)], unit, digits, log_scale, "Wochenwerte" + (", logarithmisch" if log_scale else ""),
                                     _median_ref(s))],
                       checks=[(name, day, 10)])
    return build


def ind_credit(data: Data) -> dict[str, Any]:
    out = _simple("BAA10Y", "Aufschlag für Baa-Anleihen", "Baa − 10 J", "Pkt.", 2)(data)
    high = data.get("fred_BAMLH0A0HYM2", {}).get("value")
    if high is not None and len(high):
        out["facts"].append(f"Hochzinsanleihen (ICE BofA US High Yield): {_de(float(high.iloc[-1]), 2)} Prozentpunkte. "
                            "FRED zeigt davon nur die letzten Jahre, deshalb ohne Perzentil.")
        out["charts"].append(chart("Aufschlag für Hochzinsanleihen", [("High Yield", high)], "Pkt.", 2, False, "nur die letzten Jahre"))
    return out


def ind_sahm(data: Data) -> dict[str, Any]:
    s = _need(data, "fred_SAHMREALTIME")
    value, day = float(s.iloc[-1]), s.index[-1]
    return _result(value, day, None, "Pkt.", 2, freq="m", since=int(s.index[0].year), facts=["Schwelle der Regel: 0,50 Prozentpunkte."],
                   word="Schwelle von 0,5 erreicht" if value >= 0.5 else "unter der Schwelle von 0,5",
                   charts=[chart("Sahm-Regel", [("Sahm-Wert", s)], "Pkt.", 2, False, "Echtzeit-Werte je Monat", [(0.5, "Schwelle 0,5")])],
                   checks=[("Sahm-Regel", day, 80)])


def _src(name: str, url: str) -> dict[str, str]:
    return {"name": name, "url": url}


def _fred_src(*ids: str) -> list[dict[str, str]]:
    return [_src("FRED " + i, FRED_PAGE.format(i)) for i in ids]


_W5000 = _src("Yahoo Finance ^W5000", "https://finance.yahoo.com/quote/%5EW5000")
_SHILLER = [_src("Robert Shiller", SHILLER_PAGE), _src("CSV-Spiegel datasets/s-and-p-500", "https://github.com/datasets/s-and-p-500")]

# Schlüssel, Gruppe, Name, Rechnung, Rohquellen, Quellenangabe. Zu jedem Schlüssel gehört der Glossar-Eintrag mk_<Schlüssel>.
INDICATORS: list[tuple[str, str, str, Callable[[Data], dict[str, Any]], list[str], list[dict[str, str]]]] = [
    ("buffett", "bewertung", "Buffett-Indikator", ind_buffett, ["fred_NCBEILQ027S", "fred_GDP", "yahoo_W5000"], _fred_src("NCBEILQ027S", "GDP") + [_W5000]),
    ("cape", "bewertung", "Shiller-KGV (CAPE)", ind_cape, ["shiller"], _SHILLER),
    ("ecy", "bewertung", "Aktien-Risikoprämie (ECY)", ind_ecy, ["shiller"], _SHILLER),
    ("rsp", "breite", "Gleich- zu Börsenwert-gewichtet", ind_rsp, ["yahoo_RSP", "yahoo_SPY"],
     [_src("Yahoo Finance RSP", "https://finance.yahoo.com/quote/RSP"), _src("SPY", "https://finance.yahoo.com/quote/SPY")]),
    ("breadth", "breite", "Aktien über dem 200-Tage-Schnitt", ind_breadth, [], [_src("eigene Kursdaten (Yahoo Finance)", "https://finance.yahoo.com/")]),
    ("top10", "breite", "Gewicht der 10 größten Firmen", ind_top10, [],
     [_src("Bestände des Vanguard FTSE All-World UCITS ETF", "https://www.vanguard.co.uk/professional/product/etf/equity/9679/ftse-all-world-ucits-etf-usd-accumulating")]),
    ("sectors", "sektoren", "Zyklische gegen defensive Sektoren", ind_sectors, ["yahoo_" + s for s, _ in SECTORS] + ["yahoo_SPY"],
     [_src("Yahoo Finance, Select Sector SPDR ETFs", "https://www.ssga.com/us/en/intermediary/capabilities/equities/sector-investing/select-sector-etfs")]),
    ("margin", "geld", "Margin Debt zum Börsenwert", ind_margin, ["finra", "fred_NCBEILQ027S", "yahoo_W5000"],
     [_src("FINRA Margin Statistics", FINRA_PAGE)] + _fred_src("NCBEILQ027S") + [_W5000]),
    ("m2", "geld", "Geldmenge M2 zum Vorjahr", ind_m2, ["fred_M2SL"], _fred_src("M2SL")),
    ("curve", "zinsen", "Zinskurve (10 J − 3 M)", ind_curve, ["fred_T10Y3M", "fred_T10Y2Y"], _fred_src("T10Y3M", "T10Y2Y")),
    ("real", "zinsen", "Realzins 10 Jahre", _simple("DFII10", "Rendite inflationsgeschützter Staatsanleihen", "TIPS 10 J", "%", 2), ["fred_DFII10"], _fred_src("DFII10")),
    ("credit", "zinsen", "Kreditaufschlag (Baa)", ind_credit, ["fred_BAA10Y", "fred_BAMLH0A0HYM2"], _fred_src("BAA10Y", "BAMLH0A0HYM2")),
    ("vix", "lage", "VIX", _simple("VIXCLS", "VIX: erwartete Schwankung des S&P 500", "VIX", "", 1, True), ["fred_VIXCLS"], _fred_src("VIXCLS")),
    ("sahm", "lage", "Sahm-Regel", ind_sahm, ["fred_SAHMREALTIME"], _fred_src("SAHMREALTIME")),
]


def compute(data: Data, failed: dict[str, str], today: dt.date | None = None) -> list[dict[str, Any]]:
    """Alle Indikatoren aus dem Rohstand. Ein Fehler bei einem lässt die anderen unberührt."""
    today = today or dt.date.today()
    out = []
    for key, group, name, build, needs, source in INDICATORS:
        item: dict[str, Any] = {"key": key, "group": group, "name": name, "sources": source, "stale": False, "note": None}
        try:
            res = build(data)
        except Missing:
            item.update({"value": None, "note": "Noch keine Daten: Die Quelle war bisher nicht erreichbar."
                         if needs else "Noch keine Daten: Sie entstehen beim nächsten vollen Lauf."})
            out.append(item)
            continue
        except Exception:
            log.exception("Makro: %s ließ sich nicht berechnen", key)
            item.update({"value": None, "note": "Berechnung in diesem Lauf fehlgeschlagen."})
            out.append(item)
            continue
        reasons = []
        broken = [s for s in needs if s in failed]
        if broken:
            reasons.append("Abruf in diesem Lauf fehlgeschlagen (" + ", ".join(s.split("_", 1)[-1] for s in broken) + "), gezeigt wird der letzte Stand")
        old = [f"{label} vom {day.strftime('%d.%m.%Y')}" for label, day, max_days in res.pop("checks", []) if (today - day.date()).days > max_days]
        if old:
            reasons.append("ungewöhnlich alt: " + ", ".join(old))
        if reasons:
            item["stale"], item["note"] = True, "; ".join(reasons) + "."
        item.update(res)
        out.append(item)
    return out


# ─────────────────────────── Ablauf ───────────────────────────

def run(cfg: dict, uni: pd.DataFrame | None = None, px: dict[str, pd.DataFrame] | None = None, *, out: str, state: str,
        fetch: bool = True) -> dict[str, Any]:
    """Holt die Quellen, rechnet und schreibt <out>/macro.json. Gibt eine Kurzfassung für das Protokoll zurück."""
    data, failed = collect(state, fetch)
    etf = cfg.get("universe", {}).get("etf", "")
    as_of = None
    if etf:
        try:
            with open(os.path.join(os.path.dirname(etf), "report.json"), encoding="utf-8") as fh:
                as_of = json.load(fh).get("as_of")
        except (OSError, ValueError):
            pass
    try:
        update_own(state, data, uni, px, as_of)
    except Exception:
        log.exception("Makro: Werte aus den eigenen Daten fehlgeschlagen")
    indicators = compute(data, failed)
    result = {"v": 1, "generated_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
              "groups": [list(g) for g in GROUPS], "indicators": indicators}
    os.makedirs(out, exist_ok=True)
    path = os.path.join(out, "macro.json")
    with open(path + ".tmp", "w", encoding="utf-8") as fh:
        json.dump(result, fh, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    os.replace(path + ".tmp", path)
    return {"n": len(indicators), "ok": sum(1 for i in indicators if i["value"] is not None),
            "stale": [i["key"] for i in indicators if i["stale"]], "missing": [i["key"] for i in indicators if i["value"] is None],
            "failed": sorted(failed)}


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Makro-Indikatoren")
    ap.add_argument("--config", default="config.yaml")
    ap.add_argument("--out", default="", help="Ausgabeordner (Standard: docs/data)")
    ap.add_argument("--no-fetch", action="store_true", help="nur mit dem gespeicherten Rohstand rechnen")
    args = ap.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s", datefmt="%H:%M:%S")
    cfg = config_mod.load_config(args.config)

    from .run import state_dir

    # Mit eigenem Ausgabeordner bleibt auch der Rohstand dort: So ändert ein Probelauf nichts im Repository.
    state = os.path.join(args.out, "state") if args.out else os.path.join(state_dir(cfg), "macro")
    res = run(cfg, out=args.out or cfg["output"]["dir"], state=state, fetch=not args.no_fetch)
    log.info("Makro: %d von %d Indikatoren, veraltet: %s, ohne Daten: %s", res["ok"], res["n"],
             ", ".join(res["stale"]) or "keine", ", ".join(res["missing"]) or "keine")
    return 0


if __name__ == "__main__":
    sys.exit(main())
