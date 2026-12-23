// ETH: its last two hours, its open trade, and the trades before.
import { RULE, feed, freshState, span, touched, triggersOf } from "./rule.js";

const MINUTE = RULE.barMs, HOUR = 60 * MINUTE, DAY = 24 * HOUR, WINDOW = RULE.back / 60;
/** So far back the page looks at its start. The longest trade since 2020 lasted 16 days, and in a replay of seven years a start 30 days before always found the open trade. */
export const DEPTH = 45 * DAY;
export const LISTED = 365 * DAY;

/** What the rule did from `from` to `to`, both whole hours. Minutes are read only for hours that can hold a signal, with the two before them, and for the hour in which a trade ends; everywhere else the hour itself tells that nothing happened. */
export async function replay(read, from, to, now) {
  const hours = await read("1H", HOUR, from, to, now), last = hours.length - 1, wanted = new Set();
  hours.forEach((_, i) => {
    const { high, low } = span(hours.slice(Math.max(0, i - WINDOW), i + 1));
    // The newest hours are always read: the present goes on from them.
    if (high / low < 1 + RULE.move && i < last) return;
    for (let k = Math.max(0, i - WINDOW); k <= i; k++) wanted.add(k);
  });
  const parts = [];
  for (const i of [...wanted].sort((a, b) => a - b)) {
    if (parts.at(-1)?.end === i) parts.at(-1).end++; else parts.push({ start: i, end: i + 1 });
  }
  const minutes = new Map();
  await Promise.all(parts.map(async ({ start, end }) => {
    const bars = await read("1m", MINUTE, hours[start].t, hours[start].t + (end - start) * HOUR, now);
    for (let i = start; i < end; i++) minutes.set(i, bars.slice((i - start) * 60, (i - start + 1) * 60));
  }));
  const state = freshState();
  let next = to;
  for (let i = 0; i <= last; i++) {
    const { position } = state, bars = minutes.get(i) ?? (position && touched(position, hours[i]) ? await read("1m", MINUTE, hours[i].t, hours[i].t + HOUR, now) : []);
    for (const { t, h, l, c, closed } of bars) {
      if (!closed) return { state, next: t };
      feed(state, { t, h, l, c });
    }
  }
  return { state, next };
}

export class Track {
  /** `read(bar, ms, from, to, now)` gives the candles that begin in [from, to), oldest first. */
  constructor(read) { Object.assign(this, { read, state: null, next: null, ahead: null, price: null, heardAt: null }); }

  /** Reads what is new up to `now`. A request that fails leaves everything as it was. */
  async update(now) {
    const start = now - now % HOUR, begun = this.state ? this : await replay(this.read, start - DEPTH, start, now);
    const bars = await this.read("1m", MINUTE, begun.next, now - now % MINUTE + MINUTE, now), open = bars.findIndex((b) => !b.closed), done = open < 0 ? bars.length : open;
    this.state = begun.state;
    this.next = begun.next;
    for (const { t, h, l, c } of bars.slice(0, done)) { feed(this.state, { t, h, l, c }); this.next = t + MINUTE; }
    // The same rule one step further, as if the candle that still runs closed here.
    this.ahead = { ...this.state, bars: [...this.state.bars], trades: [] };
    for (const { t, h, l, c } of bars.slice(done)) feed(this.ahead, { t, h, l, c });
    this.price = this.ahead.bars.at(-1).c;
    this.heardAt = now;
  }

  /** The lowest and highest price of the last two hours, and the closes that ask for a trade. */
  edges() { const found = span(this.ahead.bars); return { ...found, ...triggersOf(found) }; }
}

/** The finished trades of the year that was read until `to`, and those that ended since. */
export const together = ({ trades, to }, state) => [...trades, ...state.trades.filter((t) => t.exitTime > to)];
