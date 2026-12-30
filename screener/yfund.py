"""Jahresabschlüsse von Yahoo Finance für Firmen, die nicht bei der US-Börsenaufsicht melden.

Yahoo liefert höchstens die letzten vier Geschäftsjahre, in der Währung des Abschlusses. Dieses Modul bringt sie in
dieselbe Form wie die SEC-Daten (sec.extract_annual) und rechnet sie in die Einheit des Kurses um, damit
fundamentals.analyse unverändert darauf rechnen kann.

Grenzen: vier Jahre statt zehn (Wachstum über zehn Jahre und die Kriterien zur Stabilität des EBIT bleiben leer),
kein Meldedatum (für Backtests ungeeignet) und Yahoos eigene Zuordnung der Bilanzposten.
"""
from __future__ import annotations

import datetime as dt
import math
import time
from typing import Any

import numpy as np
import pandas as pd

# Feld → Yahoo-Posten in der Reihenfolge der Vorliebe
ITEMS: dict[str, list[str]] = {
    "revenue": ["TotalRevenue", "OperatingRevenue"],
    "ebit_op": ["OperatingIncome"],
    "ebit_alt": ["EBIT"],
    "net_income": ["NetIncomeCommonStockholders", "NetIncome"],
    "ocf": ["OperatingCashFlow"],
    "capex": ["CapitalExpenditure"],
    "interest_fin": ["InterestPaidCFF"],        # gezahlte Zinsen, die nicht schon im operativen Cashflow stecken
    "dividends": ["CashDividendsPaid", "CommonStockDividendPaid"],
    "buybacks": ["RepurchaseOfCapitalStock"],
    "equity": ["StockholdersEquity", "CommonStockEquity"],
    "assets": ["TotalAssets"],
    "liab_current": ["CurrentLiabilities"],
    "goodwill": ["Goodwill"],
    "cash": ["CashCashEquivalentsAndShortTermInvestments", "CashAndCashEquivalents"],
    "debt": ["TotalDebt"],
    "shares": ["DilutedAverageShares", "BasicAverageShares", "OrdinarySharesNumber", "ShareIssued"],
}
ALL_KEYS = [k for ks in ITEMS.values() for k in ks]
FLOWS = ("revenue", "ebit", "net_income", "ocf", "capex", "interest_fin", "dividends", "buybacks")      # über das Jahr verdient: Durchschnittskurs
STOCKS = ("equity", "assets", "liab_current", "goodwill", "cash", "debt")               # Stand am Stichtag: Kurs zum Stichtag
# Kurs-Einheiten, die kleiner sind als die Währung: Londoner Kurse stehen in Pence, Bilanzen in Pfund.
UNITS = {"GBp": ("GBP", 100.0), "GBX": ("GBP", 100.0), "ZAc": ("ZAR", 100.0), "ZAC": ("ZAR", 100.0), "ILA": ("ILS", 100.0),
         "KWF": ("KWD", 1000.0)}
MONEY_FIN = ("totalDebt", "totalCash", "ebitda", "totalRevenue", "operatingCashflow", "freeCashflow",
             "netIncomeToCommon")                                                       # in Yahoos »financialCurrency«
MONEY_QUOTE = ("marketCap", "enterpriseValue")                                          # in der Währung des Kurses
QUOTE_PS = ("trailingEps", "forwardEps", "bookValue")       # je Aktie; Yahoo rechnet sie selbst in die Währung des Kurses um
EST_EPS = ("eps_0y", "eps_1y", "eps_year_ago")              # Schätzungen je Aktie, in der Währung der Analysten
EST_REV = ("rev_0y", "rev_1y", "rev_year_ago")              # Umsatzschätzungen, ebenso


def _num(x: Any) -> float | None:
    try:
        f = float(x)
    except (TypeError, ValueError):
        return None
    return f if math.isfinite(f) else None


def parse_payload(result: list[dict]) -> dict[str, Any] | None:
    """Liest die Antwort der Yahoo-Schnittstelle für Jahreswerte: Liste aus einem Eintrag je Posten."""
    values: dict[str, dict[str, float]] = {}
    currency: dict[str, int] = {}
    for block in result or []:
        if not isinstance(block, dict):
            continue
        for key, series in block.items():
            if not key.startswith("annual") or not isinstance(series, list):
                continue
            name = key[len("annual"):]
            for point in series:
                if not isinstance(point, dict):
                    continue
                raw = _num((point.get("reportedValue") or {}).get("raw"))
                end = str(point.get("asOfDate") or "")[:10]
                if raw is None or len(end) != 10 or str(point.get("periodType") or "12M") != "12M":
                    continue
                values.setdefault(name, {})[end] = raw
                cur = point.get("currencyCode")
                if isinstance(cur, str) and cur and name not in ("DilutedAverageShares", "BasicAverageShares", "OrdinarySharesNumber", "ShareIssued"):
                    currency[cur] = currency.get(cur, 0) + 1
    return _assemble(values, max(currency, key=currency.get) if currency else None)


