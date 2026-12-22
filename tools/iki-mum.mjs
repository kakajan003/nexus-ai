// Runs the rule of iki-mum/ over two years of OKX candles and writes iki-mum/deneme.json, the numbers its page shows.
// Usage: node tools/iki-mum.mjs [cache folder of tools/history.mjs]. With a folder it first rewrites the candle file.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";
import { feed, freshBook } from "../iki-mum/js/book.js";
import { fundingOf } from "../iki-mum/js/money.js";
import { RULE, closed, entryOf, fillOf, lastBar, opened } from "../iki-mum/js/rule.js";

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

/** [time, rate] of every funding payment of ETHUSDT. Bybit refuses the machine this was built on: Binance until 30 November 2026, OKX after it. The file names the source of every rate. */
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

/** One order by itself, as if there were always room for it: { filled, hit, net }, or null when the candles end first. */
function alone(bars, i, order) {
  let position = null;
  for (let k = i + 1; k < bars.length; k++) {
    const bar = bars[k];
    if (position) {
      const price = fillOf(position, bar);
      if (price !== null || bar.t >= lastBar(position)) { const { hit, net } = closed(position, bar, price); return { filled: true, hit, net }; }
      continue;
    }
    const price = entryOf(order, bar);
    if (price !== null) position = opened(order, bar, price);
    else if (fillOf(order, bar) !== null || bar.t >= lastBar(order)) return { filled: false };
  }
  return null;
}

/** Orders at any moment to any side with the same distances: what "it reached the target" is worth by itself. */
function coinToss(bars, signals) {
  let seed = 7;
  const random = () => { seed = seed * 48271 % 2147483647; return seed / 2147483647; };
  return Array.from({ length: signals.length * 20 }, (_, k) => {
    const s = signals[k % signals.length], i = Math.floor(random() * (bars.length - 300)), side = random() < 0.5 ? "LONG" : "SHORT", { c, t } = bars[i];
    const away = (x) => c * (1 + (x / s.close - 1) * (side === s.side ? 1 : -1));
    return alone(bars, i, { side, time: t, level: away(s.level), target: away(s.target) });
  }).filter(Boolean);
}

function summary(list) {
  const filled = list.filter((x) => x.filled);
  return { n: list.length, filled: share(list, (x) => x.filled), hit: share(filled, (x) => x.hit), net: round(mean(filled.map((x) => x.net)) * 100, 2) };
}

function direction(bars, signals, steps) {
  const at = new Map(bars.map((b, i) => [b.t, i]));
  const moves = signals.map((s) => (bars[at.get(s.time) + steps]?.c - s.close) * (s.side === "LONG" ? 1 : -1)).filter((m) => m);
  return { n: moves.length, hit: share(moves, (m) => m > 0) };
}

/** The same trades when the entry and the target are limit orders that pay `RULE.maker`; the close at bar 100 pays the full fee. */
const withLimitOrders = (t) => ({ ...t, net: (1 + t.net) / (1 - RULE.fee) ** 2 * (1 - RULE.maker) * (1 - (t.hit ? RULE.maker : RULE.fee)) - 1 });

export function buildTest(bars, rates) {
  const { book, all } = account(bars), passed = all.filter((s) => s.passes), { trades } = book, at = new Map(bars.map((b, i) => [b.t, i]));
  const after = (t) => t.net + fundingOf(t, rates), hits = trades.filter((t) => t.hit), rest = trades.filter((t) => !t.hit);
  const gain = mean(hits.map(after)), loss = -mean(rest.map(after)), worst = rest.reduce((a, b) => (after(b) < after(a) ? b : a));
  const starts = Array.from({ length: 24 }, (_, k) => {
    const from = Date.UTC(2025, k, 1);
    return { from, worth: Math.round(worthOf(account(bars.filter((b) => b.t >= from)).book.trades, rates)) };
  });
  return {
    version: RULE.version, from: bars[0].t, to: bars.at(-1).t + RULE.barMs,
    signals: all.length, passed: passed.length, targets: hits.length, closed: rest.length, dropped: book.dropped.length,
    worth: Math.round(worthOf(trades, rates)), maker: Math.round(worthOf(trades.map(withLimitOrders), rates)),
    gain: round(gain * 100, 2), loss: round(loss * 100, 2), needed: round(loss / (gain + loss) * 100),
    worst: { side: worst.side, time: worst.time, net: round(after(worst) * 100) },
    alone: summary(passed.map((s) => alone(bars, at.get(s.time), s)).filter(Boolean)), toss: summary(coinToss(bars, passed)),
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
