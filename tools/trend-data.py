"""Downloads what tools/trend.mjs measures: 5-minute candles and funding of USDT futures since 2020 from Binance's public archive,
and from OKX the funding of the last weeks, which the archive does not have yet. About 250 MB on the way, nothing is kept but the result.

Usage: python3 -I tools/trend-data.py <empty folder> <last day, YYYY-MM-DD> <coin> [coin ...]
Writes <coin>.bin (time, open, high, low, close as doubles, a missing candle stands still at the last price) and <coin>.fund.json.
"""
import io
import json
import sys
import time
import urllib.error
import urllib.request
import zipfile
from array import array
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

ARCHIVE = "https://s3-ap-northeast-1.amazonaws.com/data.binance.vision/data/futures/um"
OKX = "https://www.okx.com/api/v5/public/funding-rate-history"
BAR, HOUR = 300_000, 3_600_000


def fetch(url):
    """The body, or None when the archive has no such file."""
    for attempt in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "trend-data"}), timeout=60) as answer:
                return answer.read()
        except urllib.error.HTTPError as error:
            if error.code == 404:
                return None
            if attempt == 3:
                raise
        except OSError:
            if attempt == 3:
                raise
        time.sleep(1 + attempt)


def lines(url):
    body = fetch(url)
    if body is None:
        return []
    archive = zipfile.ZipFile(io.BytesIO(body))
    (name,) = archive.infolist()
    if name.file_size > 60_000_000:
        raise SystemExit(f"Unexpected size: {url}")
    return [row for row in (line.split(",") for line in archive.read(name).decode().splitlines()) if row[0].isdigit()]


def okx_funding(coin, since, until):
    found, after = {}, ""
    while True:
        rows = json.loads(fetch(f"{OKX}?instId={coin}-USDT-SWAP&limit=100{after}") or b"{}").get("data", [])
        found |= {int(r["fundingTime"]): float(r["realizedRate"]) for r in rows}
        if not rows or min(found) <= since:
            return {t: r for t, r in found.items() if since < t < until}
        after = f"&after={min(found)}"


def build(pool, folder, last, coin):
    months = [f"{y}-{m:02d}" for y in range(2020, last.year + 1) for m in range(1, 13) if (y, m) < (last.year, last.month)]
    days = [last.replace(day=d + 1).isoformat() for d in range(last.day)]
    name = f"{coin}USDT"
    urls = [f"{ARCHIVE}/monthly/klines/{name}/5m/{name}-5m-{m}.zip" for m in months] + [f"{ARCHIVE}/daily/klines/{name}/5m/{name}-5m-{d}.zip" for d in days]
    candles = {int(r[0]): tuple(map(float, r[1:5])) for rows in pool.map(lines, urls) for r in rows}
    out, still, t, end = array("d"), 0, min(candles), max(candles)
    while t <= end:
        if t in candles:
            close = candles[t][3]
        else:
            still += 1
        out.extend((t, *candles.get(t, (close,) * 4)))
        t += BAR
    rates = {round(int(r[0]) / HOUR) * HOUR: float(r[2]) for rows in pool.map(lines, [f"{ARCHIVE}/monthly/fundingRate/{name}/{name}-fundingRate-{m}.zip" for m in months]) for r in rows}
    first = int(datetime(last.year, last.month, 1, tzinfo=timezone.utc).timestamp() * 1000)
    if end >= first:
        rates |= okx_funding(coin, max(rates), end + BAR)
    (folder / f"{coin}.bin").write_bytes(out.tobytes())
    (folder / f"{coin}.fund.json").write_text(json.dumps(sorted(rates.items())))
    print(coin, len(candles), "candles,", still, "missing, to", datetime.fromtimestamp(end / 1000, timezone.utc), "funding", len(rates), flush=True)


folder, last = Path(sys.argv[1]), date.fromisoformat(sys.argv[2])
folder.mkdir(parents=True, exist_ok=True)
if last > datetime.now(timezone.utc).date() - timedelta(days=1):
    raise SystemExit("That day is not over yet")
with ThreadPoolExecutor(12) as pool:
    for coin in sys.argv[3:]:
        build(pool, folder, last, coin)
