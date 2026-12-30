"""Hauptlauf des Screeners: Daten holen, rechnen, Ergebnis für das Dashboard schreiben.

Aufruf:
    python -m screener.run                 voller Lauf über alle Aktien der Liste
    python -m screener.run --limit 20      nur die ersten 20 Aktien (zum Testen)
    python -m screener.run --tickers AAPL,MSFT
    python -m screener.run --demo          erfundene Beispieldaten, kein Internet nötig
"""
from __future__ import annotations

import argparse
import collections
import datetime as dt
import json
import logging
import math
import os
import sys
import time
from typing import Any

import numpy as np
import pandas as pd

from . import config as config_mod
from . import beta, estimates, fundamentals, funds, prices, sec, signals, universe, yfund
from .store import Cache
from .symbols import file_key

log = logging.getLogger("screener")
VERSION = "2.1"
EMPTY_AGE = 3                                    # Tage, nach denen ein leerer Yahoo-Abruf erneut versucht wird
EMPTY_MAX = 21                                   # … und die Obergrenze, wenn er wiederholt leer bleibt
STREAK = 3                                       # so viele Fehlschläge in Folge gelten als Bremse von Yahoo, nicht als »nichts da«

BASE_COLS = ["ticker", "name", "sector", "price", "date", "n_sig", "signals", "quality", "q_n", "fv", "upside",
             "fpe1", "fpe2", "fpe3", "fpe4", "fpe5", "pe_ttm", "peg", "peg_ttm", "peg_g"]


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


def _age(rec: dict | None, today: dt.date) -> int | None:
    if not rec or not rec.get("fetched_at"):
        return None
    try:
        return (today - dt.date.fromisoformat(rec["fetched_at"])).days
    except ValueError:
        return None


def _stale(rec: dict | None, max_age: int, ticker: str, today: dt.date) -> bool:
    age = _age(rec, today)
    if age is None:
        return True
    if rec.get("empty"):                         # Yahoo hatte nichts: bald wieder versuchen, aber nicht bei jedem Lauf
        return age >= int(rec.get("retry") or EMPTY_AGE)
    return age > max_age + (sum(ticker.encode()) % 3)   # leicht versetzt, damit nicht alles am selben Tag fällig wird


def empty_mark(prev: dict | None, today: dt.date, throttled: bool = False) -> dict[str, Any]:
    """Vermerk »Yahoo hatte nichts«. Bleibt es dabei, wächst der Abstand bis zum nächsten Versuch von drei Tagen auf
    drei Wochen. Fiel der Abruf in eine Serie von Fehlschlägen, hat vermutlich Yahoo gebremst: Dann folgt der nächste
    Versuch schon beim nächsten Lauf, höchstens zweimal hintereinander."""
    tries = int((prev or {}).get("tries") or 1) + 1 if prev and prev.get("empty") else 1
    soft = throttled and tries <= 2
    return {"empty": True, "tries": tries, "retry": 1 if soft else min(EMPTY_MAX, EMPTY_AGE * tries), "fetched_at": today.isoformat()}


def _weight(r: Any) -> float:
    w = getattr(r, "weight", None)
    try:
        w = float(w)
    except (TypeError, ValueError):
        return 0.0
    return w if math.isfinite(w) else 0.0


def _incomplete(rec: dict | None) -> bool:
    """Datensatz aus der Zeit, als die Währung der Analystenschätzungen noch nicht mitgespeichert wurde, bei einer
    Aktie, deren Abschluss in einer anderen Währung steht als ihr Kurs: Dort wird die Angabe gebraucht."""
    if not rec or rec.get("empty") or "eps_cur" in rec or all(rec.get(k) is None for k in yfund.EST_EPS + yfund.EST_REV):
        return False
    q, f = yfund.major(rec.get("currency")), rec.get("financialCurrency")
    return bool(q and isinstance(f, str) and f and q != f)


def refresh_order(uni: pd.DataFrame, cache: dict, hot: set[str], today: dt.date, age_hot: int, age_quiet: int) -> list[str]:
    """Reihenfolge der Abrufe: zuerst Aktien des S&P 500 ohne Daten, dann veraltete mit aktiven Signalen, dann die
    übrigen ohne Daten (große zuerst), dann der Rest.

    Wie »ohne Daten« zählen Aktien, deren letzter Abruf in eine Bremse von Yahoo fiel, und alte Datensätze, denen eine
    inzwischen benötigte Angabe fehlt. Aktien mit Signal stehen vor den übrigen neuen: Kommen viele Aktien auf einmal
    dazu (etwa die Nebenwerte des All-Cap-Fonds), füllen sie sonst über Tage jeden Lauf, und die Kennzahlen der Aktien,
    die gerade Kandidaten sind, veralten.
    """
    never, due_hot, due_quiet = [], [], []
    for r in uni.itertuples():
        rec = cache.get(r.ticker)
        age = _age(rec, today)
        first = age is None or _incomplete(rec) or (bool(rec.get("empty")) and rec.get("retry") == 1 and age >= 1)
        if first:
            never.append((0 if str(getattr(r, "idx", "S")).startswith("S") else 1, -_weight(r), r.ticker))
        elif _stale(rec, age_hot if r.ticker in hot else age_quiet, r.ticker, today):
            (due_hot if r.ticker in hot else due_quiet).append((-age, r.ticker))
    never.sort()
    sp_first = [x[-1] for x in never if x[0] == 0]
    rest = [x[-1] for x in never if x[0] != 0]
    return sp_first + [x[-1] for x in sorted(due_hot)] + rest + [x[-1] for x in sorted(due_quiet)]