def parse_frames(frames: list[pd.DataFrame | None], currency: str | None) -> dict[str, Any] | None:
    """Dasselbe aus den Tabellen von yfinance (Zeilen: Posten, Spalten: Geschäftsjahres-Ende)."""
    values: dict[str, dict[str, float]] = {}
    for df in frames:
        if df is None or not len(df):
            continue
        for label in df.index:
            name = str(label).replace(" ", "")
            for col, v in df.loc[label].items():
                f = _num(v)
                if f is not None:
                    values.setdefault(name, {})[pd.Timestamp(col).strftime("%Y-%m-%d")] = f
    return _assemble(values, currency)


def _assemble(values: dict[str, dict[str, float]], currency: str | None) -> dict[str, Any] | None:
    ends = sorted(set(values.get("TotalRevenue", {})) | set(values.get("NetIncome", {})) | set(values.get("NetIncomeCommonStockholders", {})))
    if not ends:
        return None

    def pick(field: str, end: str) -> float | None:
        for key in ITEMS[field]:
            v = values.get(key, {}).get(end)
            if v is not None:
                return v
        return None

    years = []
    for end in ends[-6:]:
        ebit, est = pick("ebit_op", end), False
        if ebit is None:
            ebit, est = pick("ebit_alt", end), True
        row: dict[str, Any] = {"end": end, "filed": None, "first_filed": None, "revenue": pick("revenue", end), "ebit": ebit,
                               "ebit_est": bool(est and ebit is not None), "net_income": pick("net_income", end), "ocf": pick("ocf", end)}
        for field in ("capex", "dividends", "buybacks"):
            v = pick(field, end)
            row[field] = abs(v) if v is not None else None
        v = pick("interest_fin", end)
        row["interest_fin"] = max(0.0, -v) if v is not None else None        # Yahoo zeigt Auszahlungen als negative Zahl
        for field in ("equity", "assets", "liab_current", "goodwill", "cash", "debt", "shares"):
            row[field] = pick(field, end)
        row["shares_filed"] = None
        years.append(row)
    return {"source": "yahoo", "currency": currency, "years": years}


def fetch(symbol: str, pause: float = 0.5, fallback_currency: str | None = None) -> dict[str, Any] | None:
    """Holt die Jahresabschlüsse einer Aktie. None, wenn Yahoo nichts liefert. Ein Abruf statt drei: Die drei
    Tabellen kommen von derselben Schnittstelle, hier wird nur nach den benötigten Posten gefragt."""
    import yfinance as yf

    tk = yf.Ticker(symbol)
    rec = None
    try:
        fin = tk._fundamentals.financials
        end = int(time.time()) + 86400
        url = (f"https://query2.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/{symbol}?symbol={symbol}"
               f"&type={','.join('annual' + k for k in ALL_KEYS)}&period1=1483142400&period2={end}")
        rec = parse_payload(fin._fetch_fundamentals_payload(url))
        if rec is not None:
            rec["via"] = "direkt"
    except Exception as exc:
        if exc.__class__.__name__ == "YFRateLimitError":
            raise
        rec = None
    if rec is None:                                   # Umweg über die fertigen Tabellen von yfinance (drei Abrufe)
        frames = []
        for getter in ("get_income_stmt", "get_balance_sheet", "get_cashflow"):
            try:
                frames.append(getattr(tk, getter)(freq="yearly"))
            except Exception as exc:
                if exc.__class__.__name__ == "YFRateLimitError":
                    raise
                frames.append(None)
        rec = parse_frames(frames, fallback_currency)
        if rec is not None:
            rec["via"] = "tabellen"
    time.sleep(pause)
    if rec is not None:
        rec["fetched_at"] = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")
    return rec


# ─────────────────────────── Währungen ───────────────────────────

