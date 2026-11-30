"""Hauptlauf des Screeners: Daten holen, rechnen, Ergebnis für das Dashboard schreiben.

Aufruf:
    python -m screener.run                 voller Lauf über alle S&P-500-Aktien
    python -m screener.run --limit 20      nur die ersten 20 Aktien (zum Testen)
    python -m screener.run --tickers AAPL,MSFT
    python -m screener.run --demo          erfundene Beispieldaten, kein Internet nötig
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import logging
import math
import os
import re
import sys
import time
from typing import Any

import numpy as np
import pandas as pd

from . import config as config_mod
from . import estimates, fundamentals, prices, sec, signals, universe

log = logging.getLogger("screener")
VERSION = "1.0"

BASE_COLS = ["ticker", "name", "sector", "price", "date", "n_sig", "signals", "quality", "q_n", "fv", "upside",
             "fpe1", "fpe2", "fpe3", "fpe4", "fpe5", "pe_ttm"]


# ─────────────────────────── Hilfen ───────────────────────────

def _load_json(path: str, default: Any) -> Any:
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, json.JSONDecodeError):
        return default


def _save_json(path: str, obj: Any, indent: int | None = None) -> None:
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(obj, fh, ensure_ascii=False, indent=indent, separators=None if indent else (",", ":"))
    os.replace(tmp, path)


def _round(x: float) -> float:
    if x == 0:
        return 0.0
    digits = 5 - int(math.floor(math.log10(abs(x)))) - 1
    return round(x, max(digits, 2)) if abs(x) < 1e6 else float(round(x))


def clean(obj: Any) -> Any:
    """Macht ein Ergebnis JSON-tauglich: numpy-Typen umwandeln, NaN zu null, Zahlen runden."""
    if isinstance(obj, dict):
        return {str(k): clean(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [clean(v) for v in obj]
    if isinstance(obj, (bool, np.bool_)):
        return bool(obj)
    if isinstance(obj, (int, np.integer)):
        return int(obj)
    if isinstance(obj, (float, np.floating)):
        f = float(obj)
        return _round(f) if math.isfinite(f) else None
    return obj


def _stale(rec: dict | None, max_age: int, ticker: str, today: dt.date) -> bool:
    if not rec or not rec.get("fetched_at"):
        return True
    try:
        age = (today - dt.date.fromisoformat(rec["fetched_at"])).days
    except ValueError:
        return True
    return age > max_age + (sum(ticker.encode()) % 3)   # leicht versetzt, damit nicht alles am selben Tag fällig wird


def sec_user_agent() -> str:
    ua = os.environ.get("SEC_USER_AGENT", "").strip()
    if ua:
        return ua
    owner = os.environ.get("GITHUB_REPOSITORY_OWNER", "privat")
    return f"spx-screener ({owner}) {owner}@users.noreply.github.com"


# ─────────────────────────── Daten auffrischen ───────────────────────────

def refresh_sec(uni: pd.DataFrame, cache: dict, cfg: dict) -> dict[str, int]:
    fc = cfg["fundamentals"]
    today = dt.date.today()
    todo = [r for r in uni.itertuples() if not pd.isna(r.cik) and _stale(cache.get(r.ticker), fc["max_age_days"], r.ticker, today)]
    todo.sort(key=lambda r: (cache.get(r.ticker) or {}).get("fetched_at", ""))
    todo = todo[: int(fc["max_refresh_per_run"])]
    stats = {"fällig": len(todo), "ok": 0, "fehler": 0}
    if not todo:
        return stats
    import requests

    ua = sec_user_agent()
    sess = requests.Session()
    log.info("SEC: %d Unternehmen auffrischen", len(todo))   # Kennung nicht protokollieren: enthält eine E-Mail-Adresse
    fails_in_row = 0
    for r in todo:
        facts = sec.fetch_companyfacts(int(r.cik), ua, sess)
        if facts:
            rec = sec.extract_annual(facts)
            rec["fetched_at"] = today.isoformat()
            cache[r.ticker] = rec
            stats["ok"] += 1
            fails_in_row = 0
        else:
            stats["fehler"] += 1
            fails_in_row += 1
            if fails_in_row >= 15:
                log.warning("SEC: 15 Fehler in Folge, breche das Auffrischen für diesen Lauf ab")
                break
        time.sleep(float(fc["sec_pause"]))
    return stats


def refresh_yahoo(uni: pd.DataFrame, cache: dict, cfg: dict) -> dict[str, int]:
    fc = cfg["fundamentals"]
    today = dt.date.today()
    todo = [r.ticker for r in uni.itertuples() if _stale(cache.get(r.ticker), fc["max_age_days"], r.ticker, today)]
    todo.sort(key=lambda t: (cache.get(t) or {}).get("fetched_at", ""))
    todo = todo[: int(fc["max_refresh_per_run"])]
    stats = {"fällig": len(todo), "ok": 0, "fehler": 0}
    if not todo:
        return stats
    log.info("Yahoo: Kennzahlen und Schätzungen für %d Aktien auffrischen", len(todo))
    fails_in_row = 0
    for i, t in enumerate(todo):
        try:
            rec = estimates.fetch(t, pause=float(fc["yahoo_pause"]))
        except Exception as exc:                 # Rate-Limit: Rest beim nächsten Lauf
            log.warning("Yahoo begrenzt die Abrufe (%s); %d Aktien bleiben für den nächsten Lauf", exc, len(todo) - i)
            break
        if rec:
            cache[t] = rec
            stats["ok"] += 1
            fails_in_row = 0
        else:
            stats["fehler"] += 1
            fails_in_row += 1
            if fails_in_row >= 25:
                log.warning("Yahoo: 25 Fehler in Folge, breche das Auffrischen für diesen Lauf ab")
                break
        if (i + 1) % 100 == 0:
            log.info("Yahoo: %d/%d", i + 1, len(todo))
    return stats


# ─────────────────────────── Rechnen ───────────────────────────

# Rang im Vergleich zu allen Aktien des Laufs: Feld, Kennzahl, "höher ist besser"
RANKS = [("rk_val", "upside", True), ("rk_q", "quality", True), ("rk_gr", "rev_cagr", True), ("rk_grf", "eps_fc", True),
         ("rk_roce", "roce", True), ("rk_roe", "roe", True), ("rk_bal", "nd_ebit", False), ("rk_mom", "chg_1y", True)]


def add_ranks(rows: list[dict]) -> None:
    """Prozentrang 0–100 je Kennzahl (100 = bester Wert im Lauf). Gleiche Werte teilen sich den mittleren Rang."""
    for field, key, higher_better in RANKS:
        vals = sorted(float(r[key]) for r in rows if isinstance(r.get(key), (int, float)) and math.isfinite(r[key]))
        arr = np.array(vals)
        for r in rows:
            v = r.get(key)
            if not isinstance(v, (int, float)) or not math.isfinite(v) or len(arr) < 2:
                r[field] = None
                continue
            below = int(np.searchsorted(arr, v, side="left"))
            equal = int(np.searchsorted(arr, v, side="right")) - below
            pct = 100.0 * (below + 0.5 * equal) / len(arr)
            r[field] = int(round(pct if higher_better else 100.0 - pct))


def build_rows(uni: pd.DataFrame, px: dict[str, pd.DataFrame], sec_cache: dict, yh_cache: dict,
               cfg: dict) -> tuple[list[dict], list[str], list[str], dict[str, dict]]:
    rows: list[dict] = []
    missing: list[str] = []
    errors: list[str] = []
    details: dict[str, dict] = {}
    for r in uni.itertuples():
        df = px.get(r.ticker)
        if df is None or len(df) < int(cfg["prices"]["min_bars"]):
            missing.append(r.symbol)
            continue
        yh = yh_cache.get(r.ticker) or {}
        sector = r.sector if isinstance(r.sector, str) else (yh.get("sector") or "")
        row: dict[str, Any] = {
            "ticker": r.symbol,
            "name": r.name if isinstance(r.name, str) else (yh.get("shortName") or r.symbol),
            "sector": sector,
            "sub": r.sub_industry if isinstance(getattr(r, "sub_industry", None), str) else None,
        }
        try:
            row.update(signals.analyse(df, yh.get("floatShares"), cfg))
            row.update(fundamentals.analyse(sec_cache.get(r.ticker), yh, df, row["price"], sector, cfg))
            row["fund_date"] = (sec_cache.get(r.ticker) or {}).get("fetched_at")
            row["est_date"] = yh.get("fetched_at")
        except Exception as exc:                 # eine fehlerhafte Aktie darf den Lauf nicht stoppen
            log.exception("Fehler bei %s", r.symbol)
            errors.append(f"{r.symbol}: {exc}")
            continue
        series, hist = row.pop("_series", None), row.pop("_hist", None)
        if series:
            details[r.symbol] = {"v": 1, "ticker": r.symbol, "date": row["date"], "w": series["w"], "d": series["d"], "fy": hist}
        rows.append(row)
    add_ranks(rows)
    return rows, missing, errors, details


# ─────────────────────────── Ausgabe ───────────────────────────

def write_details(details: dict[str, dict], out_dir: str) -> int:
    """Schreibt je Aktie eine Datei mit den Zeitreihen für die Aktienseite. Sie wird erst beim Öffnen geladen."""
    folder = os.path.join(out_dir, "detail")
    os.makedirs(folder, exist_ok=True)
    count = 0
    for ticker, det in details.items():
        if not re.fullmatch(r"[A-Za-z0-9.\-]{1,12}", ticker):
            continue
        _save_json(os.path.join(folder, f"{ticker}.json"), clean(det))
        count += 1
    return count


def write_outputs(rows: list[dict], meta: dict, cfg: dict, details: dict[str, dict] | None = None) -> None:
    out_dir = cfg["output"]["dir"]
    os.makedirs(out_dir, exist_ok=True)
    meta["n_detail"] = write_details(details or {}, out_dir)
    latest = os.path.join(out_dir, "latest.json")

    # Neue Signale gegenüber dem letzten Lauf festhalten
    prev = _load_json(latest, {})
    prev_sig = {r["ticker"]: set(r.get("signals") or []) for r in prev.get("rows", [])} if not prev.get("meta", {}).get("demo") else {}
    new_events = []
    for r in rows:
        # Nur Aktien vergleichen, die im letzten Lauf dabei waren. Sonst gälte nach einem Testlauf
        # mit wenigen Aktien oder bei einem Neuzugang im Index jedes Signal als neu.
        known = prev_sig.get(r["ticker"])
        r["new_sig"] = sorted(set(r.get("signals") or []) - known) if known is not None else []
        for s in r["new_sig"]:
            new_events.append({"date": r["date"], "ticker": r["ticker"], "signal": s, "price": r["price"]})
    meta["n_new_signals"] = len(new_events)

    _save_json(latest, clean({"meta": meta, "rows": rows}))

    flat = []
    for r in clean(rows):
        f = dict(r)
        f["signals"] = ";".join(r.get("signals") or [])
        f["new_sig"] = ";".join(r.get("new_sig") or [])
        f["notes"] = " | ".join(r.get("notes") or [])
        f.pop("sig_age", None)
        flat.append(f)
    df = pd.DataFrame(flat)
    cols = [c for c in BASE_COLS if c in df.columns] + [c for c in df.columns if c not in BASE_COLS]
    df[cols].to_csv(os.path.join(out_dir, "latest.csv"), index=False)

    if new_events and not meta.get("demo") and not meta.get("partial"):
        hist = os.path.join(out_dir, "signals_history.csv")
        pd.DataFrame(clean(new_events)).to_csv(hist, mode="a", index=False, header=not os.path.exists(hist))


def summary_markdown(meta: dict, rows: list[dict], cand: dict | None = None, mail: str | None = None) -> str:
    counts: dict[str, int] = {}
    for r in rows:
        for s in r.get("signals") or []:
            counts[s] = counts.get(s, 0) + 1
    labels = {s["code"]: s["label"] for s in meta["signals"]}
    lines = [f"## Screener-Lauf {meta['generated_at']}", "",
             f"- Aktien mit Ergebnis: **{meta['n_rows']}** von {meta['n_universe']}",
             f"- Kursdatum: {meta['data_date']}",
             f"- Ohne Kursdaten: {len(meta['missing'])}" + (f" ({', '.join(meta['missing'][:20])})" if meta["missing"] else ""),
             f"- Mit Bilanzdaten: {meta['n_with_fundamentals']}, mit Schätzungen: {meta['n_with_estimates']}",
             f"- Aktienseiten mit Zeitreihen: {meta.get('n_detail', 0)}",
             f"- Rechenfehler: {len(meta['errors'])}", "", "| Signal | Aktien |", "|---|---|"]
    for code, _lab, _g in signals.SIGNALS:
        lines.append(f"| {labels[code]} | {counts.get(code, 0)} |")
    if meta.get("partial"):
        lines.insert(2, "- **Testlauf** mit ausgewählten Aktien")
    if cand is not None or mail:
        lines += ["", "### Kandidaten", ""]
        if cand is not None:
            new = [it["ticker"] for it in cand.get("items", []) if it.get("new")]
            lines.append(f"- Neu: **{len(new)}**" + (f" ({', '.join(new[:15])})" if new else "") + f", aktiv: {cand.get('n_active', 0)}, "
                         f"nah am Auslöser: {len(cand.get('near', []))}")
            if cand.get("note"):
                lines.append(f"- {cand['note']}")
        if mail:
            lines.append(f"- E-Mail: {mail}")
    if 0 < len(rows) <= 30:                      # kleine Läufe: Werte je Aktie zum Gegenprüfen
        def num(v: Any, nd: int = 1, suffix: str = "") -> str:
            return "–" if v is None or (isinstance(v, float) and not math.isfinite(v)) else f"{v:.{nd}f}{suffix}"

        lines += ["", "| Aktie | Kurs | Signale | Qualität | Fair Value | zum Fair Value | KGV +1 | KGV +5 | RSI Woche |", "|---|---|---|---|---|---|---|---|---|"]
        for r in sorted(rows, key=lambda r: r["ticker"]):
            q = "–" if r.get("quality") is None else f"{r['quality']}/10"
            lines.append(f"| {r['ticker']} | {num(r.get('price'), 2)} | {', '.join(r.get('signals') or []) or '–'} | {q} | "
                         f"{num(r.get('fv'), 2)} | {num(r.get('upside'), 0, ' %')} | {num(r.get('fpe1'))} | {num(r.get('fpe5'))} | {num(r.get('rsi_w'), 0)} |")
    return "\n".join(lines) + "\n"


# ─────────────────────────── Ablauf ───────────────────────────

def run(cfg: dict, uni: pd.DataFrame, px: dict[str, pd.DataFrame], sec_cache: dict, yh_cache: dict,
        demo: bool = False, refresh_stats: dict | None = None, partial: bool = False) -> tuple[dict, list[dict], dict]:
    t0 = time.time()
    rows, missing, errors, details = build_rows(uni, px, sec_cache, yh_cache, cfg)
    rows.sort(key=lambda r: (-r.get("n_sig", 0), r["ticker"]))
    dates = sorted({r["date"] for r in rows})
    meta = {
        "version": VERSION,
        "generated_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
        "data_date": dates[-1] if dates else None,
        "demo": demo,
        "partial": partial,
        "n_universe": int(len(uni)),
        "n_rows": len(rows),
        "missing": missing,
        "errors": errors[:50],
        "n_with_fundamentals": sum(1 for r in rows if r.get("hist_years")),
        "n_with_estimates": sum(1 for r in rows if r.get("fpe1") is not None),
        "signals": signals.signal_list(cfg),
        "thresholds": {
            "recent_days": cfg["signals"]["recent_days"], "recent_weeks": cfg["signals"]["recent_weeks"],
            "rsi_w_oversold": cfg["signals"]["rsi_w_oversold"], "below_sma_pct": cfg["signals"]["below_sma_pct"],
            "vh_mode": cfg["vh"]["mode"], "discount_rate": cfg["fundamentals"]["discount_rate"],
        },
        "refresh": refresh_stats or {},
        "seconds": round(time.time() - t0, 1),
        "sources": "Kurse und Schätzungen: Yahoo Finance (über yfinance). Bilanzdaten: SEC EDGAR. "
                   "Indexliste: github.com/datasets/s-and-p-500-companies.",
    }
    return meta, rows, details


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="S&P-500-Screener")
    ap.add_argument("--config", default="config.yaml")
    ap.add_argument("--demo", action="store_true", help="erfundene Beispieldaten, kein Internet")
    ap.add_argument("--limit", type=int, default=0, help="nur die ersten N Aktien")
    ap.add_argument("--tickers", default="", help="nur diese Aktien, durch Komma getrennt")
    ap.add_argument("--no-refresh", action="store_true", help="Bilanzen und Schätzungen nicht auffrischen")
    ap.add_argument("--out", default="", help="Ausgabeordner (Standard: docs/data)")
    args = ap.parse_args(argv)

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s", datefmt="%H:%M:%S")
    cfg = config_mod.load_config(args.config)
    if args.out:
        cfg["output"]["dir"] = args.out
    cache_dir = cfg["output"]["cache_dir"]
    refresh_stats: dict[str, Any] = {}

    if args.demo:
        from . import demo

        uni, px, sec_cache, yh_cache = demo.build()
        log.info("Demo-Lauf mit %d erfundenen Aktien", len(uni))
    else:
        uni = universe.load(cfg)
        if args.tickers:
            wanted = {t.strip().upper() for t in args.tickers.split(",") if t.strip()}
            uni = uni[uni["symbol"].str.upper().isin(wanted) | uni["ticker"].isin(wanted)]
        if args.limit:
            uni = uni.head(args.limit)
        uni = uni.reset_index(drop=True)
        log.info("Universum: %d Aktien", len(uni))

        px = prices.download(list(uni["ticker"]), cfg)
        coverage = len(px) / max(1, len(uni))
        log.info("Kurse für %d von %d Aktien (%.0f %%)", len(px), len(uni), coverage * 100)
        if coverage < float(cfg["prices"]["min_coverage"]):
            log.error("Zu wenige Kursdaten (%.0f %%). Das bisherige Ergebnis bleibt unverändert.", coverage * 100)
            return 2

        sec_path = os.path.join(cache_dir, "sec.json")
        yh_path = os.path.join(cache_dir, "yahoo.json")
        sec_cache = _load_json(sec_path, {})
        yh_cache = _load_json(yh_path, {})
        if not args.no_refresh:
            refresh_stats["sec"] = refresh_sec(uni, sec_cache, cfg)
            _save_json(sec_path, clean(sec_cache))
            refresh_stats["yahoo"] = refresh_yahoo(uni, yh_cache, cfg)
            _save_json(yh_path, clean(yh_cache))
            log.info("Auffrischung: %s", refresh_stats)

    partial = bool(args.tickers or args.limit) and not args.demo
    meta, rows, details = run(cfg, uni, px, sec_cache, yh_cache, demo=args.demo, refresh_stats=refresh_stats, partial=partial)
    write_outputs(rows, meta, cfg, details)
    cand, mail = None, None
    if not partial:                              # Kandidaten brauchen den ganzen Index, ein Testlauf hat ihn nicht
        try:
            from . import candidates, notify

            cand = candidates.run(cfg, uni, px, sec_cache, yh_cache, rows)
            mail = notify.daily(cand, meta, cfg)
            candidates.note_mail(cfg, cand, mail)
        except Exception:                        # die Daten des Laufs sind geschrieben und bleiben gültig
            log.exception("Kandidaten oder E-Mail fehlgeschlagen")
            mail = mail or "Fehler bei den Kandidaten, es wurde keine Mail gesendet (Einzelheiten im Protokoll)"
    md = summary_markdown(meta, rows, cand, mail)
    log.info("Fertig: %d Aktien, %d ohne Kurse, %d Rechenfehler, %.0f s Rechenzeit",
             meta["n_rows"], len(meta["missing"]), len(meta["errors"]), meta["seconds"])
    step = os.environ.get("GITHUB_STEP_SUMMARY")
    if step:
        with open(step, "a", encoding="utf-8") as fh:
            fh.write(md)
    return 0


if __name__ == "__main__":
    sys.exit(main())