def has_years(rec: dict | None) -> bool:
    return bool(rec) and any(y.get("revenue") is not None or y.get("net_income") is not None for y in rec.get("years") or [])


def lacks_shares(rec: dict | None) -> bool:
    """SEC-Abschlüsse mit Zahlen, aber in keinem Geschäftsjahr mit Aktienzahl (etwa bei mehreren Aktienklassen)."""
    return has_years(rec) and not any(y.get("shares") is not None for y in rec.get("years") or [])


def lacks_interest(rec: dict | None) -> bool:
    """Yahoo-Abschluss aus der Zeit, als die unter Finanzierung gebuchten Zinsen noch nicht abgefragt wurden (für das DCF)."""
    return has_years(rec) and not any("interest_fin" in y for y in rec.get("years") or [])


def needs_statements(r: Any, sec_cache: dict) -> bool:
    """Aktien ohne verwertbare SEC-Daten bekommen ihre Abschlüsse von Yahoo: Firmen ohne SEC-Kennung und solche,
    deren SEC-Meldungen keine auswertbaren Zahlen enthalten (etwa Abschlüsse nach IFRS). Fehlt in den SEC-Daten nur
    die Aktienzahl, kommt sie ebenfalls aus Yahoos Abschlüssen (siehe yfund.fill_shares)."""
    rec = sec_cache.get(r.ticker)
    if has_years(rec):
        return lacks_shares(rec)
    return pd.isna(getattr(r, "cik", float("nan"))) or rec is not None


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
    stats = {"fällig": len(todo), "ok": 0, "fehler": 0}
    todo = todo[: int(fc["max_refresh_per_run"])]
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


def refresh_yahoo(uni: pd.DataFrame, cache: dict, cfg: dict, hot: set[str] | None = None, stmt_cache: dict | None = None,
                  need_stmt: set[str] | None = None, deadline: float | None = None) -> dict[str, Any]:
    """Kennzahlen und Schätzungen von Yahoo auffrischen, für Aktien ohne SEC-Daten auch die Jahresabschlüsse.

    Yahoo bremst bei vielen Abrufen. Deshalb gilt eine Obergrenze je Lauf und eine Zeitgrenze; der Rest folgt in den
    nächsten Läufen. Aktien mit aktiven Signalen werden öfter aufgefrischt als der Rest.

    Ein Abruf ohne Ergebnis heißt nicht immer »Yahoo hat nichts«: Direkt nach dem Laden der Kurse antwortet Yahoo
    eine Weile gar nicht. Mehrere Fehlschläge in Folge gelten deshalb als Bremse. Dann wird gewartet, und die
    betroffenen Aktien kommen am Ende des Laufs noch einmal an die Reihe, statt für Tage als leer vermerkt zu werden.
    """
    fc = cfg["fundamentals"]
    today = dt.date.today()
    order = refresh_order(uni, cache, hot or set(), today, int(fc["max_age_days"]), int(fc.get("max_age_days_quiet", fc["max_age_days"])))
    stats: dict[str, Any] = {"fällig": len(order), "ok": 0, "fehler": 0}
    todo = order[: int(fc["max_refresh_per_run"])]
    if stmt_cache is not None:
        stats["abschlüsse"] = 0
    if not todo:
        return stats
    log.info("Yahoo: Kennzahlen und Schätzungen für %d Aktien auffrischen (%d sind fällig)", len(todo), len(order))
    pause, cooldown = float(fc["yahoo_pause"]), float(fc.get("yahoo_cooldown", 45.0))
    queue = collections.deque((t, False) for t in todo)       # (Kürzel, schon der zweite Versuch in diesem Lauf?)
    streak: list[tuple[str, bool]] = []                        # Fehlschläge in Folge, noch nicht bewertet
    reasons: dict[str, int] = {}
    postponed = handled = 0

    def settle() -> None:
        """Bewertet die aufgelaufenen Fehlschläge: einzelne als »Yahoo hat nichts«, eine Serie als Bremse."""
        nonlocal postponed
        throttled = len(streak) >= STREAK
        for t, second in streak:
            if throttled and not second:
                queue.append((t, True))
                postponed += 1
            else:
                cache[t] = empty_mark(cache.get(t), today, throttled)
                stats["fehler"] += 1
        streak.clear()

    def wait(seconds: float) -> bool:
        if seconds <= 0:
            return True
        if deadline is not None and time.time() + seconds > deadline:
            return False
        log.info("Yahoo: %d Abrufe in Folge ohne Ergebnis, warte %d Sekunden", len(streak), int(seconds))
        time.sleep(seconds)
        return True

    while queue:
        if deadline is not None and time.time() > deadline:
            log.info("Yahoo: Zeitgrenze erreicht, %d Aktien bleiben für den nächsten Lauf", len(queue))
            break
        t, second = queue.popleft()
        try:
            rec = estimates.fetch(t, pause=pause, diag=reasons)
            if rec:
                cache[t] = rec
                stats["ok"] += 1
                settle()
            else:
                streak.append((t, second))
                if len(streak) >= 25:
                    log.warning("Yahoo: 25 Abrufe in Folge ohne Ergebnis, breche das Auffrischen für diesen Lauf ab")
                    break
                if len(streak) == STREAK and not wait(cooldown) or len(streak) == 10 and not wait(cooldown * 3):
                    break
            if rec and stmt_cache is not None and need_stmt and t in need_stmt and (
                    lacks_interest(stmt_cache.get(t)) or _stale(stmt_cache.get(t), int(fc["statement_age_days"]), t, today)):
                st = yfund.fetch(t, pause=pause / 2.0, fallback_currency=rec.get("financialCurrency"))
                stmt_cache[t] = st or {"empty": True, "fetched_at": today.isoformat()}
                stats["abschlüsse"] += 1 if st else 0
        except Exception as exc:                 # Rate-Limit: Rest beim nächsten Lauf
            log.warning("Yahoo-Abruf abgebrochen (%s); %d Aktien bleiben für den nächsten Lauf", exc.__class__.__name__, len(queue) + 1)
            reasons[exc.__class__.__name__] = reasons.get(exc.__class__.__name__, 0) + 1
            break
        handled += 1
        if handled % 100 == 0:
            log.info("Yahoo: %d/%d", handled, len(todo) + postponed)
    # Was am Ende noch als Serie aufgelaufen ist, war eine Bremse: Diese Aktien sind beim nächsten Lauf zuerst dran.
    throttled = len(streak) >= STREAK
    for t, second in streak:
        cache[t] = empty_mark(cache.get(t), today, throttled)
        stats["fehler"] += 1
    if postponed:
        stats["wiederholt"] = postponed
    if reasons:
        stats["gründe"] = dict(sorted(reasons.items(), key=lambda kv: -kv[1]))
    return stats


