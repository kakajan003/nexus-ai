// Runs the rule of trend/ over the 5-minute candles since 2020 and writes trend/deneme.json, the numbers its page shows.
// Usage: node tools/trend.mjs <folder written by tools/trend-data.py> [file for all trades]. The candles are too large for this repository.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { COINS } from "../trend/js/coins.js";
import { RULE, levelsAt, netOf, step } from "../trend/js/rule.js";

/** Chosen before their first result, coins that collapsed or left the exchange among them. Nothing was decided with them. */
export const OTHERS = ["BCH", "ETC", "TRX", "DOT", "ATOM", "FIL", "UNI", "EOS", "XLM", "NEAR", "AAVE", "ALGO", "MATIC", "FTM", "LUNA", "FTT"];
const CAPITAL = 1000, LATE = 48, DAY = 288, YEARS = [2020, 2021, 2022, 2023, 2024, 2025, 2026];

/** Finished hours out of 5-minute candles without holes. */
export function hoursOf(bars) {
  const hours = [];
  for (const { t, h, l, c } of bars) {
    const start = t - t % RULE.hourMs, last = hours.at(-1);
    if (last?.t === start) { last.h = Math.max(last.h, h); last.l = Math.min(last.l, l); last.c = c; } else hours.push({ t: start, h, l, c });
  }
  return hours;
}

/** The rule on every 5-minute candle: { position, trades }. The last trade may still be open. */
export function replay(bars, hours = hoursOf(bars)) {
  const state = { position: null, trades: [] };
  let i = -1, lv = null;
  for (const bar of bars) {
    if (i < 0 || bar.t >= hours[i].t + RULE.hourMs) lv = levelsAt(hours, ++i);
    if (lv) step(state, bar, lv);
  }
  return state;
}

export function load(folder, coin) {
  const bytes = readFileSync(`${folder}/${coin}.bin`), x = new Float64Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
  const all = Array.from({ length: x.length / 5 }, (_, i) => ({ t: x[i * 5], h: x[i * 5 + 2], l: x[i * 5 + 3], c: x[i * 5 + 4] })), bars = all.slice(all.findIndex((b) => b.t % RULE.hourMs === 0));
  bars.forEach((b, i) => { if (i && b.t - bars[i - 1].t !== RULE.barMs) throw new Error(`${coin}: hole at ${b.t}`); });
  return bars;
}

/** Every trade of a coin with its funding and its worst moment, and what it would have been four hours late or with a stop order moved once a day. */
export function tradesOf(folder, coin) {
  const bars = load(folder, coin), hours = hoursOf(bars), { trades, position } = replay(bars, hours), last = bars.at(-1);
  const rates = JSON.parse(readFileSync(`${folder}/${coin}.fund.json`, "utf8")), price = (i) => bars[Math.min(bars.length - 1, i)].c;
  if (position) trades.push({ ...position, exit: last.c, exitTime: last.t + RULE.barMs, open: true });
  let r = 0;
  return trades.map((t) => {
    const long = t.side === "LONG", sign = long ? -1 : 1, a = (t.time - bars[0].t) / RULE.barMs, b = (t.exitTime - bars[0].t) / RULE.barMs;
    while (r < rates.length && rates[r][0] < t.time) r++;
    const paid = (end) => { let sum = 0; for (let k = r; k < rates.length && rates[k][0] < end; k++) sum += sign * rates[k][1]; return sum; };
    let worst = 0, stop = null, stopped = null;
    for (let i = a; i < b; i++) {
      if ((i - a) % DAY === 0) { const lv = levelsAt(hours, Math.floor((bars[i].t - bars[0].t) / RULE.hourMs)); stop = long ? lv.low : lv.high; }
      const far = long ? bars[i].l : bars[i].h;
      worst = Math.max(worst, (far / t.entry - 1) * sign);
      if (stopped === null && (long ? far <= stop : far >= stop)) stopped = netOf(t, stop) + paid(bars[i].t);
    }
    const net = netOf(t, t.exit) + paid(t.exitTime);
    return { coin, ...t, worst, funding: paid(t.exitTime), net, late: netOf({ side: t.side, entry: price(a - 1 + LATE) }, price(b - 1 + LATE)) + paid(t.exitTime), stopped: stopped ?? net };
  });
}

const round = (x, digits = 2) => Number(x.toFixed(digits)) + 0;
const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
const yearOf = (t) => new Date(t).getUTCFullYear();

/** 1000 dollars that start with `year`: every trade gets an equal part of the money, one part for each coin, so nothing is borrowed. */
function worthOf(trades, year, coins, last = year) {
  const moments = trades.filter((t) => yearOf(t.time) >= year && yearOf(t.time) <= last).flatMap((t) => [{ at: t.time, t }, { at: t.exitTime, t, out: true }]).sort((a, b) => a.at - b.at || Number(Boolean(b.out)) - Number(Boolean(a.out)));
  const part = new Map();
  let money = CAPITAL, top = CAPITAL, fall = 0;
  for (const { t, out } of moments) {
    if (!out) part.set(t, money / coins);
    else { money += part.get(t) * t.net; top = Math.max(top, money); fall = Math.max(fall, 1 - money / top); }
  }
  return { worth: Math.round(money), fall: round(fall * 100, 0) };
}

function group(folder, coins) {
  const trades = coins.flatMap((coin) => tradesOf(folder, coin)), nets = trades.map((t) => t.net), wins = nets.filter((x) => x > 0), rest = nets.filter((x) => x <= 0), held = trades.map((t) => t.exitTime - t.time).sort((a, b) => a - b);
  const side = (name) => round(mean(trades.filter((t) => t.side === name).map((t) => t.net)) * 100), total = worthOf(trades, YEARS[0], coins.length, YEARS.at(-1));
  return {
    trades, facts: {
      coins: coins.length, trades: trades.length, wins: round(wins.length / nets.length * 100, 1), gain: round(mean(wins) * 100), loss: round(mean(rest) * 100), net: round(mean(nets) * 100), long: side("LONG"), short: side("SHORT"),
      late: round(mean(trades.map((t) => t.late)) * 100), stopped: round(mean(trades.map((t) => t.stopped)) * 100), hours: Math.round(held[held.length >> 1] / RULE.hourMs),
      years: YEARS.map((y) => [y, worthOf(trades, y, coins.length).worth]), worth: total.worth, fall: total.fall,
      wiped: [3, 5, 10, 20].map((x) => [x, round(trades.filter((t) => t.worst > 1 / x - 0.005).length / trades.length * 100, 1)]),
    },
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , folder, list] = process.argv;
  if (!folder || !existsSync(folder)) throw new Error("Usage: node tools/trend.mjs <folder of candles> [file for all trades]");
  const main = group(folder, COINS), other = group(folder, OTHERS);
  const result = { version: RULE.version, to: load(folder, COINS[0]).at(-1).t + RULE.barMs, main: main.facts, other: other.facts };
  writeFileSync(new URL("../trend/deneme.json", import.meta.url), `${JSON.stringify(result)}\n`);
  if (list) writeFileSync(list, [...main.trades, ...other.trades].map((t) => [t.coin, t.side, t.time, t.entry, t.exitTime, t.exit, t.funding.toFixed(8), t.net.toFixed(8)].join(",")).join("\n"));
  console.log(JSON.stringify(result, null, 1).replace(/\n\s+(?=[\d\]])/g, " "));
}
