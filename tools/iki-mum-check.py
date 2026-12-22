"""A second, separate reading of the rule of iki-mum/ (whole arrays, no shared code). Writes data/iki-mum/expected.csv.gz.

Usage: python3 tools/iki-mum-check.py
"""
import gzip
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / "data" / "iki-mum"
with gzip.open(DATA / "eth-15m.csv.gz", "rt") as f:
    rows = [line.split(",") for line in f.read().split()[1:]]
T = [int(r[0]) for r in rows]
O, H, L, C = ([float(r[k]) for r in rows] for k in (1, 2, 3, 4))
n = len(T)
sC = [(O[i] + H[i] + L[i] + C[i]) / 4 for i in range(n)]
sO = [(O[0] + C[0]) / 2]
for i in range(1, n):
    sO.append((sO[-1] + sC[i - 1]) / 2)
sH = [max(H[i], sO[i], sC[i]) for i in range(n)]
sL = [min(L[i], sO[i], sC[i]) for i in range(n)]


def swings(x, sign):
    return [3 <= p < n - 3 and all(sign * x[p] > sign * x[k] for k in range(p - 3, p + 4) if k != p) for p in range(n)]


ha_high, ha_low, real_high, real_low = swings(sH, 1), swings(sL, -1), swings(H, 1), swings(L, -1)
last_high = last_low = u = d = position = None
out = ["barTimeMs,side,entry,target,level,above,below,entered"]
for i in range(n):
    if position:
        side, target = position
        if (side == "LONG" and max(O[i], H[i]) >= target) or (side == "SHORT" and min(O[i], L[i]) <= target):
            position = None
    long = u is not None and sC[i] > sO[i] and sC[i] > u["high"]
    short = d is not None and sC[i] < sO[i] and sC[i] < d["low"]
    if long or short:
        window = range(max(0, i - 96), i - 2)
        above = sum(real_high[p] and C[i] < H[p] <= C[i] * 1.03 and max(H[p + 1:i + 1]) < H[p] for p in window)
        below = sum(real_low[p] and C[i] > L[p] >= C[i] * 0.97 and min(L[p + 1:i + 1]) > L[p] for p in window)
        side = "LONG" if long else "SHORT"
        target = sH[i] + 2.0 * (u["high"] - u["open"]) if long else sL[i] - 2.0 * (d["open"] - d["low"])
        entered = (above > below if long else below > above) and position is None
        if entered:
            position = (side, target)
        out.append(f"{T[i]},{side},{C[i]:.2f},{target:.6f},{(u if long else d)['level']:.6f},{above},{below},{int(entered)}")
    u = d = None
    j = i - 3
    if j >= 0 and ha_high[j]:
        last_high = max(sO[j], sC[j])
    if j >= 0 and ha_low[j]:
        last_low = min(sO[j], sC[j])
    if last_high is not None and sC[i] > last_high:
        if sC[i] > sO[i]:
            u = {"level": last_high, "open": sO[i], "high": sH[i]}
        last_high = None
    if last_low is not None and sC[i] < last_low:
        if sC[i] < sO[i]:
            d = {"level": last_low, "open": sO[i], "low": sL[i]}
        last_low = None
with open(DATA / "expected.csv.gz", "wb") as raw, gzip.GzipFile(filename="", fileobj=raw, mode="wb", mtime=0) as f:
    f.write(("\n".join(out) + "\n").encode())
print(len(out) - 1, "signals")
