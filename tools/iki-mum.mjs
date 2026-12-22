// Runs the rule of iki-mum/ over two years of OKX candles and writes iki-mum/deneme.json, the numbers its page shows.
// Usage: node tools/iki-mum.mjs [cache folder of tools/history.mjs]. With a folder it first rewrites the candle file.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";
import { feed, freshBook } from "../iki-mum/js/book.js";
import { RULE, adverse, fillOf, netOf } from "../iki-mum/js/rule.js";

const CANDLES = new URL("../data/iki-mum/eth-15m.csv.gz", import.meta.url), RESULT = new URL("../iki-mum/deneme.json", import.meta.url);
const DAY = 86400000, FIRST = Date.UTC(2024, 11, 22, 6), LAST = Date.UTC(2026, 11, 22, 6);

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

const round = (x, digits = 1) => Number(x.toFixed(digits));
const share = (list, test) => round(list.filter(test).length / list.length * 100);

export function account(bars) {
  const book = freshBook(), entered = [], all = [];
  for (const bar of bars) {
    const { signal } = feed(book, bar);
    if (signal) all.push(signal);
    if (signal?.entered) entered.push(signal);
  }
  const { position } = book.state, last = bars.at(-1), net = position ? netOf(position.side, position.entry, last.c) : 0;
  return {
    book, all, entered: entered.length, worth: book.equity * (1 + net),
    open: position && { side: position.side, time: position.time, entry: position.entry, target: round(position.target, 2), days: Math.floor((last.t - position.time) / DAY), net: round(net * 100) },
  };
}

/** Every signal by itself, as if there were always room for it: does it reach its target, and what does it go through before? */
function follow(bars, signals) {
  const at = new Map(bars.map((b, i) => [b.t, i]));
  return signals.map((s) => {
    const i = at.get(s.time);
    let worst = 0;
    for (let k = i + 1; k < bars.length; k++) {
      worst = Math.min(worst, adverse(s, bars[k]));
      if (fillOf(s, bars[k]) !== null) return { hours: (k - i) / 4, worst };
    }
    return { hours: Infinity, worst };
  });
}

const reached = (list) => ({
  n: list.length, day: share(list, (x) => x.hours <= 24), week: share(list, (x) => x.hours <= 168), month: share(list, (x) => x.hours <= 720),
  over5: share(list, (x) => x.worst < -0.05), over10: share(list, (x) => x.worst < -0.1), over25: share(list, (x) => x.worst < -0.25),
});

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

export function buildTest(bars) {
  const { book, all, entered, worth, open } = account(bars), passed = all.filter((s) => s.passes);
  const starts = Array.from({ length: 24 }, (_, k) => {
    const from = Date.UTC(2025, k, 1), run = account(bars.filter((b) => b.t >= from));
    return { from, trades: run.book.trades.length, worth: Math.round(run.worth), worst: round(Math.min(0, ...run.book.trades.map((t) => t.worst), run.book.state.position?.worst ?? 0) * 100), open: run.open };
  });
  return {
    version: RULE.version, from: bars[0].t, to: bars.at(-1).t + RULE.barMs,
    signals: all.length, passed: passed.length, entered, targets: book.trades.length, worth: Math.round(worth), open,
    alone: reached(follow(bars, passed)), toss: reached(follow(bars, coinToss(bars, passed))),
    direction: Object.fromEntries([1, 2, 4].map((k) => [k * 15, direction(bars, passed, k)])),
    starts,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2]) writeCandles(process.argv[2]);
  if (!existsSync(CANDLES)) throw new Error("No candle file");
  const bars = loadBars(), result = buildTest(bars);
  if (bars.length !== (LAST - FIRST) / RULE.barMs) throw new Error(`${bars.length} candles`);
  writeFileSync(RESULT, `${JSON.stringify(result, null, 1)}\n`);
  const { starts, ...rest } = result;
  console.log(JSON.stringify(rest, null, 1), "\nstuck at the end:", starts.filter((s) => s.open).length, "of", starts.length);
}
