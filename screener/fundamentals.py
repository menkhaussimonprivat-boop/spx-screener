"""Fundamentalanalyse: Qualitätsscore (10 Kriterien), erwartetes KGV für fünf Jahre, Fair Value.

Qualitätsscore
    Zehn Ja/Nein-Kriterien zu Wachstum, Risiko, Rentabilität und Bewertung, je ein Punkt.
    Die Kriterien folgen einer öffentlich beschriebenen 10-Punkte-Checkliste für Qualitätsaktien.
    Die Rechnung hier ist eine eigene Umsetzung aus Rohdaten; die Werte können von anderen
    Anbietern abweichen. Zwei Kriterien brauchen 3-Jahres-Prognosen, die es kostenlos nicht gibt.
    Sie werden über die 2-Jahres-Schätzungen von Yahoo angenähert (EBIT über den Gewinn je Aktie).

Erwartetes KGV
    Jahr +1 und +2: Analystenkonsens von Yahoo. Jahr +3 bis +5: hochgerechnet mit der langfristigen
    Wachstumsschätzung, ersatzweise mit dem Wachstum von Jahr +1 auf +2 (begrenzt).

Fair Value
    Vier Multiplikator-Methoden (Gewinn, EBIT, operativer Cashflow, Free Cashflow): historischer
    Median-Multiplikator der letzten bis zu zehn Geschäftsjahre mal aktuelle Kennzahl. Dazu ein
    einfaches zweistufiges DCF. Der kombinierte Wert ist der Median der verfügbaren Methoden.

    Das DCF bewertet das Geld, das nach Zinsen für die Aktionäre bleibt, und zinst es mit den Eigenkapitalkosten der
    Firma ab. Schulden wirken an zwei Stellen: Die Zinsen mindern den Cashflow, und das höhere Risiko hebt über das Beta
    den Zinssatz. Die Nettoschulden zusätzlich abzuziehen hieße, sie doppelt zu zählen.

Faustregeln neben dem Score (sie zählen nicht zu den zehn Punkten)
    Rule of 40: Umsatzwachstum des letzten Geschäftsjahres plus Free-Cashflow-Marge desselben Jahres, erfüllt ab 40.
    Magic Number 12 (Chowder-Regel): Dividendenrendite plus Dividendenwachstum über fünf Jahre, erfüllt ab 12.
"""
from __future__ import annotations

import datetime as dt
import math
from typing import Any

import numpy as np
import pandas as pd

from .beta import levered
from .prices import close_on_or_before, dividends_between, split_factor_after

NAN = float("nan")
FINANCIAL_SECTORS = {"Financials"}
REAL_ESTATE_SECTORS = {"Real Estate"}
# Ab diesem Faktor gilt Yahoos Gewinn je Aktie als falsch. In einer Stichprobe vom Dezember 2026 lagen unauffällige Aktien
# höchstens um das 1,8-Fache neben ihrem Nettogewinn je Aktie, die falschen Werte um das 25- bis 7600-Fache.
EPS_MISMATCH = 5.0
# Unter diesem KGV übersteigt der Gewinn eines Jahres den ganzen Börsenwert, meist nach einem Kurssturz oder durch einen
# Sondergewinn. Dann gibt es keinen Fair Value: Gewinne und Multiplikatoren aus der Zeit davor taugen nicht als Maßstab.
MIN_PE_FOR_FV = 1.0


def _f(x: Any) -> float:
    try:
        v = float(x)
    except (TypeError, ValueError):
        return NAN
    return v if math.isfinite(v) else NAN


def _ok(x: float | None) -> bool:
    return x is not None and not (isinstance(x, float) and math.isnan(x))


def _nz(x: float, d: float = 0.0) -> float:
    return x if _ok(x) else d


def cagr(first: float, last: float, years: float) -> float:
    if not (_ok(first) and _ok(last)) or years <= 0 or first <= 0 or last <= 0:
        return NAN
    return (last / first) ** (1.0 / years) - 1.0


def _clamp(x: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, x))


def _median(vals: list[float]) -> float:
    vals = [v for v in vals if _ok(v)]
    return float(np.median(vals)) if vals else NAN


def _years_between(a: str, b: str) -> float:
    return (dt.date.fromisoformat(b) - dt.date.fromisoformat(a)).days / 365.25


def cost_of_equity(asset_beta: float | None, debt: float, fc: dict) -> tuple[float, float]:
    """Eigenkapitalkosten nach dem CAPM: risikoloser Zins plus Beta mal Risikoprämie. Gibt (Zinssatz, Beta) zurück.

    `asset_beta` ist das Beta der Branche ohne Schulden (beta.by_industry), `debt` sind die Nettoschulden der Firma durch
    ihren Börsenwert. Gemessene Betas streuen stärker als das künftige Risiko und wandern mit der Zeit Richtung 1. Deshalb
    zählt wie üblich (Blume) zu zwei Dritteln der gemessene Wert und zu einem Drittel die 1. Ohne Branchenwert gilt 1.
    """
    if not _ok(asset_beta):
        return float(fc["risk_free"]) + float(fc["equity_premium"]), 1.0
    lo, hi = fc["beta_clamp"]
    b = _clamp(levered(1.0 / 3.0 + 2.0 / 3.0 * asset_beta, _nz(debt), float(fc["tax_rate"])), float(lo), float(hi))
    return float(fc["risk_free"]) + b * float(fc["equity_premium"]), b


def dcf_start(rev: list[float], fcf: list[float]) -> float:
    """Free Cashflow, von dem das DCF ausgeht: Marge der letzten drei Jahre zusammen auf den jüngsten Umsatz.

    Drei Jahre glätten einzelne gute und schlechte. Es zählt die Marge und nicht der Betrag, sonst hinkt der Startwert bei
    jeder wachsenden Firma um ein Jahr Wachstum hinterher. Ist eine Firma gerade aus den roten Zahlen
    gewachsen (Umsatz über 10 % pro Jahr), zählt nur das jüngste Jahr: Die Verluste davor gehören zum Aufbau und sagen über
    die heutige Ertragskraft nichts. Der Rückblick auf 4.200 Abschlüsse stützt beides (README, »Startwert und Wachstum«).
    """
    pairs = [(r, f) for r, f in zip(rev[-3:], fcf[-3:]) if _ok(f)]
    if not pairs:
        return NAN
    if not all(_ok(r) and r > 0 for r, _ in pairs) or not (rev and _ok(rev[-1]) and rev[-1] > 0):
        return float(np.mean([f for _, f in pairs]))
    margins = [f / r for r, f in pairs]
    growing = len(pairs) > 1 and cagr(pairs[0][0], pairs[-1][0], len(pairs) - 1) > 0.10
    margin = margins[-1] if growing and margins[-1] > 0 and min(margins) <= 0 else sum(f for _, f in pairs) / sum(r for r, _ in pairs)
    return margin * rev[-1]


