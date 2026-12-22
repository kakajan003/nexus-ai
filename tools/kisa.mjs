// Runs the short trades of yon/ over the 5-minute closes since April 2020 and writes yon/kisa.json, the numbers its page shows.
// Usage: node tools/kisa.mjs <folder written by tools/trend-data.py> [file for all trades] [folder for a sample]
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { RULE, netOf } from "../yon/js/rule.js";
import { QUICK, feed, freshState } from "../yon/js/quick.js";
import { RULE as SHARE, SETTLED } from "../usdtd/js/rule.js";
import { COINS, SUPPLIES } from "./usdtd.mjs";
import { grow, load, mean, round, turnsOf, yearOf } from "./yon.mjs";

const M = RULE.barMs, B = RULE.blockMs, H = 3600000, SPLIT = Date.UTC(2024, 0, 1), YEARS = [2020, 2021, 2022, 2023, 2024, 2025, 2026], LIMITS = [0.25, 1, 4, 6, 12], LATE = [5, 15, 30, 60], SAMPLE = { from: Date.UTC(2026, 8, 10), end: Date.UTC(2026, 10, 8) };

/** Every short trade since the first row of supplies, with each of the `rules`. A new year begins with its own supplies for the day before it too, as the page would have. */
export function tradesOf(coins, rows, turns, to, rules = [QUICK]) {
  const states = rules.map(freshState), eth = coins.ETH;
  let next = 0, side = 0;
  rows.forEach(({ from, supply }, i) => {
    const begin = Date.parse(from), end = Math.min(to, i + 1 < rows.length ? Date.parse(rows[i + 1].from) : to), used = Object.keys(supply).filter((c) => c !== "USDT" && coins[c].start <= begin - SETTLED * B);
    const weights = used.map((c) => supply[c] * (c === "BTC" || c === "ETH" ? 1 : SHARE.others)), dollars = supply.USDT * SHARE.dollars;
    const shareAt = (t) => { let worth = dollars; for (let k = 0; k < used.length; k++) worth += coins[used[k]].close(t) * weights[k]; return supply.USDT / worth; };
    const before = Array.from({ length: QUICK.normal }, (_, k) => Math.log(shareAt(begin - (QUICK.normal - k) * M)));
    for (const state of states) state.logs = [...before];
    for (let t = begin; t < end; t += M) {
      while (turns[next]?.time <= t + M) side = turns[next++].side;
      const bar = { t, share: shareAt(t), h: eth.high(t), l: eth.low(t), c: eth.close(t) };
      states.forEach((state, k) => feed(state, bar, side, rules[k]));
    }
  });
  return states;
}