def load_fx(yh_cache: dict, stmt_cache: dict, cfg: dict) -> yfund.Fx:
    """Wechselkurse für alle Währungen, in denen Kurse oder Abschlüsse der Liste stehen, und für die üblichen Währungen des Journals."""
    curs: set[str] = set(funds.FX_ALWAYS)
    for rec in yh_cache.values():
        for key in ("currency", "financialCurrency", "eps_cur", "rev_cur"):
            v = rec.get(key)
            if isinstance(v, str) and v:
                curs.add(yfund.quote_unit(v)[0] or "")
    for rec in stmt_cache.values():
        v = rec.get("currency")
        if isinstance(v, str) and v:
            curs.add(v)
    syms = yfund.fx_symbols(curs)
    if not syms:
        return yfund.Fx()
    frames = prices.download(syms, cfg)
    log.info("Wechselkurse für %d von %d Währungen", len(frames), len(syms))
    return yfund.Fx({sym[:-2]: df["Close"] for sym, df in frames.items()})


# ─────────────────────────── Rechnen ───────────────────────────

# Rang im Vergleich zu allen Aktien des Laufs: Feld, Kennzahl, "höher ist besser"
RANKS = [("rk_val", "upside", True), ("rk_q", "quality", True), ("rk_gr", "rev_cagr", True), ("rk_grf", "eps_fc", True),
         ("rk_roce", "roce", True), ("rk_roe", "roe", True), ("rk_bal", "nd_ebit", False), ("rk_mom", "chg_1y", True),
         ("rk_pay", "pay_yield", True)]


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


MONEY_ROW = ("mcap", "net_debt")                                                  # Beträge in der Zeile
MONEY_HIST = ("rev", "ebit", "ni", "ocf", "fcf", "eq", "debt", "cash", "assets", "div", "bb")   # Beträge in den Jahresreihen
MONEY_EST = ("rev", "ni", "ebit", "ocf", "fcf", "div", "bb")                      # Beträge in den Hochrechnungen


def _col(r: Any, name: str, default: Any = None) -> Any:
    v = getattr(r, name, default)
    return default if v is None or (isinstance(v, float) and math.isnan(v)) or v is pd.NA else v


def mcap_in_usd(row: dict, fx: yfund.Fx) -> float | None:
    """Börsenwert in US-Dollar, damit eine gemeinsame Grenze für alle Börsen gilt (für die Kandidaten).

    `mcap` steht in der Währung des Kurses. Kennt Yahoo sie bei einer US-Aktie nicht, ist es der Dollar. Sonst bleibt der
    Wert ohne Währung oder Wechselkurs leer: Yen für Dollar zu halten hieße, um das 150-Fache danebenzuliegen."""
    cur = row.get("cur_m") or ("USD" if row.get("ctry") == "US" and not row.get("cur") else None)
    rate = fx.rate(cur, "USD") if cur else None
    return row["mcap"] * rate if row.get("mcap") is not None and rate is not None else None


def industry_betas(uni: pd.DataFrame, px: dict[str, pd.DataFrame], yh_cache: dict, cfg: dict, fx: yfund.Fx) -> dict[str, float]:
    """Beta ohne Schulden je Vergleichsgruppe, für den Zinssatz im DCF. Banken und Immobilien bleiben außen vor: Für sie
    gibt es kein DCF, und ihre Schulden sind Teil des Geschäfts."""
    fc, debt, group = cfg["fundamentals"], {}, {}
    for r in uni.itertuples():
        raw = yh_cache.get(r.ticker) or {}
        sector = r.sector if isinstance(r.sector, str) and r.sector else (raw.get("sector") or "")
        if sector in fundamentals.FINANCIAL_SECTORS | fundamentals.REAL_ESTATE_SECTORS or not _col(r, "peer"):
            continue
        _rec, yh, _notes = yfund.localise(None, raw, fx)             # Schulden und Börsenwert in dieselbe Währung bringen
        td, tc, cap = (yh.get(k) for k in ("totalDebt", "totalCash", "marketCap"))
        if cap and (td is not None or tc is not None):
            debt[r.ticker], group[r.ticker] = ((td or 0.0) - (tc or 0.0)) / cap, _col(r, "peer")
    return beta.by_industry(beta.betas(px, yh_cache, int(fc["beta_years"])), debt, group, float(fc["tax_rate"]))


