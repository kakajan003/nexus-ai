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

/** OKX as it looked at a moment of the sample. Outside the sample a coin stands still, and one that is not in it always does. The open candle already shows where it will close. */
export function exchange(sample = loadSample()) {
  const five = (coin, t) => {
    const bars = sample[coin], still = !bars ? 100 : t < bars[0].t ? bars[0].o : bars.at(-1).c;
    return bars?.[(t - bars[0].t) / BAR] ?? { t, o: still, h: still, l: still, c: still };
  };
  return function answer(url, now) {
    const { pathname, searchParams: q } = new URL(url);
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

export const openDip = (site, options) => openTrend(site, { answer: exchange(), path: "dip/", ...options });
