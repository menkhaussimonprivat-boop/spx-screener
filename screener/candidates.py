"""Kandidaten des Tages.

Dieselben Regeln wie im Backtest (strategies.py), angewandt auf den aktuellen Stand. Kandidaten liefern nur
Regeln, die der Backtest stützt (backtest.json). Nach dem Auslöser bleibt eine Aktie einige Handelstage auf der
Liste; im Backtest hat ein um Tage verspäteter Kauf das Ergebnis nicht verschlechtert.
"""
from __future__ import annotations

import datetime as dt
import logging
import math
import os
from typing import Any

import numpy as np
import pandas as pd

from . import backtest as bt
from . import export_prices, strategies

log = logging.getLogger("screener.candidates")
MARKET_MIN = 50                                   # ab so vielen S&P-500-Aktien in der Liste zählt für die Marktlage nur der S&P 500
KIND_LABEL = {"swing": "Swing", "lang": "Langfristig"}


def feeding(report: dict | None, cfg: dict) -> list[dict]:
    """Die Regeln, die Kandidaten liefern.

    Zuerst die Regeln, die der Backtest stützt (oder die Liste aus `setups`). Dazu kommen die Regeln aus `extra`:
    Sie liefern Kandidaten, weil der Nutzer es so will, unabhängig vom Urteil. Sie tragen das Merkmal `chosen`,
    damit Mail und Dashboard das Urteil des Backtests trotzdem ehrlich dazuschreiben.
    """
    all_strategies = [s for s in (report or {}).get("strategies") or [] if s.get("kind") != "kontrolle"]
    want = cfg["candidates"]["setups"]
    if isinstance(want, (list, tuple)):
        base = [s for s in all_strategies if s["key"] in set(want)]
    else:
        base = [s for s in all_strategies if (s.get("verdict") or {}).get("feeds")]
    have = {s["key"] for s in base}
    extra = set(cfg["candidates"].get("extra") or []) - have
    if missing := extra - {s["key"] for s in all_strategies}:
        # Eine Regel kennt der Lauf erst, wenn der Backtest sie gerechnet hat: Er liefert Urteil und Zahlen, die Mail und Dashboard zeigen.
        log.warning("Regeln aus candidates.extra fehlen im Backtest-Bericht und liefern noch keine Kandidaten (Backtest neu rechnen): %s",
                    ", ".join(sorted(missing)))
    return base + [{**s, "chosen": True} for s in all_strategies if s["key"] in extra]


def _num(x: Any) -> float | None:
    try:
        f = float(x)
    except (TypeError, ValueError):
        return None
    return f if math.isfinite(f) else None


def _setup_meta(s: dict) -> dict[str, Any]:
    tr = s.get("trades") or {}
    return {"key": s["key"], "name": s["name"], "kind": s["kind"], "kind_label": KIND_LABEL.get(s["kind"], s["kind"]), "hold": s.get("hold", ""),
            "chosen": bool(s.get("chosen")),
            "rule": s.get("rule", ""), "verdict": (s.get("verdict") or {}).get("code"), "verdict_label": (s.get("verdict") or {}).get("label"),
            "from": (s.get("start") or "")[:4], "to": (s.get("end") or "")[:4], "n_trades": s.get("n_trades"), "avg": tr.get("avg"),
            "excess": tr.get("excess"), "win": tr.get("win"), "p10": tr.get("p10"), "t": tr.get("t"),
            "alpha": tr.get("alpha"), "alpha_t": tr.get("alpha_t"), "beta": tr.get("beta"),
            "breakeven": (s.get("stress") or {}).get("breakeven_loss_share")}


