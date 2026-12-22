// "2 Mum Kırılım HA" with the liquidity filter: ETH, 15 minutes. A signal places an order at the level it broke; the trade begins when the price comes back to it.
// It ends at the first touch of its target, or at the close of bar 100 after its entry. A state machine fed with one closed candle at a time.
export const RULE = Object.freeze({
  version: "iki-mum-3.0", barMs: 900000, pivot: 3, multiplier: 2, window: 96, reach: 0.03, limit: 100, fee: 0.00055, maker: 0.0002, capital: 1000,
});
const { pivot: P, window: W } = RULE;
// The liquidity window looks back 96 bars, and a swing at its edge needs 3 more on its left.
const KEEP = W + P + 1;

/** `t` is the open time of the last bar; everything else is what the next bar needs. Plain data, so it can be stored. */
export const freshState = () => ({ bars: [], pivotHigh: null, pivotLow: null, up: null, down: null, order: null, position: null });

/** Strictly beyond the 3 bars on each side. */
const extreme = (bars, p, value) => {
  if (p < P || p + P >= bars.length) return false;
  for (let k = p - P; k <= p + P; k++) if (k !== p && value(bars[k]) >= value(bars[p])) return false;
  return true;
};

export const isPivotHigh = (bars, p) => extreme(bars, p, (x) => x.ha.h);
export const isPivotLow = (bars, p) => extreme(bars, p, (x) => -x.ha.l);

/** Untaken swing highs above and swing lows below the close of the last bar, within 3%, over 24 hours. Real candles. */
export function liquidity(bars) {
  const i = bars.length - 1, { c } = bars[i];
  let above = 0, below = 0, high = -Infinity, low = Infinity;
  for (let p = i; p >= Math.max(0, i - W); p--) {
    const b = bars[p];
    if (p <= i - P) {
      if (b.h > c && b.h <= c * (1 + RULE.reach) && high < b.h && extreme(bars, p, (x) => x.h)) above++;
      if (b.l < c && b.l >= c * (1 - RULE.reach) && low > b.l && extreme(bars, p, (x) => -x.l)) below++;
    }
    high = Math.max(high, b.h);
    low = Math.min(low, b.l);
  }
  return { above, below, vote: Math.sign(above - below) };
}

export function heikinAshi(bar, previous) {
  const c = (bar.o + bar.h + bar.l + bar.c) / 4, o = previous ? (previous.o + previous.c) / 2 : (bar.o + bar.c) / 2;
  return { o, h: Math.max(bar.h, o, c), l: Math.min(bar.l, o, c), c };
}

export function netOf(side, entry, exit) {
  return (1 - RULE.fee) ** 2 * (1 + (side === "LONG" ? 1 : -1) * (exit - entry) / entry) - 1;
}

/** Where the target order fills on this bar, or null. */
export function fillOf({ side, target }, bar) {
  if (side === "LONG") return bar.o >= target ? bar.o : bar.h >= target ? target : null;
  return bar.o <= target ? bar.o : bar.l <= target ? target : null;
}

/** Where the waiting order fills on this bar, or null: LONG waits below the price, SHORT above it. */
export function entryOf({ side, level }, bar) {
  if (side === "LONG") return bar.o <= level ? bar.o : bar.l <= level ? level : null;
  return bar.o >= level ? bar.o : bar.h >= level ? level : null;
}

/** The trade that an order becomes on the bar that reaches it. Its target counts from the next bar on: inside one bar the order of the two is unknown. */
export function opened({ side, target, level, above, below, time }, bar, entry) {
  return { side, time: bar.t, entry, target, level, above, below, signalTime: time, worst: adverse({ side, entry }, bar) };
}

/** How far a bar went against the position, as a share of the entry; 0 or less. */
export function adverse({ side, entry }, bar) {
  return Math.min(0, side === "LONG" ? bar.l / entry - 1 : 1 - bar.h / entry);
}

/** Open time of the last bar that a trade, or an order counted from its signal, may see. */
export const lastBar = ({ time }) => time + RULE.limit * RULE.barMs;

/** The trade after its last bar: filled at the target, or closed at the end of the bar when `price` is null. */
export function closed(position, bar, price) {
  const exit = price ?? bar.c;
  return { ...position, exitTime: bar.t, exit, hit: price !== null, net: netOf(position.side, position.entry, exit) };
}

/** Feeds one closed bar { t, o, h, l, c } in the order of the document. Changes `state`; returns { exit, entry, dropped, signal }, each null when nothing happened. `dropped` is an order that ended without a trade. */
export function step(state, bar, mayEnter = true) {
  const { bars } = state, last = bars.at(-1);
  if (last && bar.t !== last.t + RULE.barMs) throw new Error(`Candle ${bar.t} does not follow ${last.t}`);
  const ha = heikinAshi(bar, last?.ha);
  bars.push({ ...bar, ha });
  if (bars.length > KEEP) bars.shift();
  const i = bars.length - 1;
  let exit = null, entry = null, dropped = null, signal = null;

  if (state.position) {
    const price = fillOf(state.position, bar);
    state.position.worst = Math.min(state.position.worst, adverse(state.position, bar));
    if (price !== null || bar.t >= lastBar(state.position)) {
      exit = closed(state.position, bar, price);
      state.position = null;
    }
  } else if (state.order) {
    const price = entryOf(state.order, bar);
    if (price !== null) {
      entry = state.position = opened(state.order, bar, price);
      state.order = null;
    } else if (fillOf(state.order, bar) !== null || bar.t >= lastBar(state.order)) {
      dropped = { ...state.order, late: fillOf(state.order, bar) === null };
      state.order = null;
    }
  }

  const { up, down } = state;
  const long = up && ha.c > ha.o && ha.c > up.high, short = down && ha.c < ha.o && ha.c < down.low;
  if (long || short) {
    const side = long ? "LONG" : "SHORT", first = long ? up : down, pools = liquidity(bars);
    const target = long ? ha.h + RULE.multiplier * (up.high - up.open) : ha.l - RULE.multiplier * (down.open - down.low);
    const passes = pools.vote === (long ? 1 : -1);
    signal = { side, time: bar.t, close: bar.c, target, level: first.level, ...pools, passes, ordered: passes && mayEnter && !state.position };
    // A newer signal takes the place of an order that still waits.
    if (signal.ordered) state.order = { side, time: bar.t, target, level: first.level, above: pools.above, below: pools.below };
  }
  state.up = state.down = null;

  const j = i - P, body = bars[j]?.ha;
  if (isPivotHigh(bars, j)) state.pivotHigh = Math.max(body.o, body.c);
  if (isPivotLow(bars, j)) state.pivotLow = Math.min(body.o, body.c);

  // A level is used up by the first close beyond it, also when that candle has the wrong colour.
  if (state.pivotHigh !== null && ha.c > state.pivotHigh) {
    if (ha.c > ha.o) state.up = { level: state.pivotHigh, open: ha.o, high: ha.h };
    state.pivotHigh = null;
  }
  if (state.pivotLow !== null && ha.c < state.pivotLow) {
    if (ha.c < ha.o) state.down = { level: state.pivotLow, open: ha.o, low: ha.l };
    state.pivotLow = null;
  }
  return { exit, entry, dropped, signal };
}
