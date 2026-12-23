"""A second, separate reading of the rule of ters/ (whole arrays, no shared code): against a move of 7.3% that ETH made within 120 minutes,
in at the close of the first minute beyond it, out at 4.2% gain or 15% loss, whichever comes first, the loss when one minute holds both.

Usage: python3 tools/ters-check.py <folder of 1-minute candles> <file>   writes all trades with their funding
       python3 tools/ters-check.py                                       writes data/ters/expected.csv from data/ters/sample.csv.gz
"""
import gzip
import json
import sys
from array import array
from bisect import bisect_left
from itertools import accumulate
from pathlib import Path

MINUTE, WINDOW = 60_000, 120


def sliding(values, pick):
    """The pick (min or max) of every 120 neighbours, from the running ones of blocks of 120 read forwards and backwards."""
    ahead, back = [], []
    for k in range(0, len(values), WINDOW):
        block = values[k:k + WINDOW]
        ahead += accumulate(block, pick)
        back += list(accumulate(reversed(block), pick))[::-1]
    return [pick(back[i], ahead[i + WINDOW - 1]) for i in range(len(values) - WINDOW + 1)]


def trades(T, H, L, C):
    lows, highs, asks = sliding(L, min), sliding(H, max), []
    was_up = was_down = True
    for k, (low, high) in enumerate(zip(lows, highs)):
        close = C[k + WINDOW - 1]
        up, down = close >= low * 1.073, close <= high * 0.927
        new_up, new_down = up and not was_up, down and not was_down
        if new_up != new_down:
            asks.append((k + WINDOW - 1, "SHORT" if new_up else "LONG"))
        was_up, was_down = up, down
    out, free = [], 0
    for i, side in asks:
        if i < free:
            continue
        entry = C[i]
        gain, loss = (entry * 1.042, entry * 0.85) if side == "LONG" else (entry * 0.958, entry * 1.15)
        for j in range(i + 1, len(C)):
            if (L[j] <= loss) if side == "LONG" else (H[j] >= loss):
                out.append((side, int(T[i]) + MINUTE, entry, int(T[j]) + MINUTE, loss, "stop"))
                break
            if (H[j] >= gain) if side == "LONG" else (L[j] <= gain):
                out.append((side, int(T[i]) + MINUTE, entry, int(T[j]) + MINUTE, gain, "goal"))
                break
        else:
            break
        free = j
    return out


if len(sys.argv) > 2:
    folder = Path(sys.argv[1])
    a = array("d")
    a.frombytes((folder / "ETH.bin").read_bytes())
    rates = json.loads((folder / "ETH.fund.json").read_text())
    times, lines = [r[0] for r in rates], []
    for side, start, entry, end, leave, how in trades(a[0::5], a[2::5].tolist(), a[3::5].tolist(), a[4::5].tolist()):
        paid = sum(r[1] for r in rates[bisect_left(times, start):bisect_left(times, end)])
        ratio = leave / entry if side == "LONG" else 2 - leave / entry
        lines.append(f"{1 if side == 'LONG' else -1},{start},{entry:g},{end},{leave:.6f},{how},{0.99945 * 0.99945 * ratio - 1 - (paid if side == 'LONG' else -paid):.8f}")
    Path(sys.argv[2]).write_text("\n".join(lines))
else:
    data = Path(__file__).resolve().parent.parent / "data" / "ters"
    with gzip.open(data / "sample.csv.gz", "rt") as f:
        rows = [tuple(map(float, line.split(","))) for line in f.read().split()[1:]]
    cuts = [0, *(i for i in range(1, len(rows)) if rows[i][0] != rows[i - 1][0] + MINUTE), len(rows)]
    out = ["side,time,entry,exitTime,exit,how"]
    for a, z in zip(cuts, cuts[1:]):
        out += [",".join(map(str, (side, start, entry, end, f"{leave:.6f}", how))) for side, start, entry, end, leave, how in trades(*map(list, zip(*rows[a:z])))]
    (data / "expected.csv").write_text("\n".join(out) + "\n")
    print(len(out) - 1, "trades")
