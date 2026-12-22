// Open interest of <coin>USDT on Binance: how many contracts are open, every five minutes, for the last 30 days. When it drops while the price falls, positions are being wiped out.
import { RULE } from "./rule.js";

const API = "https://fapi.binance.com/futures/data/openInterestHist", PAGE = 500, GAP_MS = 110, AGAIN_MS = 30000, BAR = RULE.barMs;
let free = 0;

/** Binance allows 1000 of these requests in five minutes. They leave one after another. */
async function ask(coin, query) {
  const at = Math.max(Date.now(), free);
  free = at + GAP_MS;
  if (at > Date.now()) await new Promise((done) => { setTimeout(done, at - Date.now()); });
  const response = await fetch(`${API}?symbol=${coin}USDT&period=5m${query}`, { cache: "no-store", signal: AbortSignal.timeout(10000) }), body = response.ok ? await response.json() : null;
  if (!Array.isArray(body)) throw new Error("Binance did not answer");
  const rows = body.map((x) => [Math.round(Number(x.timestamp) / BAR) * BAR, Number(x.sumOpenInterest)]);
  if (rows.some(([t, x]) => !(t > 0 && x >= 0))) throw new Error("Unreadable open interest");
  return rows;
}

/** The newest rows as [time, contracts]. */
export const newest = (coin, count) => ask(coin, `&limit=${Math.min(PAGE, count)}`);
/** The rows of [from, to], at most 500. */
export const between = (coin, from, to) => ask(coin, `&limit=${PAGE}&startTime=${from}&endTime=${to + 60000}`);

/** The rows of one coin as far as they are known. */
export class Interest {
  constructor(coin, read = newest) { Object.assign(this, { coin, read, rows: new Map(), last: null, askedAt: null }); }

  /** Asks for the rows up to `time`. A failure is no error: the rule also works without them. Unless it is `urgent`, a coin asks twice a minute. */
  async update(time, now, urgent) {
    if (this.last >= time || (this.askedAt !== null && !urgent && now - this.askedAt < AGAIN_MS)) return;
    this.askedAt = now;
    try {
      for (const [t, x] of await this.read(this.coin, this.last === null ? PAGE : (time - this.last) / BAR + 2)) {
        this.rows.set(t, x);
        this.last = Math.max(this.last ?? 0, t);
      }
    } catch { /* The page tells how old the last row is. */ }
  }
}
