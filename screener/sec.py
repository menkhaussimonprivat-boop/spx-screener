"""Jahresabschluss-Daten aus den XBRL-Meldungen der US-Börsenaufsicht (SEC EDGAR, »companyfacts«).

Die Schnittstelle ist kostenlos und offiziell, liefert aber Rohdaten: Unternehmen nutzen über die
Jahre unterschiedliche Bezeichner (Tags) für dieselbe Größe. Dieses Modul führt die Varianten je
Geschäftsjahr zusammen. Lücken bleiben möglich, vor allem bei Banken, Versicherern und bei
Investitionsausgaben, die manche Firmen unter eigenen Tags melden.
"""
from __future__ import annotations

import datetime as dt
import json
import time
from typing import Any

ANNUAL_FORMS = {"10-K", "10-K/A", "10-KT", "20-F", "20-F/A", "40-F", "40-F/A"}

REVENUE_TAGS = [
    "Revenues",
    "RevenueFromContractWithCustomerExcludingAssessedTax",
    "RevenueFromContractWithCustomerIncludingAssessedTax",
    "SalesRevenueNet",
    "SalesRevenueGoodsNet",
    "SalesRevenueServicesNet",
    "RevenuesNetOfInterestExpense",
    "RegulatedAndUnregulatedOperatingRevenue",
    "RealEstateRevenueNet",
    "ElectricUtilityRevenue",
    "OilAndGasRevenue",
]
EBIT_TAGS = ["OperatingIncomeLoss"]
PRETAX_TAGS = [
    "IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest",
    "IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments",
]
INTEREST_TAGS = ["InterestExpense", "InterestExpenseNonoperating", "InterestExpenseDebt", "InterestAndDebtExpense"]
NET_INCOME_TAGS = ["NetIncomeLoss", "NetIncomeLossAvailableToCommonStockholdersBasic", "ProfitLoss"]
OCF_TAGS = [
    "NetCashProvidedByUsedInOperatingActivities",
    "NetCashProvidedByUsedInOperatingActivitiesContinuingOperations",
]
CAPEX_TAGS = [
    "PaymentsToAcquirePropertyPlantAndEquipment",
    "PaymentsToAcquireProductiveAssets",
    "PaymentsToAcquireOtherPropertyPlantAndEquipment",
    "PaymentsForCapitalImprovements",
    "PaymentsToAcquireOilAndGasPropertyAndEquipment",
    "PaymentsToAcquireRealEstate",
]
EQUITY_TAGS = ["StockholdersEquity", "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest"]
DIVIDENDS_PAID_TAGS = ["PaymentsOfDividends", "PaymentsOfDividendsCommonStock", "PaymentsOfOrdinaryDividends"]
BUYBACK_TAGS = ["PaymentsForRepurchaseOfCommonStock", "PaymentsForRepurchaseOfEquity"]
SHARES_DILUTED_TAGS = ["WeightedAverageNumberOfDilutedSharesOutstanding"]
SHARES_BASIC_TAGS = ["WeightedAverageNumberOfSharesOutstandingBasic"]
SHARES_OUT_TAGS = ["CommonStockSharesOutstanding"]

API_URL = "https://data.sec.gov/api/xbrl/companyfacts/CIK{cik:010d}.json"


def _days(a: str, b: str) -> int:
    return (dt.date.fromisoformat(b) - dt.date.fromisoformat(a)).days


def _rows(facts: dict, tag: str, taxonomy: str = "us-gaap") -> list[dict]:
    node = facts.get("facts", {}).get(taxonomy, {}).get(tag)
    if not node:
        return []
    out: list[dict] = []
    for unit, rows in node.get("units", {}).items():
        if unit in ("USD", "shares", "USD/shares"):
            out.extend(rows)
    return out


def annual_duration(facts: dict, tag: str, pick: str = "latest") -> dict[str, tuple[float, str]]:
    """Jahreswerte einer Stromgröße (z. B. Umsatz): {Periodenende: (Wert, Meldedatum)}.

    pick="latest" nimmt die zuletzt gemeldete (ggf. korrigierte) Zahl, pick="first" die Erstmeldung.
    """
    out: dict[str, tuple[float, str]] = {}
    for r in _rows(facts, tag):
        if r.get("form") not in ANNUAL_FORMS or "start" not in r or r.get("val") is None:
            continue
        if not 340 <= _days(r["start"], r["end"]) <= 380:
            continue
        end, filed = r["end"], r.get("filed", "")
        cur = out.get(end)
        if cur is None or (pick == "latest" and filed > cur[1]) or (pick == "first" and filed < cur[1]):
            out[end] = (float(r["val"]), filed)
    return out