def dcf_growth(rev_base: float, rev1: float, rev2: float, fallback: float, fc: dict) -> list[float]:
    """Wachstum für die zehn Jahre des DCF. Leere Liste, wenn es keine Schätzung gibt.

    Die ersten beiden Jahre kommen direkt aus den Umsatzschätzungen der Analysten. Danach startet das Wachstum beim Schnitt
    dieser beiden Jahre, höchstens aber bei `growth_cap`, und fällt gleichmäßig auf das ewige Wachstum: Hohe Raten halten
    selten länger. Ohne Umsatzschätzung gilt `fallback` (erwartetes Gewinnwachstum) in denselben engeren Grenzen.
    """
    lo, hi, end = float(fc["growth_floor"]), float(fc["growth_cap"]), float(fc["terminal_growth"])
    near_lo, near_hi = fc["growth_clamp_near"]
    near = [b / a - 1.0 for a, b in ((rev_base, rev1), (rev1, rev2)) if _ok(a) and _ok(b) and a > 0 and b > 0]
    if len(near) == 2:
        start = _clamp(math.sqrt(rev2 / rev_base) - 1.0, lo, hi)
        first = [_clamp(g, float(near_lo), float(near_hi)) for g in near]
    elif _ok(fallback):
        start = _clamp(fallback, lo, hi)
        first = [start, start]
    else:
        return []
    return first + [start + (end - start) * k / 7.0 for k in range(8)]


def dcf_per_share(fcf0: float, growth: list[float], r: float, g_term: float, shares: float, elapsed: float = 0.0) -> float:
    """Zweistufiges DCF: zehn Jahre mit dem Wachstum aus `growth`, danach ewige Rente.

    fcf0 ist der Free Cashflow nach Zinsen, r sind die Eigenkapitalkosten. Das Ergebnis gehört damit schon den Aktionären.
    `elapsed` ist der Teil des ersten Jahres, der seit dem letzten Abschluss schon vergangen ist (0 bis 1): Sein Geld ist
    schon verdient und zählt nicht mehr, dafür rückt alles Spätere näher. Ohne das spränge der Wert mit jedem neuen Abschluss.
    """
    if not (_ok(fcf0) and _ok(shares) and growth) or fcf0 <= 0 or shares <= 0 or r <= g_term:
        return NAN
    pv = 0.0
    cf = fcf0
    for t, g in enumerate(growth, start=1):
        cf *= 1.0 + g
        pv += cf * ((1.0 - elapsed) if t == 1 else 1.0) / (1.0 + r) ** (t - elapsed)
    pv += cf * (1.0 + g_term) / (r - g_term) / (1.0 + r) ** (len(growth) - elapsed)
    return pv / shares


def _last(series: list[float]) -> float:
    for v in reversed(series):
        if _ok(v):
            return v
    return NAN


def check_trailing_eps(reported: float, ni_ttm: float, shares_now: float, shares_implied: float,
                       eps_fy: float) -> tuple[float, bool]:
    """Gewinn je Aktie der letzten zwölf Monate: Yahoos »trailingEps«, solange er zu den übrigen Zahlen passt.

    Yahoo liefert den Wert bei einzelnen Aktien grob falsch (PSSA3.SA: 43 938 statt 5,8), und mit ihm stimmten KGV und
    Gewinn-Fair-Value nicht mehr. Als falsch gilt er erst, wenn er zu keinem Vergleichswert passt: Nettogewinn der letzten
    zwölf Monate je Aktie (Aktienzahl aus Börsenwert durch Kurs oder wie von Yahoo genannt) und Gewinn je Aktie des
    letzten Abschlusses. Dann tritt der Nettogewinn je Aktie an seine Stelle. Rückgabe: (Gewinn je Aktie, ersetzt?).
    """
    def per_share(shares: float) -> float:
        return ni_ttm / shares if _ok(ni_ttm) and _ok(shares) and shares > 0 else NAN

    ref = per_share(shares_now)
    if not (_ok(reported) and reported > 0 and _ok(ref) and ref > 0):
        return reported, False                       # Verlust oder kein Vergleich möglich: nichts zu entscheiden
    others = (ref, per_share(shares_implied), eps_fy)
    if all(abs(math.log(reported / x)) > math.log(EPS_MISMATCH) for x in others if _ok(x) and x > 0):
        return ref, True
    return reported, False


def forecast_growth(rev_base: float, rev_path: list[float], eps_base: float, eps_path: list[float]) -> int | None:
    """Wachsen Umsatz und Gewinn je Aktie laut Prognose in jedem der nächsten drei Geschäftsjahre?

    1 = ja, 0 = mindestens ein Jahr ohne Zuwachs, None = nicht zu beurteilen, weil ein Wert fehlt. Verglichen wird jedes
    Jahr mit dem davor, das erste mit dem Vorjahr. Eine Jahresrate über den ganzen Zeitraum würde einen Rückgang
    dazwischen verdecken und versagt bei Verlusten. Das dritte Jahr ist fortgeschrieben: Yahoo liefert nur zwei.
    """
    steps = [(a, b) for base, path in ((rev_base, rev_path), (eps_base, eps_path)) for a, b in zip([base, *path[:2]], path[:3])]
    if any(_ok(a) and _ok(b) and b <= a for a, b in steps):
        return 0
    return 1 if all(_ok(a) and _ok(b) for a, b in steps) else None


def forecast_min_growth(rev_base: float, rev_path: list[float], eps_base: float, eps_path: list[float]) -> float:
    """Die kleinste erwartete Jahresrate (0,10 = 10 %) von Umsatz und Gewinn je Aktie in den nächsten zwei Geschäftsjahren.

    Es zählt jedes der beiden Jahre einzeln, damit ein Sprung im einen Jahr ein schwaches anderes nicht verdeckt. Beide Jahre
    schätzen Analysten, hier ist nichts fortgeschrieben. NAN, wenn ein Wert fehlt oder das Jahr davor ein Verlust war:
    Aus einem Verlust heraus gibt es keine Wachstumsrate.
    """
    steps = [(a, b) for base, path in ((rev_base, rev_path), (eps_base, eps_path)) for a, b in zip([base, *path[:1]], path[:2])]
    if len(steps) < 4 or not all(_ok(a) and _ok(b) and a > 0 for a, b in steps):
        return NAN
    return min(b / a - 1.0 for a, b in steps)


