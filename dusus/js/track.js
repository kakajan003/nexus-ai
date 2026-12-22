// One coin: its last minutes, its open trade, and the finished trades of the last 30 days.
import { RULE, change, feed, freshState } from "./rule.js";

/** Five hours are read at the start: enough for a trade that is open now and for the ones before it that could have kept it from opening. */
export const DEPTH = 300;
const QUARTER = 15 * RULE.barMs, HOLD = RULE.hold * RULE.barMs;

export class Track {
  /** `read(coin, bar, ms, from, to, now)` gives the candles that begin in [from, to), oldest first. */
  constructor(coin, read) {
    Object.assign(this, { coin, read, state: freshState(), next: null, price: null, move: null, trigger: null, heardAt: null });
  }

  /** Reads what is new up to `now`. A request that fails leaves the coin as it was. */
  async update(now) {
    const minute = now - now % RULE.barMs, bars = await this.read(this.coin, "1m", RULE.barMs, this.next ?? minute - DEPTH * RULE.barMs, minute + RULE.barMs, now);
    for (const { t, h, l, c, closed } of bars) {
      if (!closed) break;
      feed(this.state, { t, h, l, c });
      this.next = t + RULE.barMs;
    }
    if (!this.next) throw new Error("No closed candle yet");
    const last = bars.at(-1), ahead = last ? Math.max(0, (last.t - this.next) / RULE.barMs + 1) : 0, { bars: kept } = this.state;
    this.price = last?.c ?? this.price;
    this.move = change(kept, this.price, ahead);
    this.trigger = this.price / (1 + this.move) * (1 - RULE.fall);
    this.heardAt = now;
  }
}

/** The trades of the last 30 days. Minutes are read only around quarters whose lowest price is 3% below the highest one of the quarter before; no other minute can give a signal. */
export async function monthOf(coin, now, read) {
  const end = now - now % QUARTER, quarters = await read(coin, "15m", QUARTER, end - 30 * 96 * QUARTER, end, now), spans = [];
  quarters.forEach(({ t, l }, i) => {
    if (i === 0 || l / quarters[i - 1].h - 1 > -RULE.fall) return;
    const last = spans.at(-1), to = Math.min(t + QUARTER + HOLD, end);
    if (last && t - QUARTER <= last.to) last.to = to; else spans.push({ from: t - QUARTER, to });
  });
  const trades = [];
  for (const { from, to } of spans) {
    const state = freshState();
    for (const bar of await read(coin, "1m", RULE.barMs, from, to, now)) feed(state, bar);
    trades.push(...state.trades);
  }
  return trades;
}

/** Finished trades of the month and those seen live since, each once. */
export function together(month, { trades, position }) {
  const seen = position ? [...trades, position] : trades;
  return [...month.filter((m) => !seen.some((t) => Math.abs(t.time - m.time) < HOLD)), ...trades];
}
