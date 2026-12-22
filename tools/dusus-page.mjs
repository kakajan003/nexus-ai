import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { openTrend } from "./trend-page.mjs";

const M = 60000, QUARTER = 15 * M;

/** Real 1-minute candles of ETH and HYPE, 3 to 5 December 2026: { ETH: bars, HYPE: bars }. */
export function loadSample() {
  const sample = {};
  for (const line of gunzipSync(readFileSync(new URL("../data/dusus/sample.csv.gz", import.meta.url))).toString().trim().split("\n").slice(1)) {
    const [coin, ...x] = line.split(","), [t, h, l, c] = x.map(Number);
    (sample[coin] ??= []).push({ t, h, l, c });
  }
  return sample;
}

/** OKX as it looked at a moment of the sample. Before the sample a coin stands still, and one that is not in it always does. The open candle already shows where it will close. */
export function exchange(sample = loadSample()) {
  const minute = (coin, t) => {
    const bars = sample[coin], i = bars ? (t - bars[0].t) / M : -1, still = bars?.[0].c ?? 100;
    return bars?.[i] ?? { t, h: still, l: still, c: still };
  };
  return function answer(url, now) {
    const { pathname, searchParams: q } = new URL(url);
    if (pathname.endsWith("/time")) return { code: "0", data: [{ ts: String(now) }] };
    const coin = q.get("instId").split("-")[0], ms = q.get("bar") === "15m" ? QUARTER : M, after = Number(q.get("after")), data = [];
    for (let t = after - ms; t >= after - Number(q.get("limit")) * ms; t -= ms) {
      if (t > now) continue;
      const inside = Array.from({ length: ms / M }, (_, k) => minute(coin, t + k * M)), c = inside.at(-1).c;
      data.push([t, c, Math.max(...inside.map((b) => b.h)), Math.min(...inside.map((b) => b.l)), c, 0, 0, 0, t + ms > now ? 0 : 1].map(String));
    }
    return { code: "0", data };
  };
}

export const openDusus = (site, options) => openTrend(site, { answer: exchange(), path: "dusus/", ...options });