def build_rows(uni: pd.DataFrame, px: dict[str, pd.DataFrame], sec_cache: dict, yh_cache: dict, cfg: dict,
               stmt_cache: dict | None = None, fx: yfund.Fx | None = None) -> tuple[list[dict], list[str], list[str], dict[str, dict]]:
    rows: list[dict] = []
    missing: list[str] = []
    errors: list[str] = []
    details: dict[str, dict] = {}
    stmt_cache = stmt_cache or {}
    fx = fx or yfund.Fx()
    newest = max((df.index[-1] for df in px.values() if df is not None and len(df)), default=None)
    asset_beta = industry_betas(uni, px, yh_cache, cfg, fx)
    stale_days = int(cfg["prices"].get("stale_days", 10))
    for r in uni.itertuples():
        df = px.get(r.ticker)
        if df is None or len(df) < int(cfg["prices"]["min_bars"]):
            missing.append(r.symbol)
            continue
        if newest is not None and (newest - df.index[-1]).days > stale_days:     # Handel ausgesetzt oder eingestellt: keine Signale aus alten Kursen
            missing.append(r.symbol)
            continue
        yh_raw = yh_cache.get(r.ticker) or {}
        sector = r.sector if isinstance(r.sector, str) and r.sector else (yh_raw.get("sector") or "")
        row: dict[str, Any] = {
            "ticker": r.symbol,
            "name": r.name if isinstance(r.name, str) and r.name else (yh_raw.get("shortName") or r.symbol),
            "sector": sector,
            "sub": r.sub_industry if isinstance(getattr(r, "sub_industry", None), str) and r.sub_industry else None,
            "peer": _col(r, "peer") or None,
            "ctry": _col(r, "country", "US") or "US",
            "idx": _col(r, "idx", "S") or "S",
            "w": _col(r, "weight"),
        }
        try:
            base = sec_cache.get(r.ticker)
            st = stmt_cache.get(r.ticker)
            st = st if st and not st.get("empty") else None
            if not has_years(base):                 # keine verwertbaren SEC-Daten: Abschlüsse von Yahoo, falls vorhanden
                base = st or base
            elif st and lacks_shares(base):         # SEC-Daten ohne Aktienzahl: die Aktienzahl je Jahr von Yahoo
                base = yfund.fill_shares(base, st)
            rec, yh, money_notes = yfund.localise(base, yh_raw, fx)
            q_cur, unit = yfund.quote_unit(yh_raw.get("currency") if isinstance(yh_raw.get("currency"), str) else None)
            row.update(signals.analyse(df, yh.get("floatShares"), cfg))
            row.update(fundamentals.analyse(rec, yh, df, row["price"], sector, cfg, asset_beta.get(row["peer"])))
            row["notes"] = money_notes + (row.get("notes") or [])
            row["cur"] = yh_raw.get("currency") if isinstance(yh_raw.get("currency"), str) else None
            row["cur_m"] = q_cur
            row["src"] = None if rec is None else ("yahoo" if rec.get("source") == "yahoo" else "sec")
            row["fund_date"] = (base or {}).get("fetched_at")
            row["est_date"] = yh_raw.get("fetched_at")
            if unit != 1.0:                         # Kurs in Pence o. Ä.: Beträge für die Anzeige zurück in die Währung
                for k in MONEY_ROW:
                    if isinstance(row.get(k), (int, float)):
                        row[k] = row[k] / unit
                hist = row.get("_hist") or {}
                for k in MONEY_HIST:
                    if k in hist:
                        hist[k] = [v / unit if isinstance(v, (int, float)) else v for v in hist[k]]
                for k in MONEY_EST:
                    if isinstance((hist.get("est") or {}).get(k), list):
                        hist["est"][k] = [v / unit if isinstance(v, (int, float)) else v for v in hist["est"][k]]
            row["mcap_usd"] = mcap_in_usd(row, fx)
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
        _save_json(os.path.join(folder, f"{file_key(ticker)}.json"), clean(det))
        count += 1
    return count


def state_dir(cfg: dict) -> str:
    """Ordner für den Stand zwischen zwei Läufen (im Repository gespeichert). Standard: neben dem Zwischenspeicher."""
    out = cfg["output"]
    return out.get("state_dir") or os.path.join(os.path.dirname(out["cache_dir"].rstrip("/\\")) or ".", "state")


def pack_rows(rows: list[dict]) -> dict[str, Any]:
    """Zeilen als Tabelle: einmal die Spaltennamen, dann je Aktie nur die Werte. Bei tausenden Aktien halbiert das die Datei."""
    cols = [c for c in BASE_COLS if any(c in r for r in rows)]
    seen = set(cols)
    for r in rows:
        for k in r:
            if k not in seen:
                seen.add(k)
                cols.append(k)
    return {"cols": cols, "rows": [[r.get(c) for c in cols] for r in rows]}


def unpack_rows(data: dict) -> list[dict]:
    """Gegenstück zu pack_rows; versteht auch die frühere Form (Liste von Wörterbüchern)."""
    rows = data.get("rows") or []
    cols = data.get("cols")
    if not cols:
        return rows
    return [dict(zip(cols, r)) for r in rows]