def instant_values(facts: dict, tag: str, pick: str = "latest", taxonomy: str = "us-gaap") -> dict[str, tuple[float, str]]:
    """Stichtagswerte einer Bestandsgröße (z. B. Bilanzsumme): {Stichtag: (Wert, Meldedatum)}."""
    out: dict[str, tuple[float, str]] = {}
    for r in _rows(facts, tag, taxonomy):
        if "start" in r or r.get("val") is None:
            continue
        end, filed = r["end"], r.get("filed", "")
        cur = out.get(end)
        if cur is None or (pick == "latest" and filed > cur[1]) or (pick == "first" and filed < cur[1]):
            out[end] = (float(r["val"]), filed)
    return out


def _at(series: dict[str, tuple[float, str]], end: str, tol_days: int = 7) -> tuple[float, str] | None:
    if end in series:
        return series[end]
    best = None
    for k, val in series.items():
        d = abs(_days(k, end))
        if d <= tol_days and (best is None or d < best[0]):
            best = (d, val)
    return best[1] if best else None


def _first_available(facts: dict, tags: list[str], end: str, instant: bool, pick: str = "latest",
                     cache: dict | None = None) -> tuple[float, str] | None:
    for tag in tags:
        key = (tag, instant, pick)
        if cache is not None and key in cache:
            series = cache[key]
        else:
            series = instant_values(facts, tag, pick) if instant else annual_duration(facts, tag, pick)
            if cache is not None:
                cache[key] = series
        hit = _at(series, end)
        if hit is not None:
            return hit
    return None


