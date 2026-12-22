// The trend rule. Hourly candles give the levels, the close of every 5-minute candle decides. Frozen like the other rules of this site.
export const RULE = Object.freeze({ version: "trend-1.0", barMs: 300000, hourMs: 3600000, dayMs: 86400000, enter: 120, leave: 60, days: 20, fee: 0.00055, lateMs: 14400000 });

/** Hours that must lie before the first decision, whatever the hour of the day. */
export const WARM_UP = (RULE.days + 1) * 24;

/**
 * Levels for the hour `hours[i]`, all from hours that ended before it began: the highest and lowest price of the last 5 days (`top`, `bottom`)
 * and of the last 2.5 days (`high`, `low`), and the mean close of the last 20 finished UTC days. Null while there is too little history.
 */
export function levelsAt(hours, i, t = hours[i].t) {
  const intoDay = (t % RULE.dayMs) / RULE.hourMs, first = i - intoDay - 1 - (RULE.days - 1) * 24;
  if (i < RULE.enter || first < 0) return null;
  const lv = { top: -Infinity, bottom: Infinity, high: -Infinity, low: Infinity, mean: 0 };
  for (let k = i - RULE.enter; k < i; k++) {
    const { h, l } = hours[k];
    lv.top = Math.max(lv.top, h);
    lv.bottom = Math.min(lv.bottom, l);
    if (k >= i - RULE.leave) { lv.high = Math.max(lv.high, h); lv.low = Math.min(lv.low, l); }
  }
  for (let k = 0; k < RULE.days; k++) lv.mean += hours[first + k * 24].c / RULE.days;
  return lv;
}

/** The prices beyond which a 5-minute close acts: the way out of an open trade, or the two ways in. */
export function triggers(position, lv) {
  if (position) return position.side === "LONG" ? { below: lv.low, above: null } : { below: null, above: lv.high };
  return { above: Math.max(lv.top, lv.mean), below: Math.min(lv.bottom, lv.mean) };
}

/** Whether a candle that reached `h` and `l` can hold a close that acts. If not, its 5-minute candles need not be read. */
export function canAct(position, { h, l }, lv) {
  const { above, below } = triggers(position, lv);
  return (above !== null && h > above) || (below !== null && l < below);
}

/** One closed 5-minute candle. `state` is { position, trades }; returns what happened: { closed, opened }. */
export function step(state, bar, lv) {
  const time = bar.t + RULE.barMs, happened = { closed: null, opened: null };
  let { above, below } = triggers(state.position, lv);
  if (state.position && ((above !== null && bar.c > above) || (below !== null && bar.c < below))) {
    happened.closed = { ...state.position, exit: bar.c, exitTime: time };
    state.trades.push(happened.closed);
    state.position = null;
    ({ above, below } = triggers(null, lv));
  }
  if (!state.position && (bar.c > above || bar.c < below)) {
    state.position = happened.opened = { side: bar.c > above ? "LONG" : "SHORT", time, entry: bar.c };
  }
  return happened;
}

/** Result of a trade at price `at`, both fees taken off, without funding. */
export const netOf = ({ side, entry }, at) => (1 - RULE.fee) ** 2 * (1 + (side === "LONG" ? 1 : -1) * (at / entry - 1)) - 1;
