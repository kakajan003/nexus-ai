// Short ETH trades: USDT.D moves suddenly within one hour, and the direction of this page says the same. Frozen like the other rules of this site.
import { RULE } from "./rule.js";

export const QUICK = Object.freeze({ version: "kisa-1.0", bars: 12, normal: 288, times: 4.5, goal: 0.05, stop: 0.02, hold: 144, lateMs: 1800000 });

const { barMs } = RULE;
/** 1380 candles before the newest 4-hour close: more would need the slow history of OKX. The list begins late enough for a trade that was open at the start to be over. */
export const DEPTH = 1380;
export const LISTED_MS = 3 * 86400000;

export const freshState = () => ({ logs: [], open: null, trades: [] });

/** The move of USDT.D in the last hour, measured in normal hours of the last day; below zero when it fell. `logs` are logarithms of its closes. */
export function moveOf(logs, { bars, normal } = QUICK) {
  const last = logs.length - 1;
  if (last < normal) return 0;
  let squares = 0;
  for (let i = last - normal + 1; i <= last; i++) squares += (logs[i] - logs[i - 1]) ** 2;
  return squares ? (logs[last] - logs[last - bars]) / Math.sqrt(squares / normal * bars) : 0;
}

/** 1 for a LONG, -1 for a SHORT, 0 for nothing. USDT.D falls when money goes into coins, so ETH goes the other way. */
export const signalOf = (move, side, { times } = QUICK) => (Math.abs(move) > times && side === -Math.sign(move) ? side : 0);

export const goalOf = ({ side, entry }, { goal } = QUICK) => entry * (1 + side * goal);
export const stopOf = ({ side, entry }, { stop } = QUICK) => entry * (1 - side * stop);
export const endOf = ({ time }, { hold } = QUICK) => time + hold * barMs;

/** The price at which a candle ends a trade, or null. If it touched both, the stop counts. */
export function touched(trade, { h, l }, rule = QUICK) {
  const { side } = trade, stop = stopOf(trade, rule), goal = goalOf(trade, rule);
  if (side > 0 ? l <= stop : h >= stop) return { exit: stop, reason: "stop" };
  return (side > 0 ? h >= goal : l <= goal) ? { exit: goal, reason: "goal" } : null;
}

/** One finished 5-minute candle: { t, share, h, l, c } with the prices of ETH, and the direction of the page after it. One trade at a time. */
export function feed(state, { t, share, h, l, c }, side, rule = QUICK) {
  const time = t + barMs, { open } = state;
  state.logs.push(Math.log(share));
  if (state.logs.length > rule.normal + 1) state.logs.shift();
  if (open) {
    const end = touched(open, { h, l }, rule) ?? (time >= endOf(open, rule) ? { exit: c, reason: "time" } : null);
    if (end) { state.trades.push({ ...open, ...end, exitTime: time }); state.open = null; }
    return;
  }
  const found = signalOf(moveOf(state.logs, rule), side, rule);
  if (found) state.open = { side: found, time, entry: c };
}

/** The short trades of the page. They go on from the candles that `market` has read, and need its direction for the days before. */
export class Quick {
  constructor(market) { Object.assign(this, { market, state: null, fed: 0 }); }

  /** Reads the last days, and goes through them once the direction of all of them is known. */
  async load(now) {
    if (this.state) return;
    const { market } = this, from = market.start - DEPTH * barMs, lists = await market.bars(from, market.start, now), state = freshState();
    if (market.known > from) return;
    for (let i = 0; i < DEPTH; i++) this.step(state, market.closeOf(lists, i));
    Object.assign(this, { state, fed: 0 });
    this.advance();
  }

  step(state, bar) { feed(state, bar, this.market.sideAt(bar.t + barMs)); }

  /** Follows the closes that the market has read since. */
  advance() {
    if (!this.state) return;
    for (const { closes } = this.market; this.fed < closes.length; this.fed++) this.step(this.state, closes[this.fed]);
  }

  /** What the open candle would do: the move of USDT.D until now, the signal if it closed here, and the end of a trade it has already touched. */
  ahead() {
    const { state: { logs, open }, market } = this, { live } = market, side = market.closing(), move = moveOf([...logs.slice(-QUICK.normal), Math.log(live.share)]);
    return { move, side, signal: signalOf(move, side), end: open && touched(open, live) };
  }
}