def read_latest(path: str) -> dict[str, Any]:
    """Liest latest.json und gibt {"meta", "rows"} mit Zeilen als Wörterbüchern zurück."""
    data = _load_json(path, {})
    return {"meta": data.get("meta") or {}, "rows": unpack_rows(data)}


def write_outputs(rows: list[dict], meta: dict, cfg: dict, details: dict[str, dict] | None = None) -> None:
    out_dir = cfg["output"]["dir"]
    os.makedirs(out_dir, exist_ok=True)
    meta["n_detail"] = write_details(details or {}, out_dir)
    latest = os.path.join(out_dir, "latest.json")

    # Neue Signale gegenüber dem letzten bekannten Stand jeder Aktie festhalten. Der Stand liegt in einer kleinen
    # eigenen Datei; latest.json selbst wird veröffentlicht, aber nicht im Repository gespeichert.
    state_path = os.path.join(state_dir(cfg), "signals.json")
    state = {} if meta.get("demo") else _load_json(state_path, {})
    known_all: dict[str, list[str]] = dict(state.get("signals") or {})
    if not known_all and not meta.get("demo"):                 # Umstieg: Stand aus einer früheren latest.json übernehmen
        prev = read_latest(latest)
        if not prev["meta"].get("demo"):
            known_all = {r["ticker"]: list(r.get("signals") or []) for r in prev["rows"]}
    new_events = []
    for r in rows:
        # Nur Aktien vergleichen, deren Stand bekannt ist. Sonst gälte bei einem Neuzugang in der Liste jedes Signal als neu.
        known = known_all.get(r["ticker"])
        r["new_sig"] = sorted(set(r.get("signals") or []) - set(known)) if known is not None else []
        for sig in r["new_sig"]:
            new_events.append({"date": r["date"], "ticker": r["ticker"], "signal": sig, "price": r["price"]})
    meta["n_new_signals"] = len(new_events)

    _save_json(latest, clean({"meta": meta, **pack_rows(rows)}))

    flat = []
    for r in clean(rows):
        f = dict(r)
        f["signals"] = ";".join(r.get("signals") or [])
        f["new_sig"] = ";".join(r.get("new_sig") or [])
        f["notes"] = " | ".join(r.get("notes") or [])
        f.pop("sig_age", None)
        f.pop("spark", None)                                      # nur für die kleine Linie im Dashboard, in einer Tabelle sinnlos
        flat.append(f)
    df = pd.DataFrame(flat)
    cols = [c for c in BASE_COLS if c in df.columns] + [c for c in df.columns if c not in BASE_COLS]
    df[cols].to_csv(os.path.join(out_dir, "latest.csv"), index=False)

    if meta.get("demo"):
        return
    if new_events and not meta.get("partial"):
        hist = os.path.join(out_dir, "signals_history.csv")
        pd.DataFrame(clean(new_events)).to_csv(hist, mode="a", index=False, header=not os.path.exists(hist))
    for r in rows:
        known_all[r["ticker"]] = sorted(r.get("signals") or [])
    _save_json(state_path, {"date": meta.get("data_date"), "signals": dict(sorted(known_all.items()))})
    # Kurzfassung des Laufs: klein genug fürs Repository, zeigt den Stand auch ohne die große Ergebnisdatei
    _save_json(os.path.join(out_dir, "status.json"), clean(status_of(meta, rows)), indent=1)


def status_of(meta: dict, rows: list[dict]) -> dict[str, Any]:
    by_ctry: dict[str, list[int]] = {}
    for r in rows:
        c = by_ctry.setdefault(r.get("ctry") or "?", [0, 0, 0, 0])
        c[0] += 1
        c[1] += 1 if r.get("hist_years") else 0
        c[2] += 1 if r.get("fpe1") is not None else 0
        c[3] += 1 if r.get("signals") else 0
    src: dict[str, int] = {}
    for r in rows:
        src[str(r.get("src"))] = src.get(str(r.get("src")), 0) + 1
    notes: dict[str, int] = {}
    for r in rows:
        for n in r.get("notes") or []:
            key = n[:60]
            notes[key] = notes.get(key, 0) + 1
    out = {k: v for k, v in meta.items() if k not in ("signals", "sources")}
    out["missing"] = (meta.get("missing") or [])[:300]
    # Stichprobe zum Gegenprüfen: die größten Titel außerhalb der USA und einige US-Titel mit ihren Kennzahlen
    keys = ("ticker", "ctry", "cur", "price", "mcap", "pe_ttm", "fpe1", "fpe2", "peg", "peg_ttm", "peg_g", "fv", "upside", "quality", "q_n",
            "hist_years", "src", "n_sig", "div_yield")
    by_weight = sorted(rows, key=lambda r: -(r.get("w") or 0.0))
    pick = [r for r in by_weight if r.get("ctry") != "US"][:70] + [r for r in by_weight if r.get("ctry") == "US"][:10]
    out["sample_cols"] = list(keys)
    out["sample"] = [[r.get(k) for k in keys] for r in pick]
    out.update({"countries": dict(sorted(by_ctry.items(), key=lambda kv: -kv[1][0])), "countries_cols": ["stocks", "with statements", "with estimates", "with a signal"],
                "fundamentals_source": src, "notes": dict(sorted(notes.items(), key=lambda kv: -kv[1])[:25])})
    return out


