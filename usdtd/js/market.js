// The twelve coins as one market: USDT.D and its average on every closed 4-hour candle, the trade they lead to, and the candle that is still open.
import { RULE, SETTLED, nextMean, shareOf, step, turn } from "./rule.js";

/** 190 days: 50 for the average to settle, 50 in which a trade that was open before ends (none ever lasted longer), 90 that the page lists. */
export const DEPTH = 1140;
export const LISTED = DEPTH - 540;

export class Market {
  constructor(supply, source) {
    Object.assign(this, { supply, source, coins: Object.keys(supply).filter((c) => c !== "USDT"), bars: [], state: { position: null, trades: [] }, mean: null, live: null, heardAt: null });
  }

  /** Reads what is new up to `now`. Whatever fails leaves everything as it was, and the next call goes on from there. */
  async update(now) {
    const { barMs } = RULE, open = now - now % barMs, from = this.bars.length ? this.bars.at(-1).t + barMs : open - DEPTH * barMs, closed = (open - from) / barMs;
    const lists = await Promise.all(this.coins.map((coin) => this.source.candles(coin, "4H", barMs, from, open + barMs, now)));
    if (lists.some((list) => list.length < closed || list.slice(0, closed).some((c) => !c.closed))) throw new Error("The last candle is not confirmed yet");
    // For a moment after a close the new candle does not exist yet; until then the last price stands.
    const prices = (i) => Object.fromEntries(this.coins.map((coin, k) => [coin, (lists[k][i] ?? lists[k].at(-1))?.c ?? this.live.prices[coin]]));
    for (let i = 0; i < closed; i++) this.close(from + i * barMs, prices(i));
    const last = prices(closed);
    this.live = { t: open, prices: last, price: last.ETH, share: shareOf(last, this.supply), turn: last.ETH * turn(last, this.supply, this.mean) };
    this.heardAt = now;
  }

  close(t, prices) {
    const bar = { t, price: prices.ETH, share: shareOf(prices, this.supply), mean: this.mean };
    if (this.bars.length >= SETTLED) step(this.state, bar, this.mean);
    this.bars.push(bar);
    this.mean = nextMean(this.mean, bar.share);
  }
}
