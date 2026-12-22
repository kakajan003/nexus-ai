import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { RULE } from "../yon/js/rule.js";

const { barMs: M, blockMs: B } = RULE;

function table(name) {
  const [head, ...rows] = gunzipSync(readFileSync(new URL(`../data/yon/${name}`, import.meta.url))).toString().trim().split("\n").map((line) => line.split(","));
  return { start: Number(rows[0][0]), count: rows.length, columns: Object.fromEntries(head.map((h, k) => [h, rows.map((r) => Number(r[k]))])) };
}

/** Real prices of the twelve coins: 4-hour candles from 20 April and 5-minute closes from 10 September to 7 November 2026, and the highs and lows of ETH. */
export const loadSample = () => ({ blocks: table("blocks.csv.gz"), bars: table("bars.csv.gz"), eth: table("eth.csv.gz") });

/** OKX as it looked at a moment of the sample. The open candle stands at the last close times `answer.move`. */
export function exchange({ blocks, bars, eth } = loadSample()) {
  const answer = (url, now) => {
    const { pathname, searchParams: q } = new URL(url);
    if (pathname.endsWith("/time")) return { code: "0", data: [{ ts: String(now) }] };
    const coin = q.get("instId").split("-")[0], long = q.get("bar") === "4H", ms = long ? B : M, { start, columns } = long ? blocks : bars, after = Number(q.get("after")), data = [];
    for (let t = after - ms; t >= Math.max(start, after - Number(q.get("limit")) * ms); t -= ms) {
      const i = (t - start) / ms, open = t + ms > now, last = open && !long ? columns[coin][i - 1] * answer.move : null;
      if (t > now) continue;
      data.push([t, ...(long ? [columns[`${coin}.c`][i], columns[`${coin}.h`][i], columns[`${coin}.l`][i], columns[`${coin}.c`][i]] : [last ?? columns[coin][i], last ?? (coin === "ETH" ? eth.columns.h : columns[coin])[i], last ?? (coin === "ETH" ? eth.columns.l : columns[coin])[i], last ?? columns[coin][i]]), 0, 0, 0, open ? 0 : 1].map(String));
    }
    return { code: "0", data };
  };
  answer.move = 1;
  return answer;
}
