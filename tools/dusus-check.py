"""A second, separate reading of the rule of dusus/ (whole arrays, no shared code): bought at a close 3% or more below the close
15 minutes earlier, sold at the close 60 minutes later, one trade at a time.

Usage: python3 tools/dusus-check.py <folder of candles> <minutes of a candle> <file> [coin ...]   writes the trades of the coins
       python3 tools/dusus-check.py                                                              writes data/dusus/expected.csv from data/dusus/sample.csv.gz
"""
import gzip
import json
import sys
from array import array
from bisect import bisect_left
from pathlib import Path


def trades(T, H, L, C, minutes):
    back, hold, width = 15 // minutes, 60 // minutes, minutes * 60_000
    falls = [i for i in range(back, len(C)) if C[i] / C[i - back] - 1 <= -0.03 and H[i] > L[i]]
    out, k = [], 0
    while k < len(falls) and falls[k] + hold < len(C):
        i = falls[k]
        out.append((int(T[i]) + width, C[i], int(T[i + hold]) + width, C[i + hold]))
        k = bisect_left(falls, i + hold)
    return out


if len(sys.argv) > 3:
    folder, minutes = Path(sys.argv[1]), int(sys.argv[2])
    lines = []
    for coin in sys.argv[4:]:
        a = array("d")
        a.frombytes((folder / f"{coin}.bin").read_bytes())
        rates = json.loads((folder / f"{coin}.fund.json").read_text())
        times = [r[0] for r in rates]
        for start, entry, end, leave in trades(a[0::5], a[2::5], a[3::5], a[4::5], minutes):
            paid = sum(r[1] for r in rates[bisect_left(times, start):bisect_left(times, end)])
            lines.append(f"{minutes},{coin},{start},{entry!r},{end},{leave!r},{0.99945 * 0.99945 * leave / entry - 1 - paid:.8f}")
    Path(sys.argv[3]).write_text("\n".join(lines))
else:
    data = Path(__file__).resolve().parent.parent / "data" / "dusus"
    with gzip.open(data / "sample.csv.gz", "rt") as f:
        rows = [line.split(",") for line in f.read().split()[1:]]
    out = ["coin,time,entry,exitTime,exit"]
    for coin in sorted({r[0] for r in rows}):
        mine = [r for r in rows if r[0] == coin]
        out += [",".join(map(str, (coin, *t))) for t in trades(*([float(r[k]) for r in mine] for k in (1, 2, 3, 4)), 1)]
    (data / "expected.csv").write_text("\n".join(out) + "\n")
    print(len(out) - 1, "trades")
