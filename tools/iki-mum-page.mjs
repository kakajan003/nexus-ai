import { loadBars, loadRates } from "./iki-mum.mjs";
import { IPHONE, watchErrors } from "./browser.mjs";

const bars = loadBars(), rates = loadRates(), M = 900000, H8 = 8 * 3600000;

/** OKX as it looked at `now`, from the recorded candles. The last candle is still open: at its first price, or with its `whole` way behind it. */
function answer(url, now, whole) {
  const { pathname, searchParams: q } = new URL(url);
  if (pathname.endsWith("/time")) return { code: "0", data: [{ ts: String(now) }] };
  const after = Number(q.get("after")) || Infinity, limit = Number(q.get("limit"));
  const rows = bars.filter((b) => b.t <= now && b.t < after).slice(-limit).reverse();
  return { code: "0", data: rows.map(({ t, o, h, l, c }) => {
    const open = t + M > now;
    return [String(t), ...(open && !whole ? [o, o, o, o] : [o, h, l, c]).map(String), "0", "0", "0", open ? "0" : "1"];
  }) };
}

/** Bybit's payments up to `now`, newest first, and its socket: one full message, then one with only the rate. */
function paid(url, now) {
  const q = new URL(url).searchParams, from = Number(q.get("startTime")), to = Math.min(now, Number(q.get("endTime")));
  const list = rates.filter(([t]) => t >= from && t <= to).slice(-Number(q.get("limit"))).reverse();
  return { retCode: 0, result: { list: list.map(([t, r]) => ({ symbol: "ETHUSDT", fundingRate: String(r), fundingRateTimestamp: String(t) })) } };
}
function ticker(socket, now) {
  const send = (type, data) => socket.send(JSON.stringify({ topic: "tickers.ETHUSDT", type, ts: now(), data }));
  socket.onMessage((text) => {
    if (JSON.parse(text).op !== "subscribe") return;
    send("snapshot", { symbol: "ETHUSDT", fundingRate: "0.00005", nextFundingTime: String(Math.ceil(now() / H8) * H8), fundingIntervalHour: "8", markPrice: "1500" });
    send("delta", { symbol: "ETHUSDT", fundingRate: "0.0001" });
  });
}

/** Opens iki-mum/ at a moment of the recorded candles. `down` cuts OKX off, `bybit: false` both addresses of Bybit. */
export async function openIkiMum(site, { start, width = 390, phone = width < 760, bybit = true }) {
  const context = await site.browser.newContext({ viewport: { width, height: 844 }, ...(phone ? IPHONE : {}) }), page = await context.newPage();
  const errors = watchErrors(page), opened = Date.now(), s = { page, errors, down: false, whole: false, skipped: 0, asked: [] };
  await page.clock.install({ time: start });
  const now = () => start + Date.now() - opened + s.skipped;
  await page.routeWebSocket(/bybit/, (socket) => { if (bybit) ticker(socket, now); else socket.close(); });
  await page.route((url) => url.hostname !== "127.0.0.1", async (route) => {
    const url = route.request().url(), funding = url.includes("bybit");
    if (!funding) s.asked.push(url);
    if (funding ? !bybit : s.down) await route.abort("connectionrefused");
    else await route.fulfill({ json: (funding ? paid : answer)(url, now(), s.whole), headers: { "access-control-allow-origin": "*" } });
  });
  s.skip = async (ms) => { s.skipped += ms; await page.clock.fastForward(ms); };
  s.until = (id, pattern, timeout = 15000) => page.waitForFunction(
    ([node, source]) => new RegExp(source).test(document.getElementById(node).textContent), [id, pattern.source], { timeout });
  await page.goto(`${site.base}iki-mum/`);
  return s;
}
