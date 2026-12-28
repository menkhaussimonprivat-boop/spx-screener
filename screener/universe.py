"""Die Aktienliste des Screeners: S&P 500, die Bestände zweier Vanguard-Fonds (FTSE All-World und FTSE Global All Cap) und
eine von Hand gepflegte Ergänzung (data/universe/extra.csv) mit ETFs, Zweitnotierungen und Aktien außerhalb dieser Listen."""
from __future__ import annotations

import io
import logging
import os

import pandas as pd

from .prices import yahoo_symbol

log = logging.getLogger("screener.universe")
COLS = {"Symbol": "symbol", "Security": "name", "GICS Sector": "sector",
        "GICS Sub-Industry": "sub_industry", "CIK": "cik", "Date added": "added"}


def _normalise(df: pd.DataFrame) -> pd.DataFrame:
    df = df.rename(columns=COLS)
    keep = [c for c in COLS.values() if c in df.columns]
    df = df[keep].copy()
    df["symbol"] = df["symbol"].astype(str).str.strip()
    df = df[df["symbol"].str.len() > 0].drop_duplicates("symbol")
    df["ticker"] = df["symbol"].map(yahoo_symbol)
    df["cik"] = pd.to_numeric(df.get("cik"), errors="coerce")
    return df.reset_index(drop=True)


REGIONS = {
    "North America": ["US", "CA"],
    "Europe": ["GB", "FR", "DE", "CH", "NL", "SE", "DK", "ES", "IT", "FI", "NO", "BE", "AT", "IE", "PT", "PL", "GR", "HU", "CZ", "RO", "IS", "LU"],
    "Japan": ["JP"],
    "China and Hong Kong": ["CN", "HK"],
    "Asia-Pacific": ["IN", "KR", "TW", "AU", "SG", "MY", "TH", "ID", "PH", "NZ", "VN", "PK"],
    "Latin America": ["BR", "MX", "CL", "CO"],
    "Middle East and Africa": ["SA", "AE", "QA", "KW", "IL", "TR", "ZA", "EG"],
}
REGION_OF = {c: r for r, cs in REGIONS.items() for c in cs}
COUNTRY = {
    "US": "USA", "CA": "Canada", "GB": "United Kingdom", "FR": "France", "DE": "Germany", "CH": "Switzerland", "NL": "Netherlands",
    "SE": "Sweden", "DK": "Denmark", "ES": "Spain", "IT": "Italy", "FI": "Finland", "NO": "Norway", "BE": "Belgium", "AT": "Austria",
    "IE": "Ireland", "PT": "Portugal", "PL": "Poland", "GR": "Greece", "HU": "Hungary", "CZ": "Czechia", "RO": "Romania", "IS": "Iceland",
    "LU": "Luxembourg", "JP": "Japan", "CN": "China", "HK": "Hong Kong", "IN": "India", "KR": "South Korea", "TW": "Taiwan", "AU": "Australia",
    "SG": "Singapore", "MY": "Malaysia", "TH": "Thailand", "ID": "Indonesia", "PH": "Philippines", "NZ": "New Zealand", "VN": "Vietnam",
    "PK": "Pakistan", "BR": "Brazil", "MX": "Mexico", "CL": "Chile", "CO": "Colombia", "SA": "Saudi Arabia",
    "AE": "United Arab Emirates", "QA": "Qatar", "KW": "Kuwait", "IL": "Israel", "TR": "Turkey", "ZA": "South Africa", "EG": "Egypt",
}
CUR_SYM = {"USD": "$", "EUR": "€", "GBP": "£", "GBp": "p", "GBX": "p", "JPY": "¥"}


def cur_sym(code: str | None, country: str | None = "US") -> str:
    """Zeichen für die geläufigen Währungen, sonst das Kürzel; ohne Angabe gilt für US-Aktien der Dollar."""
    if not code:
        return "$" if (country or "US") == "US" else ""
    return CUR_SYM.get(code, code)


