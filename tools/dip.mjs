// Runs the rule of dip/ over recorded 5-minute candles and open interest and writes dip/deneme.json, the numbers its page shows.
// Usage: node tools/dip.mjs <folder of tools/trend-data.py> <folder of tools/dip-interest.py> [file for all trades]
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { RULE, asks, feed, freshState, netOf, wipeOf } from "../dip/js/rule.js";
import { COINS as PAGE } from "../dip/js/coins.js";
import { COINS } from "../trend/js/coins.js";
import { OTHERS } from "./trend.mjs";

// The archive of the open interest begins in December 2021; before that the rule cannot be measured as a whole.
const CAPITAL = 1000, YEARS = [2022, 2023, 2024, 2025, 2026], BEGIN = Date.UTC(2021, 11, 2), SEEN = Date.UTC(2024, 0, 1), LATE = [1, 2];

/** `interest` maps times to contracts; without it the rule is blind for liquidations. */
export function replay(bars, interest = new Map()) {
  const state = freshState();
  for (const bar of bars) feed(state, bar, (time) => wipeOf(interest, time));
  return state;
}

const doubles = (path) => { const bytes = readFileSync(path); return new Float64Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length)); };

/** How many dips that hang on the open interest came while it was not known. */
function blindDips(bars, interest) {
  const state = freshState();
  let blind = 0;
  for (const bar of bars) {
    const end = bar.t + RULE.barMs;
    if (end >= BEGIN && bar.c > bar.o && wipeOf(interest, end) === null && asks(state, bar)) blind++;
    feed(state, bar);
  }
  return blind;
}

/** All finished trades of a coin with funding, whether the low held, and their result when entered one or two candles late: null when it was over by then. */
function tradesOf([folder, second], coin) {
  const x = doubles(`${folder}/${coin}.bin`), y = doubles(`${second}/${coin}.oi.bin`), interest = new Map(Array.from({ length: y.length / 2 }, (_, i) => [y[i * 2], y[i * 2 + 1]])), rates = JSON.parse(readFileSync(`${folder}/${coin}.fund.json`, "utf8"));
  const bars = Array.from({ length: x.length / 5 }, (_, i) => ({ t: x[i * 5], o: x[i * 5 + 1], h: x[i * 5 + 2], l: x[i * 5 + 3], c: x[i * 5 + 4] }));
  bars.forEach((b, i) => { if (i && b.t - bars[i - 1].t !== RULE.barMs) throw new Error(`${coin}: hole at ${b.t}`); });
  const blind = blindDips(bars, interest);
  if (blind) console.error(`${coin}: open interest not known at ${blind} dips`);
  return replay(bars, interest).trades.filter((t) => t.time >= BEGIN).map((t) => {
    const a = (t.time - bars[0].t) / RULE.barMs, inside = bars.slice(a, (t.exitTime - bars[0].t) / RULE.barMs), low = Math.min(...inside.map((b) => b.l)), funding = rates.reduce((sum, [time, rate]) => (time >= t.time && time < t.exitTime ? sum - rate : sum), 0);
    return { coin, ...t, net: netOf(t, t.exit) + funding, held: low >= t.low, worst: 1 - low / t.entry, late: LATE.map((m) => (m < inside.length ? netOf({ entry: inside[m - 1].c }, t.exit) + funding : null)) };
  });
}

const round = (x, digits = 2) => Number(x.toFixed(digits)) + 0;
const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
const share = (list, test) => round(list.filter(test).length / list.length * 100, 1);
const yearOf = (t) => new Date(t).getUTCFullYear();

/** 1000 dollars that start with `year`: every trade gets an equal part of the money, one part for each coin, so nothing is borrowed. */
function worthOf(trades, year, coins) {
  const moments = trades.filter((t) => yearOf(t.time) === year).flatMap((t) => [{ at: t.time, t }, { at: t.exitTime, t, out: true }]).sort((a, b) => a.at - b.at || Number(Boolean(b.out)) - Number(Boolean(a.out)));
  const part = new Map();
  let money = CAPITAL;
  for (const { t, out } of moments) { if (out) money += part.get(t) * t.net; else part.set(t, money / coins); }
  return Math.round(money);
}

/** How seldom a signal comes: the trades of these years, the days they fell on, and the longest wait between two such days. */
function rarity(trades) {
  const days = [...new Set(trades.map((t) => Math.floor(t.time / 86400000)))].sort((a, b) => a - b);
  return { trades: trades.length, days: days.length, longest: Math.max(...days.slice(1).map((d, i) => d - days[i])) };
}

function facts(trades) {
  const nets = trades.map((t) => t.net);
  return { trades: nets.length, wins: share(nets, (x) => x > 0), gain: round(mean(nets.filter((x) => x > 0)) * 100), loss: round(mean(nets.filter((x) => x <= 0)) * 100), net: round(mean(nets) * 100) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , candles, interest, list] = process.argv;
  if (!existsSync(candles ?? "") || !existsSync(interest ?? "")) throw new Error("Usage: node tools/dip.mjs <folder of candles> <folder of open interest> [file for all trades]");
  const [main, other] = [COINS, OTHERS].map((coins) => coins.flatMap((coin) => tradesOf([candles, interest], coin))), fresh = main.filter((t) => t.time >= SEEN), unseen = [...fresh, ...other], recent = [...main, ...other].filter((t) => t.time >= SEEN);
  const days = Map.groupBy(unseen, (t) => Math.floor(t.time / 86400000)), sums = [...days].map(([d, l]) => [d * 86400000, round(l.reduce((s, t) => s + t.net, 0) * 100, 0), l.length]).sort((a, b) => a[1] - b[1]);
  const years = (trades, coins) => YEARS.map((y) => [y, worthOf(trades, y, coins.length)]);
  const page = recent.filter((t) => PAGE.includes(t.coin)), kinds = { wiped: facts(page.filter((t) => t.wiped)), hard: facts(page.filter((t) => !t.wiped)) };
  const result = {
    version: RULE.version, to: Date.UTC(2026, 11, 22), kinds,
    main: { ...facts(fresh), years: years(main, COINS) }, other: { ...facts(other), years: years(other, OTHERS) },
    unseen: {
      ...facts(unseen), stops: share(unseen, (t) => t.how === "stop"), held: share(unseen, (t) => t.held), worstDay: sums[0],
      late: LATE.map((m, i) => { const open = unseen.filter((t) => t.late[i] !== null); return [m * 5, share(unseen, (t) => t.late[i] !== null), round(mean(open.map((t) => t.late[i])) * 100)]; }),
      wiped: [3, 5, 10].map((x) => [x, share(unseen, (t) => t.worst > 1 / x - 0.005)]),
    },
    rare: rarity(page),
    coins: Object.entries(Object.groupBy(recent, (t) => t.coin)).map(([coin, l]) => [coin, l.length]).sort((a, b) => b[1] - a[1]),
  };
  writeFileSync(new URL("../dip/deneme.json", import.meta.url), `${JSON.stringify(result)}\n`);
  if (list) writeFileSync(list, [...main, ...other].map((t) => [t.coin, t.time, t.entry, t.goal, t.stop, t.exitTime, t.exit, t.net.toFixed(8)].join(",")).join("\n"));
  console.log(JSON.stringify(result));
}
