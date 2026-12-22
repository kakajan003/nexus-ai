import { CANDLE_MS, LIVE } from "./config.js";

/** Closed candles of one coin, sorted, with the unbroken run that ends at the newest one. */
export class CandleSeries {
  constructor() {
    this.rows = [];
    this.run = [];
  }

  /** Adds closed candles in any order; a candle that is already known is left alone. */
  add(candles) {
    const known = new Set(this.rows.map((c) => c.t));
    const fresh = candles.filter((c) => c.t % CANDLE_MS === 0 && !known.has(c.t) && known.add(c.t));
    if (!fresh.length) return;
    this.rows = [...this.rows, ...fresh].sort((a, b) => a.t - b.t).slice(-LIVE.keepCandles);
    let first = this.rows.length - 1;
    while (first > 0 && this.rows[first].t - this.rows[first - 1].t === CANDLE_MS) first--;
    this.run = this.rows.slice(first);
  }

  get last() { return this.run.at(-1) ?? null; }
}
