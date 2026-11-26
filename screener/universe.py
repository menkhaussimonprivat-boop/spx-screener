"""Liste der S&P-500-Aktien mit Sektor und SEC-Kennung (CIK)."""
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


def load(cfg: dict, offline: bool = False) -> pd.DataFrame:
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