def _refresh_text(stats: dict) -> str:
    parts = []
    for name, label in (("sec", "SEC"), ("yahoo", "Yahoo")):
        st = stats.get(name)
        if st:
            rest = max(0, int(st.get("fällig", 0)) - int(st.get("ok", 0)) - int(st.get("fehler", 0)))
            parts.append(f"{label} {st.get('ok', 0)}" + (f", no result {st['fehler']}" if st.get("fehler") else "")
                         + (f", retried {st['wiederholt']}" if st.get("wiederholt") else "")
                         + (f", still due {rest}" if rest else "")
                         + (f", statements {st['abschlüsse']}" if st.get("abschlüsse") else ""))
    return "; ".join(parts) or "nothing"


def summary_markdown(meta: dict, rows: list[dict], cand: dict | None = None, mail: str | None = None,
                     makro: dict | None = None) -> str:
    counts: dict[str, int] = {}
    for r in rows:
        for s in r.get("signals") or []:
            counts[s] = counts.get(s, 0) + 1
    labels = {s["code"]: s["label"] for s in meta["signals"]}
    uni = meta.get("universe") or {}
    lines = [f"## Screener run {meta['generated_at']}", "",
             f"- Stocks with a result: **{meta['n_rows']}** of {meta['n_universe']}"
             + (f" (S&P 500: {uni.get('sp500')}, Vanguard FTSE All-World: {uni.get('etf')}"
                + (f", Vanguard FTSE Global All Cap: {uni.get('allcap')}" if uni.get("allcap") else "")
                + f", holdings as of {uni.get('etf_as_of')})" if uni.get("etf") or uni.get("allcap") else ""),
             f"- Price date: {meta['data_date']}",
             f"- Without prices: {len(meta['missing'])}" + (f" ({', '.join(meta['missing'][:20])})" if meta["missing"] else "")
             + "".join(f"\n  - {why}: {len(syms)}" for why, syms in (meta.get("missing_why") or {}).items()),
             f"- With financial statements: {meta['n_with_fundamentals']}, with estimates: {meta['n_with_estimates']}",
             f"- Refreshed in this run: {_refresh_text(meta.get('refresh') or {})}",
             f"- Stock pages with time series: {meta.get('n_detail', 0)}",
             f"- Calculation errors: {len(meta['errors'])}", "", "| Signal | Stocks |", "|---|---|"]
    for code, _lab, _g in signals.SIGNALS:
        lines.append(f"| {labels[code]} | {counts.get(code, 0)} |")
    if meta.get("partial"):
        lines.insert(2, "- **Test run** with selected stocks")
    if cand is not None or mail:
        lines += ["", "### Candidates", ""]
        if cand is not None:
            new = [it["ticker"] for it in cand.get("items", []) if it.get("new")]
            lines.append(f"- New: **{len(new)}**" + (f" ({', '.join(new[:15])})" if new else "") + f", active: {cand.get('n_active', 0)}, "
                         f"near the trigger: {len(cand.get('near', []))}")
            if cand.get("note"):
                lines.append(f"- {cand['note']}")
        if mail:
            lines.append(f"- Email: {mail}")
    if makro:
        lines += ["", "### Macro", "", f"- Indicators with a value: **{makro['ok']}** of {makro['n']}"]
        for key, label in (("stale", "Outdated"), ("missing", "No data"), ("failed", "Sources without a reply")):
            if makro.get(key):
                lines.append(f"- {label}: {', '.join(makro[key])}")
    if 0 < len(rows) <= 30:                      # kleine Läufe: Werte je Aktie zum Gegenprüfen
        def num(v: Any, nd: int = 1, suffix: str = "") -> str:
            return "–" if v is None or (isinstance(v, float) and not math.isfinite(v)) else f"{v:.{nd}f}{suffix}"

        lines += ["", "| Stock | Price | Signals | Quality | Fair value | to fair value | P/E +1 | P/E +5 | RSI weekly |", "|---|---|---|---|---|---|---|---|---|"]
        for r in sorted(rows, key=lambda r: r["ticker"]):
            q = "–" if r.get("quality") is None else f"{r['quality']}/10"
            lines.append(f"| {r['ticker']} | {num(r.get('price'), 2)} | {', '.join(r.get('signals') or []) or '–'} | {q} | "
                         f"{num(r.get('fv'), 2)} | {num(r.get('upside'), 0, '%')} | {num(r.get('fpe1'))} | {num(r.get('fpe5'))} | {num(r.get('rsi_w'), 0)} |")
    return "\n".join(lines) + "\n"


# ─────────────────────────── Ablauf ───────────────────────────

def missing_reasons(uni: pd.DataFrame, px: dict[str, pd.DataFrame], missing: list[str], cfg: dict, px_report: dict | None = None) -> dict[str, list[str]]:
    """Warum eine Aktie im Lauf fehlt: neu an der Börse, Handel ausgesetzt oder schlicht keine Antwort von Yahoo."""
    short = set((px_report or {}).get("too_short") or [])
    ticker_of = dict(zip(uni["symbol"], uni["ticker"]))
    out: dict[str, list[str]] = {}
    for sym in missing:
        t = ticker_of.get(sym, sym)
        if t in short or (t in px and len(px[t]) < int(cfg["prices"]["min_bars"])):
            why = f"price history too short (under {int(cfg['prices']['min_bars'])} trading days)"
        elif t in px:
            why = f"no price for more than {int(cfg['prices'].get('stale_days', 10))} days"
        else:
            why = "no prices received from Yahoo"
        out.setdefault(why, []).append(sym)
    return out


