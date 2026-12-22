// The rule of the second package. It only takes notes: nothing here may reach a decision.
import { CANDLE_MS, OCTO as K, TENDENCY } from "./config.js";

const WEIGHTS = Float64Array.from({ length: K.sigmaWindow }, (_, k) => 0.5 ** (k / K.halfLife));
const TOTAL = WEIGHTS.reduce((sum, w) => sum + w, 0);
const clock = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

function newYork(ms) {
  const { weekday, hour, minute } = Object.fromEntries(clock.formatToParts(ms).map((p) => [p.type, p.value]));
  return { weekend: weekday === "Sat" || weekday === "Sun", minutes: Number(hour) * 60 + Number(minute) };
}

/** The push of the last 5 to 30 minutes in units of usual movement; null when there is too little history. */
export function pushOf(candles, i) {
  if (i < K.sigmaWindow) return null;
  let sum = 0;
  for (let k = 0; k < K.sigmaWindow; k++) {
    const r = Math.log(candles[i - k].c) - Math.log(candles[i - k - 1].c);
    sum += WEIGHTS[k] * r * r;
  }
  const sigma = Math.sqrt(sum / TOTAL), x = Math.log(candles[i].c);
  const S = K.lengths.reduce((s, n) => s + (x - Math.log(candles[i - n].c)) / (sigma * Math.sqrt(n)), 0) / K.lengths.length;
  return { S, sigma };
}

function beyond12h(candles, i, push) {
  for (let k = i - K.longLevel; k < i; k++) {
    if (push > 0 ? candles[k].h >= candles[i].c : candles[k].l <= candles[i].c) return 0;
  }
  return 1;
}

/** `core` is the evaluation of the same candle by engine.js. */
export function octoAt(candles, i, core) {
  const move = pushOf(candles, i);
  if (!move || i < K.firstIndex) return null;
  const { S, sigma } = move, closeTime = candles[i].t + CANDLE_MS;
  const push = core.push || (S > 0 ? 1 : -1), { weekend, minutes } = newYork(closeTime);
  const between = (from, to) => Number(!weekend && minutes >= from * 60 && minutes < to * 60);
  const arms = {
    base: 1,
    core: Number(core.valid),
    push: Math.min(Math.abs(S), K.pushLimit),
    volume: Math.min(K.volumeMax, Math.max(K.volumeMin, Math.log(core.values.rv))),
    morning: between(6, 8),
    afternoon: between(12, 17),
    usOpen: between(9.5, 10.5),
    break12h: beyond12h(candles, i, push),
    funding: Number((closeTime / 60000 + K.fundingMinutes) % 480 <= 2 * K.fundingMinutes),
  };
  const score = Object.keys(arms).reduce((sum, name) => sum + arms[name] * K.weights[name], 0);
  const candidate = core.push !== 0 || Math.abs(S) >= K.minPush;
  return {
    openTime: candles[i].t, close: candles[i].c, S, sigma, push, side: push > 0 ? "SHORT" : "LONG", arms, score, candidate,
    pass: candidate && Math.round(score * 1e9) / 1e9 >= K.threshold,
  };
}

/** The likelier side at any moment. Close to a coin toss almost always, and never a signal. */
export function tendency(S, horizon) {
  if (S === null || !Number.isFinite(S)) return null;
  const [, probs, word] = TENDENCY.find(([limit]) => Math.abs(S) < limit);
  return { side: S > 0 ? "SHORT" : "LONG", prob: probs[horizon], word };
}