def find(cfg: dict, uni: pd.DataFrame, px: dict[str, pd.DataFrame], sec_cache: dict, yh_cache: dict, rows: list[dict],
         report: dict | None, prev: dict | None = None, asof: Any = None) -> dict[str, Any]:
    """`asof`: Tag, bis zu dem Wochen als abgeschlossen gelten (prices.week_asof). Ohne Angabe zählt eine Woche erst,
    wenn ihr Freitag in den Kursen der Aktie selbst liegt."""
    cc = cfg["candidates"]
    window = int(cc["window_days"])
    setups = feeding(report, cfg)
    out: dict[str, Any] = {"v": 1, "date": None, "window": window, "market": None, "setups": [_setup_meta(s) for s in setups],
                           "items": [], "near": [], "n_new": 0, "n_active": 0, "min_quality": None, "below_quality": {"n": 0, "no_score": 0},
                           "min_mcap_musd": None, "below_mcap": {"n": 0, "unknown": 0},
                           "forecast_growth": False, "below_growth": {"n": 0, "unknown": 0}}
    if not report:
        out["note"] = "Der Backtest-Bericht fehlt. Ohne ihn werden keine Kandidaten ausgewählt."
        return out
    if not setups:
        out["note"] = "Keine Regel hat den Backtest bestanden. Es gibt deshalb keine Kandidaten."
        return out
    symbol_of = {r.ticker: r.symbol for r in uni.itertuples()}
    sector_of = {r.ticker: (r.sector if isinstance(r.sector, str) else "") for r in uni.itertuples()}
    frames = {t: df for t, df in px.items() if t in symbol_of and df is not None and len(df)}
    if not frames:
        return out
    D = bt.from_arrays(export_prices.to_arrays(frames, "1900-01-01"), sector_of)
    F = bt.build_features(D, sec_cache, yh_cache, cfg, with_vh=any(s.get("vh") for s in setups), with_ew=any(s.get("ew") for s in setups),
                          asof=asof, extra=False)
    # Marktlage wie im Backtest am S&P 500 messen, auch wenn die Liste weltweit ist: Dort stehen Aktien im Schnitt
    # weiter unter ihrem Hoch, und die Schwelle für »Panik« würde ständig gerissen.
    idx_of = {r.ticker: str(getattr(r, "idx", "") or "") for r in uni.itertuples()}
    in_sp = np.array(["S" in idx_of.get(t, "") for t in D.tickers], dtype=bool)
    market_cols = in_sp if MARKET_MIN <= int(in_sp.sum()) < len(in_sp) else None
    L, X = strategies.build(D, F, cfg, control=False, market_cols=market_cols)
    by_key = {s.key: s for s in L}
    T = len(D.dates)
    if T == 0:
        return out
    # Börsen haben verschiedene Feiertage und Handelswochen. Deshalb zählt je Aktie ihr eigener letzter Handelstag,
    # und das Fenster nach dem Auslöser wird in ihren eigenen Handelstagen gemessen.
    finite = np.isfinite(D.C)
    count = np.cumsum(finite, axis=0)
    last = T - 1
    last_of = np.where(finite.any(axis=0), T - 1 - np.argmax(finite[::-1], axis=0), -1)
    fresh = (last_of >= 0) & ((D.dates[last] - D.dates[np.clip(last_of, 0, None)]).astype("timedelta64[D]").astype(int) <= 7)
    row_of = {r["ticker"]: r for r in rows}
    prev_keys = None
    if prev and prev.get("date"):
        prev_keys = {(it["ticker"], s["key"], s["date"]) for it in prev.get("items", []) for s in it.get("setups", [])}

    def base(j: int) -> dict[str, Any] | None:
        sym = symbol_of[D.tickers[j]]
        r = row_of.get(sym)
        if r is None:
            return None
        lj = int(last_of[j])
        up = _num(r.get("upside"))
        return {"ticker": sym, "name": r.get("name") or sym, "sector": r.get("sector") or "", "price": _num(r.get("price")) or _num(D.Cff[lj, j]),
                "ctry": r.get("ctry"), "cur": r.get("cur"), "idx": r.get("idx"),
                "dist200": _num(F["sma200w_dist"][lj, j]), "dist50": _num(F["sma50w_dist"][lj, j]), "dist100": _num(F["sma100d_dist"][lj, j]),
                "qh": _num(F["qh"][lj, j]), "qh_n": _num(F["qh_n"][lj, j]), "quality": r.get("quality"), "q_n": r.get("q_n"),
                "fpe1": _num(r.get("fpe1")), "n_sig": r.get("n_sig"), "rsi_w": _num(F["rsi_w"][lj, j]),
                # Fair Value nur zeigen, wenn er auf mindestens zwei Methoden ruht und nicht aus dem Rahmen fällt
                "upside": up if up is not None and (r.get("fv_n") or 0) >= 2 and -80 <= up <= 150 else None}

    def deepest(st: bt.Strategy, j: int) -> tuple[float | None, str]:
        """Der größte Abstand unter den Durchschnitten, auf die sich die Regel bezieht."""
        lj = int(last_of[j])
        vals = [(v, name) for name, m in st.info.get("dists") or [] if (v := _num(m[lj, j])) is not None]
        return min(vals) if vals else (None, "")

    def hits_of(st: bt.Strategy, j: int) -> list[list[Any]]:
        """Alle Durchschnitte der Regel, unter deren Schwelle der Kurs heute liegt: [[Name, Abstand], …]."""
        lj, trig = int(last_of[j]), _num(st.info.get("trigger"))
        if trig is None:
            return []
        return sorted(([name, v] for name, m in st.info.get("dists") or [] if (v := _num(m[lj, j])) is not None and v <= trig), key=lambda h: h[1])

    first = max(0, T - 3 * window)                 # grobe Vorauswahl; die genaue Grenze zählt eigene Handelstage
    items: dict[str, dict] = {}
    col_of: dict[str, int] = {}
    for meta in setups:
        st = by_key.get(meta["key"])
        if st is None:
            continue
        tt, jj = np.nonzero(st.entry[first:] & D.member[first:])
        latest: dict[int, int] = {}
        for t_rel, j in zip(tt, jj):
            latest[int(j)] = first + int(t_rel)
        for j, t in latest.items():
            if not fresh[j]:
                continue
            days_ago = int(count[last_of[j], j] - count[t, j])
            if days_ago >= window:
                continue
            it = items.get(symbol_of[D.tickers[j]]) or base(j)
            if it is None:
                continue
            items[it["ticker"]] = it
            col_of[it["ticker"]] = int(j)
            c0, c1 = _num(D.C[t, j]), _num(D.Cff[last_of[j], j])
            d, what = deepest(st, j)
            it.setdefault("setups", []).append({"key": meta["key"], "date": str(D.dates[t]), "days_ago": days_ago, "px": c0,
                                                "since": (c1 / c0 - 1.0) * 100.0 if c0 and c1 else None, "dist": d, "what": what,
                                                "hits": hits_of(st, j)})
    # Nur Aktien mit genügend Punkten im Qualitätsscore. Wer eine Regel erfüllt, aber darunter liegt oder keinen Score
    # hat, wird gezählt, damit sichtbar bleibt, wie viel der Filter wegnimmt.
    min_q = _num(cc.get("min_quality"))

    def good(quality: Any) -> bool:
        return min_q is None or min_q <= 0 or (_num(quality) is not None and float(quality) >= min_q)

    # Danach der Börsenwert in US-Dollar. Ein unbekannter Börsenwert gilt als zu klein, er ließe sich sonst nicht von
    # einem Kleinstwert unterscheiden.
    min_mcap = _num(cc.get("min_mcap_musd")) or 0.0

    def mcap_of(sym: str) -> float | None:
        return _num((row_of.get(sym) or {}).get("mcap_usd"))

    def big(sym: str) -> bool:
        return min_mcap <= 0 or (mcap_of(sym) or 0.0) >= min_mcap * 1e6

    # Und das Wachstum laut Prognose (fundamentals.forecast_growth). Fehlt eine Schätzung, ist es nicht belegt, und die Aktie
    # bleibt draußen.
    need_growth = bool(cc.get("forecast_growth"))

    def growth_of(sym: str) -> float | None:
        return _num((row_of.get(sym) or {}).get("fc_up"))

    def grows(sym: str) -> bool:
        return not need_growth or growth_of(sym) == 1

    below = [it for it in items.values() if not good(it.get("quality"))]
    items = {k: it for k, it in items.items() if good(it.get("quality"))}
    out["min_quality"] = int(min_q) if min_q else None
    out["below_quality"] = {"n": len(below), "no_score": sum(1 for it in below if _num(it.get("quality")) is None)}
    # Gezählt werden bei beiden Bedingungen nur Aktien, die allein an ihr scheitern.
    small = [k for k in items if not big(k) and grows(k)]
    shrinking = [k for k in items if big(k) and not grows(k)]
    items = {k: it for k, it in items.items() if big(k) and grows(k)}
    out["min_mcap_musd"] = min_mcap if min_mcap > 0 else None
    out["below_mcap"] = {"n": len(small), "unknown": sum(1 for k in small if mcap_of(k) is None)}
    out["forecast_growth"] = need_growth
    out["below_growth"] = {"n": len(shrinking), "unknown": sum(1 for k in shrinking if growth_of(k) is None)}
    for it in items.values():
        it["setups"].sort(key=lambda s: s["days_ago"])
        it["days_ago"], it["date"], it["since"] = it["setups"][0]["days_ago"], it["setups"][0]["date"], it["setups"][0]["since"]
        # Weitere Regeln, deren Bedingung heute ebenfalls erfüllt ist, obwohl ihr Auslöser länger zurückliegt als das Fenster:
        # etwa eine neue RSI-Divergenz bei einer Aktie, die seit Wochen 30 % unter ihrem 200-Wochen-Schnitt steht.
        j, fired = col_of[it["ticker"]], {s["key"] for s in it["setups"]}
        it["also"] = []
        for meta in setups:
            st = by_key.get(meta["key"])
            need = st.info.get("need") if st is not None else None
            if st is None or meta["key"] in fired or (need is not None and not need[last_of[j], j]):
                continue
            state = st.info.get("state")
            if state is not None:
                # Regel mit eigener Bedingung (etwa Abstand zum Schnitt und zum Fair Value zugleich): zählt, solange sie heute gilt
                if state[last_of[j], j]:
                    d, what = deepest(st, int(j))
                    it["also"].append({"key": meta["key"], "dist": d, "what": what, "hits": []})
                continue
            hits = hits_of(st, j)
            if hits:
                it["also"].append({"key": meta["key"], "dist": hits[0][1], "what": hits[0][0], "hits": hits})
        # Mehrere Gründe zugleich: jede ausgelöste Regel zählt (bei Regeln über mehrere Durchschnitte jeder, der unter der
        # Schwelle liegt), dazu jede weitere Regel, deren Bedingung heute erfüllt ist
        it["n_hits"] = sum(max(1, len(s["hits"])) for s in it["setups"]) + len(it["also"])
        if prev_keys is None:
            it["new"] = it["days_ago"] == 0
        else:
            it["new"] = any((it["ticker"], s["key"], s["date"]) not in prev_keys for s in it["setups"])
    order = {s["key"]: i for i, s in enumerate(setups)}
    out["items"] = sorted(items.values(), key=lambda it: (not it["new"], -it["n_hits"], it["days_ago"], min(order[s["key"]] for s in it["setups"]),
                                                          it["dist200"] or 0.0))

    near: dict[str, dict] = {}
    for meta in setups:
        st = by_key.get(meta["key"])
        if st is None or not st.info.get("dists") or st.info.get("trigger") is None:    # ohne Schwelle gibt es keinen »nah dran«
            continue
        need = st.info.get("need")
        for j in np.flatnonzero(fresh):
            sym = symbol_of[D.tickers[int(j)]]
            d, what = deepest(st, int(j))
            if d is None or sym in items or (need is not None and not need[last_of[j], j]):
                continue
            if not (good((row_of.get(sym) or {}).get("quality")) and big(sym) and grows(sym)):
                continue
            gap = d - float(st.info["trigger"])
            if not 0 < gap <= float(cc["near_points"]) or (sym in near and near[sym]["gap"] <= gap):
                continue
            b = base(int(j))
            if b is not None:
                near[sym] = {"ticker": sym, "name": b["name"], "sector": b["sector"], "price": b["price"], "key": meta["key"], "gap": gap,
                             "ctry": b["ctry"], "cur": b["cur"],
                             "dist": d, "what": what, "trigger": float(st.info["trigger"]), "quality": b["quality"], "q_n": b["q_n"], "qh": b["qh"]}
    out["near"] = sorted(near.values(), key=lambda n: n["gap"])[: int(cc["near_max"])]
    # Marktlage am letzten Tag, an dem die meisten Börsen gehandelt haben (sonst zählte an einem Sonntag nur der Nahe Osten)
    traded = (finite if market_cols is None else finite[:, market_cols]).sum(axis=1)
    full = np.flatnonzero(traded >= 0.5 * traded[max(0, T - 10):].max())
    ref = int(full[-1]) if len(full) else last
    dd = _num(X["dd_avg"][ref])
    basis = "sp500" if market_cols is not None or (len(in_sp) and in_sp.all()) else "all"
    out.update({"date": str(D.dates[last]), "market": {"dd_avg": dd, "panic": bool(X["panic"][ref]), "panic_dd": strategies.PANIC_DD, "basis": basis},
                "n_new": sum(1 for it in out["items"] if it["new"]), "n_active": len(out["items"]), "n_stocks": int(fresh.sum()),
                "n_multi": sum(1 for it in out["items"] if it["n_hits"] >= 2),
                "backtest": {"from": (report.get("meta") or {}).get("from"), "to": (report.get("meta") or {}).get("to"),
                             "n_tickers": (report.get("meta") or {}).get("n_tickers")}})
    return out


def run(cfg: dict, uni: pd.DataFrame, px: dict[str, pd.DataFrame], sec_cache: dict, yh_cache: dict, rows: list[dict],
        asof: Any = None) -> dict[str, Any]:
    """Kandidaten bestimmen und als candidates.json neben latest.json schreiben."""
    from .run import _load_json, _save_json, clean

    path = os.path.join(cfg["output"]["dir"], "candidates.json")
    report = _load_json(cfg["candidates"]["backtest"], None)
    cand = find(cfg, uni, px, sec_cache, yh_cache, rows, report, _load_json(path, None), asof=asof)
    cand["generated_at"] = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    _save_json(path, clean(cand))
    log.info("Kandidaten: %d neu, %d aktiv, %d nah am Auslöser", cand["n_new"], cand["n_active"], len(cand["near"]))
    return cand


def note_mail(cfg: dict, cand: dict[str, Any], status: str) -> None:
    """Hält in candidates.json fest, was aus der Mail zu diesem Lauf wurde. So zeigt es auch das Dashboard."""
    from .run import _save_json, clean

    cand["mail"] = status
    _save_json(os.path.join(cfg["output"]["dir"], "candidates.json"), clean(cand))