function facts(list) {
  const nets = list.map((t) => t.net), part = (x) => { const wins = x.filter((v) => v > 0), rest = x.filter((v) => v <= 0); return { trades: x.length, wins: round(wins.length / x.length * 100, 0), gain: round(mean(wins) * 100), loss: round(mean(rest) * 100), worth: grow(x) }; }, ways = (reason) => round(list.filter((t) => t.reason === reason).length / list.length * 100, 0);
  let run = 0, longest = 0;
  for (const x of nets) { run = x > 0 ? 0 : run + 1; longest = Math.max(longest, run); }
  return {
    ...part(nets), long: part(list.filter((t) => t.side > 0).map((t) => t.net)), short: part(list.filter((t) => t.side < 0).map((t) => t.net)), run: longest, withoutBest: grow([...nets].sort((a, b) => a - b).slice(0, -3)),
    goal: ways("goal"), stop: ways("stop"), time: ways("time"), late: Object.fromEntries(LATE.map((m) => [m, grow(list.map((t) => t.late[m]))])), slip: grow(nets.map((x) => x - 0.001)),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , folder, file, sample] = process.argv;
  if (!folder || !existsSync(folder)) throw new Error("Usage: node tools/kisa.mjs <folder of candles> [file for all trades] [folder for a sample]");
  const coins = Object.fromEntries(COINS.map((c) => [c, load(folder, c)])), eth = coins.ETH, to = Math.floor(eth.end / B) * B, rows = SUPPLIES.filter((r) => Date.parse(r.from) < to), turns = turnsOf(coins, rows, to);
  const rates = JSON.parse(readFileSync(`${folder}/ETH.fund.json`, "utf8")), sums = [0];
  for (const [, r] of rates) sums.push(sums.at(-1) + r);
  const upTo = (t) => { let a = 0, z = rates.length; while (a < z) { const m = (a + z) >> 1; if (rates[m][0] < t) a = m + 1; else z = m; } return sums[a]; };
  const priced = (list) => list.map((t) => ({ ...t, net: netOf(t, t.exit) - t.side * (upTo(t.exitTime) - upTo(t.time)) })), states = tradesOf(coins, rows, turns, to, LIMITS.map((h) => ({ ...QUICK, hold: h * H / M }))), all = states.map((s) => priced(s.trades)), trades = all[LIMITS.indexOf(QUICK.hold * M / H)], { open } = states[LIMITS.indexOf(QUICK.hold * M / H)];
  const falls = { before: 0, after: 0 };
  let money = 1, top = 1;
  for (const t of trades) {
    const key = t.time < SPLIT ? "before" : "after", far = t.side > 0 ? eth.low : eth.high;
    // The account at every 5-minute candle, an open trade at its worst price of that candle but never beyond the stop.
    for (let x = t.time; x < t.exitTime; x += M) {
      falls[key] = Math.max(falls[key], 1 - money * (1 + Math.max(-QUICK.stop, t.side * (far(x) / t.entry - 1))) / top);
      top = Math.max(top, money * (1 + Math.min(QUICK.goal, t.side * (eth.close(x) / t.entry - 1))));
    }
    t.late = Object.fromEntries(LATE.map((m) => { const at = t.time + m * 60000; return [m, at < t.exitTime ? netOf({ side: t.side, entry: eth.close(at - M) }, t.exit) - t.side * (upTo(t.exitTime) - upTo(at)) : 0]; }));
    money *= 1 + t.net;
    top = Math.max(top, money);
  }
  const part = (list, after) => list.filter((t) => (t.time >= SPLIT) === after), result = {
    version: QUICK.version, to, before: { ...facts(part(trades, false)), fall: round(falls.before * 100, 0) }, after: { ...facts(part(trades, true)), fall: round(falls.after * 100, 0), months: round((to - SPLIT) / (365.25 / 12 * 24 * H), 1) },
    years: YEARS.map((y) => { const list = trades.filter((t) => yearOf(t.time) === y).map((t) => t.net); return [y, list.length, grow(list)]; }), limits: LIMITS.map((h, k) => [h, grow(part(all[k], false).map((t) => t.net)), grow(part(all[k], true).map((t) => t.net))]),
    last: trades.slice(-10).map((t) => [t.side, t.time, t.entry, t.exitTime, round(t.exit), round(t.net * 100), t.reason]), open: open && { side: open.side, time: open.time, entry: open.entry },
  };
  writeFileSync(new URL("../yon/kisa.json", import.meta.url), `${JSON.stringify(result)}\n`);
  if (file) writeFileSync(file, trades.map((t) => [t.side, t.time, t.entry, t.exitTime, t.exit, t.net.toFixed(8)].join(",")).join("\n"));
  if (sample) {
    const lines = ["t,h,l"];
    for (let t = SAMPLE.from; t < SAMPLE.end; t += M) lines.push([t, eth.high(t), eth.low(t)].join(","));
    writeFileSync(`${sample}/eth.csv.gz`, gzipSync(`${lines.join("\n")}\n`, { level: 9 }));
  }
  console.log(JSON.stringify(result, null, 1).replace(/\n\s+(?=[\d\]"-])/g, " "));
}
