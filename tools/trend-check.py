"""A second, separate reading of the rule of trend/ (whole arrays, windows kept with queues, no shared code).

Usage: python3 tools/trend-check.py <folder of candles> <file> [coin ...]   writes the trades of the coins
       python3 tools/trend-check.py                                        writes data/trend/expected.csv from data/trend/sample.csv.gz
"""
import gzip
import json
import sys
from array import array
from collections import deque
from pathlib import Path

HOUR, DAY, BAR = 3_600_000, 86_400_000, 300_000


def windows(values, size, better):
    """For every i the best of the `size` values before i."""
    queue, out = deque(), []
    for i, v in enumerate(values):
        while queue and queue[0] < i - size:
            queue.popleft()
        out.append(values[queue[0]] if i >= size else None)
        while queue and not better(values[queue[-1]], v):
            queue.pop()
        queue.append(i)
    return out


def trades(T, H, L, C):
    first = next(i for i, t in enumerate(T) if t % HOUR == 0)
    T, H, L, C = T[first:], H[first:], L[first:], C[first:]
    n, hours = len(T), (len(T) + 11) // 12
    high = [max(H[i * 12:i * 12 + 12]) for i in range(hours)]
    low = [min(L[i * 12:i * 12 + 12]) for i in range(hours)]
    top, near_top = (windows(high, k, lambda a, b: a > b) for k in (120, 60))
    bottom, near_bottom = (windows(low, k, lambda a, b: a < b) for k in (120, 60))
    # The last close of every UTC day, and for each day the mean of the 20 days before it.
    day_close = {}
    for i in range(n):
        if (T[i] + BAR) % DAY == 0:
            day_close[T[i] // DAY] = C[i]
    out, side, entry = [], 0, None
    for i in range(n):
        h, day = i // 12, T[i] // DAY
        if i % 12 == 0:
            before = [day_close.get(day - k) for k in range(1, 21)]
            mean = sum(before) / 20 if None not in before else None
        if top[h] is None or mean is None:
            continue
        c = C[i]
        if (side > 0 and c < near_bottom[h]) or (side < 0 and c > near_top[h]):
            out.append(("LONG" if side > 0 else "SHORT", entry[0], entry[1], T[i] + BAR, c))
            side = 0
        if side == 0:
            side = 1 if c > top[h] and c > mean else -1 if c < bottom[h] and c < mean else 0
            entry = (T[i] + BAR, c)
    if side:
        out.append(("LONG" if side > 0 else "SHORT", entry[0], entry[1], T[-1] + BAR, C[-1]))
    return out


def packed(folder, coin):
    a = array("d")
    a.frombytes((folder / f"{coin}.bin").read_bytes())
    rates = [(int(t), r) for t, r in json.loads((folder / f"{coin}.fund.json").read_text())]
    lines, k = [], 0
    for side, start, entry, end, leave in trades([int(t) for t in a[0::5]], a[2::5], a[3::5], a[4::5]):
        sign = 1 if side == "LONG" else -1
        while k < len(rates) and rates[k][0] < start:
            k += 1
        funding = 0
        for t, r in rates[k:]:
            if t >= end:
                break
            funding -= sign * r
        net = 0.99945 * 0.99945 * (1 + sign * (leave - entry) / entry) - 1 + funding
        lines.append(f"{coin},{side},{start},{entry!r},{end},{leave!r},{funding:.8f},{net:.8f}")
    return lines


if len(sys.argv) > 2:
    Path(sys.argv[2]).write_text("\n".join(line for coin in sys.argv[3:] for line in packed(Path(sys.argv[1]), coin)))
else:
    data = Path(__file__).resolve().parent.parent / "data" / "trend"
    with gzip.open(data / "sample.csv.gz", "rt") as f:
        rows = [line.split(",") for line in f.read().split()[1:]]
    out = ["coin,side,time,entry,exitTime,exit"]
    for coin in sorted({r[0] for r in rows}):
        mine = [r for r in rows if r[0] == coin]
        found = trades([int(r[1]) for r in mine], *([float(r[k]) for r in mine] for k in (2, 3, 4)))
        out += [",".join(map(str, (coin, *t))) for t in found]
    (data / "expected.csv").write_text("\n".join(out) + "\n")
    print(len(out) - 1, "trades")
