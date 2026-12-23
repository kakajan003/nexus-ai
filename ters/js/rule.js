// "Ters İşlem": ETH against a move of 7.3% within two hours, with a goal and a stop. Frozen like the other rules of this site.
export const RULE = Object.freeze({ version: "ters-1.0", barMs: 60000, back: 120, move: 0.073, goal: 0.042, stop: 0.15, fee: 0.00055 });

export const LONG = 1, SHORT = -1;
export const freshState = () => ({ bars: [], beyond: null, position: null, trades: [] });

/** Highest and lowest price of these candles. */
export function span(bars) {
  let high = -Infinity, low = Infinity;
  for (const { h, l } of bars) { if (h > high) high = h; if (l < low) low = l; }
  return { high, low };
}

/** The closes from which on a candle asks for a trade, for the prices of the last two hours. */
export const triggersOf = ({ high, low }, { move } = RULE) => ({ above: low * (1 + move), below: high * (1 - move) });
export const goalOf = ({ side, entry }, { goal } = RULE) => entry * (1 + side * goal);
export const stopOf = ({ side, entry }, { stop } = RULE) => entry * (1 - side * stop);

/** Takes a closed candle into the window, which begins anew after a hole. Returns the side it asks for, or 0. A move asks once: the price has to come back inside before the next one counts. */
function look(state, bar, rule) {
  const { bars } = state;
  if (bars.length && bar.t !== bars.at(-1).t + rule.barMs) { bars.length = 0; state.beyond = null; }
  bars.push(bar);
  if (bars.length > rule.back) bars.shift();
  if (bars.length < rule.back) return 0;
  const { beyond } = state;
  const { above, below } = triggersOf(span(bars), rule), up = bar.c >= above, down = bar.c <= below;
  state.beyond = { up, down };
  const rose = up && beyond !== null && !beyond.up, fell = down && beyond !== null && !beyond.down;
  // A price beyond both ends at once has no direction to go against.
  return rose === fell ? 0 : rose ? SHORT : LONG;
}

/** The price at which a candle ends a trade, or null. If it touched both, the stop counts. */
export function touched(trade, { h, l }, rule = RULE) {
  const { side } = trade, stop = stopOf(trade, rule), goal = goalOf(trade, rule);
  if (side > 0 ? l <= stop : h >= stop) return { exit: stop, reason: "stop" };
  return (side > 0 ? h >= goal : l <= goal) ? { exit: goal, reason: "goal" } : null;
}

/** One closed candle. One trade at a time; the candle that ends one may begin the next. */
export function feed(state, bar, rule = RULE) {
  const time = bar.t + rule.barMs, end = state.position && touched(state.position, bar, rule);
  if (end) { state.trades.push({ ...state.position, ...end, exitTime: time }); state.position = null; }
  const side = look(state, bar, rule);
  if (side && !state.position) state.position = { side, time, entry: bar.c };
}

/** Result of a trade at price `at`, both fees taken off, without funding. */
export const netOf = ({ side, entry }, at) => (1 - RULE.fee) ** 2 * (1 + side * (at / entry - 1)) - 1;
