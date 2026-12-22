"""A second, separate reading of the rule of yon/ (candle by candle, both averages kept as running sums, no shared code).

Usage: python3 tools/yon-check.py <folder of candles> <file>   writes the trades since April 2020
       python3 tools/yon-check.py                              writes data/yon/expected.csv from the sample in data/yon
"""
import datetime as dt
import gzip
import json
import sys
from array import array
from bisect import bisect_left
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FIVE, FOUR_HOURS = 300_000, 14_400_000
ROWS = json.loads((ROOT / "usdtd" / "arz.json").read_text())


class Average:
    """Exponential average of 100 values as a weighted sum over a sum of weights; the first value carries the weight of all before it."""

    def __init__(self):
        self.top, self.bottom = 0.0, 0.0

    def add(self, value):
        keep = 99 / 101
        if not self.bottom:
            self.top, self.bottom = value * 101 / 2, 101 / 2
        else:
            self.top, self.bottom = self.top * keep + value, self.bottom * keep + 1
        self.value = self.top / self.bottom


def dominance(prices, supply):
    rest = sum(p * supply[c] for c, p in prices.items() if c not in ("BTC", "ETH"))
    return supply["USDT"] / (prices["BTC"] * supply["BTC"] + prices["ETH"] * supply["ETH"] + rest * 1.55 + supply["USDT"] * 1.5)


def opinion(prices, supply, share, btc):
    """What USDT.D and BTC say: "LONG", "SHORT", or None when they do not agree."""
    first = "LONG" if dominance(prices, supply) < share.value else "SHORT"
    second = "LONG" if prices["BTC"] > btc.value else "SHORT"
    return first if first == second else None


def moment(day):
    return int(dt.datetime.fromisoformat(day).replace(tzinfo=dt.timezone.utc).timestamp() * 1000)


def everything(folder, target):
    begins, closes = {}, {}
    for coin in ROWS[-1]["supply"]:
        if coin != "USDT":
            a = array("d")
            a.frombytes((folder / f"{coin}.bin").read_bytes())
            begins[coin], closes[coin] = int(a[0]), a[4::5]
    at = lambda coin, t: closes[coin][(t - begins[coin]) // FIVE]
    end = begins["ETH"] + len(closes["ETH"]) * FIVE
    end -= end % FOUR_HOURS
    rows = [(moment(r["from"]), r["supply"]) for r in ROWS if moment(r["from"]) < end]
    side, turns = None, []
    for (begin, supply), stop in zip(rows, [r[0] for r in rows[1:]] + [end]):
        coins = [c for c in supply if c != "USDT" and begins[c] <= begin - 300 * FOUR_HOURS]
        share, btc, t = Average(), Average(), begin - 600 * FOUR_HOURS
        while t < max(begins[c] for c in coins):
            t += FOUR_HOURS
        while t < stop:
            if t < begin:
                t += FOUR_HOURS
            else:
                for _ in range(48):
                    said = opinion({c: at(c, t) for c in coins}, supply, share, btc)
                    t += FIVE
                    if said and said != side:
                        side = said
                        turns.append((t, side, at("ETH", t - FIVE)))
            last = {c: at(c, t - FIVE) for c in coins}
            share.add(dominance(last, supply))
            btc.add(last["BTC"])
    rates = [(int(t), r) for t, r in json.loads((folder / "ETH.fund.json").read_text())]
    when, summed = [t for t, _ in rates], [0]
    for _, r in rates:
        summed.append(summed[-1] + r)
    lines = []
    for (a, side, entry), (b, _, leave) in zip(turns, turns[1:] + [(end, None, at("ETH", end - FIVE))]):
        sign = 1 if side == "LONG" else -1
        funding = sign * (summed[bisect_left(when, b)] - summed[bisect_left(when, a)])
        lines.append(f"{sign},{a},{entry!r},{b},{leave!r},{0.99945 * 0.99945 * (1 + sign * (leave - entry) / entry) - 1 - funding:.8f}")
    target.write_text("\n".join(lines))
    return len(lines)


def table(name):
    with gzip.open(ROOT / "data" / "yon" / name, "rt") as f:
        head, *lines = [line.split(",") for line in f.read().split()]
    return [{h: float(v) for h, v in zip(head, line)} for line in lines]


if len(sys.argv) > 2:
    print(everything(Path(sys.argv[1]), Path(sys.argv[2])), "trades")
else:
    supply, share, btc, side, out = ROWS[-1]["supply"], Average(), Average(), None, ["time,side,price"]
    coins = [c for c in supply if c != "USDT"]
    bars = table("bars.csv.gz")
    for block in table("blocks.csv.gz"):
        for bar in bars[:48] if block["t"] >= bars[0]["t"] else []:
            said = opinion({c: bar[c] for c in coins}, supply, share, btc)
            if said and side and said != side:
                out.append(f"{int(bar['t']) + FIVE},{said},{bar['ETH']!r}")
            side = said or side
        if block["t"] >= bars[0]["t"]:
            bars = bars[48:] or bars
        last = {c: block[f"{c}.c"] for c in coins}
        share.add(dominance(last, supply))
        btc.add(last["BTC"])
    (ROOT / "data" / "yon" / "expected.csv").write_text("\n".join(out) + "\n")
    print(len(out) - 1, "turns")
