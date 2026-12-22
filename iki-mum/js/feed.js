// ETH-USDT-SWAP candles from OKX. Plain requests every few seconds are enough for a rule that acts every 15 minutes.
import { RULE } from "./rule.js";

const API = "https://www.okx.com/api/v5", PAGE = 300, RECENT = 1440;

async function ask(path) {
  const response = await fetch(`${API}/${path}`, { cache: "no-store", signal: AbortSignal.timeout(10000) });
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

/** All candles from `from` on, oldest first: { closed, forming }. A page that fails fails the whole request, so no hole is mistaken for a quiet market. */
export async function candlesSince(from, now) {
  const rows = new Map(), missing = () => Math.ceil((now - from) / RULE.barMs) + 1;
  let oldest = null;
  do {
    const limit = Math.min(PAGE, oldest === null ? missing() : PAGE), old = oldest !== null && now - oldest > (RECENT - PAGE) * RULE.barMs;
    const page = (await ask(`market/${old ? "history-candles" : "candles"}?instId=ETH-USDT-SWAP&bar=15m&limit=${limit}${oldest === null ? "" : `&after=${oldest}`}`)).map(candle);
    if (!page.length) break;
    for (const c of page) rows.set(c.t, c);
    oldest = Math.min(...page.map((c) => c.t));
  } while (oldest > from);
  const list = [...rows.values()].filter((c) => c.t >= from).sort((a, b) => a.t - b.t), open = list.findIndex((c) => !c.closed);
  // A closed candle that OKX has not confirmed yet holds back everything after it.
  return { closed: open < 0 ? list : list.slice(0, open), forming: open < 0 ? null : list[open] };
}