def load_sp500(cfg: dict, offline: bool = False) -> pd.DataFrame:
    """Lädt die aktuelle Liste aus dem öffentlichen Datensatz; bei Fehlern greift die gespeicherte Kopie."""
    uc = cfg["universe"]
    snap = uc["snapshot"]
    if not offline:
        try:
            import requests

            r = requests.get(uc["url"], timeout=30)
            r.raise_for_status()
            df = _normalise(pd.read_csv(io.StringIO(r.text)))
            if len(df) >= 450:
                os.makedirs(os.path.dirname(snap) or ".", exist_ok=True)
                df.to_csv(snap, index=False)
                return df
            log.warning("Liste unplausibel kurz (%d Einträge), nutze gespeicherte Kopie", len(df))
        except Exception as exc:
            log.warning("Liste nicht abrufbar (%s), nutze gespeicherte Kopie", exc)
    df = pd.read_csv(snap)
    if "ticker" not in df.columns:
        df = _normalise(df)
    return df


# Quellen in universe.sources → Kürzel der Fonds in der Spalte »funds« der ETF-Liste (siehe holdings.FUNDS).
FUND_OF_SOURCE = {"etf": "W", "allcap": "A"}


def load_etf(path: str, funds: str = "W") -> pd.DataFrame | None:
    """Die Aktienliste aus den Beständen der Vanguard-Fonds (erzeugt vom Ablauf »Aktienliste«), nur die Titel der
    gewünschten Fonds: W = FTSE All-World UCITS ETF, A = FTSE Global All Cap Index Fund. `funds` behält nur diese
    Kürzel; eine ältere Liste ohne die Spalte stammt allein aus dem All-World-ETF."""
    if not path or not os.path.exists(path):
        return None
    df = pd.read_csv(path, dtype=str, keep_default_na=False)
    if "ticker" not in df.columns or not len(df):
        return None
    if "funds" not in df.columns:
        df["funds"] = "W"
    df["funds"] = ["".join(c for c in str(f or "W") if c in funds) for f in df["funds"]]
    df = df[df["funds"] != ""]
    if not len(df):
        return None
    df["weight"] = pd.to_numeric(df.get("weight"), errors="coerce")
    df["cik"] = pd.to_numeric(df.get("cik"), errors="coerce")
    return df.drop_duplicates("ticker").reset_index(drop=True)


KINDS = ("etf", "line", "stock")


def load_extra(path: str) -> pd.DataFrame:
    """Die von Hand gepflegte Ergänzung, eine Zeile je Kürzel. Spalte `kind`:

    stock = Aktie außerhalb der Listen (`region` = Land), wird gerechnet wie jede andere.
    etf   = ETF oder ETC (`region` und `sector` in Worten, wie sie im Portfolio stehen), nur Kurse.
    line  = zweite Notierung einer Aktie, die schon in den Listen steht (`main` = deren Kürzel), nur Kurse.
    """
    cols = ["ticker", "name", "kind", "sector", "region", "cur", "main"]
    if not path or not os.path.exists(path):
        return pd.DataFrame(columns=cols)
    df = pd.read_csv(path, dtype=str, keep_default_na=False)
    return df[df["kind"].isin(KINDS)][cols].drop_duplicates("ticker").reset_index(drop=True)


def add_stocks(uni: pd.DataFrame, extra: pd.DataFrame) -> pd.DataFrame:
    """Hängt die Aktien der Ergänzung an, Kennbuchstabe X. Steht eine inzwischen in einer der Listen, gilt deren Zeile."""
    new = extra[(extra["kind"] == "stock") & ~extra["ticker"].isin(set(uni["ticker"]))]
    if not len(new):
        return uni
    rows = pd.DataFrame({"symbol": new["ticker"], "name": new["name"], "sector": new["sector"], "sub_industry": "", "cik": float("nan"), "added": "",
                         "ticker": new["ticker"], "country": new["region"], "weight": float("nan"), "isin": "", "idx": "X", "peer": ""})
    return pd.concat([uni, rows[list(uni.columns)]], ignore_index=True)


