// One coin: its last candles, its open trade, and the finished trades of the last 30 days.
import { RULE, exitOf, feed, freshState, highOf, strength } from "./rule.js";

/** Fifty hours are read at the start: the RSI needs 200 candles to settle, and a trade that is open now may be 100 candles old. */
export const DEPTH = 600;
const BAR = RULE.barMs, HOUR = 12 * BAR;

export class Track {
  /** `read(coin, bar, ms, from, to, now)` gives the candles that begin in [from, to), oldest first. */
  constructor(coin, read) {
    Object.assign(this, { coin, read, state: freshState(), next: null, price: null, fall: null, rsi: null, touched: null, heardAt: null });
  }

  /** Reads what is new up to `now`. A request that fails leaves the coin as it was. */
  async update(now) {
    const start = now - now % BAR, bars = await this.read(this.coin, "5m", BAR, this.next ?? start - DEPTH * BAR, start + BAR, now);
    let open = null;
    for (const { closed, ...bar } of bars) {
      if (!closed) { open = bar; break; }
      feed(this.state, bar);
      this.next = bar.t + BAR;
    }
    if (!this.next) throw new Error("No closed candle yet");
    const { bars: kept, position } = this.state, high = Math.max(highOf(kept), open?.h ?? 0);
    this.price = (open ?? kept.at(-1)).c;
    this.fall = 1 - this.price / high;
    this.rsi = open ? strength(this.state, open.c).rsi : kept.at(-1).rsi;
    // The candle that still runs already tells that the trade has reached one of its ends.
    this.touched = position && open ? exitOf(position, open) : null;
    this.heardAt = now;
  }
}

/** The trades of the last 30 days. Five-minute candles are read only around hours with a low 8% below a high of the five hours before; nowhere else can a signal be. */
export async function monthOf(coin, now, read) {
  const end = now - now % HOUR, hours = await read(coin, "1H", HOUR, end - 30 * 24 * HOUR, end, now), spans = [];
  hours.forEach(({ t, l }, i) => {
    if (l > (1 - RULE.fall) * highOf(hours.slice(Math.max(0, i - 5), i + 2))) return;
    const from = t - (RULE.warm + RULE.window) * BAR, to = Math.min(t + HOUR + (RULE.near + RULE.hold) * BAR, end), last = spans.at(-1);
    if (last && from <= last.to) last.to = to; else spans.push({ from, to });
  });
  const trades = [];
  for (const { from, to } of spans) {
    const state = freshState();
    for (const bar of await read(coin, "5m", BAR, from, to, now)) feed(state, bar);
    trades.push(...state.trades);
  }
  return trades;
}

/** Finished trades of the month and those seen live since, each once. */
export function together(month, { trades, position }) {
  const seen = position ? [...trades, position] : trades;
  return [...month.filter((m) => !seen.some((t) => t.time < m.exitTime && m.time < (t.exitTime ?? t.lastTime))), ...trades];
}