def missing_last(uni: pd.DataFrame, px: dict[str, pd.DataFrame], missing: list[str]) -> dict[str, str]:
    """Letzter Handelstag je fehlender Aktie, für die Kurse kamen: zeigt, ob der Handel ruht oder Yahoo hinterherhinkt."""
    ticker_of = dict(zip(uni["symbol"], uni["ticker"]))
    return {sym: str(px[t].index[-1].date()) for sym in missing if (t := ticker_of.get(sym, sym)) in px and len(px[t])}


def run(cfg: dict, uni: pd.DataFrame, px: dict[str, pd.DataFrame], sec_cache: dict, yh_cache: dict,
        demo: bool = False, refresh_stats: dict | None = None, partial: bool = False,
        stmt_cache: dict | None = None, fx: yfund.Fx | None = None, px_report: dict | None = None) -> tuple[dict, list[dict], dict]:
    t0 = time.time()
    rows, missing, errors, details = build_rows(uni, px, sec_cache, yh_cache, cfg, stmt_cache, fx)
    rows.sort(key=lambda r: (-r.get("n_sig", 0), r["ticker"]))
    dates = sorted({r["date"] for r in rows})
    idx = [str(x) for x in uni["idx"]] if "idx" in uni.columns else ["S"] * len(uni)
    etf = _load_json(os.path.join(os.path.dirname(cfg["universe"].get("etf", "") or "x"), "report.json"), {}) if not demo else {}
    meta = {
        "version": VERSION,
        "generated_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
        "data_date": dates[-1] if dates else None,
        "demo": demo,
        "partial": partial,
        "n_universe": int(len(uni)),
        "n_rows": len(rows),
        "missing": missing,
        "missing_why": missing_reasons(uni, px, missing, cfg, px_report),
        "missing_last": missing_last(uni, px, missing),
        "errors": errors[:50],
        "n_with_fundamentals": sum(1 for r in rows if r.get("hist_years")),
        "n_with_estimates": sum(1 for r in rows if r.get("fpe1") is not None),
        "universe": {"sp500": sum(1 for x in idx if "S" in x), "etf": sum(1 for x in idx if "W" in x),
                     "allcap": sum(1 for x in idx if "A" in x),
                     # Offene Titel je Fonds: Beim All-Cap-Fonds zählen auch die noch nicht gesuchten mit.
                     "etf_as_of": etf.get("as_of"), "etf_open": (etf.get("funds") or {}).get("W", {}).get("n_open", etf.get("n_open")),
                     "allcap_open": (etf.get("funds") or {}).get("A", {}).get("n_open"), "etf_weight_share": etf.get("weight_share")},
        "signals": signals.signal_list(cfg),
        "thresholds": {
            "recent_days": cfg["signals"]["recent_days"], "recent_weeks": cfg["signals"]["recent_weeks"],
            "rsi_w_oversold": cfg["signals"]["rsi_w_oversold"], "below_sma_pct": cfg["signals"]["below_sma_pct"],
            "vh_mode": cfg["vh"]["mode"], "risk_free": cfg["fundamentals"]["risk_free"],
            "equity_premium": cfg["fundamentals"]["equity_premium"],
        },
        "refresh": refresh_stats or {},
        "statements": {"direkt": sum(1 for v in (stmt_cache or {}).values() if v.get("via") == "direkt"),
                       "tabellen": sum(1 for v in (stmt_cache or {}).values() if v.get("via") == "tabellen"),
                       "leer": sum(1 for v in (stmt_cache or {}).values() if v.get("empty"))},
        "seconds": round(time.time() - t0, 1),
        "sources": "Prices, estimates and non-US financial statements: Yahoo Finance (via yfinance). US financial statements: SEC EDGAR. "
                   "Stock list: S&P 500 (github.com/datasets/s-and-p-500-companies) and the holdings of the "
                   "Vanguard FTSE All-World UCITS ETF and the Vanguard FTSE Global All Cap Index Fund according to the fund pages.",
    }
    return meta, rows, details


def hot_tickers(cfg: dict, uni: pd.DataFrame) -> set[str]:
    """Aktien, die gerade Aufmerksamkeit haben: aktive Signale im letzten Lauf oder auf der Kandidatenliste."""
    state = _load_json(os.path.join(state_dir(cfg), "signals.json"), {})
    hot = {t for t, sig in (state.get("signals") or {}).items() if sig}
    cand = _load_json(os.path.join(cfg["output"]["dir"], "candidates.json"), {})
    hot |= {it.get("ticker") for it in (cand.get("items") or []) + (cand.get("near") or [])}
    symbol_to_ticker = {r.symbol: r.ticker for r in uni.itertuples()}
    return {symbol_to_ticker.get(t, t) for t in hot if t}


