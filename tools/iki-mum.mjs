// Runs the rule of iki-mum/ over two years of OKX candles and writes iki-mum/deneme.json, the numbers its page shows.
// Usage: node tools/iki-mum.mjs [cache folder of tools/history.mjs]. With a folder it first rewrites the candle file.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";
import { feed, freshBook } from "../iki-mum/js/book.js";
import { fundingOf } from "../iki-mum/js/money.js";
import { RULE, adverse, fillOf } from "../iki-mum/js/rule.js";

const CANDLES = new URL("../data/iki-mum/eth-15m.csv.gz", import.meta.url), FUNDING = new URL("../data/iki-mum/funding.csv", import.meta.url), RESULT = new URL("../iki-mum/deneme.json", import.meta.url);
const FIRST = Date.UTC(2024, 11, 22, 6), LAST = Date.UTC(2026, 11, 22, 6);

function writeCandles(folder) {
  const bytes = readFileSync(`${folder}/okx-ETH.bin`), cells = new Float64Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
  const lines = ["openTimeMs,open,high,low,close"];
  for (let i = 0; i + 15 <= cells.length; i += 15) {
    const [a, b, c] = [0, 5, 10].map((k) => cells.subarray(i + k, i + k + 5));
    lines.push([FIRST + i / 15 * RULE.barMs, a[0], Math.max(a[1], b[1], c[1]), Math.min(a[2], b[2], c[2]), c[3]].join(","));
  }
  writeFileSync(CANDLES, gzipSync(`${lines.join("\n")}\n`, { level: 9 }));
}

export function loadBars() {
  return gunzipSync(readFileSync(CANDLES)).toString().trim().split("\n").slice(1).map((line) => {
    const [t, o, h, l, c] = line.split(",").map(Number);
    return { t, o, h, l, c };
  });
}

/** [time, rate] of every funding payment of ETHUSDT. */
/** Bybit refuses the machine this was built on: Binance until 30 November 2026, OKX after it. The file names the source of every rate. */
export const loadRates = () => readFileSync(FUNDING, "utf8").trim().split("\n").slice(1).map((line) => line.split(",").slice(0, 2).map(Number));

// "+ 0" turns -0 into 0, as JSON does.
const round = (x, digits = 1) => Number(x.toFixed(digits)) + 0;
const share = (list, test) => round(list.filter(test).length / list.length * 100);

/** The rule from the first bar on, one trade at a time; the last trade may still be open. */
export function account(bars) {
  const book = freshBook(), all = [];
  for (const bar of bars) {
    const { signal } = feed(book, bar);
    if (signal) all.push(signal);
  }
  return { book, all };
}

/** 1000 dollars that go into every trade with everything they have become, without leverage. */
const worthOf = (trades, rates) => trades.reduce((e, t) => e * (1 + t.net + fundingOf(t, rates)), RULE.capital);
const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;

/** Every signal by itself, as if there were always room for it. */
function follow(bars, signals) {
  const at = new Map(bars.map((b, i) => [b.t, i]));
  return signals.map((s) => {
    const i = at.get(s.time);
    let worst = 0;
    for (let k = i + 1; k <= i + RULE.limit; k++) {
      if (!bars[k]) return null;
      worst = Math.min(worst, adverse(s, bars[k]));
      if (fillOf(s, bars[k]) !== null) return { bars: k - i, worst };
    }
    return { bars: Infinity, worst };
  }).filter(Boolean);
}

const reached = (list) => ({ n: list.length, day: share(list, (x) => x.bars <= 96), limit: share(list, (x) => x.bars <= RULE.limit), over5: share(list, (x) => x.worst < -0.05) });

/** Entries at any moment to any side with the same target distances: what "it reached the target" is worth by itself. */
function coinToss(bars, signals) {
  let seed = 7;
  const random = () => { seed = seed * 48271 % 2147483647; return seed / 2147483647; };
  return Array.from({ length: signals.length * 10 }, (_, k) => {
    const { target, entry } = signals[k % signals.length], bar = bars[Math.floor(random() * (bars.length - 2880))], side = random() < 0.5 ? "LONG" : "SHORT";
    return { side, time: bar.t, entry: bar.c, target: bar.c * (1 + Math.abs(target / entry - 1) * (side === "LONG" ? 1 : -1)) };
  });
}

function direction(bars, signals, steps) {
  const at = new Map(bars.map((b, i) => [b.t, i]));
  const moves = signals.map((s) => (bars[at.get(s.time) + steps]?.c - s.entry) * (s.side === "LONG" ? 1 : -1)).filter((m) => m);
  return { n: moves.length, hit: share(moves, (m) => m > 0) };
}

export function buildTest(bars, rates) {
  const { book, all } = account(bars), passed = all.filter((s) => s.passes), { trades } = book;
  const after = (t) => t.net + fundingOf(t, rates), hits = trades.filter((t) => t.hit), stops = trades.filter((t) => !t.hit);
  const gain = mean(hits.map(after)), loss = -mean(stops.map(after)), worst = stops.reduce((a, b) => (after(b) < after(a) ? b : a));
  const starts = Array.from({ length: 24 }, (_, k) => {
    const from = Date.UTC(2025, k, 1);
    return { from, worth: Math.round(worthOf(account(bars.filter((b) => b.t >= from)).book.trades, rates)) };
  });
  return {
    version: RULE.version, from: bars[0].t, to: bars.at(-1).t + RULE.barMs,
    signals: all.length, passed: passed.length, targets: hits.length, stops: stops.length, worth: Math.round(worthOf(trades, rates)),
    gain: round(gain * 100, 2), loss: round(loss * 100, 2), needed: round(loss / (gain + loss) * 100),
    worst: { side: worst.side, time: worst.time, net: round(after(worst) * 100) },
    alone: reached(follow(bars, passed)), toss: reached(follow(bars, coinToss(bars, passed))),
    direction: Object.fromEntries([1, 2, 4].map((k) => [k * 15, direction(bars, passed, k)])),
    starts,
    // [side, reached its target, net, worst moment, funding], everything the page needs to try another leverage.
    trades: trades.map((t) => [t.side === "LONG" ? 1 : -1, Number(t.hit), round(t.net, 5), round(t.worst, 5), round(fundingOf(t, rates), 6)]),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2]) writeCandles(process.argv[2]);
  if (!existsSync(CANDLES)) throw new Error("No candle file");
  const bars = loadBars(), result = buildTest(bars, loadRates());
  if (bars.length !== (LAST - FIRST) / RULE.barMs) throw new Error(`${bars.length} candles`);
  writeFileSync(RESULT, `${JSON.stringify(result)}\n`);
  const { starts, trades, ...rest } = result;
  console.log(JSON.stringify(rest, null, 1), "\nstarts that lost:", starts.filter((s) => s.worth < RULE.capital).length, "of", starts.length, starts.map((s) => s.worth).join(" "));
}
