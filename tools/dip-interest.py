"""Downloads the open interest that tools/dip.mjs needs: contracts open on Binance every five minutes, from its public archive (since December 2021).

Usage: python3 -I tools/dip-interest.py <folder> <first day, YYYY-MM-DD> <last day> <coin> [coin ...]
Writes <coin>.oi.bin (time and contracts as doubles). A day or a value the archive does not have is left out.
"""
import io
import sys
import time
import urllib.error
import urllib.request
import zipfile
from array import array
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

ARCHIVE = "https://s3-ap-northeast-1.amazonaws.com/data.binance.vision/data/futures/um/daily/metrics"


def rows_of(coin, day):
    for attempt in range(5):
        try:
            with urllib.request.urlopen(f"{ARCHIVE}/{coin}USDT/{coin}USDT-metrics-{day}.zip", timeout=60) as answer:
                archive = zipfile.ZipFile(io.BytesIO(answer.read()))
            break
        except urllib.error.HTTPError as error:
            if error.code == 404:
                return []
            if attempt == 4:
                raise
        except OSError:
            if attempt == 4:
                raise
        time.sleep(1 + attempt)
    (name,) = archive.infolist()
    if name.file_size > 1_000_000:
        raise SystemExit(f"Unexpected size: {coin} {day}")
    out = []
    for line in archive.read(name).decode().splitlines()[1:]:
        when, _, contracts = line.split(",")[:3]
        contracts = contracts.strip('"')
        if contracts:
            out.append((datetime.strptime(when, "%Y-%m-%d %H:%M:%S").replace(tzinfo=timezone.utc).timestamp() * 1000, float(contracts)))
    return out


folder, first, last, *coins = Path(sys.argv[1]), *map(date.fromisoformat, sys.argv[2:4]), *sys.argv[4:]
days = [first + timedelta(days=k) for k in range((last - first).days + 1)]
with ThreadPoolExecutor(24) as pool:
    for coin in coins:
        found = dict(row for rows in pool.map(lambda day: rows_of(coin, day), days) for row in rows)
        (folder / f"{coin}.oi.bin").write_bytes(array("d", [x for row in sorted(found.items()) for x in row]).tobytes())
        print(coin, len(found), "rows")
