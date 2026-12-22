// Runs the rule of dusus/ over recorded candles and writes dusus/deneme.json, the numbers its page shows.
// Usage: node tools/dusus.mjs <folder of 5-minute candles since 2020> <folder of 1-minute candles since September 2024> [file for all trades], both written by tools/trend-data.py.
// The rule reads minutes. The years before are measured on 5-minute candles, where the same 15 minutes are 3 candles and the hour is 12.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { RULE, feed, freshState, netOf } from "../dusus/js/rule.js";
import { COINS } from "../trend/js/coins.js";
import { OTHERS } from "./trend.mjs";

const CAPITAL = 1000, YEARS = [2020, 2021, 2022, 2023, 2024, 2025, 2026], LATE = [0, 1, 3, 5, 10], IN_FIVES = { ...RULE, barMs: 300000, back: 3, hold: 12 };

export function replay(bars, rule = RULE) {
  const state = freshState();
  for (const bar of bars) feed(state, bar, rule);
  return state;
}

/** All finished trades of a coin with funding, their worst moment, and their result when entered some minutes late with the exit unchanged. */
function tradesOf(folder, coin, rule) {
  const bytes = readFileSync(`${folder}/${coin}.bin`), x = new Float64Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length)), rates = JSON.parse(readFileSync(`${folder}/${coin}.fund.json`, "utf8"));
  const bars = Array.from({ length: x.length / 5 }, (_, i) => ({ t: x[i * 5], h: x[i * 5 + 2], l: x[i * 5 + 3], c: x[i * 5 + 4] }));
  bars.forEach((b, i) => { if (i && b.t - bars[i - 1].t !== rule.barMs) throw new Error(`${coin}: hole at ${b.t}`); });
  return replay(bars, rule).trades.map((t) => {
    const a = (t.time - bars[0].t) / rule.barMs, funding = rates.reduce((sum, [time, rate]) => (time >= t.time && time < t.exitTime ? sum - rate : sum), 0);
    let low = Infinity;
    for (let i = a; i < a + rule.hold; i++) low = Math.min(low, bars[i].l);
    return { coin, ...t, funding, net: netOf(t, t.exit) + funding, worst: 1 - low / t.entry, late: rule === RULE ? LATE.map((m) => netOf({ entry: bars[a - 1 + m].c }, t.exit) + funding) : [] };
  });
}

const round = (x, digits = 2) => Number(x.toFixed(digits)) + 0;
const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
const yearOf = (t) => new Date(t).getUTCFullYear(), dayOf = (t) => Math.floor(t / 86400000);

/** 1000 dollars that start with `year`: every trade gets an equal part of the money, one part for each coin, so nothing is borrowed. */
function worthOf(trades, year, coins) {
  const moments = trades.filter((t) => yearOf(t.time) === year).flatMap((t) => [{ at: t.time, t }, { at: t.exitTime, t, out: true }]).sort((a, b) => a.at - b.at || Number(Boolean(b.out)) - Number(Boolean(a.out)));
  const part = new Map();
  let money = CAPITAL;
  for (const { t, out } of moments) { if (out) money += part.get(t) * t.net; else part.set(t, money / coins); }
  return Math.round(money);
}

const facts = (trades) => {
  const nets = trades.map((t) => t.net), wins = nets.filter((x) => x > 0);
  return { trades: nets.length, wins: round(wins.length / nets.length * 100, 1), gain: round(mean(wins) * 100), loss: round(mean(nets.filter((x) => x <= 0)) * 100), net: round(mean(nets) * 100) };
};
const wiped = (trades) => [3, 5, 10, 20].map((x) => [x, round(trades.filter((t) => t.worst > 1 / x - 0.005).length / trades.length * 100, 1)]);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , fives, minutes, list] = process.argv;
  if (!existsSync(fives ?? "") || !existsSync(minutes ?? "")) throw new Error("Usage: node tools/dusus.mjs <5-minute folder> <1-minute folder> [file for all trades]");
  const minute = COINS.flatMap((coin) => tradesOf(minutes, coin, RULE)), days = Map.groupBy(minute, (t) => dayOf(t.time)), sums = [...days].map(([d, l]) => [d * 86400000, round(l.reduce((s, t) => s + t.net, 0) * 100, 0), l.length]).sort((a, b) => a[1] - b[1]);
  const group = (coins) => { const trades = coins.flatMap((coin) => tradesOf(fives, coin, IN_FIVES)); return { all: trades, facts: { coins: coins.length, ...facts(trades), years: YEARS.map((y) => [y, worthOf(trades, y, coins.length)]), wiped: wiped(trades) } }; };
  const main = group(COINS), other = group(OTHERS);
  const result = { version: RULE.version, to: Date.UTC(2026, 11, 22), minute: { from: Date.UTC(2024, 8, 1), ...facts(minute), days: days.size, late: LATE.map((m, i) => [m, round(mean(minute.map((t) => t.late[i])) * 100)]), wiped: wiped(minute), worstDay: sums[0] }, main: main.facts, other: other.facts };
  writeFileSync(new URL("../dusus/deneme.json", import.meta.url), `${JSON.stringify(result)}\n`);
  if (list) writeFileSync(list, [["1", minute], ["5", main.all], ["5", other.all]].flatMap(([bar, l]) => l.map((t) => [bar, t.coin, t.time, t.entry, t.exitTime, t.exit, t.net.toFixed(8)].join(","))).join("\n"));
  console.log(JSON.stringify(result, null, 1).replace(/\n\s+(?=[\d\]])/g, " "));
}
