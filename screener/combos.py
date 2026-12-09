"""Kombinationsstudie: Was bringt ein Signal allein, was bringt eine Kombination, und auf welcher Zeitspanne?

    python -m screener.combos --data <Ordner mit prices.npz, sec_pit.json, universe.csv> --features <F.npz> --out combos.json

Jedes Signal ist ein »Baustein«. Ein Ereignis (Divergenz, Sweep, Hole) gilt ab seinem Tag `WINDOW` Handelstage als aktuell, ein
Zustand (zu weit unter dem Durchschnitt, unter dem Fair Value, rote Balken unter der Hälfte) gilt, solange er besteht.
Eine Kombination löst aus, sobald alle ihre Bausteine gleichzeitig aktuell sind. Danach rechnet die Studie wie der Backtest:
Kauf zur Eröffnung des Folgetags, Maßstab ist die Durchschnittsaktie über dieselben Tage, Dividenden zählen mit.

Warum nicht jede Teilmenge: Bei rund 25 Bausteinen wären das Millionen Tests, und einige sähen allein durch Zufall gut aus.
Geprüft werden deshalb Einzelsignale, Paare und Dreier aus Bausteinen verschiedener Gruppen. Dagegen stehen drei Schutzmaßnahmen:
- Verschiebeprobe: Dieselben Auslöser, aber mit zeitlich verschobenen Renditen. Zeigt, wie viele »Treffer« der Zufall allein liefert.
- Trennung der Zeit: Auswahl in der ersten Hälfte, Bestätigung in der zweiten.
- Mehrwert gegenüber den Teilen: Eine Kombination zählt nur, wenn sie besser ist als jedes ihrer Bausteine für sich.

Grenzen, die kein Rechentrick behebt: Die Liste ist der heutige S&P 500 (Überlebenskorrektur fehlt, gefallene und erholte Aktien sind
überrepräsentiert), und Signale auf Tages- und Wochenbasis rechnen mit Yahoo-Kursen, nicht mit denen von TradingView.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import logging
import math
import os
import sys
import time
import warnings
from dataclasses import dataclass, field
from typing import Any, Callable

import numpy as np

from . import backtest as bt
from .config import load_config

log = logging.getLogger("screener.combos")

WINDOW = 10                 # so viele Handelstage gilt ein Ereignis als aktuell (zwei Wochen)
GAP = 63                    # je Aktie mindestens so viele Handelstage zwischen zwei Auslösern (drei Monate)
START = "2006-01-01"
FUND_START = "2013-01-01"   # ab hier liegen für fast alle Firmen genug gemeldete Jahre vor
SPLIT = "2016-01-01"        # Auswahl vor, Bestätigung nach diesem Tag
SPLIT_FUND = "2020-01-01"   # mit Bilanzdaten (ab 2013) bliebe vor 2016 zu wenig übrig
HORIZONS = {"1 Woche": 5, "2 Wochen": 10, "1 Monat": 21, "2 Monate": 42, "3 Monate": 63, "6 Monate": 126, "12 Monate": 252, "24 Monate": 504}
KEY_HORIZONS = ("6 Monate", "12 Monate")        # die Haltedauer des Nutzers: sechs Monate oder länger
SMA_LEVELS = (50.0, 30.0)   # »so viele Prozent unter dem Durchschnitt«; 50 wie gewünscht, 30 als breitere Fassung mit mehr Fällen
QUALITY_MIN = 6             # von 7 historischen Kriterien (mindestens 5 davon beurteilbar)
FV_PCT = 30.0               # Kurs höchstens so viele Prozent unter dem Fair Value
WHALE_MAX = 50.0            # rote Balken (Whales): höchstens so viel Prozent des Volumens liegen klar unter dem Kurs
MIN_N = 40                  # unter so vielen Fällen mit bekannter Rendite gilt ein Ergebnis nicht als belastbar
T_MIN = 3.0                 # bei Hunderten Tests reicht t = 2 nicht: Zufallstreffer allein
Z_MIN = 3.0                 # so viele Standardabweichungen über den Renditen derselben Aktien an Zufallstagen
NULL_SHIFTS = 40
CRASHES = (("2008-01-01", "2009-12-31"), ("2020-01-01", "2020-12-31"))      # Finanzkrise und Corona: dort sitzen die meisten Tiefs


@dataclass
class Atom:
    key: str
    label: str
    group: str                      # Bausteine derselben Gruppe schließen sich in einer Kombination aus
    kind: str                       # "event" oder "state"
    mat: np.ndarray                 # Tag × Aktie
    fund: bool = False              # braucht Bilanzdaten
    ladder: bool = False            # nur als Einzelsignal geprüft, nicht in Kombinationen
    _act: np.ndarray | None = field(default=None, repr=False)

    def active(self, window: int = WINDOW) -> np.ndarray:
        if self._act is None:
            self._act = bt.recent(self.mat, window) if self.kind == "event" else self.mat.astype(bool)
        return self._act


def trend_masks(F: dict[str, np.ndarray]) -> tuple[np.ndarray, np.ndarray]:
    """Aufwärtstrend: Kurs über dem 200-Tage-Schnitt, und der steigt (gegenüber vor 20 Tagen). Abwärtstrend: umgekehrt."""
    dist, slope = F["sma200d_dist"], F["sma200d_slope"]
    with np.errstate(invalid="ignore"):
        return (dist > 0) & (slope > 0), (dist < 0) & (slope < 0)


def fair_value_gap(D: bt.Data, F: dict[str, np.ndarray], pct: float) -> np.ndarray:
    """Kurs höchstens `pct` Prozent unter dem Fair Value aus historischen Multiplikatoren (mindestens zwei Methoden)."""
    with np.errstate(invalid="ignore"):
        return (D.C <= (1.0 - pct / 100.0) * F["fv_m"]) & (F["fv_m_n"] >= 2)


def quality_at_least(F: dict[str, np.ndarray], n: int) -> np.ndarray:
    with np.errstate(invalid="ignore"):
        return (F["qh"] >= n) & (F["qh_n"] >= 5)


def below(x: np.ndarray, pct: float) -> np.ndarray:
    with np.errstate(invalid="ignore"):
        return x <= -pct


def build_atoms(D: bt.Data, F: dict[str, np.ndarray]) -> list[Atom]:
    """Die Bausteine für Einzelsignale und Kombinationen. Reihenfolge = Reihenfolge im Bericht."""
    up, down = trend_masks(F)
    A: list[Atom] = []
    for tf, word in (("d", "Tag"), ("w", "Woche")):
        A.append(Atom(f"div_{tf}", f"RSI-Divergenz ({word})", f"rsi_{tf}", "event", F[f"rsi_div_{tf}"]))
    for tf, word, names in (("d", "Tage", ("sma50d_dist", "sma100d_dist", "sma200d_dist")), ("w", "Wochen", ("sma50w_dist", "sma100w_dist", "sma200w_dist"))):
        for pct in SMA_LEVELS:
            mat = below(F[names[0]], pct) | below(F[names[1]], pct) | below(F[names[2]], pct)
            A.append(Atom(f"sma_{tf}{int(pct)}", f"≥ {pct:g} % unter SMA 50, 100 oder 200 {word}", f"sma_{tf}", "state", mat))
    for tf, word in (("d", "Tag"), ("w", "Woche")):
        A.append(Atom(f"hole_{tf}", f"Volume Hole entsteht ({word})", f"hole_{tf}", "event", F[f"hole_{tf}"]))
        A.append(Atom(f"s1_{tf}", f"Hole im fallenden blauen Band, S1 ({word})", f"hole_{tf}", "event", F[f"vh_s1_{tf}"]))
    A.append(Atom("fv30", f"≥ {FV_PCT:g} % unter Fair Value", "fv", "state", fair_value_gap(D, F, FV_PCT), fund=True))
    A.append(Atom("q6", f"Qualitätsscore ≥ {QUALITY_MIN} von 7", "quality", "state", quality_at_least(F, QUALITY_MIN), fund=True))
    for tf, word in (("d", "Tag"), ("w", "Woche")):
        sw = F[f"sweep_{tf}"]
        red = np.nan_to_num(F[f"band_red_{tf}"], nan=-1.0)
        A += [Atom(f"sweep_{tf}", f"Liquidity Sweep ({word})", f"sweep_{tf}", "event", sw),
              Atom(f"sweep_{tf}_down", f"Sweep im Abwärtstrend ({word})", f"sweep_{tf}", "event", sw & down),
              Atom(f"sweep_{tf}_up", f"Sweep im Aufwärtstrend ({word})", f"sweep_{tf}", "event", sw & up),
              Atom(f"sweep_{tf}_blue", f"Sweep im blauen Band ({word})", f"sweep_{tf}", "event", sw & (red == 0.0)),
              Atom(f"sweep_{tf}_red", f"Sweep im roten Band ({word})", f"sweep_{tf}", "event", sw & (red == 1.0))]
    for tf, word in (("d", "Tag"), ("w", "Woche")):
        with np.errstate(invalid="ignore"):
            A.append(Atom(f"whale_{tf}", f"Rote Balken unter der Hälfte ({word})", f"whale_{tf}", "state", F[f"whale_{tf}"] < WHALE_MAX))
    return A


def build_ladders(D: bt.Data, F: dict[str, np.ndarray]) -> list[Atom]:
    """Einzelsignale mit gestaffelter Schwelle: zeigen, ab wo eine Schwelle etwas ändert."""
    L: list[Atom] = []
    for name, key, tf in (("SMA 50 Tage", "sma50d_dist", "d"), ("SMA 100 Tage", "sma100d_dist", "d"), ("SMA 200 Tage", "sma200d_dist", "d"),
                          ("SMA 50 Wochen", "sma50w_dist", "w"), ("SMA 100 Wochen", "sma100w_dist", "w"), ("SMA 200 Wochen", "sma200w_dist", "w")):
        for pct in (20, 30, 40, 50):
            L.append(Atom(f"l_{key[:-5]}_{pct}", f"≥ {pct} % unter {name}", f"l_sma_{tf}", "state", below(F[key], pct), ladder=True))
    for pct in (20, 30, 40, 50):
        L.append(Atom(f"l_fv_{pct}", f"≥ {pct} % unter Fair Value", "l_fv", "state", fair_value_gap(D, F, pct), fund=True, ladder=True))
    for n in (5, 6, 7):
        L.append(Atom(f"l_q_{n}", f"Qualitätsscore ≥ {n} von 7", "l_q", "state", quality_at_least(F, n), fund=True, ladder=True))
    for tf, word in (("d", "Tag"), ("w", "Woche")):
        for lim in (50, 30, 20, 10):
            with np.errstate(invalid="ignore"):
                L.append(Atom(f"l_whale_{tf}_{lim}", f"Rote Balken unter {lim} % ({word})", f"l_whale_{tf}", "state", F[f"whale_{tf}"] < lim, ladder=True))
    return L


# ── Auslöser und Auswertung ──

def trigger(D: bt.Data, cond: np.ndarray, start: str) -> np.ndarray:
    """Erster Tag, an dem `cond` gilt, danach je Aktie mindestens `GAP` Tage Pause, damit sich die Haltefenster nicht überlappen.
    Nur Index-Mitglieder, nur ab `start`. Auch häufige Ereignisse zählen: Es ist nicht nötig, dass vorher lange Ruhe herrschte."""
    c = cond & D.member
    rise = c.copy()
    rise[1:] &= ~c[:-1]
    rise[:D.day(start)] = False
    return bt.dedupe(rise, GAP)


def horizon_data(D: bt.Data) -> tuple[dict[str, np.ndarray], dict[str, np.ndarray]]:
    """Rendite nach h Tagen je Tag × Aktie und der Durchschnitt aller damaligen Indexmitglieder darüber."""
    fwd = {label: bt.forward_returns(D, h) for label, h in HORIZONS.items()}
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", category=RuntimeWarning)
        bench = {label: np.nanmean(np.where(D.member, m, np.nan), axis=1) for label, m in fwd.items()}
    return fwd, bench


def horizon_row(D: bt.Data, r: np.ndarray, x: np.ndarray, tt: np.ndarray, h: int, split: str, model: bool) -> dict[str, Any] | None:
    """Kennzahlen eines Haltehorizonts. r = Rendite, x = Rendite minus Durchschnittsaktie, tt = Tag des Auslösers."""
    if len(x) < 5:
        return None
    dates = D.dates[tt]
    grp = bt.blocks(tt, h)
    row: dict[str, Any] = {"n": int(len(x)), "ret": float(np.mean(r)) * 100, "excess": float(np.mean(x)) * 100,
                           "excess_median": float(np.median(x)) * 100, "win": float(np.mean(r > 0)) * 100, "beat": float(np.mean(x > 0)) * 100,
                           "p10": float(np.percentile(r, 10)) * 100, "t": bt.tstat(x, grp)}
    row["periods"] = []
    for name, a, b in bt.PERIODS:
        sel = (dates >= np.datetime64(a)) & (dates <= np.datetime64(b))
        row["periods"].append({"name": name, "n": int(sel.sum()), "excess": float(np.mean(x[sel])) * 100 if sel.sum() >= 5 else None})
    calm = np.ones(len(dates), dtype=bool)
    for a, b in CRASHES:
        calm &= (dates < np.datetime64(a)) | (dates > np.datetime64(b))
    row["calm"] = {"n": int(calm.sum()), "excess": float(np.mean(x[calm])) * 100 if calm.sum() >= 5 else None}
    early = dates < np.datetime64(split)
    for name, sel in (("is", early), ("oos", ~early)):
        row[name] = ({"n": int(sel.sum()), "excess": float(np.mean(x[sel])) * 100, "t": bt.tstat(x[sel], grp[sel])} if sel.sum() >= 5 else None)
    if model:
        row.update((bt.market_model(r, r - x, grp) if len(x) >= 30 else None) or {"alpha": None, "alpha_t": None, "beta": None})
        # Fehlende Totalverluste: Wie groß wäre der Anteil Aktien, die in der Liste fehlen, weil sie untergingen, wenn er den Vorsprung auffräße?
        gain, bench_ret = float(np.mean(x)), float(np.mean(r) - np.mean(x))
        row["breakeven"] = gain / (gain + 1.0 + bench_ret) * 100.0 if gain > 0 else None
    return row


def evaluate(D: bt.Data, trig: np.ndarray, fwd: dict[str, np.ndarray], bench: dict[str, np.ndarray], split: str) -> tuple[dict[str, Any], np.ndarray, np.ndarray]:
    tt, jj = np.nonzero(trig)
    res: dict[str, Any] = {"n": int(len(tt)), "h": {}}
    for label, h in HORIZONS.items():
        r = fwd[label][tt, jj].astype(float)
        x = r - bench[label][tt]
        ok = np.isfinite(x)
        res["h"][label] = horizon_row(D, r[ok], x[ok], tt[ok], h, split, model=label in KEY_HORIZONS) if ok.sum() >= 5 else None
    return res, tt, jj


# ── Suche ──

def walk(atoms: list[Atom], max_size: int, visit: Callable[[tuple[int, ...], np.ndarray], bool]) -> None:
    """Geht alle Kombinationen aus Bausteinen verschiedener Gruppen durch (aufsteigend nach Position). `visit` wertet eine
    Kombination aus und sagt, ob sie weit genug trägt, um erweitert zu werden: Hat schon sie zu wenige Auslöser, hat jede
    größere erst recht zu wenige."""
    def grow(combo: tuple[int, ...], cond: np.ndarray | None) -> None:
        used = {atoms[i].group for i in combo}
        for k in range(combo[-1] + 1 if combo else 0, len(atoms)):
            a = atoms[k]
            if a.group in used or a.ladder:
                continue
            nxt, nxt_cond = combo + (k,), a.active() if cond is None else cond & a.active()
            if visit(nxt, nxt_cond) and len(nxt) < max_size:
                grow(nxt, nxt_cond)

    grow((), None)


def combo_start(atoms: list[Atom], combo: tuple[int, ...]) -> tuple[str, str]:
    fund = any(atoms[i].fund for i in combo)
    return (FUND_START, SPLIT_FUND) if fund else (START, SPLIT)


def robust(row: dict[str, Any] | None) -> bool:
    """Alle Bedingungen zugleich, damit ein Treffer nicht nur Glück oder Marktrisiko ist (siehe Modulkopf)."""
    if not row or row["n"] < MIN_N or row["t"] is None or row["excess"] <= 0 or row["t"] < T_MIN:
        return False
    if row.get("alpha") is None or row["alpha"] <= 0 or row.get("z") is None or row["z"] < Z_MIN:
        return False
    periods = [p for p in row["periods"] if p["n"] >= 15 and p["excess"] is not None]
    if len(periods) < 2 or any(p["excess"] <= 0 for p in periods):
        return False
    oos = row.get("oos")
    return bool(oos and oos["n"] >= 15 and oos["excess"] > 0)


# ── Bringt jeder Baustein etwas? ──

def covered(tt_p: np.ndarray, jj_p: np.ndarray, tt_c: np.ndarray, jj_c: np.ndarray, T: int) -> np.ndarray:
    """Welche Auslöser der Eltern-Kombination haben bei derselben Aktie auch einen Auslöser der größeren Kombination in der Nähe?
    Gemeint sind die Fälle, in denen der zusätzliche Baustein dabei war: von `WINDOW` Tage davor bis `GAP` Tage danach."""
    stride, off = T + 2 * (GAP + WINDOW) + 10, GAP + WINDOW + 5
    kc = np.sort(jj_c.astype(np.int64) * stride + tt_c + off)
    kp = jj_p.astype(np.int64) * stride + tt_p + off
    if len(kc) == 0:
        return np.zeros(len(kp), dtype=bool)
    i = np.searchsorted(kc, kp - WINDOW, side="left")
    return (i < len(kc)) & (kc[np.minimum(i, len(kc) - 1)] <= kp + GAP)


def slope_t(y: np.ndarray, d: np.ndarray, groups: np.ndarray) -> tuple[float, float | None]:
    """Unterschied der Mittel zwischen d = 1 und d = 0 (Steigung einer Regression) und sein t-Wert. Fälle derselben Gruppe gelten
    als voneinander abhängig (Gleichlauf der Märkte, überlappende Haltefenster)."""
    A = np.column_stack([np.ones_like(y), d.astype(float)])
    coef, *_ = np.linalg.lstsq(A, y, rcond=None)
    resid = y - A @ coef
    inv = np.linalg.inv(A.T @ A)
    ug = np.unique(groups)
    if len(ug) < 5:
        return float(coef[1]), None
    meat = np.zeros((2, 2))
    for k in ug:
        sc = A[groups == k].T @ resid[groups == k]
        meat += np.outer(sc, sc)
    V = inv @ meat @ inv * len(ug) / (len(ug) - 1.0)
    se = math.sqrt(V[1, 1]) if V[1, 1] > 0 else 0.0
    return float(coef[1]), float(coef[1]) / se if se > 0 else None


def marginal(X: np.ndarray, T: int, h: int, parent: tuple[np.ndarray, np.ndarray], child: tuple[np.ndarray, np.ndarray],
             min_n: int = 15) -> dict[str, Any] | None:
    """Was bringt der zusätzliche Baustein? Fälle der Kombination (mit ihm) gegen die Fälle der Eltern-Kombination, bei denen er fehlte.
    X = Rendite minus Durchschnittsaktie je Tag × Aktie. Ergebnis in Prozentpunkten."""
    covered_p = covered(parent[0], parent[1], child[0], child[1], T)
    pt, pj = parent[0][~covered_p], parent[1][~covered_p]
    xc, xp = X[child[0], child[1]].astype(float), X[pt, pj].astype(float)
    okc, okp = np.isfinite(xc), np.isfinite(xp)
    if okc.sum() < min_n or okp.sum() < min_n:
        return None
    y = np.concatenate([xc[okc], xp[okp]]) * 100.0
    d = np.concatenate([np.ones(int(okc.sum())), np.zeros(int(okp.sum()))])
    diff, t = slope_t(y, d, bt.blocks(np.concatenate([child[0][okc], pt[okp]]), h))
    return {"diff": diff, "t": t, "n_with": int(okc.sum()), "n_without": int(okp.sum())}


def episode_lift(X: np.ndarray, cond: np.ndarray, tt: np.ndarray, jj: np.ndarray, h: int, cap: int = 252) -> dict[str, Any] | None:
    """Kontrolle für den Einstiegszeitpunkt: Ein zusätzlicher Baustein feuert oft erst Tage oder Wochen nach dem Beginn des Zustands
    (etwa 50 % unter dem Durchschnitt). Wer später einsteigt, kauft näher am Tief, auch wenn der Baustein nichts weiß. Verglichen wird
    deshalb der Einstiegstag mit dem Durchschnitt aller Tage derselben Phase derselben Aktie (die Phase, in der `cond` durchgehend galt,
    höchstens `cap` Tage). Ergebnis in Prozentpunkten; t-Wert mit Gleichlauf der Märkte als Gruppen."""
    diffs, days = [], []
    for t, j in zip(tt, jj):
        col = cond[:, j]
        if not col[t]:
            continue
        before, after = np.flatnonzero(~col[:t]), np.flatnonzero(~col[t:])
        s = int(before[-1]) + 1 if len(before) else 0
        e = min(t + int(after[0]) if len(after) else len(col), s + cap)
        ctrl, x = X[s:e, j].astype(float), float(X[t, j])
        ctrl = ctrl[np.isfinite(ctrl)]
        if len(ctrl) >= 5 and np.isfinite(x):
            diffs.append(x - float(ctrl.mean()))
            days.append(t)
    if len(diffs) < 15:
        return None
    d = np.array(diffs)
    return {"lift": float(d.mean()) * 100.0, "t": bt.tstat(d, bt.blocks(np.array(days), h)), "n": int(len(d))}


def adds_value(marg: dict[str, Any] | None, episode: dict[str, Any] | None | bool = False) -> bool:
    """Jeder Baustein der Kombination muss etwas beitragen: Mit ihm besser als ohne, mit t ≥ 2 (je Baustein, daher strenger als die
    Verschiebeprobe, aber ohne Hunderte Tests je Baustein). Enthält die Kombination einen Zustand und ein Ereignis, kommt die
    Kontrolle für den Einstiegszeitpunkt hinzu (`episode`; False = trifft nicht zu, None = zu wenige Fälle)."""
    if not marg or not all(m is not None and m["diff"] > 0 and m["t"] is not None and m["t"] >= 2.0 for m in marg.values()):
        return False
    return episode is False or bool(episode and episode["lift"] > 0 and episode["t"] is not None and episode["t"] >= 2.0)


def run_study(D: bt.Data, F: dict[str, np.ndarray], max_size: int = 3, min_events: int = 25, nulls: int = NULL_SHIFTS) -> dict[str, Any]:
    t0 = time.time()
    atoms = build_atoms(D, F)
    ladders = build_ladders(D, F)
    fwd, bench = horizon_data(D)
    log.info("%d Bausteine, %d Staffel-Signale, Haltehorizonte gerechnet (%.0f s)", len(atoms), len(ladders), time.time() - t0)

    rows: list[dict[str, Any]] = []
    events: dict[tuple[str, ...], tuple[np.ndarray, np.ndarray]] = {}           # Auslöser je Kombination, für die Verschiebeprobe
    index: dict[tuple[tuple[str, ...], str], dict[str, Any] | None] = {}        # (Bausteine, Start) → Ergebnis

    def run(keys: tuple[str, ...], cond: np.ndarray, start: str, split: str, label: str, ladder: bool = False) -> dict[str, Any] | None:
        if (keys, start) in index:
            return index[(keys, start)]
        trig = trigger(D, cond, start)
        row = None
        if int(trig.sum()) >= min_events:
            res, tt, jj = evaluate(D, trig, fwd, bench, split)
            row = {"keys": list(keys), "label": label, "size": len(keys), "start": start, "ladder": ladder, **res}
            events[keys + (start,)] = (tt, jj)
        index[(keys, start)] = row
        return row

    for a in ladders:
        start, split = (FUND_START, SPLIT_FUND) if a.fund else (START, SPLIT)
        row = run((a.key,), a.active(), start, split, a.label, ladder=True)
        if row:
            rows.append(row)

    def visit(combo: tuple[int, ...], cond: np.ndarray) -> bool:
        start, split = combo_start(atoms, combo)
        row = run(tuple(atoms[i].key for i in combo), cond, start, split, " + ".join(atoms[i].label for i in combo))
        if row:
            rows.append(row)
        return row is not None

    walk(atoms, max_size, visit)
    log.info("%d Zeilen ausgewertet (%.0f s)", len(rows), time.time() - t0)

    # Mehrwert je Baustein: Kombination gegen die Eltern-Kombination ohne ihn, gerechnet über denselben Zeitraum
    by_key = {a.key: a for a in atoms}
    T = len(D.dates)

    def parent_events(keys: tuple[str, ...], start: str) -> tuple[np.ndarray, np.ndarray] | None:
        if (keys, start) not in index:
            cond = None
            for k in keys:
                cond = by_key[k].active() if cond is None else cond & by_key[k].active()
            run(keys, cond, start, SPLIT_FUND if start == FUND_START else SPLIT, "")
        return events.get(keys + (start,))

    X = {label: fwd[label] - bench[label][:, None] for label in KEY_HORIZONS}
    for row in rows:
        row["marg"], row["episode"] = {}, {}
        if row["size"] < 2:
            continue
        keys, start = tuple(row["keys"]), row["start"]
        child = events[keys + (start,)]
        states = [k for k in keys if by_key[k].kind == "state"]
        mixed = bool(states) and len(states) < len(keys)          # Zustand und Ereignis zusammen: der Einstiegszeitpunkt kann täuschen
        cond = None
        if mixed:
            for k in states:
                cond = by_key[k].active() if cond is None else cond & by_key[k].active()
            cond = cond & D.member
        for label in KEY_HORIZONS:
            row["marg"][label] = {}
            for k in keys:
                parent = parent_events(tuple(x for x in keys if x != k), start)
                row["marg"][label][k] = marginal(X[label], T, HORIZONS[label], parent, child) if parent is not None else None
            row["episode"][label] = episode_lift(X[label], cond, child[0], child[1], HORIZONS[label]) if mixed else False
    null = null_test(D, rows, events, fwd, bench, nulls)
    for row in rows:
        row["robust"] = {label: robust(row["h"].get(label)) for label in KEY_HORIZONS}
        row["adds"] = {label: row["size"] > 1 and adds_value(row["marg"].get(label), row["episode"].get(label, False)) for label in KEY_HORIZONS}

    report = {"atoms": [{"key": a.key, "label": a.label, "group": a.group, "kind": a.kind, "fund": a.fund} for a in atoms],
              "rows": rows, "null": null, "selection": selection_test(rows)}
    log.info("Studie fertig nach %.0f s", time.time() - t0)
    return report


# ── Schutz vor Zufallstreffern ──

def null_test(D: bt.Data, rows: list[dict[str, Any]], events: dict, fwd: dict[str, np.ndarray], bench: dict[str, np.ndarray],
              shifts: int) -> dict[str, Any]:
    """Verschiebeprobe: Die Auslöser bleiben, aber die Renditen kommen von einem anderen Zeitpunkt (alle Aktien um dieselbe Zahl
    Tage verschoben, damit Gleichlauf und Schübe der Märkte erhalten bleiben). Das ergibt für jede Zeile, was dieselben Aktien an
    zufälligen Tagen gebracht hätten (`base`). Ein Signal, das tief gefallene, schwankungsstarke Aktien auswählt, schlägt den
    Durchschnitt oft auch ohne jedes Timing; erst `timing` = Vorsprung - base misst, ob der Zeitpunkt etwas beiträgt.
    `z` setzt den Vorsprung in Verhältnis zur Streuung dieser Verschiebungen. Dieselbe Rechnung für jede Verschiebung selbst
    (gegen die übrigen) zeigt, wie viele Zeilen allein durch Zufall z ≥ Z_MIN erreichen."""
    T = len(D.dates)
    if shifts < 5:
        return {}
    offsets = np.linspace(300, T - 300, shifts).astype(int)
    out: dict[str, Any] = {"shifts": int(shifts), "z_min": Z_MIN, "tested": {}, "real_hits": {}, "null_hits": {}, "null_hits_p95": {}, "null_zmax": {}}
    for label, h in HORIZONS.items():
        X = fwd[label] - bench[label][:, None]
        pool = [r for r in rows if r["h"].get(label) and r["h"][label]["n"] >= MIN_N and tuple(r["keys"]) + (r["start"],) in events]
        M = np.full((len(pool), shifts), np.nan)
        for ci, r in enumerate(pool):
            tt, jj = events[tuple(r["keys"]) + (r["start"],)]
            for si, off in enumerate(offsets):
                x = X[(tt + off) % T, jj]
                ok = np.isfinite(x)
                if ok.sum() >= 5:
                    M[ci, si] = float(x[ok].mean()) * 100
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", category=RuntimeWarning)
            base, sd = np.nanmean(M, axis=1), np.nanstd(M, axis=1, ddof=1)
            real = np.array([r["h"][label]["excess"] for r in pool])
            z = np.where(sd > 0, (real - base) / sd, np.nan)
            hits, zmax = [], []
            for k in range(shifts):                  # jede Verschiebung als »Wirklichkeit«, gemessen an den übrigen
                rest = np.delete(M, k, axis=1)
                m_k, s_k = np.nanmean(rest, axis=1), np.nanstd(rest, axis=1, ddof=1)
                zk = np.where(s_k > 0, (M[:, k] - m_k) / s_k, np.nan)
                hits.append(int(np.sum(zk >= Z_MIN)))
                zmax.append(float(np.nanmax(zk)) if np.isfinite(zk).any() else float("nan"))
        for r, b, zz in zip(pool, base, z):
            row = r["h"][label]
            row["base"] = float(b) if np.isfinite(b) else None
            row["timing"] = float(row["excess"] - b) if np.isfinite(b) else None
            row["z"] = float(zz) if np.isfinite(zz) else None
        out["tested"][label] = len(pool)
        out["real_hits"][label] = int(np.sum(z >= Z_MIN))
        out["null_hits"][label] = float(np.mean(hits)) if hits else 0.0
        out["null_hits_p95"][label] = float(np.percentile(hits, 95)) if hits else 0.0
        out["null_zmax"][label] = float(np.nanmedian(zmax)) if hits else None
        if label in KEY_HORIZONS:
            log.info("Verschiebeprobe %s: %d Zeilen, z ≥ %.0f bei %d (bei reinem Zufall im Mittel %.1f, höchstens %.0f)", label, len(pool), Z_MIN,
                     out["real_hits"][label], out["null_hits"][label], out["null_hits_p95"][label])
    return out


def selection_test(rows: list[dict[str, Any]], k: int = 20) -> dict[str, Any]:
    """Auswahl in der ersten Hälfte, Prüfung in der zweiten: Wie viel des Vorsprungs der besten Kombinationen bleibt übrig?"""
    out: dict[str, Any] = {}
    for label in KEY_HORIZONS:
        pool = [r for r in rows if r["size"] >= 2 and (r["h"].get(label) or {}).get("is") and (r["h"][label].get("oos") or {}).get("n", 0) >= 15
                and r["h"][label]["is"]["n"] >= 25 and r["h"][label]["is"]["t"] is not None]
        pool.sort(key=lambda r: -r["h"][label]["is"]["t"])
        top = pool[:k]
        if not top:
            out[label] = None
            continue
        oos = [r["h"][label]["oos"]["excess"] for r in top]
        out[label] = {"pool": len(pool), "k": len(top), "is_excess": float(np.mean([r["h"][label]["is"]["excess"] for r in top])),
                      "oos_excess": float(np.mean(oos)), "oos_positive": float(np.mean([x > 0 for x in oos])) * 100,
                      "all_oos_excess": float(np.mean([r["h"][label]["oos"]["excess"] for r in pool])),
                      "keys": [r["keys"] for r in top]}
    return out


# ── Gekürzte Fassung für das Dashboard ──

WEB_TOP = 12                # so viele Kombinationen je Haltedauer (nach z) kommen in die Dashboard-Datei, dazu alle mit Mehrwert
WEB_SLIM = ("n", "ret", "excess", "excess_median", "win", "t", "z", "timing")        # je Haltedauer
WEB_DETAIL = WEB_SLIM + ("p10", "periods", "calm", "oos", "alpha", "alpha_t", "beta", "breakeven")     # nur bei den Haltedauern des Nutzers


def uses_sma(keys: list[str]) -> bool:
    """Enthält ein Signal den Abstand zu einem Durchschnitt? Fast alle Treffer der Studie tun es."""
    return any(k.startswith("sma_") or k.startswith("l_sma") for k in keys)


def round_all(x: Any, d: int = 1) -> Any:
    """Eine Nachkommastelle genügt für die Anzeige und hält die Datei klein."""
    if isinstance(x, float):
        return round(x, d)
    if isinstance(x, dict):
        return {k: round_all(v, d) for k, v in x.items()}
    if isinstance(x, list):
        return [round_all(v, d) for v in x]
    return x


def web_summary(report: dict[str, Any]) -> dict[str, Any]:
    """Zählungen über alle Zeilen, damit die Seite ihre Aussagen aus den Daten zieht und nicht aus festem Text."""
    out: dict[str, Any] = {}
    nl = report.get("null") or {}
    for label in KEY_HORIZONS:
        rob = [r for r in report["rows"] if r["robust"].get(label)]
        combos = [r for r in rob if r["size"] >= 2]
        adds = [r for r in combos if r["adds"].get(label)]
        out[label] = {"tested": (nl.get("tested") or {}).get(label), "real_hits": (nl.get("real_hits") or {}).get(label),
                      "null_hits": (nl.get("null_hits") or {}).get(label),
                      "robust": len(rob), "robust_singles": len(rob) - len(combos), "robust_combos": len(combos),
                      "robust_combos_without_sma": sum(1 for r in combos if not uses_sma(r["keys"])),
                      "adds": [r["keys"] for r in adds]}
    return out


def web_report(report: dict[str, Any], top: int = WEB_TOP) -> dict[str, Any]:
    """Das Wichtige aus dem vollen Bericht (mehrere MB) für docs/data/combos.json.

    Bleiben: alle Einzelsignale samt Staffeln, je Haltedauer die besten Kombinationen nach z und jede Kombination mit Mehrwert.
    Kombinationen mit denselben Auslösern und Zahlen (etwa Hole »entsteht« und Hole im blauen Band, wenn beide dieselben Tage treffen)
    erscheinen nur einmal, die Zahl der gleichen steht in `same`. Je Zeile bei allen Haltedauern die Kernzahlen, bei den Haltedauern
    des Nutzers zusätzlich die Aufteilung nach Zeitabschnitten."""
    keep: dict[tuple[str, ...], dict[str, Any]] = {}
    same: dict[tuple[str, ...], dict[str, int]] = {}
    for r in report["rows"]:
        if r["size"] == 1:
            keep[tuple(r["keys"])] = r
    for label in KEY_HORIZONS:
        ranked = sorted((r for r in report["rows"] if r["size"] >= 2 and (r["h"].get(label) or {}).get("n", 0) >= MIN_N and r["h"][label].get("z") is not None),
                        key=lambda r: (-r["h"][label]["z"], r["size"]))              # bei gleichem z zuerst die kürzere Kombination
        seen: dict[tuple, tuple[str, ...]] = {}
        for r in ranked:
            x = r["h"][label]
            sig = (x["n"], x["excess"], x["t"])
            if sig in seen:
                same.setdefault(seen[sig], {}).setdefault(label, 0)
                same[seen[sig]][label] += 1
            elif len(seen) < top:
                seen[sig] = tuple(r["keys"])
                keep[seen[sig]] = r
        for r in report["rows"]:
            if r["size"] >= 2 and r["robust"].get(label) and r["adds"].get(label):
                keep[tuple(r["keys"])] = r
    rows = []
    for key, r in keep.items():
        h = {}
        for label, x in r["h"].items():
            if x:
                h[label] = {k: x.get(k) for k in (WEB_DETAIL if label in KEY_HORIZONS else WEB_SLIM)}
        rows.append({"keys": r["keys"], "label": r["label"], "size": r["size"], "ladder": r["ladder"], "start": r["start"], "n": r["n"], "sma": uses_sma(r["keys"]),
                     "h": h, "robust": {k: r["robust"].get(k) for k in KEY_HORIZONS}, "adds": {k: r["adds"].get(k) for k in KEY_HORIZONS},
                     "episode": {k: (r.get("episode") or {}).get(k) for k in KEY_HORIZONS}, "same": same.get(key, {})})
    nl = {k: v for k, v in (report.get("null") or {}).items() if k in ("shifts", "z_min", "tested", "real_hits", "null_hits", "null_hits_p95")}
    out = {"meta": report["meta"], "atoms": [{"key": a["key"], "label": a["label"]} for a in report["atoms"]], "null": nl,
           "summary": web_summary(report), "rows": rows}
    return round_all(out)


def summary_markdown(report: dict[str, Any]) -> str:
    """Kurzfassung für die Zusammenfassung des Laufs auf GitHub."""
    m, nl = report["meta"], report.get("null") or {}
    lines = [f"## Kombinationsstudie {m.get('generated_at', '')}", "",
             f"- Aktien: **{m.get('n_tickers')}**, Auslöser: Einzelsignale, Paare und Dreier aus {m.get('n_atoms')} Bausteinen, {m.get('n_rows')} Zeilen",
             "- Maßstab: die Durchschnittsaktie über dieselben Tage. Punkte = Rendite minus Durchschnittsaktie. Zeitpunkt = Punkte minus dieselben Aktien an Zufallstagen.", ""]
    for label in KEY_HORIZONS:
        n = (nl.get("tested") or {}).get(label)
        if n:
            lines.append(f"- {label}: {nl['real_hits'][label]} von {n} Zeilen mit z ≥ {Z_MIN:g}; bei reinem Zufall im Mittel {nl['null_hits'][label]:.1f}")
    lines += ["", "Einzelsignale und Kombinationen mit Vorsprung (n ≥ 40, t ≥ 3, z ≥ 3, alpha > 0, in jedem Zeitabschnitt und nach 2016 bzw. 2020 positiv).",
              "»Mehrwert« = jeder Baustein bringt mit ihm mehr als ohne ihn.", "",
              "| Signal | Haltedauer | Fälle | Punkte | Zeitpunkt | t-Wert | Mehrwert |", "|---|---|---|---|---|---|---|"]
    for label in KEY_HORIZONS:
        best = sorted((r for r in report["rows"] if r["robust"].get(label)), key=lambda r: -r["h"][label]["z"])[:12]
        for r in best:
            h = r["h"][label]
            lines.append(f"| {r['label']} | {label} | {h['n']} | {h['excess']:+.1f} | {h['timing']:+.1f} | {h['t']:.1f} | "
                         f"{'–' if r['size'] == 1 else ('ja' if r['adds'].get(label) else 'nein')} |")
    return "\n".join(lines) + "\n"


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Kombinationsstudie: Einzelsignale, Paare und Dreier")
    ap.add_argument("--data", required=True, help="Ordner mit prices.npz, sec_pit.json, universe.csv")
    ap.add_argument("--config", default="config.yaml")
    ap.add_argument("--cache-dir", default="data/cache")
    ap.add_argument("--features", default="", help="Zwischenspeicher für die berechneten Matrizen (.npz), wie beim Backtest")
    ap.add_argument("--out", required=True)
    ap.add_argument("--web", default="", help="zusätzlich die gekürzte Fassung für das Dashboard schreiben (docs/data/combos.json)")
    ap.add_argument("--max-size", type=int, default=3)
    ap.add_argument("--min-events", type=int, default=25, help="Kombinationen mit weniger Auslösern werden nicht ausgewertet")
    ap.add_argument("--shifts", type=int, default=NULL_SHIFTS, help="Zahl der Verschiebungen für die Verschiebeprobe (unter 5 = ohne; dann fehlt das Urteil »robust«)")
    ap.add_argument("--min-tickers", type=int, default=400)
    args = ap.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s", datefmt="%H:%M:%S")
    cfg = load_config(args.config)
    D, sec = bt.load(args.data)
    if len(D.tickers) < args.min_tickers:
        log.error("Nur %d Aktien mit Kursen (mindestens %d nötig). Es wird nichts geschrieben.", len(D.tickers), args.min_tickers)
        return 2
    F = None
    if args.features and os.path.exists(args.features):
        z = np.load(args.features)
        F = {k: z[k] for k in z.files}
        if not all(k in F for k in bt.EVENTS + bt.LEVELS + bt.EXTRA_EVENTS + bt.EXTRA_LEVELS):          # Zwischenspeicher aus einer älteren Fassung: ohne die neuen Reihen
            log.info("Der Zwischenspeicher enthält nicht alle Reihen und wird neu berechnet")
            F = None
    if F is None:
        F = bt.build_features(D, sec, bt.load_yahoo(args.cache_dir), cfg)
        if args.features:
            np.savez_compressed(args.features, **F)
    report = run_study(D, F, args.max_size, args.min_events, args.shifts)
    report["meta"] = {"generated_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d %H:%M UTC"), "from": str(D.dates[0]), "to": str(D.dates[-1]),
                      "n_tickers": len(D.tickers), "n_atoms": len(report["atoms"]), "n_rows": len(report["rows"]), "window": WINDOW, "gap": GAP,
                      "horizons": HORIZONS, "key_horizons": list(KEY_HORIZONS), "min_n": MIN_N, "t_min": T_MIN, "split": SPLIT, "split_fund": SPLIT_FUND,
                      "start": START, "fund_start": FUND_START, "periods": [p[0] for p in bt.PERIODS], "cost_note": "Renditen ohne Handelskosten"}
    os.makedirs(os.path.dirname(args.out) or ".", exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as fh:
        json.dump(bt.clean(report), fh, ensure_ascii=False, separators=(",", ":"))
    log.info("Bericht geschrieben: %s", args.out)
    if args.web:
        os.makedirs(os.path.dirname(args.web) or ".", exist_ok=True)
        with open(args.web, "w", encoding="utf-8") as fh:
            json.dump(bt.clean(web_report(bt.clean(report))), fh, ensure_ascii=False, separators=(",", ":"))
        log.info("Kurzfassung für das Dashboard geschrieben: %s", args.web)
    step = os.environ.get("GITHUB_STEP_SUMMARY")
    if step:
        with open(step, "a", encoding="utf-8") as fh:
            fh.write(summary_markdown(bt.clean(report)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
