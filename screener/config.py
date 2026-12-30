"""Einstellungen: Standardwerte, überschreibbar durch config.yaml im Projektordner."""
from __future__ import annotations

import copy
import os
from typing import Any

DEFAULTS: dict[str, Any] = {
    "universe": {
        # Öffentlicher Datensatz mit den aktuellen S&P-500-Mitgliedern (inkl. SEC-Kennung CIK).
        "url": "https://raw.githubusercontent.com/datasets/s-and-p-500-companies/main/data/constituents.csv",
        "snapshot": "data/sp500_snapshot.csv",
        # Bestände des Vanguard FTSE All-World UCITS ETF und des Vanguard FTSE Global All Cap Index Fund in einer Datei,
        # erzeugt vom Ablauf »Aktienliste« (screener/holdings.py). Der Name stammt aus der Zeit mit nur dem ersten Fonds.
        "etf": "data/universe/ftse_all_world.csv",
        # Von Hand gepflegt: ETFs, Zweitnotierungen und Aktien außerhalb dieser Listen (siehe universe.load_extra)
        "extra": "data/universe/extra.csv",
        "sources": ["sp500", "etf", "allcap", "extra"],  # sp500, etf (FTSE All-World), allcap (FTSE Global All Cap), extra (Ergänzung), beliebig kombiniert
    },
    "prices": {
        "period": "10y",       # Kurshistorie je Aktie
        "chunk": 60,           # Aktien je Yahoo-Abruf
        "pause": 2.0,          # Sekunden Pause zwischen Abrufen
        "retries": 3,
        "min_bars": 120,       # darunter gilt eine Aktie als »ohne Kursdaten«
        "stale_days": 10,      # letzter Kurs älter als so viele Tage: Handel ausgesetzt, die Aktie fällt aus dem Lauf
        "min_coverage": 0.8,   # unter 80 % Abdeckung wird das alte Ergebnis nicht überschrieben
    },
    "signals": {
        "recent_days": 5,      # ein Tages-Signal gilt so viele Handelstage als »aktuell«
        "recent_weeks": 2,     # ein Wochen-Signal gilt so viele Wochenkerzen als »aktuell«
        "rsi_len": 14,
        "rsi_w_oversold": 30.0,
        "below_sma_pct": 50.0,  # Schwelle für »x % unter dem Durchschnitt«
        "near_sma_pct": 5.0,    # »nahe am 200-Wochen-Schnitt«: der Kurs liegt höchstens so viele Prozent darüber, darunter beliebig weit
        "divergence": {
            "pivot_d": 5, "pivot_w": 3,       # Bars links/rechts für ein Swing-Tief
            "max_gap_d": 60, "max_gap_w": 40,  # maximaler Abstand der beiden Tiefs
            "min_gap": 5,
            "rsi_max_first": 40.0,             # RSI am ersten Tief muss darunter liegen
        },
        "capitulation": {
            "low_lookback_d": 252, "vol_avg_d": 50, "vol_mult_d": 2.5,
            "low_lookback_w": 52, "vol_avg_w": 20, "vol_mult_w": 2.0,
        },
    },
    # Entspricht den Standard-Eingaben des TradingView-Indikators »VH-System«.
    "vh": {
        "kdj_len": 9, "kdj_smooth": 3, "j_level": 50.0,
        "rib_fast": 8, "rib_slow": 20,
        "mode": "time",        # time | climax | squeeze
        "piv_len": 10, "piv_keep": 8, "min_hits": 2, "fib_tol": 0,
        "range_mult": 2.0, "vol_mult": 2.0, "ext_len": 20, "sqz_len": 60,
        "cluster_gap": 3, "max_age": 120,
        "chip_bars": 1000, "chip_step": 0.5, "use_float": True, "half_life": 60,
        "band_pct": 10.0, "whale_len": 5, "peak_sep": 2.0,
        "liq_len": 5,
    },
    # Entspricht den Standard-Eingaben im Abschnitt »Elliott-Wellen und Fibonacci« des TradingView-Indikators.
    "elliott": {"len_l": 13, "len_s": 5, "strict": True},
    "fundamentals": {
        "max_age_days": 7,       # Bilanzen und Schätzungen höchstens so alt (SEC-Daten und Aktien mit aktiven Signalen)
        "max_age_days_quiet": 21,  # Yahoo-Kennzahlen von Aktien ohne Signal: seltener auffrischen
        "statement_age_days": 45,  # Jahresabschlüsse von Yahoo (Aktien ohne SEC-Daten oder ohne Aktienzahl darin)
        "refresh_minutes": 40,     # nach so vielen Minuten endet das Auffrischen, der Rest folgt im nächsten Lauf
        "history_years": 10,
        # Zinssatz im DCF = risikoloser Zins + Beta × Risikoprämie, Beta aus Branche und eigenen Schulden (beta.py).
        # Bei Beta 1 sind das 9 %.
        "risk_free": 0.04,       # Rendite zehnjähriger US-Staatsanleihen, Fünfjahresschnitt (Dezember 2026: 4,0 %)
        "equity_premium": 0.05,  # was Aktien im Schnitt darüber hinaus bringen sollen
        "beta_years": 5,         # so viele Jahre Wochenkurse gehen in das Beta ein
        "beta_clamp": [0.8, 2.0],
        "terminal_growth": 0.025,
        "growth_clamp_near": [-0.20, 0.60],  # Grenzen für die ersten zwei Jahre im DCF (Umsatzschätzung der Analysten)
        "growth_cap": 0.15,      # höchstes Wachstum im DCF ab dem dritten Jahr, von dort fällt es bis zum zehnten auf terminal_growth
        "growth_floor": 0.0,
        "dcf_max_cash_to_profit": 2.0,  # bei schnellem Wachstum zählt im DCF höchstens so viel Cashflow je Einheit Gewinn
        "eps_growth_clamp": [-0.10, 0.30],  # Grenzen für die Hochrechnung der Gewinne (Jahr 3 bis 5)
        "multiple_clamp": {      # Grenzen für die historischen Median-Multiplikatoren
            "pe": [5.0, 40.0], "ev_ebit": [4.0, 35.0], "p_ocf": [4.0, 40.0], "p_fcf": [5.0, 50.0],
        },
        "min_years_multiple": 3,
        "tax_rate": 0.25,        # pauschale Steuer für den ROIC (Betriebsgewinn nach Steuern) und die Schulden im Beta
        "sec_pause": 0.15,
        "yahoo_pause": 1.0,
        # Mit den Nebenwerten des All-Cap-Fonds sind es rund 7.500 Aktien; bei 600 je Lauf kämen die Aktien ohne Signal
        # nicht mehr alle drei Wochen an die Reihe. Die Zeitgrenze (refresh_minutes) bleibt die eigentliche Bremse.
        "max_refresh_per_run": 1000,
    },
    "candidates": {
        "setups": "auto",        # "auto" = alle Regeln, die der Backtest stützt; sonst eine Liste von Kürzeln, z. B. [lt_any50]
        "extra": [],             # eigene Regeln, die zusätzlich Kandidaten liefern, unabhängig vom Urteil des Backtests
        "backtest": "docs/data/backtest.json",
        "min_quality": 6,        # nur Aktien mit mindestens so vielen Punkten im Qualitätsscore (0 = ohne Schwelle)
        "min_mcap_musd": 500,    # nur Aktien mit mindestens so vielen Millionen US-Dollar Börsenwert (0 = ohne Grenze)
        "forecast_growth": True, # nur Aktien, deren Umsatz und Gewinn je Aktie laut Prognose drei Jahre in Folge wachsen
        "min_growth": 10,        # … und in jedem der nächsten zwei Geschäftsjahre um mindestens so viele Prozent (0 = ohne diese Bedingung)
        "window_days": 10,       # so viele Handelstage bleibt eine Aktie nach dem Auslöser auf der Liste
        "near_points": 5.0,      # »Nah am Auslöser«: höchstens so viele Prozentpunkte fehlen
        "near_max": 8,
    },
    "notify": {
        "send": "always",        # always = nach jedem vollen Lauf, new = nur bei neuen Kandidaten, never = nie
        "dashboard_url": "",     # leer = aus dem Namen des Repositorys abgeleitet
        "max_items": 12,         # so viele Kandidaten zeigt die Mail höchstens ausführlich
    },
    "output": {"dir": "docs/data", "cache_dir": "data/cache"},
}


def _merge(base: dict, over: dict) -> dict:
    out = copy.deepcopy(base)
    for k, v in (over or {}).items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = _merge(out[k], v)
        else:
            out[k] = v
    return out


def load_config(path: str | None = "config.yaml") -> dict[str, Any]:
    cfg = copy.deepcopy(DEFAULTS)
    if path and os.path.exists(path):
        import yaml

        with open(path, encoding="utf-8") as fh:
            user = yaml.safe_load(fh) or {}
        cfg = _merge(cfg, user)
    return cfg
