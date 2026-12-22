"""A second, separate reading of the rule of usdtd/ (whole columns, the average from its written-out weights, no shared code).

Usage: python3 tools/usdtd-check.py <folder of candles> <file>   writes the trades since April 2020
       python3 tools/usdtd-check.py                              writes data/usdtd/expected.csv from data/usdtd/sample.csv.gz
"""
import datetime as dt
import gzip
import json
import sys
from array import array
from bisect import bisect_left
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FOUR_HOURS, KEEP = 14_400_000, 99 / 101
ROWS = json.loads((ROOT / "usdtd" / "arz.json").read_text())


def dominance(columns, supply):
    """USDT / (BTC + ETH + 1.55 x the other coins + 1.5 x USDT) for every row of the columns."""
    out = []
    for i in range(len(columns["BTC"])):
        total = 1.5 * supply["USDT"]
        for coin, prices in columns.items():
            total += prices[i] * supply[coin] * (1 if coin in ("BTC", "ETH") else 1.55)
        out.append(supply["USDT"] / total)
    return out


def averages(values):
    """For every i the average of the values up to i: the newest weighs 2/101, each older one 99/101 of the next, the first one takes the rest."""
    out = []
    for i in range(len(values)):
        # Weights under 1e-17 change nothing.
        first = max(1, i - 1950)
        total = sum(values[k] * KEEP ** (i - k) for k in range(first, i + 1)) * 2 / 101
        out.append(total + values[first - 1] * KEEP ** (i - first + 1) if i else values[0])
    return out


def under(columns, supply, first):
    """Whether USDT.D closes under its average, for the candles from `first` on."""
    share = dominance(columns, supply)
    return [s < a for s, a in list(zip(share, averages(share)))[first:]]


def trades(times, prices, inside):
    """LONG from the close at which `inside` becomes true to the close at which it ends."""
    out, start = [], None
    for t, p, on in zip(times, prices, inside):
        if on and start is None:
            start = (t + FOUR_HOURS, p)
        if not on and start is not None:
            out.append((*start, t + FOUR_HOURS, p))
            start = None
    if start is not None:
        out.append((*start, times[-1] + FOUR_HOURS, prices[-1]))
    return out


def moment(day):
    return int(dt.datetime.fromisoformat(day).replace(tzinfo=dt.timezone.utc).timestamp() * 1000)


def everything(folder, target):
    closes = {}
    for coin in ROWS[-1]["supply"]:
        if coin == "USDT":
            continue
        a = array("d")
        a.frombytes((folder / f"{coin}.bin").read_bytes())
        closes[coin] = {int(t) + 300_000 - FOUR_HOURS: c for t, c in zip(a[0::5], a[4::5]) if (int(t) + 300_000) % FOUR_HOURS == 0}
        closes[coin, "from"] = int(a[0])
    end = max(closes["ETH"]) + FOUR_HOURS
    rows = [(moment(r["from"]), r["supply"]) for r in ROWS if moment(r["from"]) < end]
    times, prices, inside = [], [], []
    for (begin, supply), stop in zip(rows, [r[0] for r in rows[1:]] + [end]):
        coins = [c for c in supply if c != "USDT" and closes[c, "from"] <= begin - 300 * FOUR_HOURS]
        first = begin - 600 * FOUR_HOURS
        while any(t < closes[c, "from"] for c in coins for t in [first]):
            first += FOUR_HOURS
        span = range(first, stop, FOUR_HOURS)
        columns = {c: [closes[c][t] for t in span] for c in coins}
        skip = (begin - first) // FOUR_HOURS
        inside += under(columns, supply, skip)
        times += span[skip:]
        prices += columns["ETH"][skip:]
    rates = [(int(t), r) for t, r in json.loads((folder / "ETH.fund.json").read_text())]
    when, summed = [t for t, _ in rates], [0]
    for _, r in rates:
        summed.append(summed[-1] + r)
    lines = []
    for a, entry, b, leave in trades(times, prices, inside):
        funding = summed[bisect_left(when, b)] - summed[bisect_left(when, a)]
        lines.append(f"{a},{entry!r},{b},{leave!r},{0.99945 * 0.99945 * leave / entry - 1 - funding:.8f}")
    target.write_text("\n".join(lines))
    return len(lines)


if len(sys.argv) > 2:
    print(everything(Path(sys.argv[1]), Path(sys.argv[2])), "trades")
else:
    data = ROOT / "data" / "usdtd"
    with gzip.open(data / "sample.csv.gz", "rt") as f:
        head, *lines = [line.split(",") for line in f.read().split()]
    times = [int(r[0]) for r in lines]
    columns = {coin: [float(r[k]) for r in lines] for k, coin in enumerate(head) if k}
    found = trades(times[300:], columns["ETH"][300:], under(columns, ROWS[-1]["supply"], 300))
    (data / "expected.csv").write_text("\n".join(["time,entry,exitTime,exit", *(",".join(map(str, t)) for t in found)]) + "\n")
    print(len(found), "trades")
