"""Kurshistorie aller Indexwerte als eine komprimierte Datei schreiben.

Grundlage für Backtests: Tageskurse (Eröffnung, Hoch, Tief, Schluss, Volumen), Splits und Dividenden
für alle Aktien der Indexliste, dazu der ETF SPY als Vergleich.

    python -m screener.export_prices --out export --start 2005-01-01
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import logging
import os
import sys

import numpy as np
import pandas as pd

from . import prices, sec, universe
from .config import load_config

log = logging.getLogger("screener.export")


def to_arrays(px: dict[str, pd.DataFrame], start: str) -> dict[str, np.ndarray]:
    """Alle Aktien auf eine gemeinsame Datumsachse legen. Fehlende Tage bleiben NaN."""
    t0 = pd.Timestamp(start)
    tickers = sorted(px)
    dates = sorted(set().union(*[set(df.index[df.index >= t0]) for df in px.values()])) if px else []
    pos = {d: i for i, d in enumerate(dates)}
    out: dict[str, np.ndarray] = {
        "dates": np.array([np.datetime64(d, "D") for d in dates], dtype="datetime64[D]"),
        "tickers": np.array(tickers),
    }
    fields = {"Open": "open", "High": "high", "Low": "low", "Close": "close", "Volume": "volume",
              "Stock Splits": "splits", "Dividends": "dividends"}
    mats = {name: np.full((len(dates), len(tickers)), np.nan, dtype=np.float32) for name in fields.values()}
    for j, t in enumerate(tickers):
        df = px[t]
        df = df[df.index >= t0]
        rows = np.fromiter((pos[d] for d in df.index), dtype=np.int64, count=len(df))
        for col, name in fields.items():
            if col in df.columns:
                mats[name][rows, j] = df[col].to_numpy(dtype=np.float32)
    out.update(mats)
    return out


def export_filings(uni: pd.DataFrame, max_years: int, path: str) -> dict[str, int]:
    """Jahresabschlüsse aller Unternehmen als Erstmeldung: der Stand, der am jeweiligen Meldetag bekannt war."""
    import time

    import requests

    from .run import sec_user_agent

    ua, sess, out, stats = sec_user_agent(), requests.Session(), {}, {"ok": 0, "fehler": 0}
    for r in uni.itertuples():
        if pd.isna(r.cik):
            continue
        facts = sec.fetch_companyfacts(int(r.cik), ua, sess)
        if facts:
            out[r.ticker] = sec.extract_annual(facts, max_years=max_years, pick="first")
            stats["ok"] += 1
        else:
            stats["fehler"] += 1
        time.sleep(0.15)
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(out, fh, ensure_ascii=False, separators=(",", ":"))
    log.info("SEC-Erstmeldungen: %d ok, %d Fehler", stats["ok"], stats["fehler"])
    return stats


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Kurshistorie für Backtests exportieren")
    ap.add_argument("--config", default="config.yaml")
    ap.add_argument("--out", default="export")
    ap.add_argument("--start", default="2005-01-01")
    ap.add_argument("--extra", default="SPY", help="zusätzliche Symbole, durch Komma getrennt")
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--sec-years", type=int, default=0, help="zusätzlich die Jahresabschlüsse als Erstmeldung exportieren (0 = nein)")
    args = ap.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s", datefmt="%H:%M:%S")

    cfg = load_config(args.config)
    cfg["prices"]["period"] = "max"
    # Der Backtest läuft auf dem S&P 500: Nur dort gibt es Aufnahmedaten in den Index und Bilanzen mit Meldedatum.
    # Die weltweite Aktienliste des täglichen Laufs bleibt hier außen vor.
    cfg["universe"]["sources"] = ["sp500"]
    uni = universe.load(cfg)
    symbols = list(uni["symbol"])
    if args.limit:
        symbols = symbols[: args.limit]
    symbols += [s.strip().upper() for s in args.extra.split(",") if s.strip()]
    px = prices.download(symbols, cfg)
    missing = sorted(set(symbols) - set(px))
    log.info("Kurse für %d von %d Symbolen", len(px), len(symbols))
    if len(px) < cfg["prices"]["min_coverage"] * len(symbols):
        log.error("Zu wenige Kursdaten, Export abgebrochen")
        return 2

    arrays = to_arrays(px, args.start)
    os.makedirs(args.out, exist_ok=True)
    np.savez_compressed(os.path.join(args.out, "prices.npz"), **arrays)
    uni.to_csv(os.path.join(args.out, "universe.csv"), index=False)
    meta = {
        "generated_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
        "start": str(arrays["dates"][0]) if len(arrays["dates"]) else None,
        "end": str(arrays["dates"][-1]) if len(arrays["dates"]) else None,
        "n_days": int(len(arrays["dates"])), "n_tickers": int(len(arrays["tickers"])), "missing": missing,
    }
    with open(os.path.join(args.out, "meta.json"), "w", encoding="utf-8") as fh:
        json.dump(meta, fh, ensure_ascii=False, indent=1)
    if args.sec_years:
        meta["sec"] = export_filings(uni if not args.limit else uni.head(args.limit), args.sec_years, os.path.join(args.out, "sec_pit.json"))
        with open(os.path.join(args.out, "meta.json"), "w", encoding="utf-8") as fh:
            json.dump(meta, fh, ensure_ascii=False, indent=1)
    size = os.path.getsize(os.path.join(args.out, "prices.npz")) / 1e6
    log.info("Geschrieben: %d Tage × %d Symbole, %.1f MB, %s bis %s", meta["n_days"], meta["n_tickers"], size, meta["start"], meta["end"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