class Fx:
    """Wechselkurse: je Währung die Reihe »Einheiten je US-Dollar« (Yahoo-Symbol EUR=X, JPY=X …)."""

    def __init__(self, per_usd: dict[str, pd.Series] | None = None):
        self.per_usd = {k: v.dropna().sort_index() for k, v in (per_usd or {}).items() if v is not None and len(v.dropna())}

    def has(self, cur: str) -> bool:
        return cur == "USD" or cur in self.per_usd

    def _at(self, cur: str, date: pd.Timestamp | None, avg_days: int = 0) -> float | None:
        if cur == "USD":
            return 1.0
        s = self.per_usd.get(cur)
        if s is None or not len(s):
            return None
        if date is None:
            return float(s.iloc[-1])
        if avg_days:
            part = s.loc[date - pd.Timedelta(days=avg_days):date]
            if len(part) >= 20:
                return float(part.mean())
        part = s.loc[:date]
        if len(part) and (date - part.index[-1]).days <= 45:
            return float(part.iloc[-1])
        return None

    def rate(self, src: str, dst: str, date: Any = None, avg_days: int = 0) -> float | None:
        """Wie viele Einheiten von `dst` ist eine Einheit von `src` wert? Zum Datum, sonst zuletzt."""
        if src == dst:
            return 1.0
        d = None if date is None else pd.Timestamp(date)
        a, b = self._at(src, d, avg_days), self._at(dst, d, avg_days)
        if a is None or b is None or a <= 0:
            return None
        return b / a


def fx_symbols(currencies: set[str]) -> list[str]:
    return sorted(f"{c}=X" for c in currencies if c and c != "USD" and len(c) == 3)


def quote_unit(currency: str | None) -> tuple[str | None, float]:
    """Währung und Stückelung des Kurses: ("GBP", 100) für Londoner Kurse in Pence."""
    if not currency:
        return None, 1.0
    if currency in UNITS:
        return UNITS[currency]
    return currency.upper() if len(currency) == 3 else None, 1.0


def major(currency: Any) -> str | None:
    """Die Währung ohne Stückelung: "GBP" für "GBp"."""
    return quote_unit(currency)[0] if isinstance(currency, str) and currency else None


def eps_factor(yh: dict, fx_major: float | None, unit: float, same_currency: bool) -> float | None:
    """Faktor, der Yahoos Gewinn je Aktie (letzte zwölf Monate, »Forward EPS«, Buchwert) in die Einheit des Kurses bringt.

    Yahoo rechnet diese Werte in die Währung des Kurses um, nennt Kurse aber teils in Pence. Das eigene KGV von
    Yahoo verrät die Einheit: Kurs geteilt durch KGV ist der Gewinn je Aktie in der Einheit des Kurses. Passt keine
    der denkbaren Umrechnungen dazu, gibt es keinen Faktor und damit kein KGV.
    """
    price = _num(yh.get("currentPrice")) or _num(yh.get("regularMarketPrice"))
    cands = [1.0, unit]
    if fx_major is not None:
        cands += [fx_major, fx_major * unit]
    obs = []
    for pe_key, eps_key in (("trailingPE", "trailingEps"), ("forwardPE", "forwardEps")):
        pe, eps = _num(yh.get(pe_key)), _num(yh.get(eps_key))
        if price and pe and eps and pe > 0 and eps > 0:
            obs.append(price / pe / eps)
    for o in obs:
        best = min(cands, key=lambda c: abs(math.log(o / c)))
        if abs(math.log(o / best)) < 0.12:
            return best
    if not obs and same_currency:
        return unit
    return None


def estimate_currency(yh: dict, q_cur: str, fin_cur: str, fx: Fx) -> str | None:
    """In welcher Währung stehen die Schätzungen der Analysten? None, wenn es sich nicht sicher sagen lässt.

    Das ist je Aktie verschieden: bei AIA (Kurs in Hongkong-Dollar) stehen sie in US-Dollar wie der Abschluss, bei
    AngloGold in Johannesburg in Rand wie der Kurs. Yahoo nennt die Währung dazu (`eps_cur`). Bei Datensätzen ohne
    diese Angabe hilft der Vergleich mit Yahoos »Forward EPS«, das in der Währung des Kurses steht: Liegt es genau um
    den Wechselkurs neben der Schätzung fürs nächste Jahr, stehen die Schätzungen in der Währung des Abschlusses.
    Sonst entscheidet bei weit auseinanderliegenden Währungen der Gewinn der letzten zwölf Monate; bei eng
    beieinanderliegenden (Franken und Dollar) bleibt es offen. »Forward EPS« allein taugt nicht als Maßstab: Yahoo
    führt es nach Aktiensplits teils monatelang nicht nach.
    """
    named = major(yh.get("eps_cur"))
    if named is not None:
        return named
    if fin_cur == q_cur:
        return q_cur
    rate = fx.rate(fin_cur, q_cur)
    if rate is None or rate <= 0:
        return None
    gap = abs(math.log(rate))
    fwd, e1 = _num(yh.get("forwardEps")), _num(yh.get("eps_1y"))
    if fwd and e1 and fwd > 0 and e1 > 0 and gap > 0.06 and abs(math.log(fwd / e1 / rate)) < 0.03:
        return fin_cur
    ttm, eya = _num(yh.get("trailingEps")), _num(yh.get("eps_year_ago"))
    if ttm and eya and ttm > 0 and eya > 0 and gap > math.log(4.0):
        if 0.5 <= ttm / eya <= 2.0:
            return q_cur
        if 0.5 <= ttm / eya / rate <= 2.0:
            return fin_cur
    return None


