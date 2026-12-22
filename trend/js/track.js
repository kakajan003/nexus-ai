// One coin: its hours, its open trade and the trades before it. The same result as the rule on every 5-minute candle, with only the candles read that can decide something.
import { RULE, WARM_UP, canAct, levelsAt, step, triggers } from "./rule.js";

/** 50 days: 21 for the first levels, then 29 in which a trade that was already open before has ended in every case that was checked. */
export const DEPTH = 1200;
const BLOCK = 300 * RULE.barMs;

export class Track {
  constructor(coin, source) {
    Object.assign(this, { coin, source, hours: [], bars: [], state: { position: null, trades: [] }, cursor: WARM_UP, seen: 0, price: null, levels: null, heardAt: null });
  }

  /** Reads what is new up to `now`. Whatever fails leaves the coin as it was, and the next call goes on from there. */
  async update(now) {
    const hour = now - now % RULE.hourMs, from = this.hours.length ? this.hours.at(-1).t + RULE.hourMs : hour - DEPTH * RULE.hourMs;
    if (from < hour) for (const { t, h, l, c } of await this.source.hoursBetween(this.coin, from, hour, now)) this.hours.push({ t, h, l, c });
    for (; this.cursor < this.hours.length; this.cursor++) {
      const lv = levelsAt(this.hours, this.cursor), at = this.hours[this.cursor];
      if (canAct(this.state.position, at, lv)) this.play(await this.within(at.t, now), lv);
    }
    if (this.hours.at(-1).t + RULE.hourMs !== hour) throw new Error("The last hour is not confirmed yet");
    const bars = await this.source.barsBetween(this.coin, hour, now - now % RULE.barMs + RULE.barMs, now), open = bars.findIndex((b) => !b.closed), lv = levelsAt(this.hours, this.hours.length, hour);
    this.play(open < 0 ? bars : bars.slice(0, open), lv);
    this.levels = triggers(this.state.position, lv);
    this.price = bars.at(-1)?.c ?? this.hours.at(-1).c;
    this.heardAt = now;
  }

  play(bars, lv) {
    for (const bar of bars) {
      if (bar.t <= this.seen) continue;
      step(this.state, bar, lv);
      this.seen = bar.t;
    }
  }

  /** The twelve candles of a finished hour, read a day at a time. */
  async within(t, now) {
    const inside = () => this.bars.filter((b) => b.t >= t && b.t < t + RULE.hourMs);
    if (inside().length < 12) this.bars = await this.source.barsBetween(this.coin, t, Math.min(t + BLOCK, now - now % RULE.hourMs), now);
    if (inside().length < 12) throw new Error("A finished hour is not complete");
    return inside();
  }
}
