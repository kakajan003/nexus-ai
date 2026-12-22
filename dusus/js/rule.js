// "Sert Düşüş": LONG after a fall of 3% within 15 minutes, out 60 minutes later. Frozen like the other rules of this site.
export const RULE = Object.freeze({ version: "dusus-1.0", barMs: 60000, back: 15, fall: 0.03, hold: 60, fee: 0.00055 });

export const freshState = () => ({ bars: [], position: null, trades: [] });

/** Change of `price` against the close `back` candles before the one that is `ahead` of the last closed candle. Null while there are too few candles. */
export function change(bars, price, ahead = 0, rule = RULE) {
  const before = bars.at(ahead - rule.back - 1);
  return before ? price / before.c - 1 : null;
}

/** One closed candle, without a hole after the one before it. Returns what happened: { closed, opened }. */
export function feed(state, bar, rule = RULE) {
  const time = bar.t + rule.barMs, happened = { closed: null, opened: null }, { bars, position } = state;
  bars.push(bar);
  if (bars.length > rule.back + 1) bars.shift();
  if (position && time >= position.exitTime) {
    happened.closed = { ...position, exit: bar.c };
    state.trades.push(happened.closed);
    state.position = null;
  }
  const move = change(bars, bar.c, 0, rule);
  // A candle without any movement is a market that stands still, not a price somebody could buy at.
  if (!state.position && move !== null && move <= -rule.fall && bar.h !== bar.l) {
    state.position = happened.opened = { time, entry: bar.c, move, exitTime: time + rule.hold * rule.barMs };
  }
  return happened;
}

/** Result of a trade at price `at`, both fees taken off, without funding. */
export const netOf = ({ entry }, at) => (1 - RULE.fee) ** 2 * (at / entry) - 1;
