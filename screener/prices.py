"""Kursdaten von Yahoo Finance (über yfinance) und Umrechnung in Wochen- und Monatskerzen.

Verwendet werden splitbereinigte, aber nicht dividendenbereinigte Kurse. Das entspricht der
Standardansicht in TradingView und hält gleitende Durchschnitte und Hochs/Tiefs vergleichbar.
"""
from __future__ import annotations

import logging
import time
from typing import Any

import numpy as np
import pandas as pd

log = logging.getLogger("screener.prices")
FIELDS = ["Open", "High", "Low", "Close", "Volume"]
EXTRA = ["Stock Splits", "Dividends"]      # Ereignisse aus yfinance (actions=True)


def yahoo_symbol(symbol: str) -> str:
    """S&P-Schreibweise (BRK.B) in Yahoo-Schreibweise (BRK-B)."""
    return symbol.strip().upper().replace(".", "-")


def _clean(df: pd.DataFrame) -> pd.DataFrame | None:
    if df is None or len(df) == 0:
        return None
    df = df.copy()
    if isinstance(df.columns, pd.MultiIndex):
        df.columns = [c[-1] if c[-1] in FIELDS + ["Adj Close", "Stock Splits", "Dividends"] else c[0] for c in df.columns]
    missing = [f for f in FIELDS if f not in df.columns]
    if missing:
        return None
    for extra in EXTRA:
        if extra not in df.columns:
            df[extra] = 0.0
    df = df[FIELDS + EXTRA]
    df = df[~df.index.duplicated(keep="last")].sort_index()
    idx = pd.DatetimeIndex(df.index)
    if idx.tz is not None:
        idx = idx.tz_localize(None)
    df.index = idx.normalize()
    df = df.dropna(subset=["Close", "High", "Low"])
    df = df[(df["Close"] > 0) & (df["Low"] > 0)]
    df["Open"] = df["Open"].fillna(df["Close"])
    df["Volume"] = df["Volume"].fillna(0.0)
    df[EXTRA] = df[EXTRA].fillna(0.0)
    return df.astype(float) if len(df) else None


def split_frames(raw: pd.DataFrame, symbols: list[str]) -> dict[str, pd.DataFrame]:
    """Zerlegt das Ergebnis von yf.download in je einen DataFrame pro Aktie."""
    out: dict[str, pd.DataFrame] = {}
    if raw is None or len(raw) == 0:
        return out
    if not isinstance(raw.columns, pd.MultiIndex):
        if len(symbols) == 1:
            df = _clean(raw)
            if df is not None:
                out[symbols[0]] = df
        return out
    lvl0 = set(raw.columns.get_level_values(0))
    ticker_level = 0 if any(s in lvl0 for s in symbols) else 1
    for sym in symbols:
        try:
            sub = raw.xs(sym, axis=1, level=ticker_level)
        except KeyError:
            continue
        df = _clean(sub)
        if df is not None:
            out[sym] = df
    return out


SINGLE_MAX = 40                                   # so viele fehlende Aktien werden zum Schluss noch einzeln versucht


