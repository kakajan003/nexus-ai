import { ARRIVAL, HORIZONS, RULE as R } from "./config.js";

const smooth = (previous, value) => previous + (value - previous) / R.smoothing;

function median(values) {
  const s = Float64Array.from(values).sort();
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function highest(candles, from, to) {
  let x = -Infinity;
  for (let k = from; k <= to; k++) if (candles[k].h > x) x = candles[k].h;
  return x;
}

function lowest(candles, from, to) {
  let x = Infinity;
  for (let k = from; k <= to; k++) if (candles[k].l < x) x = candles[k].l;
  return x;
}

/**
 * Closed 5-minute candles of one coin, oldest first. Unknown values are NaN, which fails every comparison.
 * Window values are computed only from index `from` on, because the medians are too slow to repeat live.
 */
export function computeSeries(candles, from = 0) {
  const n = candles.length;
  const make = () => new Float64Array(n).fill(NaN);
  const s = {
    candles, atr: make(), rsi: make(), ma: make(), sd: make(), vwap: make(), z: make(), pos: make(),
    rv: make(), levelUp: make(), levelDn: make(), vola: make(), volRatio: make(),
  };
  let gain = 0, loss = 0, day = null, pv = 0, vol = 0;
  for (let i = 0; i < n; i++) {
    const { t, o, h, l, c, v } = candles[i];
    const prev = i ? candles[i - 1].c : 0;
    if (i === 0) {
      s.atr[0] = h - l;
    } else {
      s.atr[i] = smooth(s.atr[i - 1], Math.max(h - l, Math.abs(h - prev), Math.abs(l - prev)));
      const d = c - prev, up = Math.max(d, 0), down = Math.max(-d, 0);
      gain = i === 1 ? up : smooth(gain, up);
      loss = i === 1 ? down : smooth(loss, down);
      s.rsi[i] = 100 - 100 / (1 + gain / loss);
    }

    const today = Math.floor(t / 86400000);
    if (today !== day) { day = today; pv = 0; vol = 0; }
    pv += (h + l + c) / 3 * v;
    vol += v;
    s.vwap[i] = pv / vol;
    s.z[i] = (c - s.vwap[i]) / s.atr[i];
    s.vola[i] = s.atr[i] / c;
    if (i < from) continue;

    if (i >= R.bollWindow - 1) {
      let sum = 0, squares = 0;
      for (let k = i - R.bollWindow + 1; k <= i; k++) sum += candles[k].c;
      const mean = sum / R.bollWindow;
      for (let k = i - R.bollWindow + 1; k <= i; k++) squares += (candles[k].c - mean) ** 2;
      s.ma[i] = mean;
      s.sd[i] = Math.sqrt(squares / (R.bollWindow - 1));
    }
    if (i >= R.volumeWindow) {
      let sum = 0;
      for (let k = i - R.volumeWindow; k < i; k++) sum += candles[k].v;
      s.rv[i] = v / (sum / R.volumeWindow);
    }
    if (i >= R.levelWindow) {
      s.levelUp[i] = highest(candles, i - R.levelWindow, i - 1);
      s.levelDn[i] = lowest(candles, i - R.levelWindow, i - 1);
    }
    if (i >= R.rangeWindow - 1) {
      const top = highest(candles, i - R.rangeWindow + 1, i);
      const bottom = lowest(candles, i - R.rangeWindow + 1, i);
      s.pos[i] = (c - bottom) / (top - bottom);
    }
    if (i >= R.volaMinimum) {
      s.volRatio[i] = s.vola[i] / median(s.vola.subarray(Math.max(0, i - R.volaWindow), i));
    }
  }
  return s;
}

const vote = (long, short) => (long ? 1 : short ? -1 : 0);

/** Everything the rule knows about candle i. `side` is null when there is no break. */
export function evaluateAt(series, i) {
  const { candles } = series;
  const { t, o, c } = candles[i];
  const values = {};
  for (const key of ["atr", "rsi", "ma", "sd", "vwap", "z", "pos", "rv", "levelUp", "levelDn", "vola", "volRatio"]) {
    values[key] = series[key][i];
  }
  const { rsi, ma, sd, z, pos, rv, levelUp, levelDn, volRatio } = values;
  const votes = {
    vRsi: vote(rsi < R.rsiLow, rsi > R.rsiHigh),
    vBoll: vote(c < ma - R.bollWidth * sd, c > ma + R.bollWidth * sd),
    vVwap: vote(z < -R.vwapDistance, z > R.vwapDistance),
    vRange: vote(pos < R.rangeLow, pos > R.rangeHigh),
    vVol: vote(rv > R.volumeRatio && c < o, rv > R.volumeRatio && c > o),
  };
  const push = c > levelUp && o <= levelUp ? 1 : c < levelDn && o >= levelDn ? -1 : 0;
  const base = { i, openTime: t, close: c, values, votes, push };
  if (!push) {
    return { ...base, side: null, level: null, atrPrev: null, ext: null, net: null, run: null, conditions: null, valid: false };
  }

  const m = measure(series, i, push, values, votes);
  return { ...base, ...m, side: push > 0 ? "SHORT" : "LONG", valid: Object.values(m.conditions).every(Boolean) };
}

function measure(series, i, push, values, votes) {
  const { candles } = series;
  const level = push > 0 ? values.levelUp : values.levelDn;
  const atrPrev = series.atr[i - 1];
  const ext = push * (candles[i].c - level) / atrPrev;
  let net = 0;
  for (const key in votes) net -= push * votes[key];
  let run = 0;
  for (let k = i - 1; k >= Math.max(0, i - R.runWindow); k--) {
    if (Math.sign(candles[k].c - candles[k].o) === push) run++;
  }
  const conditions = {
    ext: ext >= R.minExt,
    volRatio: values.volRatio < R.maxVolRatio,
    net: net >= R.minNet,
    run: run >= R.minRun,
  };
  return { level, atrPrev, ext, net, run, conditions };
}

/** The same numbers for a level that is not broken yet. For display only: it never carries `valid`. */
export function measureToward(series, i, push) {
  const { values, votes } = evaluateAt(series, i);
  return { push, values, votes, ...measure(series, i, push, values, votes) };
}

export function evaluateLast(candles) {
  return candles.length ? evaluateAt(computeSeries(candles, candles.length - 1), candles.length - 1) : null;
}

export function evaluateProvisional(closedCandles, formingCandle) {
  return evaluateLast([...closedCandles, formingCandle]);
}

/** Percent chances for a level `distance` ATR away; null when the price is already beyond it. */
export function arrivalOdds(distance, horizon) {
  const h = HORIZONS.indexOf(horizon);
  if (h < 0 || !(distance >= 0)) return null;
  const [, close, valid] = ARRIVAL.find(([limit]) => distance <= limit);
  return { close: close[h], valid: valid[h] };
}

export const breakEven = (payoutPct) => 100 / (1 + payoutPct / 100);
