import { loadBars } from "./iki-mum.mjs";
import { IPHONE, watchErrors } from "./browser.mjs";

const bars = loadBars(), M = 900000;

/** OKX as it looked at `now`, from the recorded candles. The last candle is still open and has moved `share` of its way. */
function answer(url, now) {
  const { pathname, searchParams: q } = new URL(url);
  if (pathname.endsWith("/time")) return { code: "0", data: [{ ts: String(now) }] };
  const after = Number(q.get("after")) || Infinity, limit = Number(q.get("limit"));
  const rows = bars.filter((b) => b.t <= now && b.t < after).slice(-limit).reverse();
  return { code: "0", data: rows.map(({ t, o, h, l, c }) => {
    const open = t + M > now;
    return [String(t), ...(open ? [o, o, o, o] : [o, h, l, c]).map(String), "0", "0", "0", open ? "0" : "1"];
  }) };
}

/** Opens iki-mum/ at a moment of the recorded candles. `down` can be switched on to cut OKX off. */
export async function openIkiMum(site, { start, width = 390, phone = width < 760 }) {
  const context = await site.browser.newContext({ viewport: { width, height: 844 }, ...(phone ? IPHONE : {}) }), page = await context.newPage();
  const errors = watchErrors(page), opened = Date.now(), s = { page, errors, down: false, skipped: 0, asked: [] };
  await page.clock.install({ time: start });
  await page.route((url) => url.hostname !== "127.0.0.1", async (route) => {
    s.asked.push(route.request().url());
    if (s.down) await route.abort("connectionrefused");
    else await route.fulfill({ json: answer(route.request().url(), start + Date.now() - opened + s.skipped), headers: { "access-control-allow-origin": "*" } });
  });
  s.skip = async (ms) => { s.skipped += ms; await page.clock.fastForward(ms); };
  s.until = (id, pattern, timeout = 15000) => page.waitForFunction(
    ([node, source]) => new RegExp(source).test(document.getElementById(node).textContent), [id, pattern.source], { timeout });
  await page.goto(`${site.base}iki-mum/`);
  return s;
}
