// One coin: its last candles, its open interest, its open trade, and the finished trades of the last 30 days.
import { Interest } from "./interest.js";
import { RULE, ahead, asks, exitOf, feed, freshState, highOf, wipeOf } from "./rule.js";

/** Fifty hours are read at the start: the RSI needs 200 candles to settle, and a trade that is open now may be 100 candles old. */
export const DEPTH = 600;
/** So long a dip waits for the open interest of its candle, from when the page sees it. After that the row before it has to do. */
export const WAIT_MS = 120000;
const BAR = RULE.barMs, HOUR = 12 * BAR, DAY = 24 * HOUR, SPAN = 480 * BAR;

export class Track {
  /** `read(coin, bar, ms, from, to, now)` gives the candles that begin in [from, to), oldest first. */
  constructor(coin, read, interest = new Interest(coin)) {
    Object.assign(this, { coin, read, interest, state: freshState(), next: null, blind: false, waiting: null, price: null, fall: null, rsi: null, wipe: null, touched: null, heardAt: null });
  }

  /** Has this candle to wait? Keeps since when. */
  waits(bar, now) {
    const { last } = this.interest, time = bar.t + BAR;
    if (last === null || last >= time || !asks(this.state, bar)) return false;
    if (this.waiting?.time !== time) this.waiting = { time, since: now };
    return now - this.waiting.since < WAIT_MS;
  }

  /** Reads what is new up to `now`. A request for candles that fails leaves the coin as it was. */
  async update(now) {
    const start = now - now % BAR;
    const [bars] = await Promise.all([this.read(this.coin, "5m", BAR, this.next ?? start - DEPTH * BAR, start + BAR, now), this.interest.update(start, now, this.waiting !== null)]);
    if (this.blind && this.interest.last !== null) {
      // The open interest came after the start: the coin is read once more, now with it.
      Object.assign(this, { state: freshState(), next: null, blind: false });
      return this.update(now);
    }
    const left = [];
    for (const { closed, ...bar } of bars) {
      if (left.length || !closed || this.waits(bar, now)) { left.push(bar); continue; }
      this.waiting = null;
      feed(this.state, bar, (time) => wipeOf(this.interest.rows, time));
      this.next = bar.t + BAR;
    }
    if (!this.next) throw new Error("No closed candle yet");
    this.blind = this.interest.last === null;
    const { bars: kept } = ahead(this.state, left), { position } = this.state, { c, rsi } = kept.at(-1);
    this.price = c;
    this.rsi = rsi;
    this.fall = 1 - c / highOf(kept);
    this.wipe = wipeOf(this.interest.rows, start);
    // The candle that still runs already tells that the trade has reached one of its ends.
    this.touched = position ? left.map((bar) => exitOf(position, bar)).find((x) => x !== null) ?? null : null;
    this.heardAt = now;
  }
}

/** The open interest around these times, in few requests. */
async function interestAt(coin, times, now, read) {
  const spans = [], rows = new Map();
  for (const t of times.filter((x) => x - 2 * HOUR > now - 30 * DAY)) {
    const last = spans.at(-1);
    if (last && t - last.from <= SPAN) last.to = t; else spans.push({ from: t - HOUR, to: t });
  }
  for (const { from, to } of spans) for (const [t, x] of await read(coin, from, to)) rows.set(t, x);
  return rows;
}

/** The trades of the last 30 days. Five-minute candles are read only around hours with a low 4% below a high of the five hours before; nowhere else can a signal be. Without `readInterest` only the falls of 8% count. */
export async function monthOf(coin, now, read, readInterest = null) {
  const end = now - now % HOUR, hours = await read(coin, "1H", HOUR, end - 30 * DAY, end, now), spans = [];
  hours.forEach(({ t, l }, i) => {
    if (l > (1 - (readInterest ? RULE.wipedFall : RULE.fall)) * highOf(hours.slice(Math.max(0, i - 5), i + 2))) return;
    const from = t - (RULE.warm + RULE.window) * BAR, to = Math.min(t + HOUR + (RULE.near + RULE.hold) * BAR, end), last = spans.at(-1);
    if (last && from <= last.to) last.to = to; else spans.push({ from, to });
  });
  const trades = [];
  for (const { from, to } of spans) {
    const bars = await read(coin, "5m", BAR, from, to, now), times = [], first = freshState(), state = freshState();
    for (const bar of bars) { if (asks(first, bar)) times.push(bar.t + BAR); feed(first, bar); }
    const rows = readInterest ? await interestAt(coin, times, now, readInterest) : new Map();
    for (const bar of bars) feed(state, bar, (time) => wipeOf(rows, time));
    trades.push(...state.trades);
  }
  return trades;
}

/** Finished trades of the month and those seen live since, each once. */
export function together(month, { trades, position }) {
  const seen = position ? [...trades, position] : trades;
  return [...month.filter((m) => !seen.some((t) => t.time < m.exitTime && m.time < (t.exitTime ?? t.lastTime))), ...trades];
}
