"""A second, separate reading of the short trades of yon/ (whole price series first, then trade by trade; no shared code).

Usage: python3 tools/kisa-check.py <folder of candles> <file of tools/yon-check.py> <file>   writes the trades since April 2020
       python3 tools/kisa-check.py                                                           writes data/yon/kisa.csv from the sample in data/yon
"""
import datetime as dt
import gzip
import json
import math
import sys
from array import array
from bisect import bisect_left, bisect_right
from itertools import accumulate
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FIVE = 300_000
ROWS = json.loads((ROOT / "usdtd" / "arz.json").read_text())


def dominance(prices, supply):
    rest = sum(p * supply[c] for c, p in prices.items() if c not in ("BTC", "ETH"))
    return supply["USDT"] / (prices["BTC"] * supply["BTC"] + prices["ETH"] * supply["ETH"] + rest * 1.55 + supply["USDT"] * 1.5)


def strengths(shares):
    """For every candle from the 289th on: the change over 12 candles divided by the usual size of such a change in the last 288."""
    steps = [math.log(b / a) for a, b in zip(shares, shares[1:])]
    out = [None] * 288
    for i in range(288, len(shares)):
        usual = math.sqrt(math.fsum(s * s for s in steps[i - 288:i]) / 288) * math.sqrt(12)
        out.append(math.fsum(steps[i - 12:i]) / usual)
    return out


def trades(times, strength, high, low, close, direction):
    """[(sign, entry time, entry, exit time, exit)]: 5% goal, 2% stop, out after 144 candles, one at a time."""
    found, i = [], 0
    while i < len(times):
        sign = direction(times[i] + FIVE)
        s = strength[i]
        if s is None or not (s < -4.5 and sign == 1 or s > 4.5 and sign == -1):
            i += 1
            continue
        entry, k = close[i], i + 1
        bottom, top = sorted((entry * (1 - sign * 0.02), entry * (1 + sign * 0.05)))
        while k < len(times):
            down, up = low[k] <= bottom, high[k] >= top
            if down or up:
                stopped = down if sign == 1 else up
                leave = entry * (1 - sign * 0.02) if stopped else entry * (1 + sign * 0.05)
                break
            if k - i == 144:
                leave = close[k]
                break
            k += 1
        else:
            return found
        found.append((sign, times[i] + FIVE, entry, times[k] + FIVE, leave))
        i = k + 1
    return found


def moment(day):
    return int(dt.datetime.fromisoformat(day).replace(tzinfo=dt.timezone.utc).timestamp() * 1000)


def direction_of(turns):
    when = [t for t, _ in turns]

    def direction(t):
        k = bisect_right(when, t) - 1
        return turns[k][1] if k >= 0 else -turns[0][1]
    return direction


def everything(folder, sides, target):
    data = {}
    for coin in ROWS[-1]["supply"]:
        if coin != "USDT":
            a = array("d")
            a.frombytes((folder / f"{coin}.bin").read_bytes())
            data[coin] = (int(a[0]), a)
    value = lambda coin, t, k: data[coin][1][(t - data[coin][0]) // FIVE * 5 + k]
    end = data["ETH"][0] + len(data["ETH"][1]) // 5 * FIVE
    end -= end % 14_400_000
    rows = [(moment(r["from"]), r["supply"]) for r in ROWS if moment(r["from"]) < end]
    times, strength = [], []
    for (begin, supply), stop in zip(rows, [r[0] for r in rows[1:]] + [end]):
        coins = [c for c in supply if c != "USDT" and data[c][0] <= begin - 300 * 14_400_000]
        span = range(begin - 288 * FIVE, stop, FIVE)
        strength += strengths([dominance({c: value(c, t, 4) for c in coins}, supply) for t in span])[288:]
        times += list(span)[288:]
    turns = [(int(float(x[1])), int(x[0])) for x in (line.split(",") for line in sides.read_text().splitlines())]
    found = trades(times, strength, *([value("ETH", t, k) for t in times] for k in (2, 3, 4)), direction_of(turns))
    rates = [(int(t), r) for t, r in json.loads((folder / "ETH.fund.json").read_text())]
    when, summed = [t for t, _ in rates], list(accumulate((r for _, r in rates), initial=0))
    paid = lambda sign, a, b: sign * (summed[bisect_left(when, b)] - summed[bisect_left(when, a)])
    target.write_text("\n".join(f"{s},{a},{x!r},{b},{y!r},{0.99945 * 0.99945 * (1 + s * (y - x) / x) - 1 - paid(s, a, b):.8f}" for s, a, x, b, y in found))
    return len(found)


def table(name):
    with gzip.open(ROOT / "data" / "yon" / name, "rt") as f:
        head, *lines = [line.split(",") for line in f.read().split()]
    return {h: [float(line[k]) for line in lines] for k, h in enumerate(head)}


if len(sys.argv) > 3:
    print(everything(*map(Path, sys.argv[1:4])), "trades")
else:
    supply, bars, eth = ROWS[-1]["supply"], table("bars.csv.gz"), table("eth.csv.gz")
    assert bars["t"] == eth["t"]
    shares = [dominance({c: bars[c][i] for c in supply if c != "USDT"}, supply) for i in range(len(bars["t"]))]
    turns = [(int(t), 1 if side == "LONG" else -1) for t, side, _ in (line.split(",") for line in (ROOT / "data" / "yon" / "expected.csv").read_text().split()[1:])]
    found = trades([int(t) for t in bars["t"]], strengths(shares), eth["h"], eth["l"], bars["ETH"], direction_of(turns))
    (ROOT / "data" / "yon" / "kisa.csv").write_text("\n".join(["side,time,entry,exitTime,exit"] + [",".join(map(repr, f)) for f in found]) + "\n")
    print(len(found), "trades in the sample")
