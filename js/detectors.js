// "Kim itiyor?" (SPEC.md section 8). Each detector says TRAP, REAL or NONE about a push; `numbers` is null while its data is missing.
// They only take notes: nothing here may reach a decision.
import { CANDLE_MS, DET as K } from "./config.js";

const WINDOW = CANDLE_MS, OTHERS = ["binance", "bybit", "coinbase"], LIQUIDATIONS = ["okxTape", "bybit", "binance"];
const pick = (trap, real) => (trap ? "TRAP" : real ? "REAL" : "NONE");
const missing = { out: "NONE", numbers: null };
const towards = ({ buy, sell }, push) => (push > 0 ? buy : sell);

function fatigue(tape, push, T) {
  if (!tape.covers("okxTape", T - WINDOW)) return missing;
  const part = (from, to) => {
    const a = tape.prices.okxTape?.priceAt(from), b = tape.prices.okxTape?.priceAt(to), usd = towards(tape.swap.sum(from, to), push);
    return a && b && usd > 0 ? { usd, impact: push * (b / a - 1) / usd } : null;
  };
  const split = T - K.fatigue.lastMs, last = part(split, T), before = part(T - WINDOW, split);
  if (!last || !before) return missing;
  const trap = last.usd >= K.fatigue.volume * before.usd * K.fatigue.lastMs / (WINDOW - K.fatigue.lastMs) && before.impact > 0 && last.impact <= K.fatigue.impact * before.impact;
  return { out: pick(trap, last.impact >= before.impact), numbers: { last: last.usd, before: before.usd, ratio: before.impact ? last.impact / before.impact : null } };
}

function liquidation(tape, push, T) {
  const L = K.liquidation, start = T - WINDOW, sources = LIQUIDATIONS.filter((s) => tape.covers(s, start - L.meanMs));
  if (!sources.length) return missing;
  const sum = (from, to) => sources.reduce((all, s) => all + (tape.liquidated[s] ? towards(tape.liquidated[s].sum(from, to), push) : 0), 0);
  const now = sum(start, T), last = sum(T - L.lastMs, T), mean = sum(start - L.meanMs, start) / (L.meanMs / WINDOW), burst = now > 0 && now >= L.times * mean;
  return { out: pick(burst && last <= L.over * now, burst && last >= L.going * now), numbers: { now, last, mean, sources: sources.length } };
}

/** `oi` is a list of [time, coins] every five minutes. */
export function positionChange(oi, T) {
  const known = new Map(oi), end = Math.floor(T / CANDLE_MS) * CANDLE_MS;
  const newest = [0, 1].map((k) => end - k * CANDLE_MS).find((t) => known.has(t)), hour = K.position.hour;
  if (newest === undefined || !known.has(newest - hour * CANDLE_MS)) return null;
  const changes = [];
  for (let k = 0; k < K.position.window; k++) {
    const a = known.get(newest - k * CANDLE_MS), b = known.get(newest - (k + 1) * CANDLE_MS);
    if (a && b) changes.push(Math.log(a / b));
  }
  if (changes.length < K.position.minimum) return null;
  const mean = changes.reduce((x, y) => x + y, 0) / changes.length, sd = Math.sqrt(changes.reduce((s, x) => s + (x - mean) ** 2, 0) / (changes.length - 1));
  const move = Math.log(known.get(newest) / known.get(newest - hour * CANDLE_MS));
  return sd > 0 ? { move, d: move / (sd * Math.sqrt(hour)) } : null;
}

function position(tape, push, T) {
  const change = positionChange(tape.oi, T);
  return change ? { out: pick(change.d <= -K.position.limit, change.d >= K.position.limit), numbers: change } : missing;
}

function wallet(tape, push, T) {
  if (!tape.covers("hyperliquid", T - WINDOW)) return missing;
  const byWallet = new Map();
  for (const { t, usd, side, who } of tape.wallets) if (t >= T - WINDOW && t < T && side === push) byWallet.set(who, (byWallet.get(who) ?? 0) + usd);
  const sizes = [...byWallet].sort((a, b) => b[1] - a[1]), total = sizes.reduce((s, [, usd]) => s + usd, 0);
  if (!total) return missing;
  const largest = sizes[0][1] / total, five = sizes.slice(0, 5).reduce((s, [, usd]) => s + usd, 0) / total;
  return { out: pick(largest >= K.wallet.share, five < K.wallet.share), numbers: { largest, five, wallets: sizes.length, total, who: sizes[0][0] } };
}

function spot(tape, push, T) {
  if (!tape.covers("okxTape", T - WINDOW)) return missing;
  const net = ({ buy, sell }) => (buy + sell > 0 ? push * (buy - sell) / (buy + sell) : null);
  const swap = net(tape.swap.sum(T - WINDOW, T)), cash = net(tape.spot.sum(T - WINDOW, T));
  return swap === null || cash === null ? missing : { out: pick(swap >= K.spot.net && cash <= 0, cash >= K.spot.net), numbers: { swap, spot: cash } };
}

function book(tape, push, T) {
  if (!tape.covers("okxTape", T - WINDOW) || tape.depth.seq === null) return missing;
  const event = tape.depth.lastEvent(push, T - WINDOW, T);
  return { out: event?.out ?? "NONE", numbers: event ? { price: event.price, size: event.size, share: event.share } : {} };
}

function lonely(tape, push, T) {
  const move = (s) => {
    const a = tape.covers(s, T - WINDOW) && tape.prices[s]?.priceAt(T - WINDOW + 1000), b = a && tape.prices[s].priceAt(T);
    return a && b ? push * (b / a - 1) : null;
  };
  const okx = move("okxTape"), others = OTHERS.map(move).filter((x) => x !== null).sort((a, b) => a - b);
  if (okx === null || others.length < 2) return missing;
  const middle = others.length === 3 ? others[1] : (others[0] + others[1]) / 2;
  return { out: okx > 0 ? pick(middle <= K.lonely.trap * okx, middle >= K.lonely.real * okx) : "NONE", numbers: { okx, others: middle, sources: others.length } };
}

export const DETECTORS = { liquidation, lonely, book, fatigue, position, spot, wallet };

/** All answers about the five minutes that end at `T`, for a push up (+1) or down (-1). */
export function witness(tape, push, T) {
  return Object.fromEntries(Object.entries(DETECTORS).map(([id, judge]) => [id, judge(tape, push, T)]));
}
