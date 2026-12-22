import { CANDLE_MS, STRENGTH as K } from "./config.js";

function ema(values, length) {
  const k = 2 / (length + 1);
  return values.reduce((x, v) => v * k + x * (1 - k));
}

/** RSI over one window: a plain average first, then smoothing. */
function windowRsi(candles, i) {
  const n = K.rsiLength;
  let gain = 0, loss = 0;
  for (let k = i - K.rsiWindow + 2, step = 1; k <= i; k++, step++) {
    const d = candles[k].c - candles[k - 1].c, up = Math.max(d, 0), down = Math.max(-d, 0);
    if (step <= n) { gain += up / n; loss += down / n; continue; }
    gain = (gain * (n - 1) + up) / n;
    loss = (loss * (n - 1) + down) / n;
  }
  return loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
}

/** Closes of the last `count` finished blocks of `size` candles, aligned to UTC, and the index of the last one's final candle. */
function blocks(candles, i, size, count) {
  let end = i;
  while ((candles[end].t + CANDLE_MS) % (size * CANDLE_MS)) end--;
  return { end, closes: Array.from({ length: count }, (_, k) => candles[end - (count - 1 - k) * size].c) };
}

/** The sign of a coin's move over the last 15 minutes: the eighth vote of the other coin. */
export function quarterMove(candles, i = candles.length - 1) {
  return i >= 3 ? Math.sign(candles[i].c - candles[i - 3].c) : 0;
}

/**
 * Eight of the direction votes of the user's other site (its 30-minute set) from OKX 5-minute candles; +1 up, -1 down, 0 none.
 * The ninth one, taker buying, is not in OKX candles. Null when there is too little history.
 */
export function directionVotes(candles, i, sibling) {
  if (i < K.minimum) return null;
  const { c } = candles[i], change = (k) => c / candles[i - k].c - 1;
  let squares = 0, pv = 0, volume = 0;
  for (let k = i - K.dayWindow + 1; k <= i; k++) {
    const x = candles[k];
    squares += Math.log(x.c / candles[k - 1].c) ** 2;
    pv += (x.h + x.l + x.c) / 3 * x.v;
    volume += x.v;
  }
  const quiet = K.momentum * Math.sqrt(squares / K.dayWindow * 6);
  const quarter = blocks(candles, i, 3, K.quarterCloses), hour = blocks(candles, i, 12, K.hourCloses);
  const rsi = windowRsi(candles, i), last = candles.slice(quarter.end - 2, quarter.end + 1);
  const high = Math.max(...last.map((x) => x.h)), low = Math.min(...last.map((x) => x.l)), close = last[2].c;
  const place = high > low ? (2 * close - low - high) / (high - low) : 0;
  return {
    momentum: Math.abs(change(6)) > quiet ? Math.sign(change(6)) : 0,
    short: Math.sign(change(1)) === Math.sign(change(3)) ? Math.sign(change(1)) : 0,
    trend: Math.sign(c - ema(quarter.closes, 21)),
    hour: Math.sign(ema(hour.closes, 9) - ema(hour.closes, 21)),
    rsi: rsi < 30 ? 1 : rsi > 70 ? -1 : 0,
    vwap: Math.sign(c - pv / volume),
    pressure: place > K.pressure ? 1 : place < -K.pressure ? -1 : 0,
    sibling,
  };
}

/** How far the other site's votes lean WITH the push. The signal goes against it, so a high number means a stretched move. */
export function strengthOf(candles, i, push, sibling) {
  const votes = directionVotes(candles, i, sibling);
  if (!votes) return null;
  const score = push * Object.values(votes).reduce((sum, v) => sum + v, 0);
  return { votes, score, strong: score >= K.strongFrom };
}
