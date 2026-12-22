import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { RULE } from "../usdtd/js/rule.js";

const B = RULE.barMs;

/** Real 4-hour closes of the twelve coins, 20 September 2025 to 21 December 2026: { start, end, closes: { ETH: [...], ... } }. */
export function loadSample() {
  const [head, ...rows] = gunzipSync(readFileSync(new URL("../data/usdtd/sample.csv.gz", import.meta.url))).toString().trim().split("\n").map((line) => line.split(","));
  const start = Number(rows[0][0]);
  return { start, end: start + rows.length * B, closes: Object.fromEntries(head.slice(1).map((coin, k) => [coin, rows.map((r) => Number(r[k + 1]))])) };
}

/** OKX as it looked at a moment of the sample. The open candle stands at the last close times `answer.move`. */
export function exchange({ start, closes } = loadSample()) {
  const answer = (url, now) => {
    const { pathname, searchParams: q } = new URL(url);
    if (pathname.endsWith("/time")) return { code: "0", data: [{ ts: String(now) }] };
    const list = closes[q.get("instId").split("-")[0]], after = Number(q.get("after")), data = [];
    for (let t = after - B; t >= Math.max(start, after - Number(q.get("limit")) * B); t -= B) {
      const i = (t - start) / B, open = t + B > now;
      if (t > now) continue;
      const c = String(open ? list[i - 1] * answer.move : list[i]);
      data.push([String(t), c, c, c, c, "0", "0", "0", open ? "0" : "1"]);
    }
    return { code: "0", data };
  };
  answer.move = 1;
  return answer;
}