def extract_annual(facts: dict, max_years: int = 12, pick: str = "latest") -> dict[str, Any]:
    """Verdichtet die Rohdaten eines Unternehmens zu einer Jahresreihe der Kennzahlen, die der Screener braucht.

    pick="latest" nimmt die zuletzt gemeldeten (ggf. korrigierten) Zahlen, pick="first" die Erstmeldung.
    Die Erstmeldung ist der Stand, den ein Anleger damals kannte: Grundlage für Backtests.
    """
    cache: dict = {}
    default_pick = pick

    def dur(tags: list[str], end: str, pick: str = default_pick):
        return _first_available(facts, tags, end, False, pick, cache)

    def inst(tags: list[str], end: str, pick: str = default_pick):
        return _first_available(facts, tags, end, True, pick, cache)

    def val(hit):
        return None if hit is None else hit[0]

    # Geschäftsjahres-Enden: alle Perioden, für die Umsatz oder Gewinn als Jahreswert gemeldet ist
    ends: set[str] = set()
    for tag in REVENUE_TAGS + NET_INCOME_TAGS[:1]:
        ends.update(annual_duration(facts, tag).keys())
    fy_ends = sorted(ends)
    # Doppelte Enden im Abstand weniger Tage (Korrekturen) zusammenführen: das spätere behalten
    merged: list[str] = []
    for e in fy_ends:
        if merged and _days(merged[-1], e) < 200:
            merged[-1] = e
        else:
            merged.append(e)
    fy_ends = merged[-max_years:]

    rev_series = [annual_duration(facts, t, pick) for t in REVENUE_TAGS]
    years: list[dict[str, Any]] = []
    for end in fy_ends:
        # Umsatz: größter Wert über alle Umsatz-Tags (Teilgrößen sind nie größer als die Summe)
        rev_vals = [_at(sr, end) for sr in rev_series]
        rev_vals = [x[0] for x in rev_vals if x is not None]
        revenue = max(rev_vals) if rev_vals else None

        ebit = val(dur(EBIT_TAGS, end))
        ebit_est = False
        if ebit is None:
            pretax = val(dur(PRETAX_TAGS, end))
            if pretax is not None:
                interest = val(dur(INTEREST_TAGS, end)) or 0.0
                ebit = pretax + abs(interest)
                ebit_est = True

        ocf = val(dur(OCF_TAGS, end))
        capex = val(dur(CAPEX_TAGS, end))
        dividends = val(dur(DIVIDENDS_PAID_TAGS, end))
        buybacks = val(dur(BUYBACK_TAGS, end))

        debt_parts = {t: val(inst([t], end)) for t in (
            "LongTermDebt", "LongTermDebtNoncurrent", "LongTermDebtCurrent", "DebtCurrent", "CommercialPaper",
            "ShortTermBorrowings", "DebtLongtermAndShorttermCombinedAmount",
            "LongTermDebtAndCapitalLeaseObligations", "LongTermDebtAndCapitalLeaseObligationsCurrent")}

        def z(key: str) -> float:
            return debt_parts.get(key) or 0.0

        candidates = []
        if debt_parts["LongTermDebt"] is not None:
            candidates.append(z("LongTermDebt") + z("CommercialPaper") + z("ShortTermBorrowings"))
        if debt_parts["LongTermDebtNoncurrent"] is not None:
            candidates.append(z("LongTermDebtNoncurrent") + max(
                z("DebtCurrent"), z("LongTermDebtCurrent") + z("CommercialPaper") + z("ShortTermBorrowings")))
        if debt_parts["DebtLongtermAndShorttermCombinedAmount"] is not None:
            candidates.append(z("DebtLongtermAndShorttermCombinedAmount"))
        if debt_parts["LongTermDebtAndCapitalLeaseObligations"] is not None:
            candidates.append(z("LongTermDebtAndCapitalLeaseObligations")
                              + z("LongTermDebtAndCapitalLeaseObligationsCurrent") + z("ShortTermBorrowings"))
        debt = max(candidates) if candidates else None

        cash_combined = val(inst(["CashCashEquivalentsAndShortTermInvestments"], end))
        cash_only = val(inst(["CashAndCashEquivalentsAtCarryingValue",
                              "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents"], end))
        st_inv = val(inst(["MarketableSecuritiesCurrent", "ShortTermInvestments",
                           "AvailableForSaleSecuritiesCurrent", "AvailableForSaleSecuritiesDebtSecuritiesCurrent"], end))
        cash_candidates = [x for x in (cash_combined, (cash_only + (st_inv or 0.0)) if cash_only is not None else None)
                           if x is not None]
        cash = max(cash_candidates) if cash_candidates else None

        # Aktienzahl: Erstmeldung (nicht rückwirkend um Splits bereinigt), dazu das Meldedatum
        shares_hit = (dur(SHARES_DILUTED_TAGS, end, "first") or dur(SHARES_BASIC_TAGS, end, "first")
                      or inst(SHARES_OUT_TAGS, end, "first"))

        ni_hit = dur(NET_INCOME_TAGS, end)
        first_dates = [h[1] for h in (dur(NET_INCOME_TAGS, end, "first"), dur(REVENUE_TAGS, end, "first"), dur(OCF_TAGS, end, "first")) if h and h[1]]
        years.append({
            "end": end,
            "filed": (ni_hit[1] if ni_hit else None),
            "first_filed": (min(first_dates) if first_dates else None),       # Tag, an dem das Geschäftsjahr erstmals gemeldet wurde
            "revenue": revenue,
            "ebit": ebit,
            "ebit_est": ebit_est,
            "net_income": val(ni_hit),
            "ocf": ocf,
            "capex": abs(capex) if capex is not None else None,
            "dividends": abs(dividends) if dividends is not None else None,
            "buybacks": abs(buybacks) if buybacks is not None else None,
            "equity": val(inst(EQUITY_TAGS, end)),
            "assets": val(inst(["Assets"], end)),
            "liab_current": val(inst(["LiabilitiesCurrent"], end)),
            "goodwill": val(inst(["Goodwill"], end)),
            "cash": cash,
            "debt": debt,
            "shares": (shares_hit[0] if shares_hit else None),
            "shares_filed": (shares_hit[1] if shares_hit else None),
        })

    return {"entity": facts.get("entityName"), "cik": facts.get("cik"), "years": years}


def fetch_companyfacts(cik: int, user_agent: str, session=None, retries: int = 3, timeout: int = 60) -> dict | None:
    """Lädt die Rohdaten eines Unternehmens. Die SEC verlangt eine Kennung mit Kontaktadresse im User-Agent."""
    import requests

    sess = session or requests.Session()
    url = API_URL.format(cik=int(cik))
    headers = {"User-Agent": user_agent, "Accept-Encoding": "gzip, deflate"}
    for attempt in range(retries):
        try:
            r = sess.get(url, headers=headers, timeout=timeout)
            if r.status_code == 200:
                return r.json()
            if r.status_code == 404:
                return None
            if r.status_code in (403, 429, 500, 502, 503):
                time.sleep(5 * (attempt + 1))
                continue
            return None
        except (requests.RequestException, json.JSONDecodeError):
            time.sleep(3 * (attempt + 1))
    return None
