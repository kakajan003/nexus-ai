// "En Dip": a new low that comes with less selling than the low before it, then a green candle. LONG at its close. The fall has to be 8%, or 4% when positions were wiped out on the way down. Frozen like the other rules of this site.
export const RULE = Object.freeze({
  version: "dip-3.0", barMs: 300000, window: 50, near: 4, before: 40, apart: 5, fall: 0.08, stronger: 5, weak: 35, period: 14,
  back: 0.25, stop: 0.1, least: 0.003, hold: 100, warm: 200, fee: 0.00055,
  // Liquidation: the open interest is 2% or more below its highest value of the last hour (12 rows of five minutes).
  wiped: 0.02, wipedFall: 0.04, wipedBack: 0.5, hour: 12,
});

/** `bars` are the last 50 with their RSI; `gain` and `loss` are the running averages behind it; `used` is the low that has had its signal. */
export const freshState = () => ({ bars: [], count: 0, gain: 0, loss: 0, used: null, position: null, trades: [] });

/** Wilder's RSI after one more close: { gain, loss, rsi }. The first 14 changes are averaged plainly. */
export function strength({ bars, count, gain, loss }, close) {
  if (!count) return { gain, loss, rsi: NaN };
  const move = close - bars.at(-1).c, n = Math.min(count, RULE.period), mix = (old, x) => (count <= RULE.period ? old + x / RULE.period : (old * (n - 1) + x) / n);
  const up = mix(gain, Math.max(move, 0)), down = mix(loss, Math.max(-move, 0));
  return { gain: up, loss: down, rsi: count < RULE.period ? NaN : 100 - 100 / (1 + up / down) };
}

/** The place of the lowest low in [from, to], the oldest one if several are equal. */
function lowest(bars, from, to) {
  let at = from;
  for (let i = from + 1; i <= to; i++) if (bars[i].l < bars[at].l) at = i;
  return at;
}

export const highOf = (bars) => bars.reduce((high, b) => Math.max(high, b.h), 0);

/** The dip that the last candle confirms, or null: { low, lowTime, high, fall }. */
function dipOf({ bars, count, used }) {
  const last = bars.length - 1, bar = bars[last];
  if (count <= RULE.warm || !(bar.c > bar.o)) return null;
  const at = lowest(bars, last - RULE.near + 1, last), { l: low, rsi, t: lowTime } = bars[at];
  if (lowTime === used || bars.some((b) => b.l < low)) return null;
  const old = bars[lowest(bars, at - RULE.before, at - RULE.apart)], high = highOf(bars), fall = (high - low) / high;
  return low < old.l && old.rsi <= RULE.weak && rsi >= old.rsi + RULE.stronger && fall >= 0.02 ? { low, lowTime, high, fall } : null;
}

/** Takes one closed candle into the last 50 and the RSI. */
function take(state, { t, o, h, l, c }) {
  const { rsi, gain, loss } = strength(state, c);
  Object.assign(state, { gain, loss, count: state.count + 1 });
  state.bars.push({ t, o, h, l, c, rsi });
  if (state.bars.length > RULE.window) state.bars.shift();
}

/** The state as it would be after these candles, without its trades. The given one stays as it is. */
export function ahead(state, bars) {
  const next = { ...state, bars: [...state.bars] };
  for (const bar of bars) take(next, bar);
  return next;
}

/** Does the signal of this candle hang on the open interest? */
export const asks = (state, bar) => (dipOf(ahead(state, [bar]))?.fall ?? 0) >= RULE.wipedFall;

/** The share of the open interest that is gone at `time`, seen from the highest value of the hour before. `rows` maps times to contracts; a missing last row is replaced by one of the two before it. Null when too little is known. */
export function wipeOf(rows, time) {
  const hour = Array.from({ length: RULE.hour + 1 }, (_, k) => rows.get(time - k * RULE.barMs) ?? 0), last = hour.slice(0, 3).find((x) => x > 0), known = hour.filter((x) => x > 0);
  return last && known.length >= 9 ? 1 - last / Math.max(...known) : null;
}

/** The price a trade ends at within this candle, or null. When both ends were touched the stop counts. */
export function exitOf({ goal, stop }, { o, h, l }) {
  if (o <= stop || o >= goal) return o;
  return l <= stop ? stop : h >= goal ? goal : null;
}

/** One closed candle, without a hole after the one before it. `wipeAt(time)` is asked only when there is a dip. Returns what happened: { closed, opened }. */
export function feed(state, bar, wipeAt = () => null) {
  const time = bar.t + RULE.barMs, happened = { closed: null, opened: null }, { position } = state;
  let late = false;
  take(state, bar);
  if (position) {
    const price = exitOf(position, bar);
    late = price === null && time >= position.lastTime;
    if (price !== null || late) {
      happened.closed = { ...position, exit: price ?? bar.c, exitTime: time, how: late ? "time" : price >= position.goal ? "goal" : "stop" };
      state.trades.push(happened.closed);
      state.position = null;
    }
  }
  const dip = dipOf(state);
  if (!dip) return happened;
  // A low speaks once, whether it leads to a trade or not.
  state.used = dip.lowTime;
  const { low, high, fall } = dip, wipe = wipeAt(time), wiped = wipe !== null && wipe >= RULE.wiped && fall >= RULE.wipedFall, goal = low + (wiped ? RULE.wipedBack : RULE.back) * (high - low);
  if ((wiped || fall >= RULE.fall) && !state.position && !late && goal > bar.c * (1 + RULE.least)) {
    state.position = happened.opened = { time, entry: bar.c, low, fall, wipe, wiped, goal, stop: low * (1 - RULE.stop), lastTime: time + RULE.hold * RULE.barMs };
  }
  return happened;
}

/** Result of a trade at price `at`, both fees taken off, without funding. */
export const netOf = ({ entry }, at) => (1 - RULE.fee) ** 2 * (at / entry) - 1;