def projections(eps_path: list[float], rev_path: list[float], eps_base: float, ni: list[float], ebit: list[float],
                ocf: list[float], fcf: list[float], rev: list[float], dps: list[float], shares_now: float,
                is_fin: bool = False, div_paid: list[float] | None = None) -> dict[str, Any]:
    """Fünf Jahre nach vorn für die Balkengrafiken der Aktienseite.

    Von Analysten kommen nur Umsatz und Gewinn je Aktie für zwei Jahre (`n_eps`, `n_rev` nennen, wie viele Werte
    das sind). Alles andere ist eine Hochrechnung daraus:
    - Gewinn, EBIT und Dividende (je Aktie und als gezahlte Summe `div`) wachsen wie der geschätzte Gewinn je Aktie,
      gemessen am letzten Jahreswert auf derselben Basis (dem Vorjahreswert, den die Analysten selbst nennen). Fehlt
      die Basis oder ist der Sprung unplausibel, bleibt nur der Gewinn: Gewinn je Aktie mal heutige Aktienzahl.
    - Operativer und Free Cashflow: Umsatzschätzung mal durchschnittliche Marge der letzten drei Jahre.
    """
    k_years = len(eps_path)
    last = len(ni) - 1
    own_eps = ni[last] / shares_now if last >= 0 and _ok(ni[last]) and _ok(shares_now) and shares_now > 0 else NAN
    base = eps_base if _ok(eps_base) and eps_base > 0 else (own_eps if _ok(own_eps) and own_eps > 0 else NAN)
    factor = [e / base if _ok(e) and e > 0 and _ok(base) else NAN for e in eps_path]
    sane = _ok(factor[0]) and 0.2 <= factor[0] <= 5.0             # Analystenbasis und Abschluss passen zusammen
    ni_last, ebit_last, dps_last = (ni[last] if last >= 0 else NAN), (ebit[last] if last >= 0 else NAN), _last(dps[-1:])

    def scaled(x: float) -> list[float]:
        return [x * f if sane and _ok(f) and _ok(x) and x > 0 else NAN for f in factor]

    ni_est = scaled(ni_last)
    if not any(_ok(v) for v in ni_est) and _ok(shares_now) and shares_now > 0:
        ni_est = [e * shares_now if _ok(e) else NAN for e in eps_path]

    def margin(series: list[float]) -> float:
        vals = [a / b for a, b in zip(series[-3:], rev[-3:]) if _ok(a) and _ok(b) and b > 0]
        return float(np.mean(vals)) if vals else NAN

    def from_revenue(series: list[float]) -> list[float]:
        m = margin(series)
        return [r * m if _ok(r) and _ok(m) and not is_fin else NAN for r in rev_path]

    return {
        "eps": eps_path, "rev": rev_path,
        "n_eps": sum(1 for e in eps_path[:2] if _ok(e)), "n_rev": sum(1 for r in rev_path[:2] if _ok(r)),
        "ni": ni_est, "ebit": [NAN] * k_years if is_fin else scaled(ebit_last), "dps": scaled(dps_last),
        "div": scaled(_last((div_paid or [])[-1:])),
        "ocf": from_revenue(ocf), "fcf": from_revenue(fcf),
    }


def payout_shares(ni: list[float], div_paid: list[float], buybacks: list[float]) -> tuple[float, float]:
    """Anteile des Gewinns, die in den letzten drei Geschäftsjahren als Dividende und über Rückkäufe ausgeschüttet wurden.

    Eine fehlende Angabe zu Dividenden oder Rückkäufen gilt als null. Die Anteile können zusammen über 1 liegen, wenn
    das Unternehmen mehr auszahlte, als es verdiente. NaN, wenn sich kein Anteil bilden lässt: kein Jahr mit
    Gewinnangabe, oder Ausschüttungen, obwohl die drei Jahre zusammen keinen Gewinn brachten."""
    win = [(g, _nz(d), _nz(b)) for g, d, b in zip(ni[-3:], div_paid[-3:], buybacks[-3:]) if _ok(g)]
    if not win:
        return NAN, NAN
    earned, div, bb = sum(w[0] for w in win), sum(w[1] for w in win), sum(w[2] for w in win)
    if earned > 0:
        return div / earned, bb / earned
    return (0.0, 0.0) if div + bb == 0 else (NAN, NAN)


def capital_projections(ni_est: list[float], ebit_est: list[float], div_est: list[float], share_div: float, share_bb: float,
                        equity0: float, assets0: float, liab_c0: float, goodwill0: float, debt0: float,
                        tax: float, is_fin: bool = False) -> dict[str, list[float]]:
    """Kapitalrenditen und Ausschüttungen fünf Jahre nach vorn, für die Balken der Aktienseite.

    Für Bilanzposten gibt es keine Schätzungen. Die Fortschreibung unterstellt deshalb, dass das Unternehmen ausschüttet
    wie bisher, und lässt den Rest des Gewinns im Unternehmen:
    - Dividenden: `div_est`, die letzte Dividendensumme mit dem geschätzten Gewinnwachstum fortgeschrieben (wie die
      Dividende je Aktie). Fehlt sie, der Anteil am Gewinn aus den letzten drei Jahren (`share_div`).
    - Rückkäufe: ihr Anteil am Gewinn aus den letzten drei Jahren (`share_bb`), denn einzelne Jahre schwanken stark.
    - Zusammen höchstens der ganze Gewinn: Reicht er nicht, werden zuerst die Rückkäufe gekürzt. Das Eigenkapital
      schrumpft in der Rechnung also nur durch Verluste.
    - Eigenkapital und Bilanzsumme wachsen um den einbehaltenen Gewinn. Schulden, kurzfristige Verbindlichkeiten und
      Goodwill bleiben, wie sie in der letzten Bilanz stehen.
    - Die Renditen folgen denselben Formeln wie in der Historie, mit dem hochgerechneten Gewinn und EBIT.
    Rückgabe in Prozent (`roe`, `roa`, `roce`, `roic`) und als Beträge (`div`, `bb`), je ein Wert pro Jahr.
    """
    k = len(ni_est)
    out: dict[str, list[float]] = {key: [NAN] * k for key in ("roe", "roa", "roce", "roic", "div", "bb")}
    if not (_ok(share_div) and _ok(share_bb)):
        return out
    eq, assets = equity0, assets0
    roe_ok = _ok(equity0) and equity0 > 0
    for t in range(k):
        g = ni_est[t]
        if not _ok(g):
            break                                                  # ohne Gewinnschätzung kein weiterer Schritt
        kept = g
        if g > 0:
            div = div_est[t] if t < len(div_est) and _ok(div_est[t]) else share_div * g
            bb = max(0.0, min(share_bb * g, g - div))
            out["div"][t], out["bb"][t] = div, bb
            kept = max(0.0, g - div - bb)
        eq_new = eq + kept if _ok(eq) else NAN
        assets_new = assets + kept if _ok(assets) else NAN
        eq_avg = (eq + eq_new) / 2.0 if _ok(eq_new) else NAN
        # Eigenkapitalrendite nur, solange das Eigenkapital durchgehend positiv ist: Dreht es in der Rechnung gerade
        # erst ins Plus (oder ins Minus), stünde ein winziger Nenner unter dem Gewinn.
        roe_ok = roe_ok and _ok(eq_new) and eq_new > 0
        if roe_ok:
            out["roe"][t] = g / eq_avg * 100.0
        if _ok(assets_new) and assets + assets_new > 0:
            out["roa"][t] = g / ((assets + assets_new) / 2.0) * 100.0
        e = ebit_est[t] if t < len(ebit_est) else NAN
        if _ok(e) and not is_fin:
            if _ok(assets_new) and _ok(liab_c0):
                employed = assets_new - liab_c0 - _nz(goodwill0)
                if employed > 0:
                    out["roce"][t] = e / employed * 100.0
            if _ok(eq_avg) and eq_avg + _nz(debt0) > 0:
                out["roic"][t] = e * (1.0 - tax) / (eq_avg + _nz(debt0)) * 100.0
        eq, assets = eq_new, assets_new
    return out