def peer_groups(sp: pd.DataFrame, in_etf: dict) -> list[str]:
    """Vergleichsgruppe je S&P-500-Aktie, in derselben Einteilung wie die ETF-Titel.

    Die S&P-Liste führt Branchen nach GICS (über 120 feine Gruppen), die ETF-Liste nach ICB (gut 40). Verglichen wird
    über die ganze Liste, also braucht es eine Einteilung für alle: die des ETF. Aktien, die nur im S&P 500 stehen,
    bekommen die Gruppe, in der die meisten Aktien ihrer GICS-Branche liegen; ohne solche Nachbarn bleibt das Feld
    leer, und der Vergleich läuft über den Sektor.
    """
    sub = sp["sub_industry"] if "sub_industry" in sp.columns else pd.Series([""] * len(sp))
    own = [str(getattr(in_etf.get(t), "sub_industry", "") or "") for t in sp["ticker"]]
    votes: dict[str, dict[str, int]] = {}
    for gics, icb in zip(sub, own):
        if icb and isinstance(gics, str) and gics:
            votes.setdefault(gics, {})[icb] = votes.setdefault(gics, {}).get(icb, 0) + 1
    best = {gics: max(sorted(v), key=v.get) for gics, v in votes.items()}
    return [icb or best.get(gics if isinstance(gics, str) else "", "") for gics, icb in zip(sub, own)]


def merge(sp: pd.DataFrame | None, etf: pd.DataFrame | None) -> pd.DataFrame:
    """Vereinigt beide Listen: zuerst die Aktien des S&P 500, dann die übrigen Fondstitel nach Gewicht.

    `idx` nennt die Zugehörigkeit, ein Buchstabe je Liste: S = S&P 500, W = Vanguard FTSE All-World,
    A = Vanguard FTSE Global All Cap (X = nur in der Ergänzung, siehe add_stocks). »SWA« steht also in allen dreien. Das Gewicht einer S&P-Aktie kommt nur aus dem
    All-World-ETF: Gewichte zweier Fonds wären nicht vergleichbar (siehe macro.top10).
    """
    cols = ["symbol", "name", "sector", "sub_industry", "cik", "added", "ticker", "country", "weight", "isin", "idx", "peer"]
    parts = []
    in_etf = {} if etf is None else {r.ticker: r for r in etf.itertuples()}

    def funds(t: str) -> str:
        return str(getattr(in_etf.get(t), "funds", "W") or "W") if t in in_etf else ""

    seen: set[str] = set()
    if sp is not None and len(sp):
        a = sp.copy()
        a["country"] = "US"
        a["weight"] = [getattr(in_etf.get(t), "weight", float("nan")) if "W" in funds(t) else float("nan") for t in a["ticker"]]
        a["isin"] = [getattr(in_etf.get(t), "isin", "") for t in a["ticker"]]
        a["idx"] = ["S" + funds(t) for t in a["ticker"]]
        a["peer"] = peer_groups(a, in_etf)
        parts.append(a)
        seen = set(a["ticker"])
    if etf is not None and len(etf):
        b = etf[~etf["ticker"].isin(seen)].copy()
        b["added"] = ""
        b["idx"] = [str(f or "W") for f in b["funds"]] if "funds" in b.columns else "W"
        b["peer"] = b["sub_industry"] if "sub_industry" in b.columns else ""
        parts.append(b.sort_values("weight", ascending=False, na_position="last"))
    if not parts:
        return pd.DataFrame(columns=cols)
    out = pd.concat(parts, ignore_index=True)
    for c in cols:
        if c not in out.columns:
            out[c] = "" if c not in ("cik", "weight") else float("nan")
    out["cik"] = pd.to_numeric(out["cik"], errors="coerce")
    return out[cols].reset_index(drop=True)


def load(cfg: dict, offline: bool = False) -> pd.DataFrame:
    """Die Aktien, die der Screener rechnet, laut `universe.sources`: sp500 = S&P 500, etf = Bestände des
    FTSE-All-World-ETF, allcap = Bestände des FTSE-Global-All-Cap-Fonds, extra = Aktien der Ergänzung, in beliebiger Kombination."""
    uc = cfg["universe"]
    sources = [str(x).lower() for x in (uc.get("sources") or ["sp500"])]
    funds = "".join(f for s, f in FUND_OF_SOURCE.items() if s in sources)
    sp = load_sp500(cfg, offline) if "sp500" in sources else None
    etf = load_etf(uc.get("etf", ""), funds) if funds else None
    if etf is None and funds:
        log.warning("Die ETF-Aktienliste fehlt noch (%s). Der Lauf nimmt nur den S&P 500.", uc.get("etf"))
        if sp is None:
            sp = load_sp500(cfg, offline)
    uni = merge(sp, etf)
    return add_stocks(uni, load_extra(uc.get("extra", ""))) if "extra" in sources else uni
