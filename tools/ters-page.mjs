import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { openTrend } from "./trend-page.mjs";

const M = 60000, H = 60 * M;

/** Real 1-minute candles of ETH in stretches without a hole: 31 January to 6 February and 19 to 21 August 2026. */
export function loadSample() {
  const parts = [];
  for (const line of gunzipSync(readFileSync(new URL("../data/ters/sample.csv.gz", import.meta.url))).toString().trim().split("\n").slice(1)) {
    const [t, h, l, c] = line.split(",").map(Number);
    if (parts.at(-1)?.at(-1).t !== t - M) parts.push([]);
    parts.at(-1).push({ t, h, l, c });
  }
  return parts;
}

/** OKX as it looked at a moment of the sample. Between the stretches the price goes evenly from one to the next, too slowly for a signal, and outside of them it stands still. The open candle already shows where it will close. */
export function exchange(parts = loadSample()) {
  const still = (t, c) => ({ t, h: c, l: c, c });
  const minute = (t) => {
    const k = parts.findIndex((p) => t <= p.at(-1).t);
    if (k < 0) return still(t, parts.at(-1).at(-1).c);
    const [first] = parts[k], before = parts[k - 1]?.at(-1);
    if (t >= first.t) return parts[k][(t - first.t) / M];
    return still(t, before ? before.c + (first.c - before.c) * (t - before.t) / (first.t - before.t) : first.c);
  };
  return function answer(url, now) {
    const { pathname, searchParams: q } = new URL(url);
    if (pathname.endsWith("/time")) return { code: "0", data: [{ ts: String(now) }] };
    const ms = q.get("bar") === "1H" ? H : M, after = Number(q.get("after")), data = [];
    for (let t = after - ms; t >= after - Number(q.get("limit")) * ms; t -= ms) {
      if (t > now) continue;
      const inside = Array.from({ length: ms / M }, (_, k) => minute(t + k * M)).filter((b) => b.t <= now), { c } = inside.at(-1);
      data.push([t, c, Math.max(...inside.map((b) => b.h)), Math.min(...inside.map((b) => b.l)), c, 0, 0, 0, t + ms > now ? 0 : 1].map(String));
    }
    return { code: "0", data };
  };
}

export const openTers = (site, options) => openTrend(site, { answer: exchange(), path: "ters/", ...options });