def peg_ratios(fpe: float | None, pe: float | None, growth: float,
               has_estimates: bool) -> tuple[dict[str, float | None], list[str]]:
    """Forward- und Trailing-PEG: KGV geteilt durch das jährliche Gewinnwachstum in Prozent.

    ``growth`` ist das ungekappte Wachstum als Anteil (0,15 = 15 %). Die Grenzen der Hochrechnung gelten hier nicht:
    Mit 30 statt 60 % gerechnet sähe eine Aktie doppelt so teuer aus. Ohne positives Wachstum oder ohne KGV bleibt
    der Wert leer, und die Notiz nennt den Grund.
    """
    values: dict[str, float | None] = {"peg": None, "peg_ttm": None}
    if not _ok(growth):
        # Ganz ohne Schätzungen steht der Grund schon in den Notizen.
        return values, ["PEG: earnings growth cannot be determined (loss or gap)"] if has_estimates else []
    if growth <= 0:
        return values, ["PEG: expected earnings growth is zero or negative"]
    if fpe is None and pe is None:
        return values, ["PEG: P/E missing (loss or no earnings figure)"]
    notes: list[str] = []
    if fpe is None:
        notes.append("Forward PEG: forward P/E missing")
    else:
        values["peg"] = fpe / (growth * 100.0)
    if pe is None:
        notes.append("Trailing PEG: trailing twelve-month P/E missing")
    else:
        values["peg_ttm"] = pe / (growth * 100.0)
    if growth > 1.0:                             # meist die Erholung von einem winzigen Ausgangsgewinn
        notes.append("PEG: earnings growth above 100%, not very meaningful")
    return values, notes


def rule_of_40(rev: list[float], fcf: list[float], ends: list[str], is_bank: bool = False) -> tuple[float, float]:
    """Rule of 40 als Anteil: Umsatzwachstum des letzten Geschäftsjahres plus Free-Cashflow-Marge desselben Jahres.

    Rückgabe: (Summe, Umsatzwachstum). Das Wachstum braucht zwei aufeinanderfolgende Geschäftsjahre: Nach einer Lücke oder
    einem Rumpfjahr stünde das Wachstum eines anderen Zeitraums da. Bei Banken und Versicherern sagt der Free Cashflow
    nichts aus, dort bleibt die Summe leer.
    """
    if len(rev) < 2 or not (_ok(rev[-1]) and _ok(rev[-2])) or rev[-1] <= 0 or rev[-2] <= 0:
        return NAN, NAN
    if not 0.95 <= _years_between(ends[-2], ends[-1]) <= 1.05:
        return NAN, NAN
    growth = rev[-1] / rev[-2] - 1.0
    return (growth + fcf[-1] / rev[-1] if _ok(fcf[-1]) and not is_bank else NAN), growth


def dividend_growth_from_prices(px: pd.DataFrame | None, years: int = 5) -> float:
    """Dividendenwachstum pro Jahr aus der Kurshistorie: die letzten zwölf Monate gegen die zwölf Monate vor `years` Jahren.

    Yahoos Abschlüsse reichen nur vier Jahre zurück, die Dividenden in den Kursdaten aber zehn. Ohne diesen Weg bliebe
    das Wachstum bei fast allen Aktien außerhalb der USA leer."""
    if px is None or not len(px):
        return NAN
    now = px.index[-1]
    then, year = now - pd.DateOffset(years=years), pd.Timedelta(days=365)
    return cagr(dividends_between(px, then - year, then), dividends_between(px, now - year, now), float(years))


