import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { openTrend } from "./trend-page.mjs";

const M = 60000, BAR = 5 * M, HOUR = 60 * M;

/** Real 5-minute candles of ALGO, HYPE and NEAR from December 2026 and of ETH from November: { ALGO: bars, ... }. */
export function loadSample() {
  const sample = {};
  for (const line of gunzipSync(readFileSync(new URL("../data/dip/sample.csv.gz", import.meta.url))).toString().trim().split("\n").slice(1)) {
    const [coin, ...x] = line.split(","), [t, o, h, l, c] = x.map(Number);
    (sample[coin] ??= []).push({ t, o, h, l, c });
  }
  return sample;
}

/** The open interest of the same coins and days, from Binance: { ALGO: Map of time to contracts, ... }. */
export function loadInterest() {
  const interest = {};
  for (const line of gunzipSync(readFileSync(new URL("../data/dip/interest.csv.gz", import.meta.url))).toString().trim().split("\n").slice(1)) {
    const [coin, t, x] = line.split(",");
    (interest[coin] ??= new Map()).set(Number(t), Number(x));
  }
  return interest;
}

/** Binance's answer: the row of a moment comes 20 seconds after it. A coin outside the sample always has 1000 contracts. */
function rowsOf(interest, q, now) {
  const coin = q.get("symbol").slice(0, -4), limit = Number(q.get("limit")), last = Math.min(Number(q.get("endTime") ?? now), now - 20000), first = Number(q.get("startTime") ?? 0), rows = [];
  for (let t = last - last % BAR; t >= first && rows.length < limit; t -= BAR) rows.unshift({ symbol: `${coin}USDT`, sumOpenInterest: String(interest[coin]?.get(t) ?? 1000), timestamp: t });
  return rows;
}

/** OKX and Binance as they looked at a moment of the sample. Outside the sample a coin stands still, and one that is not in it always does. The open candle already shows where it will close. `world.binance` false makes Binance refuse. */
export function exchange(sample = loadSample(), interest = loadInterest(), world = { binance: true }) {
  const five = (coin, t) => {
    const bars = sample[coin], still = !bars ? 100 : t < bars[0].t ? bars[0].o : bars.at(-1).c;
    return bars?.[(t - bars[0].t) / BAR] ?? { t, o: still, h: still, l: still, c: still };
  };
  return function answer(url, now) {
    const { hostname, pathname, searchParams: q } = new URL(url);
    if (hostname === "fapi.binance.com") return world.binance ? rowsOf(interest, q, now) : { code: -1003, msg: "Too many requests" };
    if (pathname.endsWith("/time")) return { code: "0", data: [{ ts: String(now) }] };
    const coin = q.get("instId").split("-")[0], ms = q.get("bar") === "1H" ? HOUR : BAR, after = Number(q.get("after")), data = [];
    for (let t = after - ms; t >= after - Number(q.get("limit")) * ms; t -= ms) {
      if (t > now) continue;
      const inside = Array.from({ length: ms / BAR }, (_, k) => five(coin, t + k * BAR));
      data.push([t, inside[0].o, Math.max(...inside.map((b) => b.h)), Math.min(...inside.map((b) => b.l)), inside.at(-1).c, 0, 0, 0, t + ms > now ? 0 : 1].map(String));
    }
    return { code: "0", data };
  };
}

/** `s.world.binance` switches Binance off and on. */
export async function openDip(site, { binance = true, ...options }) {
  const world = { binance };
  return Object.assign(await openTrend(site, { answer: exchange(undefined, undefined, world), path: "dip/", ...options }), { world });
}
