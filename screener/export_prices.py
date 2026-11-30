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

from . import prices, universe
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


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Kurshistorie für Backtests exportieren")
    ap.add_argument("--config", default="config.yaml")
    ap.add_argument("--out", default="export")
    ap.add_argument("--start", default="2005-01-01")
    ap.add_argument("--extra", default="SPY", help="zusätzliche Symbole, durch Komma getrennt")
    ap.add_argument("--limit", type=int, default=0)
    args = ap.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s", datefmt="%H:%M:%S")

    cfg = load_config(args.config)
    cfg["prices"]["period"] = "max"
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
    size = os.path.getsize(os.path.join(args.out, "prices.npz")) / 1e6
    log.info("Geschrieben: %d Tage × %d Symbole, %.1f MB, %s bis %s", meta["n_days"], meta["n_tickers"], size, meta["start"], meta["end"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
