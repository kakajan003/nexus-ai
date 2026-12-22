// Candles of <coin>-USDT-SWAP from OKX. It allows 20 requests a second for candles and half of that for old ones; requests leave one after another, slower than that.
import { RULE } from "./rule.js";

const API = "https://www.okx.com/api/v5", PAGE = 300, RECENT = 1440, GAP_MS = { "market/candles": 65, "market/history-candles": 130 }, free = {};
const pause = (ms) => new Promise((done) => { setTimeout(done, ms); });

async function ask(path, query = "") {
  const at = Math.max(Date.now(), free[path] ?? 0);
  free[path] = at + (GAP_MS[path] ?? 0);
  if (at > Date.now()) await pause(at - Date.now());
  const response = await fetch(`${API}/${path}${query}`, { cache: "no-store", signal: AbortSignal.timeout(10000) });
  const body = response.ok ? await response.json() : null;
  if (body?.code !== "0" || !Array.isArray(body.data)) throw new Error("OKX did not answer");
  return body.data;
}

function candle(row) {
  const [t, o, h, l, c] = row.slice(0, 5).map(Number);
  if (![t, o, h, l, c].every((x) => Number.isFinite(x) && x > 0)) throw new Error("Unreadable candle");
  return { t, o, h, l, c, closed: row[8] === "1" };
}

/** Exchange time minus the clock of this device. */
export async function clockOffset() {
  const sent = Date.now(), [{ ts }] = await ask("public/time");
  return Number(ts) - (sent + Date.now()) / 2;
}

/** The candles that begin in [from, to), oldest first. A hole fails the request, so it is never mistaken for a quiet market. */
export async function candles(coin, bar, ms, from, to, now) {
  const pages = [];
  for (let end = to; end > from; end -= PAGE * ms) {
    const limit = Math.min(PAGE, (end - from) / ms), old = now - (end - limit * ms) > (RECENT - 1) * ms;
    pages.push(ask(old ? "market/history-candles" : "market/candles", `?instId=${coin}-USDT-SWAP&bar=${bar}&after=${end}&limit=${limit}`));
  }
  const list = (await Promise.all(pages)).flat().map(candle).filter((c) => c.t >= from && c.t < to).sort((a, b) => a.t - b.t);
  if (list.some((c, i) => c.t !== from + i * ms)) throw new Error(`${coin}: hole in the candles`);
  return list;
}

/** Finished hours only. The last one is missing for a moment after its end, until OKX confirms it. */
export async function hoursBetween(coin, from, to, now) {
  const list = await candles(coin, "1H", RULE.hourMs, from, to, now), open = list.findIndex((c) => !c.closed);
  return open < 0 ? list : list.slice(0, open);
}
export const barsBetween = (coin, from, to, now) => candles(coin, "5m", RULE.barMs, from, to, now);
