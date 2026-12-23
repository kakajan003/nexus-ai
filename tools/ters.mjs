// Runs the rule of ters/ over seven years of 1-minute candles of ETH and writes ters/deneme.json, the numbers its page shows.
// Usage: node tools/ters.mjs <folder written by tools/trend-data.py with "1m:2020-01"> [file for all trades] [folder for a sample]
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { LONG, RULE, SHORT, feed, freshState, netOf } from "../ters/js/rule.js";
import { grow, mean, round, yearOf } from "./yon.mjs";

const M = RULE.barMs, YEAR = 365 * 86400000, YEARS = [2020, 2021, 2022, 2023, 2024, 2025, 2026], STOPS = [0.02, 0.042, 0.073, 0.1, 0.12, 0.15, 0.18, 0.2], LATE = [0, 5, 15, 30, 60], LEVERAGE = [3, 5, 7, 10];
/** Two stretches of the last year: four trades that reached the goal, and the one that was stopped. */
const SAMPLE = [[Date.UTC(2026, 0, 31, 12), Date.UTC(2026, 1, 6, 20)], [Date.UTC(2026, 7, 19, 8), Date.UTC(2026, 7, 21, 12)]];

export function replayAll(bars, rules = [RULE]) {
  const states = rules.map(freshState);
  for (const bar of bars) states.forEach((s, i) => feed(s, bar, rules[i]));
  return states;
}

function facts(trades) {
  const nets = trades.map((t) => t.net), wins = nets.filter((x) => x > 0), rest = nets.filter((x) => x <= 0);
  return { trades: nets.length, won: wins.length, wins: round(wins.length / nets.length * 100, 1), gain: round(mean(wins) * 100), loss: round(mean(rest) * 100), worth: grow(nets) };
}

/** The deepest fall of an account that puts everything into every trade, looked at every minute, an open trade at its worst price but never beyond the stop. */
function deepest(trades, barAt) {
  let money = 1, top = 1, fall = 0;
  for (const { side, entry, time, exitTime, net } of trades) {
    for (let t = time; t < exitTime; t += M) {
      const { h, l, c } = barAt(t);
      fall = Math.max(fall, 1 - money * (1 + Math.max(-RULE.stop, side * ((side > 0 ? l : h) / entry - 1))) / top);
      top = Math.max(top, money * (1 + Math.min(RULE.goal, side * (c / entry - 1))));
    }
    money *= 1 + net;
    top = Math.max(top, money);
    fall = Math.max(fall, 1 - money / top);
  }
  return fall;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , folder, file, sample] = process.argv;
  if (!folder || !existsSync(folder)) throw new Error("Usage: node tools/ters.mjs <folder of 1-minute candles> [file for all trades] [folder for a sample]");
  const bytes = readFileSync(`${folder}/ETH.bin`), x = new Float64Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length)), bars = Array.from({ length: x.length / 5 }, (_, i) => ({ t: x[i * 5], h: x[i * 5 + 2], l: x[i * 5 + 3], c: x[i * 5 + 4] }));
  bars.forEach((b, i) => { if (i && b.t - bars[i - 1].t !== M) throw new Error(`Hole at ${b.t}`); });
  const first = bars[0].t, to = bars.at(-1).t + M, barAt = (t) => bars[(t - first) / M], rates = JSON.parse(readFileSync(`${folder}/ETH.fund.json`, "utf8"));
  const paid = (from, end) => rates.reduce((sum, [t, r]) => (t >= from && t < end ? sum + r : sum), 0), priced = (list) => list.map((t) => ({ ...t, net: netOf(t, t.exit) - t.side * paid(t.time, t.exitTime) }));
  const states = replayAll(bars, STOPS.map((stop) => ({ ...RULE, stop }))), all = states.map((s) => priced(s.trades)), trades = all[STOPS.indexOf(RULE.stop)], recent = (list) => list.filter((t) => t.time >= to - YEAR), nets = (list) => list.map((t) => t.net);
  // Entered later at the price of that minute, with the same goal and stop. A trade that is over by then is not entered.
  const late = LATE.map((m) => { const list = trades.filter((t) => t.time + m * M < t.exitTime).map((t) => netOf({ side: t.side, entry: barAt(t.time + (m - 1) * M).c }, t.exit) - t.side * paid(t.time + m * M, t.exitTime)); return [m, list.length, grow(list)]; });
  // How far the price went against each trade; a leveraged position is gone a little before the whole stake is lost.
  const against = trades.map(({ side, entry, time, exitTime }) => { let far = 0; for (let t = time; t < exitTime; t += M) { const { h, l } = barAt(t); far = Math.max(far, side > 0 ? 1 - l / entry : h / entry - 1); } return far; });
  const hours = trades.map((t) => (t.exitTime - t.time) / 3600000).sort((a, b) => a - b);
  const result = {
    version: RULE.version, from: first, to, all: { ...facts(trades), fall: round(deepest(trades, barAt) * 100, 0), hold: Math.round(1000 * bars.at(-1).c / bars[0].c), long: facts(trades.filter((t) => t.side === LONG)), short: facts(trades.filter((t) => t.side === SHORT)), slip: grow(nets(trades).map((n) => n - 0.001)) },
    year: { from: to - YEAR, ...facts(recent(trades)), fall: round(deepest(recent(trades), barAt) * 100, 0), hold: Math.round(1000 * bars.at(-1).c / barAt(to - YEAR - M).c) },
    years: YEARS.map((y) => { const list = trades.filter((t) => yearOf(t.time) === y), start = Math.max(first, Date.UTC(y, 0, 1)), end = Math.min(to, Date.UTC(y + 1, 0, 1)); return [y, list.length, list.filter((t) => t.net > 0).length, grow(nets(list)), Math.round(1000 * barAt(end - M).c / (start === first ? bars[0].c : barAt(start - M).c))]; }),
    stops: STOPS.map((stop, i) => [stop, grow(nets(all[i])), grow(nets(recent(all[i])))]), late, wiped: LEVERAGE.map((k) => [k, against.filter((far) => far > 1 / k - 0.005).length]), hours: round(hours[hours.length >> 1], 1), days: round(hours.at(-1) / 24, 0),
  };
  writeFileSync(new URL("../ters/deneme.json", import.meta.url), `${JSON.stringify(result)}\n`);
  if (file) writeFileSync(file, trades.map((t) => [t.side, t.time, t.entry, t.exitTime, t.exit.toFixed(6), t.reason, t.net.toFixed(8)].join(",")).join("\n"));
  if (sample) writeFileSync(`${sample}/sample.csv.gz`, gzipSync(`t,h,l,c\n${SAMPLE.flatMap(([a, z]) => bars.slice((a - first) / M, (z - first) / M).map((b) => [b.t, b.h, b.l, b.c].join(","))).join("\n")}\n`, { level: 9 }));
  console.log(JSON.stringify(result, null, 1).replace(/\n\s+(?=[\d\]"-])/g, " "));
}