def _env_int(name: str) -> int | None:
    try:
        v = int(os.environ.get(name, "").strip() or 0)
    except ValueError:
        return None
    return v if v > 0 else None


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Aktien-Screener")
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
    for env, key in (("REFRESH_MAX", "max_refresh_per_run"), ("REFRESH_MINUTES", "refresh_minutes")):
        if _env_int(env):                         # einmalig mehr auffrischen, etwa beim ersten Lauf mit neuer Aktienliste
            cfg["fundamentals"][key] = _env_int(env)
    cache_dir = cfg["output"]["cache_dir"]
    refresh_stats: dict[str, Any] = {}
    px_report: dict[str, Any] = {}
    stmt_cache: dict = {}
    fx = yfund.Fx()
    extra = universe.load_extra(cfg["universe"].get("extra", ""))
    extra_px: dict[str, Any] = {}

    if args.demo:
        from . import demo

        uni, px, sec_cache, yh_cache = demo.build()
        extra, extra_px = demo.funds()
        log.info("Demo-Lauf mit %d erfundenen Aktien", len(uni))
    else:
        uni = universe.load(cfg)
        if args.tickers:
            wanted = {t.strip().upper() for t in args.tickers.split(",") if t.strip()}
            uni = uni[uni["symbol"].str.upper().isin(wanted) | uni["ticker"].str.upper().isin(wanted)]
            extra = extra[extra["ticker"].str.upper().isin(wanted)]
        if args.limit:
            uni = uni.head(args.limit)
            extra = extra.head(0)
        uni = uni.reset_index(drop=True)
        log.info("Aktienliste: %d Aktien", len(uni))

        px = prices.download(list(uni["ticker"]), cfg, px_report)
        cut = prices.trim_unfinished(px)
        if cut:
            log.info("Bei %d Aktien die Kerze des laufenden Handelstags abgeschnitten (dort ist die Börse noch offen)", cut)
        coverage = len(px) / max(1, len(uni))
        log.info("Kurse für %d von %d Aktien (%.0f %%)", len(px), len(uni), coverage * 100)
        if coverage < float(cfg["prices"]["min_coverage"]):
            log.error("Zu wenige Kursdaten (%.0f %%). Das bisherige Ergebnis bleibt unverändert.", coverage * 100)
            return 2

        sec_cache = Cache(os.path.join(cache_dir, "sec"), legacy=os.path.join(cache_dir, "sec.json")).load()
        yh_cache = Cache(os.path.join(cache_dir, "yahoo"), legacy=os.path.join(cache_dir, "yahoo.json")).load()
        stmt_cache = Cache(os.path.join(cache_dir, "abschluss")).load()
        if not args.no_refresh:
            deadline = time.time() + 60.0 * float(cfg["fundamentals"]["refresh_minutes"])
            refresh_stats["sec"] = refresh_sec(uni, sec_cache, cfg)
            need = {r.ticker for r in uni.itertuples() if needs_statements(r, sec_cache)}
            refresh_stats["yahoo"] = refresh_yahoo(uni, yh_cache, cfg, hot_tickers(cfg, uni), stmt_cache, need, deadline)
            log.info("Auffrischung: %s", refresh_stats)
        for cache in (sec_cache, yh_cache, stmt_cache):
            cache.save(clean)
        fx = load_fx(yh_cache, stmt_cache, cfg)
        try:
            extra_px = funds.load(extra, cfg)
        except Exception:                         # ohne ETFs bleibt der Screener selbst vollständig
            log.exception("Kurse der ETFs und Zweitnotierungen fehlgeschlagen")

    partial = bool(args.tickers or args.limit) and not args.demo
    meta, rows, details = run(cfg, uni, px, sec_cache, yh_cache, demo=args.demo, refresh_stats=refresh_stats, partial=partial,
                              stmt_cache=stmt_cache, fx=fx, px_report=px_report)
    write_outputs(rows, meta, cfg, details)
    more: list[dict] = []
    try:
        more = funds.build(extra, extra_px, rows, px, dict(zip(uni["symbol"], uni["ticker"])), cfg)
        write_details({x["row"]["ticker"]: x["detail"] for x in more}, cfg["output"]["dir"])
        funds.write(more, meta["data_date"], cfg["output"]["dir"])
        funds.write_fx(fx, cfg["output"]["dir"])
    except Exception:
        log.exception("ETFs und Zweitnotierungen fehlgeschlagen")
    try:
        from . import bars

        bars.write(uni, px, yh_cache, rows, meta["data_date"], cfg["output"]["dir"], more)
    except Exception:                             # der Screener selbst bleibt auch ohne neue Chartdaten brauchbar
        log.exception("Kursdateien für den Online-Chart fehlgeschlagen")
    cand, mail, makro = None, None, None
    if not partial and not args.demo:             # Reiter »Makro«: braucht die ganze Liste, Beispieldaten gibt es dafür nicht
        try:
            from . import macro

            makro = macro.run(cfg, uni, px, out=cfg["output"]["dir"], state=os.path.join(state_dir(cfg), "macro"),
                              fetch=not args.no_refresh)
        except Exception:
            log.exception("Makro-Indikatoren fehlgeschlagen")
    if not partial:                              # Kandidaten brauchen die ganze Liste, ein Testlauf hat sie nicht
        try:
            from . import candidates, notify

            cand = candidates.run(cfg, uni, px, sec_cache, yh_cache, rows, asof=None if args.demo else prices.week_asof())
            mail = notify.daily(cand, meta, cfg)
            candidates.note_mail(cfg, cand, mail)
        except Exception:                        # die Daten des Laufs sind geschrieben und bleiben gültig
            log.exception("Kandidaten oder E-Mail fehlgeschlagen")
            mail = mail or "Error in the candidates, no email was sent (details in the log)"
    md = summary_markdown(meta, rows, cand, mail, makro)
    log.info("Fertig: %d Aktien, %d ohne Kurse, %d Rechenfehler, %.0f s Rechenzeit",
             meta["n_rows"], len(meta["missing"]), len(meta["errors"]), meta["seconds"])
    step = os.environ.get("GITHUB_STEP_SUMMARY")
    if step:
        with open(step, "a", encoding="utf-8") as fh:
            fh.write(md)
    return 0


if __name__ == "__main__":
    sys.exit(main())