def localise(rec: dict | None, yh: dict | None, fx: Fx) -> tuple[dict | None, dict, list[str]]:
    """Bringt Abschluss und Yahoo-Kennzahlen in die Einheit des Kurses. Gibt (Abschluss, Kennzahlen, Hinweise) zurück.

    Für US-Aktien in Dollar ändert sich nichts. Was sich nicht sicher umrechnen lässt, wird leer statt geraten.
    Vier Währungen können im Spiel sein: die des Kurses (samt Stückelung wie Pence), die des Abschlusses, die von
    Yahoos Kennzahlen (»financialCurrency«) und die der Analystenschätzungen.
    """
    yh = dict(yh or {})
    notes: list[str] = []
    q_cur, unit = quote_unit(yh.get("currency") if isinstance(yh.get("currency"), str) else None)
    yh_fin = yh.get("financialCurrency") if isinstance(yh.get("financialCurrency"), str) and yh.get("financialCurrency") else None
    stmt_cur = None
    if rec is not None:
        stmt_cur = (rec.get("currency") or yh_fin) if rec.get("source") == "yahoo" else "USD"     # SEC-Daten stehen in Dollar
    if q_cur is None:
        if rec is not None and rec.get("source") == "yahoo":
            notes.append("Price currency unknown: financial statements cannot be used for now")
            rec = None
        return rec, yh, notes
    info_cur = yh_fin or stmt_cur or q_cur
    stmt_cur = stmt_cur or info_cur
    if (q_cur == stmt_cur == info_cur and unit == 1.0
            and major(yh.get("eps_cur")) in (None, q_cur) and major(yh.get("rev_cur")) in (None, q_cur)):
        return rec, yh, notes

    e_cur = estimate_currency(yh, q_cur, info_cur, fx)       # vor dem Umrechnen: vergleicht Yahoos Rohwerte

    # ── Kennzahlen von Yahoo ──
    now = fx.rate(info_cur, q_cur)
    for k in MONEY_QUOTE:
        v = _num(yh.get(k))
        yh[k] = v * unit if v is not None else None
    for k in MONEY_FIN:
        v = _num(yh.get(k))
        yh[k] = v * now * unit if v is not None and now is not None else None
    k_ps = eps_factor(yh, now, unit, q_cur == info_cur)
    had_ps = any(_num(yh.get(k)) is not None for k in QUOTE_PS)
    for k in QUOTE_PS:
        v = _num(yh.get(k))
        yh[k] = v * k_ps if v is not None and k_ps is not None else None
    if k_ps is None and had_ps:
        notes.append("Yahoo’s EPS cannot be converted reliably into the price unit: left empty")

    # ── Schätzungen der Analysten ──
    had_eps = any(_num(yh.get(k)) is not None for k in EST_EPS)
    had_rev = any(_num(yh.get(k)) is not None for k in EST_REV)
    r_cur = major(yh.get("rev_cur")) or e_cur
    k_eps = fx.rate(e_cur, q_cur) if e_cur is not None else None
    k_rev = fx.rate(r_cur, q_cur) if r_cur is not None else None
    for keys, k in ((EST_EPS, k_eps), (EST_REV, k_rev)):
        for key in keys:
            v = _num(yh.get(key))
            yh[key] = v * k * unit if v is not None and k is not None else None
    if (had_eps and e_cur is None) or (had_rev and r_cur is None):
        notes.append("Currency of Yahoo’s analyst estimates unclear: estimates and forward P/E left empty")
    elif (had_eps and k_eps is None) or (had_rev and k_rev is None):
        notes.append(f"No exchange rate {e_cur if had_eps and k_eps is None else r_cur}/{q_cur}: estimates and forward P/E left empty")
    # Größenordnung gegenprüfen: Liegt der geschätzte Gewinn um mehr als das 25-Fache neben dem der letzten zwölf
    # Monate, stimmt Währung oder Stückelung nicht (Yen statt Dollar, Pence statt Pfund).
    ttm, eya = _num(yh.get("trailingEps")), _num(yh.get("eps_year_ago"))
    if ttm and eya and ttm > 0 and eya > 0 and not 1 / 25 <= eya / ttm <= 25:
        for key in EST_EPS + EST_REV:
            yh[key] = None
        notes.append("Yahoo’s analyst estimates do not match the scale of earnings: estimates and forward P/E left empty")

    cur_note = stmt_cur if rec is not None else info_cur
    if cur_note != q_cur:
        notes.append(f"Statements in {cur_note}, price in {q_cur}: converted at the exchange rate")

    # ── Abschluss ──
    if rec is None:
        return None, yh, notes
    if stmt_cur == q_cur and unit == 1.0:
        return rec, yh, notes
    base = fx.rate(stmt_cur, q_cur)
    if base is None:
        notes.append(f"No exchange rate {stmt_cur}/{q_cur}: financial statements cannot be used")
        return None, yh, notes
    years = []
    for y in rec.get("years") or []:
        end = y.get("end")
        f_flow = fx.rate(stmt_cur, q_cur, end, avg_days=365) or base
        f_stock = fx.rate(stmt_cur, q_cur, end) or base
        z = dict(y)
        for k in FLOWS:
            if z.get(k) is not None:
                z[k] = z[k] * f_flow * unit
        for k in STOCKS:
            if z.get(k) is not None:
                z[k] = z[k] * f_stock * unit
        years.append(z)
    out = dict(rec)
    out["years"] = years
    return out, yh, notes