def download(symbols: list[str], cfg: dict, report: dict | None = None) -> dict[str, pd.DataFrame]:
    """Lädt Tageskurse für alle Aktien in Blöcken, mit Wiederholungen für fehlende Titel.

    `report` nimmt auf, was fehlt und warum: `too_short` (Kurse kamen, aber zu wenig Historie), `no_data` (nichts
    trotz aller Versuche) und `single` (erst der Einzelabruf am Schluss hatte Erfolg).
    """
    import yfinance as yf

    try:
        yf.config.network.retries = 2
    except Exception:
        pass
    pc = cfg["prices"]
    result: dict[str, pd.DataFrame] = {}
    too_short: set[str] = set()          # Daten kamen an, aber zu wenig Historie: kein Netzwerkproblem, nicht wiederholen
    todo = list(symbols)
    for attempt in range(int(pc["retries"]) + 1):
        if not todo:
            break
        chunk_size = int(pc["chunk"]) if attempt == 0 else max(5, int(pc["chunk"]) // (2 * attempt))
        if attempt:
            wait = 30 * attempt
            log.info("Wiederholung %d für %d Aktien nach %ds Pause", attempt, len(todo), wait)
            time.sleep(wait)
        for i in range(0, len(todo), chunk_size):
            chunk = todo[i:i + chunk_size]
            try:
                raw = yf.download(chunk, period=pc["period"], interval="1d", auto_adjust=False, actions=True,
                                  group_by="ticker", threads=True, progress=False)
                frames = split_frames(raw, chunk)
            except Exception as exc:      # Netzwerk- oder Yahoo-Fehler: später erneut versuchen
                log.warning("Abruf fehlgeschlagen (%s): %s", ",".join(chunk[:3]), exc)
                frames = {}
            for sym, df in frames.items():
                if len(df) >= int(pc["min_bars"]):
                    result[sym] = df
                else:
                    too_short.add(sym)
            time.sleep(float(pc["pause"]))
        todo = [s for s in symbols if s not in result and s not in too_short]
    # Letzter Versuch für die wenigen, die im Sammelabruf nie ankamen: einzeln und auf anderem Weg. Bei einer ganzen
    # Liste ohne Antwort (Yahoo nicht erreichbar) lohnt das nicht.
    single: list[str] = []
    if 0 < len(todo) <= SINGLE_MAX and hasattr(yf, "Ticker"):
        for sym in list(todo):
            try:
                df = _clean(yf.Ticker(sym).history(period=pc["period"], interval="1d", auto_adjust=False, actions=True))
            except Exception as exc:
                if exc.__class__.__name__ == "YFRateLimitError":
                    break
                df = None
            if df is not None and len(df) >= int(pc["min_bars"]):
                result[sym] = df
                single.append(sym)
            elif df is not None:
                too_short.add(sym)
            time.sleep(float(pc["pause"]) / 4.0)
        todo = [s for s in todo if s not in result and s not in too_short]
        if single:
            log.info("Erst im Einzelabruf geladen: %s", ", ".join(single))
    if too_short:
        log.warning("Zu kurze Kurshistorie (unter %d Tagen): %s", int(pc["min_bars"]), ", ".join(sorted(too_short)))
    if todo:
        log.warning("Ohne Kursdaten: %s", ", ".join(todo))
    if report is not None:
        report.update({"too_short": sorted(too_short), "no_data": list(todo), "single": single})
    return result


# Spätester Handelsschluss je Börsenplatz in UTC (Stunden), über Sommer- und Winterzeit hinweg und mit Luft für
# Schlussauktion und verzögert gelieferte Kurse. Schlüssel ist die Endung des Yahoo-Kürzels.
CLOSE_UTC: dict[str, float] = {
    **dict.fromkeys(("NZ", "AX", "T", "KS", "KQ", "TW", "TWO", "SS", "SZ", "HK", "PS", "SI", "KL", "JK", "BK", "VN", "NS", "BO", "KA"), 11.5),
    **dict.fromkeys(("SR", "QA", "KW", "AE", "AD", "CA", "TA", "JO", "IS"), 16.0),
    **dict.fromkeys(("L", "IL", "DE", "PA", "AS", "BR", "MI", "MC", "SW", "ST", "CO", "HE", "OL", "VI", "WA", "AT", "BD", "IC", "IR", "LS",
                     "RO", "PR", "LU"), 17.25),
}
CLOSE_LATEST = 21.5                               # Amerika (New York, Toronto, São Paulo, Mexiko) und alles Unbekannte


def _utc(now: Any = None) -> pd.Timestamp:
    now = pd.Timestamp.now(tz="UTC") if now is None else pd.Timestamp(now)
    return now.tz_convert("UTC").tz_localize(None) if now.tzinfo is not None else now


def last_closed(symbol: str, now: Any = None) -> pd.Timestamp:
    """Der letzte Tag, dessen Handel an der Börse dieser Aktie sicher beendet ist.

    Der tägliche Lauf startet nach US-Schluss, oft mit Verspätung bis nach Mitternacht UTC. Dann hat in Neuseeland,
    Australien, Japan und Korea schon der nächste Handelstag begonnen; ein von Hand gestarteter Lauf am Vormittag
    trifft Europa mitten im Handel. Kerzen eines noch laufenden Tages sind unfertig und zählen nicht.
    """
    now = _utc(now)
    suffix = symbol.rsplit(".", 1)[1].upper() if "." in symbol else ""
    day = now.normalize()
    return day if now >= day + pd.Timedelta(hours=CLOSE_UTC.get(suffix, CLOSE_LATEST)) else day - pd.Timedelta(days=1)


def week_asof(now: Any = None) -> pd.Timestamp:
    """Bis zu diesem Tag gelten Wochen als abgeschlossen: der Freitag zählt ab Freitag 21:30 UTC (nach US-Schluss).

    Damit steht ein Wochensignal auch für Börsen fest, die freitags nicht handeln (Feiertag, oder eine Handelswoche
    von Sonntag bis Donnerstag), aber nicht schon am Freitagvormittag.
    """
    return (_utc(now) - pd.Timedelta(hours=CLOSE_LATEST)).normalize()


def trim_unfinished(px: dict[str, pd.DataFrame], now: Any = None) -> int:
    """Schneidet Kerzen ab, deren Handelstag an der jeweiligen Börse noch läuft. Gibt zurück, bei wie vielen Aktien."""
    now = _utc(now)
    n = 0
    for t, df in list(px.items()):
        cut = last_closed(t, now)
        if len(df) and df.index[-1] > cut:
            px[t] = df.loc[:cut]
            n += 1
    return n


def to_weekly(df: pd.DataFrame) -> pd.DataFrame:
    """Wochenkerzen (Woche endet freitags). Die laufende Woche ist als letzte, unfertige Kerze enthalten."""
    agg = {"Open": "first", "High": "max", "Low": "min", "Close": "last", "Volume": "sum"}
    w = df.resample("W-FRI").agg(agg)
    return w.dropna(subset=["Close"])


def to_monthly(df: pd.DataFrame) -> pd.DataFrame:
    agg = {"Open": "first", "High": "max", "Low": "min", "Close": "last", "Volume": "sum"}
    try:
        m = df.resample("ME").agg(agg)
    except ValueError:                    # ältere pandas-Versionen kennen nur "M"
        m = df.resample("M").agg(agg)
    return m.dropna(subset=["Close"])


def split_factor_after(df: pd.DataFrame, date: str | pd.Timestamp) -> float:
    """Produkt aller Split-Verhältnisse nach einem Datum (z. B. 4.0 nach einem 4:1-Split)."""
    s = df["Stock Splits"]
    s = s[(s.index > pd.Timestamp(date)) & (s > 0)]
    return float(np.prod(s.values)) if len(s) else 1.0


def close_on_or_before(df: pd.DataFrame, date: str | pd.Timestamp) -> float:
    sub = df.loc[:pd.Timestamp(date), "Close"]
    return float(sub.iloc[-1]) if len(sub) else float("nan")


def dividends_between(df: pd.DataFrame, start: str | pd.Timestamp, end: str | pd.Timestamp) -> float:
    """Summe der Dividenden je Aktie im Zeitraum (start, end]. NaN, wenn die Kurshistorie den Zeitraum nicht abdeckt."""
    if df is None or len(df) == 0 or "Dividends" not in df.columns:
        return float("nan")
    a, b = pd.Timestamp(start), pd.Timestamp(end)
    if df.index[0] > a + pd.Timedelta(days=10) or df.index[-1] < b - pd.Timedelta(days=10):
        return float("nan")
    d = df["Dividends"]
    return float(d[(d.index > a) & (d.index <= b)].sum())
