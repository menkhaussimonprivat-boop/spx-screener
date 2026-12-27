"""Kursdateien für den Online-Chart: Packen ohne Verlust, Verzeichnis, Demo-Lauf."""
import gzip
import json
import os

import numpy as np
import pandas as pd

from screener import bars


def frame(close, **extra):
    close = np.asarray(close, dtype=float)
    idx = pd.bdate_range("2026-01-02", periods=len(close))
    return pd.DataFrame({"Open": close * 0.99, "High": close * 1.02, "Low": close * 0.97, "Close": close, "Volume": 1234567.0, **extra}, index=idx)


def unpack(p):
    """Wie chart/bars.js."""
    f = 10 ** p["k"]
    c = np.cumsum(p["c"])
    return pd.DataFrame({"Open": (c + p["o"]) / f, "High": (c + p["h"]) / f, "Low": (c - p["l"]) / f, "Close": c / f, "Volume": p["v"]},
                        index=pd.to_datetime(np.cumsum(p["d"]), unit="D"))


def test_kurse_bleiben_genau_genug_auch_bei_pfennigwerten_und_grossen_zahlen():
    for close in ([0.0123, 0.0131, 0.012], [23.7725, 24.1, 150.25], [71234.0, 70000.0, 69999.0]):
        df = frame(close)
        got = unpack(bars.pack(df))
        assert list(got.index) == list(df.index)
        assert np.allclose(got[["Open", "High", "Low", "Close"]], df[["Open", "High", "Low", "Close"]], rtol=2e-5)
        assert got["Volume"].tolist() == [1234600] * 3


def test_hoch_und_tief_umschliessen_immer_den_schlusskurs():
    df = frame([10.0, 11.0], High=[9.5, 12.0], Low=[9.0, 11.5])
    got = unpack(bars.pack(df))
    assert (got["High"] >= got[["Open", "Close"]].max(axis=1)).all() and (got["Low"] <= got[["Open", "Close"]].min(axis=1)).all()


def test_verzeichnis_nennt_nur_aktien_mit_datei(tmp_path):
    uni = pd.DataFrame([{"symbol": "BRK.B", "ticker": "BRK-B", "isin": "US0846707026"}, {"symbol": "X", "ticker": "X", "isin": np.nan},
                        {"symbol": "M&M.NS", "ticker": "M&M.NS", "isin": ""}])
    rows = [{"ticker": "BRK.B", "name": "Berkshire", "ctry": "US", "cur": None, "chg_1d": 1.234}, {"ticker": "X", "name": "Ohne Kurse"},
            {"ticker": "M&M.NS", "name": "Mahindra", "ctry": "IN", "cur": "INR", "chg_1d": float("nan")}]
    px = {"BRK-B": frame([400, 401]), "M&M.NS": frame([3000, 3001])}
    n = bars.write(uni, px, {"BRK-B": {"floatShares": 1e9, "sharesOutstanding": 2e9}}, rows, "2026-01-05", str(tmp_path))
    index = json.loads((tmp_path / "bars" / "index.json").read_text(encoding="utf-8"))
    assert n == 2 and index["date"] == "2026-01-05"
    assert index["rows"] == [["BRK-B", "Berkshire", "US0846707026", 1.23], ["M&M.NS", "Mahindra", "", None]]
    assert sorted(os.listdir(tmp_path / "bars")) == ["BRK-B.bin", "M_M.NS.bin", "index.json"]
    d = json.loads(gzip.decompress((tmp_path / "bars" / "BRK-B.bin").read_bytes()))
    assert (d["n"], d["cur"], d["f"], d["s"], len(d["c"])) == ("Berkshire", "USD", 1000000000, 2000000000, 2)