def fix_share_basis(years: list[dict], px: pd.DataFrame | None, shares_now: float | None) -> list[float | None]:
    """Aktienzahl je Geschäftsjahr auf heutiger Basis.

    Unklar ist, ob Yahoo ältere Aktienzahlen um spätere Splits bereinigt. Probe je Jahr: Liegt die um spätere
    Splits bereinigte Zahl näher an der heutigen Aktienzahl als die gemeldete, gilt die bereinigte.
    """
    out: list[float | None] = []
    for y in years:
        s = _num(y.get("shares"))
        if s is None or s <= 0 or px is None or not shares_now or shares_now <= 0 or "Stock Splits" not in px.columns:
            out.append(s)
            continue
        after = px["Stock Splits"][px.index > pd.Timestamp(y["end"]) + pd.Timedelta(days=75)]
        factor = float(np.prod(after[after > 0].values)) if len(after) else 1.0
        if factor != 1.0 and abs(math.log(s * factor / shares_now)) < abs(math.log(s / shares_now)):
            s = s * factor
        out.append(s)
    return out


def fill_shares(sec: dict, stmt: dict | None, tol_days: int = 10) -> dict:
    """SEC-Abschluss, in dem die Aktienzahl fehlt: Aktienzahl je Geschäftsjahr aus Yahoos Abschluss übernehmen.

    Firmen mit mehreren Aktienklassen (Visa) melden Aktienzahl und Gewinn je Aktie nur je Klasse, und die
    Schnittstelle der SEC lässt solche Werte weg. Ohne Aktienzahl gibt es keinen Börsenwert je Geschäftsjahr und damit
    weder historische Multiplikatoren noch einen Fair Value. Yahoo nennt die Aktienzahl für die letzten vier, fünf
    Jahre. Gleiche Geschäftsjahre erkennt die Funktion am Stichtag, bis auf wenige Tage genau (52/53-Wochen-Jahre).
    Übernommene Werte tragen »shares_src«, damit fundamentals.analyse ihre Split-Basis wie bei Yahoo-Abschlüssen prüft.
    Das Original bleibt unverändert, die Funktion gibt eine Kopie zurück.
    """
    yahoo = [(dt.date.fromisoformat(y["end"]), s) for y in (stmt or {}).get("years") or []
             if y.get("end") and (s := _num(y.get("shares"))) is not None and s > 0]
    if not yahoo:
        return sec
    years = []
    for y in sec.get("years") or []:
        z = dict(y)
        if _num(z.get("shares")) is None and z.get("end"):
            end = dt.date.fromisoformat(z["end"])
            near = min(yahoo, key=lambda p: abs((p[0] - end).days))
            if abs((near[0] - end).days) <= tol_days:
                z.update(shares=near[1], shares_filed=None, shares_src="yahoo")
        years.append(z)
    out = dict(sec)
    out["years"] = years
    return out
