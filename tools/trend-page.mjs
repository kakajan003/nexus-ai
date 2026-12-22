import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { IPHONE, watchErrors } from "./browser.mjs";
import { hoursOf } from "./trend.mjs";

const M = 300000, H = 3600000;

/** Real 5-minute candles of ETH and XRP, 10 October to 21 December 2026: { ETH: bars, XRP: bars }. */
export function loadSample() {
  const sample = {};
  for (const line of gunzipSync(readFileSync(new URL("../data/trend/sample.csv.gz", import.meta.url))).toString().trim().split("\n").slice(1)) {
    const [coin, ...x] = line.split(","), [t, h, l, c] = x.map(Number);
    (sample[coin] ??= []).push({ t, h, l, c });
  }
  return sample;
}

/** OKX as it looked at a moment of the sample. A coin that is not in it stands still at 100. */
export function exchange(sample = loadSample()) {
  const hours = Object.fromEntries(Object.entries(sample).map(([coin, bars]) => [coin, hoursOf(bars)]));
  const still = (ms, after, limit) => Array.from({ length: limit }, (_, i) => ({ t: after - (limit - i) * ms, h: 100, l: 100, c: 100 }));
  return function answer(url, now) {
    const { pathname, searchParams: q } = new URL(url);
    if (pathname.endsWith("/time")) return { code: "0", data: [{ ts: String(now) }] };
    const coin = q.get("instId").split("-")[0], ms = q.get("bar") === "1H" ? H : M, after = Number(q.get("after")), limit = Number(q.get("limit")), all = (ms === H ? hours : sample)[coin];
    const from = after - limit * ms, first = all ? Math.max(0, (from - all[0].t) / ms) : 0, rows = (all ? all.slice(first, first + limit) : still(ms, after, limit)).filter((b) => b.t <= now && b.t < after);
    // An open candle has only its first price, like the last close before it.
    return { code: "0", data: rows.reverse().map(({ t, h, l, c }) => {
      const open = t + ms > now, start = open && all ? all[(t - all[0].t) / ms - 1].c : c;
      return [String(t), ...(open ? [start, start, start, start] : [c, h, l, c]).map(String), "0", "0", "0", open ? "0" : "1"];
    }) };
  };
}

/** Opens trend/, or another page that reads OKX, at a moment of the sample. `s.down` cuts OKX off. */
export async function openTrend(site, { start, width = 390, phone = width < 760, answer = exchange(), path = "trend/" }) {
  const context = await site.browser.newContext({ viewport: { width, height: 844 }, ...(phone ? IPHONE : {}) }), page = await context.newPage();
  const errors = watchErrors(page), opened = Date.now(), s = { page, errors, down: false, skipped: 0, asked: [] };
  await page.clock.install({ time: start });
  const now = () => start + Date.now() - opened + s.skipped;
  await page.route((url) => url.hostname !== "127.0.0.1", async (route) => {
    const url = route.request().url();
    s.asked.push(url);
    if (s.down) await route.abort("connectionrefused");
    else await route.fulfill({ json: await answer(url, now()), headers: { "access-control-allow-origin": "*" } });
  });
  s.skip = async (ms) => { s.skipped += ms; await page.clock.fastForward(ms); };
  s.until = (id, pattern, timeout = 20000) => page.waitForFunction(([node, source]) => new RegExp(source).test(document.getElementById(node).textContent), [id, pattern.source], { timeout });
  await page.goto(`${site.base}${path}`);
  return s;
}
