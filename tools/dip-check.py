"""A second, separate reading of the rule of dip/ (whole arrays, no shared code).

A green candle within three bars of a low that is the lowest of 50 bars, lower than the lowest of the 5th to 40th bar before it, while the RSI
is at least 5 above the RSI at that older low, which was at most 35. The fall from the highest of the 50 bars is 8% or more. Bought at the
close; sold when a quarter of the fall is recovered, at 10% below the low, or at the close of the 100th bar.

Usage: python3 tools/dip-check.py <folder of candles> <file> [coin ...]   writes the trades of the coins
       python3 tools/dip-check.py                                        writes data/dip/expected.csv from data/dip/sample.csv.gz
"""
import gzip
import json
import sys
from array import array
from bisect import bisect_left
from pathlib import Path

BAR = 300_000


def rsi14(C):
    out, up, down = [float("nan")] * len(C), 0.0, 0.0
    for i in range(1, len(C)):
        d = C[i] - C[i - 1]
        a, b = (d, 0.0) if d > 0 else (0.0, -d)
        if i <= 14:
            up, down = up + a / 14, down + b / 14
        else:
            up, down = (13 * up + a) / 14, (13 * down + b) / 14
        if i >= 14:
            out[i] = 100.0 if down == 0 else 100 - 100 / (1 + up / down)
    return out


def trades(T, O, H, L, C):
    R, out, spoken, free = rsi14(C), [], -1, 0
    for i in range(200, len(C)):
        if C[i] <= O[i]:
            continue
        low = min(L[i - 3:i + 1])
        if low > min(L[i - 49:i + 1]):
            continue
        k = L.index(low, i - 3)
        if k == spoken:
            continue
        older = min(L[k - 40:k - 4])
        p = L.index(older, k - 40)
        high = max(H[i - 49:i + 1])
        if not (low < older and R[p] <= 35 and R[k] >= R[p] + 5 and high - low >= 0.02 * high):
            continue
        spoken = k
        goal, stop = low + (high - low) / 4, low * 0.9
        if (high - low) / high < 0.08 or i < free or goal <= C[i] * 1.003:
            continue
        end, price = None, None
        for j in range(i + 1, min(i + 101, len(C))):
            hits = [x for x in (O[j] if O[j] <= stop or O[j] >= goal else None, stop if L[j] <= stop else None, goal if H[j] >= goal else None) if x is not None]
            if hits:
                end, price, free = j, hits[0], j
                break
        else:
            if i + 100 >= len(C):
                break
            end, price, free = i + 100, C[i + 100], i + 101
        out.append((int(T[i]) + BAR, C[i], goal, stop, int(T[end]) + BAR, price))
    return out


if len(sys.argv) > 2:
    lines = []
    for coin in sys.argv[3:]:
        a = array("d")
        a.frombytes((Path(sys.argv[1]) / f"{coin}.bin").read_bytes())
        rates = json.loads((Path(sys.argv[1]) / f"{coin}.fund.json").read_text())
        times = [r[0] for r in rates]
        for start, entry, goal, stop, end, leave in trades(*(a[k::5].tolist() for k in range(5))):
            paid = sum(r[1] for r in rates[bisect_left(times, start):bisect_left(times, end)])
            lines.append(f"{coin},{start},{entry!r},{goal!r},{stop!r},{end},{leave!r},{0.99945 * 0.99945 * leave / entry - 1 - paid:.8f}")
    Path(sys.argv[2]).write_text("\n".join(lines))
else:
    data = Path(__file__).resolve().parent.parent / "data" / "dip"
    with gzip.open(data / "sample.csv.gz", "rt") as f:
        rows = [line.split(",") for line in f.read().split()[1:]]
    out = ["coin,time,entry,goal,stop,exitTime,exit"]
    for coin in sorted({r[0] for r in rows}):
        out += [",".join(map(str, (coin, *t))) for t in trades(*([float(r[k]) for r in rows if r[0] == coin] for k in range(1, 6)))]
    (data / "expected.csv").write_text("\n".join(out) + "\n")
    print(len(out) - 1, "trades")