def analyse(sec: dict | None, yh: dict | None, px: pd.DataFrame | None, price: float,
            sector: str, cfg: dict, asset_beta: float | None = None) -> dict[str, Any]:
    """Rechnet alle Fundamental-Felder für eine Aktie. Fehlende Daten ergeben None, nie geratene Werte.

    `asset_beta` ist das Beta der Branche ohne Schulden (beta.by_industry), es bestimmt den Zinssatz im DCF mit.
    """
    fc = cfg["fundamentals"]
    yh = yh or {}
    out: dict[str, Any] = {}
    notes: list[str] = []
    is_fin = sector in FINANCIAL_SECTORS
    is_re = sector in REAL_ESTATE_SECTORS

    years = [y for y in ((sec or {}).get("years") or []) if y.get("revenue") is not None or y.get("net_income") is not None]
    years = years[-(int(fc["history_years"]) + 1):]
    n = len(years)

    def col(key: str) -> list[float]:
        return [_f(y.get(key)) for y in years]

    rev, ebit, ni, ocf, capex = col("revenue"), col("ebit"), col("net_income"), col("ocf"), col("capex")
    div_paid, buybacks = col("dividends"), col("buybacks")
    equity, assets, liab_c, goodwill = col("equity"), col("assets"), col("liab_current"), col("goodwill")
    cash, debt, shares_raw = col("cash"), col("debt"), col("shares")
    fcf = [o - c if _ok(o) and _ok(c) else NAN for o, c in zip(ocf, capex)]
    last = n - 1

    price = _f(price)
    if not _ok(price):
        price = _f(yh.get("currentPrice")) if _ok(_f(yh.get("currentPrice"))) else _f(yh.get("regularMarketPrice"))

    # ── Aktienzahl: Erstmeldungen um spätere Splits bereinigen ──
    shares_adj: list[float] = []
    for y, s in zip(years, shares_raw):
        if _ok(s) and px is not None and y.get("shares_filed"):
            s = s * split_factor_after(px, y["shares_filed"])
        shares_adj.append(s)

    mcap_now = _f(yh.get("marketCap"))
    if not _ok(mcap_now) and n and _ok(shares_adj[last]) and _ok(price):
        mcap_now = shares_adj[last] * price
        notes.append("Market cap estimated from the share count in the filings")
    # Yahoos Börsenwert kann drei Wochen alt sein. Geteilt durch den heutigen Kurs ergäbe er nach einem Kurssturz zu viele
    # Aktien und damit einen Fair Value, der dem Kurs folgt. Deshalb zählt der Kurs vom selben Abruf, bereinigt um spätere
    # Splits. Liegt er mehr als den Faktor 2 neben dem heutigen, passt die Einheit nicht, und es bleibt beim heutigen Kurs.
    shares_now = mcap_now / price if _ok(mcap_now) and _ok(price) and price > 0 else NAN
    then = _f(yh.get("currentPrice")) if _ok(_f(yh.get("currentPrice"))) else _f(yh.get("regularMarketPrice"))
    if _ok(shares_now) and _ok(_f(yh.get("marketCap"))) and _ok(then) and then > 0:
        if px is not None and yh.get("fetched_at"):
            then /= split_factor_after(px, str(yh["fetched_at"])[:10])
        if 0.5 < price / then < 2.0:
            shares_now = mcap_now / then
            mcap_now = shares_now * price

    # Aktienzahl von Yahoo (ganzer Abschluss oder nur die Aktienzahl ergänzt): Basis je Jahr prüfen. Yahoo nennt kein
    # Meldedatum, die Bereinigung um spätere Splits über »shares_filed« greift dort nicht.
    from_yahoo = [(sec or {}).get("source") == "yahoo" or y.get("shares_src") == "yahoo" for y in years]
    if any(from_yahoo):
        from .yfund import fix_share_basis

        fixed = fix_share_basis(years, px, shares_now if _ok(shares_now) else None)
        shares_adj = [_f(f) if yahoo else s for f, yahoo, s in zip(fixed, from_yahoo, shares_adj)]
        filled = sum(1 for y in years if y.get("shares_src") == "yahoo")
        if filled:
            notes.append(f"Share count for {filled} fiscal {'year' if filled == 1 else 'years'} from Yahoo because "
                         "the SEC data has none")
    # Gewinn je Aktie laut letztem Abschluss, noch mit dessen eigener Aktienzahl (unabhängig vom Börsenwert)
    eps_fy = ni[last] / shares_adj[last] if n and _ok(ni[last]) and _ok(shares_adj[last]) and shares_adj[last] > 0 else NAN
    if n and _ok(shares_now) and _ok(shares_adj[last]) and shares_adj[last] > 0:
        k = shares_now / shares_adj[last]
        if k < 0.75 or k > 1.33:              # z. B. mehrere Aktienklassen: Historie auf heutige Basis skalieren
            shares_adj = [s * k if _ok(s) else s for s in shares_adj]
            notes.append("Historical share counts scaled to today’s basis")

    td, tc = _f(yh.get("totalDebt")), _f(yh.get("totalCash"))
    if _ok(td) or _ok(tc):
        net_debt = _nz(td) - _nz(tc)
    elif n and (_ok(debt[last]) or _ok(cash[last])):
        net_debt = _nz(debt[last]) - _nz(cash[last])
    else:
        net_debt = NAN

    # ── Historische Multiplikatoren je Geschäftsjahr ──
    px_y, pe_y, ev_ebit_y, p_ocf_y, p_fcf_y = ([NAN] * n for _ in range(5))
    if px is not None:
        for i, y in enumerate(years):
            p_fy = close_on_or_before(px, y["end"])
            if not (_ok(p_fy) and _ok(shares_adj[i])):
                continue
            px_y[i] = p_fy
            mc = p_fy * shares_adj[i]
            ev = mc + _nz(debt[i]) - _nz(cash[i])
            if _ok(ni[i]) and ni[i] > 0:
                pe_y[i] = mc / ni[i]
            if _ok(ebit[i]) and ebit[i] > 0:
                ev_ebit_y[i] = ev / ebit[i]
            if _ok(ocf[i]) and ocf[i] > 0:
                p_ocf_y[i] = mc / ocf[i]
            if _ok(fcf[i]) and fcf[i] > 0:
                p_fcf_y[i] = mc / fcf[i]
    pe_h, ev_ebit_h, p_ocf_h, p_fcf_h = ([v for v in vals if _ok(v)] for vals in (pe_y, ev_ebit_y, p_ocf_y, p_fcf_y))

    mc_cfg = fc["multiple_clamp"]
    min_y = int(fc["min_years_multiple"])

    def med(vals: list[float], key: str) -> float:
        if len(vals) < min_y:
            return NAN
        lo, hi = mc_cfg[key]
        return _clamp(float(np.median(vals)), lo, hi)

    pe_med, ev_ebit_med = med(pe_h, "pe"), med(ev_ebit_h, "ev_ebit")
    p_ocf_med, p_fcf_med = med(p_ocf_h, "p_ocf"), med(p_fcf_h, "p_fcf")
    # Ohne Aktienzahl kein Börsenwert je Geschäftsjahr: Die Bilanzdaten sind da, die Bewertung der Vorjahre aber nicht.
    if n >= min_y and sum(1 for s in shares_adj if _ok(s)) < min_y:
        notes.append("Share counts of earlier fiscal years missing: no historical multiples "
                     "and therefore no fair value from earnings, EBIT or cash flow")

    # ── Aktuelle Basiswerte ──
    eps_ttm, eps_replaced = check_trailing_eps(_f(yh.get("trailingEps")), _f(yh.get("netIncomeToCommon")), shares_now,
                                               _f(yh.get("impliedSharesOutstanding")), eps_fy)
    if eps_replaced:
        notes.append("Yahoo’s EPS does not match net income: replaced by net income of the last twelve months per share")
    if not _ok(eps_ttm) and n and _ok(ni[last]) and _ok(shares_now) and shares_now > 0:
        eps_ttm = ni[last] / shares_now
    ebit_now = ebit[last] if n else NAN
    ocf_now = ocf[last] if n else NAN
    fcf_now = fcf[last] if n else NAN
    if not _ok(fcf_now):
        fcf_now = _f(yh.get("freeCashflow"))
        if _ok(fcf_now):
            notes.append("Current free cash flow from Yahoo (capital expenditure is missing from the filings)")
    ni_now = ni[last] if n else NAN

    # ── Erwartetes KGV, Jahr +1 bis +5 ──
    eps1, eps2 = _f(yh.get("eps_0y")), _f(yh.get("eps_1y"))
    ltg = _f(yh.get("ltg"))
    g_lo, g_hi = fc["eps_growth_clamp"]
    g_src = None
    g_raw = NAN                                  # Wachstum, wie es die Quelle meldet (für die PEG)
    if _ok(ltg) and -0.5 < ltg < 1.0:
        g_raw, g_src = ltg, "long-term analyst estimate"
    elif _ok(eps1) and _ok(eps2) and eps1 > 0 and eps2 > 0:
        g_raw, g_src = eps2 / eps1 - 1.0, "growth from year +1 to +2"
    g_eps = _clamp(g_raw, g_lo, g_hi) if _ok(g_raw) else NAN      # begrenzt nur für die Hochrechnung
    eps_path = [eps1, eps2, NAN, NAN, NAN]
    if _ok(eps2) and _ok(g_eps):
        for k in range(2, 5):
            eps_path[k] = eps_path[k - 1] * (1.0 + g_eps) if eps_path[k - 1] > 0 else NAN
    # Umsatz: zwei Jahre von den Analysten, danach mit dem Wachstum von Jahr +1 auf +2 fortgeschrieben (begrenzt wie beim Gewinn)
    rev_path = [_f(yh.get("rev_0y")), _f(yh.get("rev_1y")), NAN, NAN, NAN]
    g_rev = NAN
    if _ok(rev_path[0]) and _ok(rev_path[1]) and rev_path[0] > 0 and rev_path[1] > 0:
        g_rev = _clamp(rev_path[1] / rev_path[0] - 1.0, g_lo, g_hi)
        for k in range(2, 5):
            rev_path[k] = rev_path[k - 1] * (1.0 + g_rev)
    for k, e in enumerate(eps_path, start=1):
        out[f"eps{k}"] = e if _ok(e) else None
        out[f"fpe{k}"] = price / e if _ok(e) and e > 0 and _ok(price) else None
    out["eps_g"] = g_eps * 100.0 if _ok(g_eps) else None
    out["eps_g_src"] = g_src
    out["pe_ttm"] = price / eps_ttm if _ok(eps_ttm) and eps_ttm > 0 and _ok(price) else None
    if not _ok(eps1):
        notes.append("No earnings estimates from Yahoo")
    peg, peg_notes = peg_ratios(out["fpe1"], out["pe_ttm"], g_raw, _ok(eps1))
    out.update(peg)
    out["peg_g"] = g_raw * 100.0 if _ok(g_raw) else None          # Quelle wie bei eps_g (eps_g_src)
    notes.extend(peg_notes)

    # ── Prognose-Wachstum (Näherungen für die Kriterien 2 und 4) ──
    rev_base = _f(yh.get("rev_year_ago"))
    if not _ok(rev_base) and n:
        rev_base = rev[last]
    out["fc_up"] = forecast_growth(rev_base, rev_path, _f(yh.get("eps_year_ago")), eps_path)
    fc_min = forecast_min_growth(rev_base, rev_path, _f(yh.get("eps_year_ago")), eps_path)
    out["fc_min"] = fc_min * 100.0 if _ok(fc_min) else None
    rev_fc = cagr(rev_base, _f(yh.get("rev_1y")), 2.0)
    if not _ok(rev_fc):
        rev_fc = cagr(rev_base, _f(yh.get("rev_0y")), 1.0)
    eps_fc = cagr(_f(yh.get("eps_year_ago")), eps2, 2.0)
    if not _ok(eps_fc):
        eps_fc = cagr(eps1, eps2, 1.0)
    if not _ok(eps_fc) and _ok(ltg):
        eps_fc = ltg

    # ── Qualitätsscore ──
    q: list[bool | None] = [None] * 10
    span = _years_between(years[0]["end"], years[last]["end"]) if n >= 2 else 0.0

    def growth_window(series: list[float]) -> tuple[float, float, float]:
        """Erster und letzter gültiger Wert der Reihe und die Jahre dazwischen."""
        idx = [i for i, x in enumerate(series) if _ok(x)]
        if len(idx) < 2:
            return NAN, NAN, 0.0
        return series[idx[0]], series[idx[-1]], _years_between(years[idx[0]]["end"], years[idx[-1]]["end"])

    r0, r1, r_span = growth_window(rev)
    rev_cagr = cagr(r0, r1, r_span) if r_span >= 4.5 else NAN
    q[0] = (rev_cagr > 0.05) if _ok(rev_cagr) else None
    q[1] = (rev_fc > 0.05) if _ok(rev_fc) else None

    ebit_cagr = NAN
    e0, e1, e_span = growth_window(ebit)
    if e_span >= 4.5:
        if e1 <= 0:
            q[2] = False
        elif e0 <= 0:
            q[2] = True                      # vom Verlust in den Gewinn gedreht
        else:
            ebit_cagr = cagr(e0, e1, e_span)
            q[2] = ebit_cagr > 0.05
    q[3] = (eps_fc > 0.05) if _ok(eps_fc) else None

    nd_ebit = NAN
    if _ok(net_debt) and _ok(ebit_now):
        if net_debt <= 0:
            q[4] = True
            nd_ebit = net_debt / ebit_now if ebit_now > 0 else NAN
        elif ebit_now > 0:
            nd_ebit = net_debt / ebit_now
            q[4] = nd_ebit < 4.0
        else:
            q[4] = False

    ebit_valid = [e for e in ebit if _ok(e)]
    ebit_pos = sum(1 for e in ebit_valid if e > 0)
    max_dd = NAN
    if len(ebit_valid) >= 5:
        q[5] = ebit_pos == len(ebit_valid)
        peak, max_dd = -math.inf, 0.0
        for e in ebit_valid:
            peak = max(peak, e)
            if peak > 0:
                max_dd = max(max_dd, (peak - e) / peak)
        q[6] = max_dd < 0.5

    roe = NAN
    if n and _ok(ni_now) and _ok(equity[last]):
        eq_avg = (equity[last] + equity[last - 1]) / 2.0 if n >= 2 and _ok(equity[last - 1]) else equity[last]
        if eq_avg > 0:
            roe = ni_now / eq_avg
            q[7] = roe > 0.15
        else:
            q[7] = ni_now > 0
            notes.append("Negative equity: return on equity cannot be calculated and counts as met if there is a profit")

    roce = NAN
    if n and _ok(ebit_now) and _ok(assets[last]) and _ok(liab_c[last]):
        cap_employed = assets[last] - liab_c[last] - _nz(goodwill[last])
        if cap_employed > 0:
            roce = ebit_now / cap_employed
            q[8] = roce > 0.15
        else:
            q[8] = ebit_now > 0

    # ROIC: Betriebsgewinn nach pauschaler Steuer auf das investierte Kapital (Eigenkapital plus Finanzschulden).
    # Die Steuerlast steht in den frei verfügbaren Daten nicht einheitlich, deshalb ein fester Satz.
    tax = float(fc.get("tax_rate", 0.25))

    def capital(i: int) -> float:
        return equity[i] + _nz(debt[i]) if 0 <= i < n and _ok(equity[i]) else NAN

    def average(now: float, before: float) -> float:
        return (now + before) / 2.0 if _ok(now) and _ok(before) else now

    def roic_of(e: float, i: int) -> float:
        cap = average(capital(i), capital(i - 1) if i else NAN)
        return e * (1.0 - tax) / cap if _ok(e) and _ok(cap) and cap > 0 and not is_fin else NAN

    def roa_of(x: float, i: int) -> float:
        a = average(assets[i], assets[i - 1] if i else NAN) if 0 <= i < n else NAN
        return x / a if _ok(x) and _ok(a) and a > 0 else NAN

    roic = roic_of(ebit_now, last) if n else NAN
    roa = roa_of(ni_now, last) if n else NAN
    debt_eq = debt[last] / equity[last] if n and _ok(debt[last]) and _ok(equity[last]) and equity[last] > 0 else NAN

    g_exp = _clamp(eps_fc, -0.10, 0.20) if _ok(eps_fc) else NAN
    yield_base = ni_now if is_fin else fcf_now
    base_yield = yield_base / mcap_now if _ok(yield_base) and _ok(mcap_now) and mcap_now > 0 else NAN
    exp_ret = base_yield + g_exp if _ok(base_yield) and _ok(g_exp) else NAN
    q[9] = (exp_ret > 0.10) if _ok(exp_ret) else None

    out["quality"] = int(sum(1 for x in q if x is True)) if any(x is not None for x in q) else None
    out["q_n"] = int(sum(1 for x in q if x is not None))
    for i, x in enumerate(q, start=1):
        out[f"q{i}"] = None if x is None else int(x)

    def pct(x: float) -> float | None:
        return x * 100.0 if _ok(x) else None

    out.update({
        "rev_cagr": pct(rev_cagr), "rev_fc": pct(rev_fc), "ebit_cagr": pct(ebit_cagr), "eps_fc": pct(eps_fc),
        "nd_ebit": nd_ebit if _ok(nd_ebit) else None,
        "ebit_pos": f"{ebit_pos}/{len(ebit_valid)}" if ebit_valid else None,
        "ebit_maxdd": pct(max_dd), "roe": pct(roe), "roce": pct(roce), "roic": pct(roic), "roa": pct(roa),
        "debt_eq": pct(debt_eq),
        "m_ebit": pct(ebit[last] / rev[last]) if n and _ok(ebit[last]) and _ok(rev[last]) and rev[last] > 0 else None,
        "m_ni": pct(ni[last] / rev[last]) if n and _ok(ni[last]) and _ok(rev[last]) and rev[last] > 0 else None,
        "m_fcf": pct(fcf[last] / rev[last]) if n and _ok(fcf[last]) and _ok(rev[last]) and rev[last] > 0 else None,
        "fcf_yield": pct(base_yield), "exp_ret": pct(exp_ret),
    })
    # Der Sektor »Financials« enthält auch Zahlungsfirmen und Börsenbetreiber (Visa, Adyen), deren Cashflow sehr wohl zählt.
    # Banken, Versicherer und Vermögensverwalter erkennt man daran, dass ihre Bilanz keine kurzfristigen Verbindlichkeiten ausweist.
    rule40, rev_g1 = rule_of_40(rev, fcf, [y["end"] for y in years], is_fin and not (n and _ok(liab_c[last])))
    out.update({"rule40": pct(rule40), "rev_g1": pct(rev_g1)})

    # ── Fair Value ──
    fv: dict[str, float] = {}
    r_eq, beta_used = cost_of_equity(asset_beta, net_debt / mcap_now if _ok(net_debt) and _ok(mcap_now) and mcap_now > 0 else NAN, fc)
    if _ok(shares_now) and shares_now > 0:
        if _ok(pe_med) and _ok(eps_ttm) and eps_ttm > 0:
            fv["pe"] = pe_med * eps_ttm
        if _ok(ev_ebit_med) and _ok(ebit_now) and ebit_now > 0:
            fv["ebit"] = (ev_ebit_med * ebit_now - _nz(net_debt)) / shares_now
        if _ok(p_ocf_med) and _ok(ocf_now) and ocf_now > 0:
            fv["ocf"] = p_ocf_med * ocf_now / shares_now
        if _ok(p_fcf_med) and _ok(fcf_now) and fcf_now > 0:
            fv["fcf"] = p_fcf_med * fcf_now / shares_now
        # Viele Firmen außerhalb der USA buchen gezahlte Zinsen unter Finanzierung statt im operativen Cashflow (IFRS lässt
        # die Wahl). Ihr Free Cashflow ist dann einer vor Zinsen, und die Zinsen gehen hier noch ab.
        after_interest = [x - _nz(i) for x, i in zip(fcf, col("interest_fin"))]
        fcf_base = dcf_start(rev, after_interest)
        if not _ok(fcf_base):
            fcf_base = fcf_now
        growth = dcf_growth(rev_base, rev_path[0], rev_path[1], g_exp, fc)
        # Bei schnell wachsenden Firmen stammt Cashflow weit über dem Gewinn meist aus Kundengeldern (MercadoLibre) oder aus
        # Gehältern in eigenen Aktien. Beides gehört nicht den Aktionären und darf nicht mit dem Wachstum hochgerechnet werden.
        if growth and growth[2] >= float(fc["growth_cap"]) and _ok(ni_now) and ni_now > 0 and _ok(fcf_base):
            fcf_base = min(fcf_base, float(fc["dcf_max_cash_to_profit"]) * ni_now)
        elapsed = _clamp(_years_between(years[last]["end"], px.index[-1].date().isoformat()), 0.0, 1.0) if n and px is not None and len(px) else 0.0
        fv["dcf"] = dcf_per_share(fcf_base, growth, r_eq, float(fc["terminal_growth"]), shares_now, elapsed)
    if is_fin:
        fv = {k: v for k, v in fv.items() if k == "pe"}
        notes.append("Financial company: earnings method only, EBIT and cash flow metrics are not meaningful here")
    elif is_re:
        fv = {k: v for k, v in fv.items() if k == "ocf"}
        notes.append("Real estate company: operating cash flow method only")
    fv = {k: v for k, v in fv.items() if _ok(v) and v > 0}
    if out["pe_ttm"] is not None and out["pe_ttm"] < MIN_PE_FOR_FV:
        fv = {}
        notes.append("Current P/E below 1 (one year’s earnings exceed the market cap): no fair value")
    for key in ("pe", "ebit", "ocf", "fcf", "dcf"):
        out[f"fv_{key}"] = fv.get(key)
    out["dcf_r"] = pct(r_eq) if "dcf" in fv else None              # Zinssatz und Beta nur dort, wo das DCF auch zählt
    out["dcf_beta"] = beta_used if "dcf" in fv and _ok(asset_beta) else None
    # Startwert und Wachstum der Jahre 1, 2 und 3: Damit lässt sich auf der Aktienseite nachlesen, worauf der Wert beruht.
    out["dcf_fcf"] = fcf_base if "dcf" in fv else None
    for key, i in (("dcf_g1", 0), ("dcf_g2", 1), ("dcf_g3", 2)):
        out[key] = pct(growth[i]) if "dcf" in fv else None
    fv_all = _median(list(fv.values()))
    out["fv"] = fv_all if _ok(fv_all) else None
    out["fv_n"] = len(fv)
    out["upside"] = (fv_all / price - 1.0) * 100.0 if _ok(fv_all) and _ok(price) and price > 0 else None

    ev_now = mcap_now + _nz(net_debt) if _ok(mcap_now) else NAN
    out.update({
        "pe_med": pe_med if _ok(pe_med) else None,
        "ev_ebit": ev_now / ebit_now if _ok(ev_now) and _ok(ebit_now) and ebit_now > 0 else None,
        "ev_ebit_med": ev_ebit_med if _ok(ev_ebit_med) else None,
        "p_ocf": mcap_now / ocf_now if _ok(mcap_now) and _ok(ocf_now) and ocf_now > 0 else None,
        "p_ocf_med": p_ocf_med if _ok(p_ocf_med) else None,
        "p_fcf": mcap_now / fcf_now if _ok(mcap_now) and _ok(fcf_now) and fcf_now > 0 else None,
        "p_fcf_med": p_fcf_med if _ok(p_fcf_med) else None,
        "mcap": mcap_now if _ok(mcap_now) else None,
        "net_debt": net_debt if _ok(net_debt) else None,
        "fy_end": years[last]["end"] if n else None,
        "hist_years": n,
    })
    # ── Dividende, Rückkäufe, Kursziele ──
    dps_y = [NAN] * n
    for i, y in enumerate(years):
        start = years[i - 1]["end"] if i else (pd.Timestamp(y["end"]) - pd.Timedelta(days=365))
        dps_y[i] = dividends_between(px, start, y["end"])
    dps_ttm = dividends_between(px, px.index[-1] - pd.Timedelta(days=365), px.index[-1]) if px is not None and len(px) else NAN
    div_streak = 0
    for i in range(n - 1, 0, -1):
        if _ok(dps_y[i]) and _ok(dps_y[i - 1]) and dps_y[i - 1] > 0 and dps_y[i] > dps_y[i - 1] * 1.001:
            div_streak += 1
        else:
            break
    div_cagr5 = cagr(dps_y[last - 5], dps_y[last], _years_between(years[last - 5]["end"], years[last]["end"])) if n >= 6 else dividend_growth_from_prices(px)
    tgt_mean = _f(yh.get("targetMeanPrice"))
    out.update({
        "dps_ttm": dps_ttm if _ok(dps_ttm) else None,
        "div_yield": dps_ttm / price * 100.0 if _ok(dps_ttm) and _ok(price) and price > 0 else None,
        "payout": dps_ttm / eps_ttm * 100.0 if _ok(dps_ttm) and dps_ttm > 0 and _ok(eps_ttm) and eps_ttm > 0 else None,
        "div_cagr5": div_cagr5 * 100.0 if _ok(div_cagr5) else None,
        "div_streak": div_streak if n and _ok(dps_y[last]) and dps_y[last] > 0 else None,
        "bb_yield": buybacks[last] / mcap_now * 100.0 if n and _ok(buybacks[last]) and _ok(mcap_now) and mcap_now > 0 else None,
        "eq_ratio": equity[last] / assets[last] * 100.0 if n and _ok(equity[last]) and _ok(assets[last]) and assets[last] > 0 else None,
        "tgt_mean": tgt_mean if _ok(tgt_mean) else None,
        "tgt_low": _f(yh.get("targetLowPrice")) if _ok(_f(yh.get("targetLowPrice"))) else None,
        "tgt_high": _f(yh.get("targetHighPrice")) if _ok(_f(yh.get("targetHighPrice"))) else None,
        "tgt_n": int(_f(yh.get("numberOfAnalystOpinions"))) if _ok(_f(yh.get("numberOfAnalystOpinions"))) else None,
        "tgt_upside": (tgt_mean / price - 1.0) * 100.0 if _ok(tgt_mean) and _ok(price) and price > 0 else None,
        "rec_mean": _f(yh.get("recommendationMean")) if _ok(_f(yh.get("recommendationMean"))) else None,
        "rec_key": yh.get("recommendationKey") if isinstance(yh.get("recommendationKey"), str) else None,
        "industry": yh.get("industry") if isinstance(yh.get("industry"), str) else None,
        "employees": int(_f(yh.get("fullTimeEmployees"))) if _ok(_f(yh.get("fullTimeEmployees"))) else None,
        "country": yh.get("country") if isinstance(yh.get("country"), str) else None,
    })
    # Verwässerung: Aktienzahl heute gegen die fünf Geschäftsjahre davor (um Splits bereinigt)
    out["sh_chg5"] = ((shares_adj[last] / shares_adj[last - 5] - 1.0) * 100.0
                      if n >= 6 and _ok(shares_adj[last]) and _ok(shares_adj[last - 5]) and shares_adj[last - 5] > 0 else None)
    # Magic Number 12 (Chowder-Regel): ohne Dividende oder ohne fünf Jahre Dividendenhistorie kein Wert, statt mit null zu rechnen
    out["magic12"] = out["div_yield"] + out["div_cagr5"] if out["div_yield"] and out["div_cagr5"] is not None else None
    # Ausschüttungsrendite: Dividende plus Rückkäufe, bezogen auf den Börsenwert
    out["pay_yield"] = out["div_yield"] + (out["bb_yield"] or 0.0) if out["div_yield"] is not None else None

    # ── Jahresreihen für die Diagramme der Aktienseite (alles je Geschäftsjahr, älteste zuerst) ──
    def ratio(a: list[float], b: list[float], positive_only: bool = True) -> list[float]:
        return [x / y if _ok(x) and _ok(y) and (y > 0 if positive_only else y != 0) else NAN for x, y in zip(a, b)]

    roe_y, roce_y, nd_ebit_y = [NAN] * n, [NAN] * n, [NAN] * n
    roic_y = [roic_of(ebit[i], i) * 100.0 for i in range(n)]
    roa_y = [roa_of(ni[i], i) * 100.0 for i in range(n)]
    de_y = [debt[i] / equity[i] * 100.0 if _ok(debt[i]) and _ok(equity[i]) and equity[i] > 0 else NAN for i in range(n)]
    for i in range(n):
        eq_avg = (equity[i] + equity[i - 1]) / 2.0 if i and _ok(equity[i]) and _ok(equity[i - 1]) else equity[i]
        if _ok(ni[i]) and _ok(eq_avg) and eq_avg > 0:
            roe_y[i] = ni[i] / eq_avg * 100.0
        if _ok(ebit[i]) and _ok(assets[i]) and _ok(liab_c[i]):
            cap = assets[i] - liab_c[i] - _nz(goodwill[i])
            if cap > 0:
                roce_y[i] = ebit[i] / cap * 100.0
        if _ok(ebit[i]) and ebit[i] > 0 and (_ok(debt[i]) or _ok(cash[i])):
            nd_ebit_y[i] = (_nz(debt[i]) - _nz(cash[i])) / ebit[i]
    out["_hist"] = {
        "end": [y["end"] for y in years],
        "rev": rev, "ebit": ebit, "ni": ni, "ocf": ocf, "fcf": fcf,
        "eps": ratio(ni, shares_adj), "sh": shares_adj,
        "eq": equity, "debt": debt, "cash": cash, "assets": assets,
        "px": px_y, "pe": pe_y, "ev_ebit": ev_ebit_y, "p_ocf": p_ocf_y, "p_fcf": p_fcf_y,
        "dps": dps_y, "div": div_paid, "bb": buybacks,
        "roe": roe_y, "roce": roce_y, "roic": roic_y, "roa": roa_y, "de": de_y, "nd_ebit": nd_ebit_y,
        "m_ebit": [v * 100.0 if _ok(v) else NAN for v in ratio(ebit, rev)],
        "m_ni": [v * 100.0 if _ok(v) else NAN for v in ratio(ni, rev)],
        "m_fcf": [v * 100.0 if _ok(v) else NAN for v in ratio(fcf, rev)],
        "est": projections(eps_path, rev_path, _f(yh.get("eps_year_ago")), ni, ebit, ocf, fcf, rev, dps_y, shares_now, is_fin, div_paid),
        "med": {"pe": pe_med, "ev_ebit": ev_ebit_med, "p_ocf": p_ocf_med, "p_fcf": p_fcf_med},
    }
    est = out["_hist"]["est"]
    share_div, share_bb = payout_shares(ni, div_paid, buybacks)
    # Anteil des Gewinns, der in den letzten drei Jahren ausgeschüttet wurde, in Prozent (für den Hinweis an den Grafiken)
    est["payout"] = min(1.0, share_div + share_bb) * 100.0 if _ok(share_div) else NAN
    est.update(capital_projections(
        est["ni"], est["ebit"], est["div"], share_div, share_bb,
        *((equity[last], assets[last], liab_c[last], goodwill[last], debt[last]) if n else (NAN,) * 5), tax, is_fin))

    if n == 0:
        notes.append("No financial statements")
    elif (sec or {}).get("source") == "yahoo":
        notes.append("Financial statements from Yahoo (four years at most): ten-year criteria cannot be calculated, fair value rests on a narrow basis")
    elif span < 9.5:
        notes.append(f"Only {span:.0f} years of history: growth calculated over the available period")
    if n and any(y.get("ebit_est") for y in years):
        notes.append("EBIT partly estimated from pre-tax income plus interest expense")
    if n and sum(1 for x in fcf if _ok(x)) < min(n, 5):
        notes.append("Capital expenditure has gaps: free cash flow history incomplete")
    out["notes"] = notes
    return out
