// Runs the rule of yon/ over the 5-minute closes since April 2020 and writes yon/deneme.json, the numbers its page shows.
// Usage: node tools/yon.mjs <folder written by tools/trend-data.py> [file for all trades] [folder for a sample]
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { RULE, netOf, nextMeans, sideAfter, tradesOf } from "../yon/js/rule.js";
import { RULE as SHARE, SETTLED } from "../usdtd/js/rule.js";
import { COINS, SUPPLIES } from "./usdtd.mjs";

const M = RULE.barMs, B = RULE.blockMs, H = 3600000, CAPITAL = 1000, WARM_UP = 600, YEARS = [2020, 2021, 2022, 2023, 2024, 2025, 2026], SPLIT = Date.UTC(2024, 0, 1), STOPS = [3, 5, 8], GOALS = [3, 5, 10, 20];
const SAMPLE = { blocks: Date.UTC(2026, 3, 20), bars: Date.UTC(2026, 8, 10), end: Date.UTC(2026, 10, 8) };

export function load(folder, coin) {
  const bytes = readFileSync(`${folder}/${coin}.bin`), x = new Float64Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length)), n = x.length / 5, start = x[0];
  for (let i = 1; i < n; i++) if (x[i * 5] !== start + i * M) throw new Error(`${coin}: hole at ${x[i * 5]}`);
  const read = (k) => (t) => x[(t - start) / M * 5 + k];
  return { start, end: start + n * M, high: read(2), low: read(3), close: read(4) };
}

/** Every turn since the first row of supplies. Each year uses its own supplies and an average warmed up with them, as the page would have. */
export function turnsOf(coins, rows, to) {
  const turns = [];
  let side = 0;
  rows.forEach(({ from, supply }, i) => {
    const begin = Date.parse(from), end = Math.min(to, i + 1 < rows.length ? Date.parse(rows[i + 1].from) : to), used = Object.keys(supply).filter((c) => c !== "USDT" && coins[c].start <= begin - SETTLED * B);
    const weights = used.map((c) => supply[c] * (c === "BTC" || c === "ETH" ? 1 : SHARE.others)), dollars = supply.USDT * SHARE.dollars;
    const shareAt = (t) => { let worth = dollars; for (let k = 0; k < used.length; k++) worth += coins[used[k]].close(t) * weights[k]; return supply.USDT / worth; };
    let means = null;
    for (let block = Math.max(begin - WARM_UP * B, ...used.map((c) => Math.ceil(coins[c].start / B) * B)); block < end; block += B) {
      for (let t = block; block >= begin && t < block + B; t += M) {
        const now = sideAfter(side, shareAt(t), coins.BTC.close(t), means);
        if (now !== side) turns.push({ side: now, time: t + M, price: coins.ETH.close(t) });
        side = now;
      }
      means = nextMeans(means, shareAt(block + B - M), coins.BTC.close(block + B - M));
    }
  });
  return turns;
}

export const round = (x, digits = 2) => Number(x.toFixed(digits)) + 0, mean = (list) => list.reduce((a, b) => a + b, 0) / list.length, grow = (list) => Math.round(list.reduce((a, x) => a * (1 + x), CAPITAL)), yearOf = (t) => new Date(t).getUTCFullYear();

/** The whole account in every trade at `x` times its size: [x, what 1000 dollars became, deepest fall in percent]. */
function borrowed(nets, x) {
  let money = CAPITAL, top = CAPITAL, fall = 0;
  for (const net of nets) { money = Math.max(0, money * (1 + x * net)); top = Math.max(top, money); fall = Math.max(fall, 1 - money / top); }
  return [x, Math.round(money), round(fall * 100, 0)];
}

function facts(trades) {
  const nets = trades.map((t) => t.net), held = trades.map((t) => t.exitTime - t.time).sort((a, b) => a - b), part = (list) => { const wins = list.filter((x) => x > 0), rest = list.filter((x) => x <= 0); return { trades: list.length, wins: round(wins.length / list.length * 100, 0), gain: round(mean(wins) * 100), loss: round(mean(rest) * 100), worth: grow(list) }; };
  let run = 0, longest = 0;
  for (const x of nets) { run = x > 0 ? 0 : run + 1; longest = Math.max(longest, run); }
  const each = (key) => Object.fromEntries(Object.keys(trades[0][key]).map((k) => [k, grow(trades.map((t) => t[key][k]))]));
  return {
    ...part(nets), long: part(trades.filter((t) => t.side > 0).map((t) => t.net)), short: part(trades.filter((t) => t.side < 0).map((t) => t.net)), run: longest, withoutBest: grow([...nets].sort((a, b) => a - b).slice(0, -3)),
    hours: round(held[held.length >> 1] / H, 1), days: Math.ceil(held.at(-1) / H / 24), late: each("late"), stops: each("stops"), goals: each("goals"), leverage: [2, 3, 5].map((x) => borrowed(nets, x)),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , folder, list, sample] = process.argv;
  if (!folder || !existsSync(folder)) throw new Error("Usage: node tools/yon.mjs <folder of candles> [file for all trades] [folder for a sample]");
  const coins = Object.fromEntries(COINS.map((c) => [c, load(folder, c)])), eth = coins.ETH, to = Math.floor(eth.end / B) * B, turns = turnsOf(coins, SUPPLIES.filter((r) => Date.parse(r.from) < to), to);
  const rates = JSON.parse(readFileSync(`${folder}/ETH.fund.json`, "utf8")), sums = [0];
  for (const [, r] of rates) sums.push(sums.at(-1) + r);
  const upTo = (t) => { let a = 0, z = rates.length; while (a < z) { const m = (a + z) >> 1; if (rates[m][0] < t) a = m + 1; else z = m; } return sums[a]; }, price = (t) => eth.close(Math.min(t, to) - M);
  const trades = tradesOf(turns).map((t) => (t.exitTime ? t : { ...t, exitTime: to, exit: price(to), open: true })), falls = { before: 0, after: 0 }, ends = {};
  let money = CAPITAL, top = CAPITAL;
  for (const t of trades) {
    const paid = (from, until) => t.side * (upTo(until) - upTo(from)), [far, near] = t.side > 0 ? [eth.low, eth.high] : [eth.high, eth.low], key = t.time < SPLIT ? "before" : "after", hit = {};
    // The account at every 5-minute candle, an open trade at its worst price of that candle.
    for (let x = t.time; x < t.exitTime; x += M) {
      const now = t.side * (far(x) / t.entry - 1);
      for (const s of STOPS) if (now <= -s / 100) hit[-s] ??= x + M;
      for (const g of GOALS) if (t.side * (near(x) / t.entry - 1) >= g / 100) hit[g] ??= x + M;
      falls[key] = Math.max(falls[key], 1 - money * (1 + now) / top);
      top = Math.max(top, money * (1 + t.side * (eth.close(x) / t.entry - 1)));
      ends[yearOf(x)] = money * (1 + netOf(t, eth.close(x)) - paid(t.time, x + M));
    }
    t.net = netOf(t, t.exit) - paid(t.time, t.exitTime);
    // Out at a fixed distance from the entry, and no new trade before the next turn.
    const outAt = (x) => (hit[x] ? (1 - RULE.fee) ** 2 * (1 + x / 100) - 1 - paid(t.time, hit[x]) : t.net);
    t.stops = Object.fromEntries(STOPS.map((s) => [s, outAt(-s)]));
    t.goals = Object.fromEntries(GOALS.map((g) => [g, outAt(g)]));
    t.late = Object.fromEntries([[5, M], [60, H], [240, 4 * H], [480, 8 * H], [1440, 24 * H]].map(([m, ms]) => [m, t.time + ms < t.exitTime ? netOf({ side: t.side, entry: price(t.time + ms) }, t.exit) - paid(t.time + ms, t.exitTime) : 0]));
    money *= 1 + t.net;
    top = Math.max(top, money);
  }
  const done = trades.filter((t) => !t.open), open = trades.find((t) => t.open), hold = (a, b) => Math.round(CAPITAL * price(b) / price(a)), january = (y) => Math.max(Date.parse(SUPPLIES[0].from), Date.UTC(y, 0, 1));
  const result = {
    version: RULE.version, to, before: { ...facts(done.filter((t) => t.time < SPLIT)), fall: round(falls.before * 100, 0) }, after: { ...facts(done.filter((t) => t.time >= SPLIT)), fall: round(falls.after * 100, 0), hold: hold(SPLIT, to) },
    years: YEARS.map((y, i) => [y, Math.round(CAPITAL * ends[y] / (i ? ends[y - 1] : CAPITAL)), hold(january(y), Math.min(to, january(y + 1)))]), open: open ? { side: open.side, time: open.time, entry: open.entry, net: round(open.net * 100) } : null,
  };
  writeFileSync(new URL("../yon/deneme.json", import.meta.url), `${JSON.stringify(result)}\n`);
  if (list) writeFileSync(list, trades.map((t) => [t.side, t.time, t.entry, t.exitTime, t.exit, t.net.toFixed(8)].join(",")).join("\n"));
  if (sample) {
    const blocks = [["t", ...COINS.flatMap((c) => [`${c}.h`, `${c}.l`, `${c}.c`])].join(",")], bars = [["t", ...COINS].join(",")], span = (get, t, best) => best(...Array.from({ length: B / M }, (_, k) => get(t + k * M)));
    for (let t = SAMPLE.blocks; t < SAMPLE.end; t += B) blocks.push([t, ...COINS.flatMap((c) => [span(coins[c].high, t, Math.max), span(coins[c].low, t, Math.min), coins[c].close(t + B - M)])].join(","));
    for (let t = SAMPLE.bars; t < SAMPLE.end; t += M) bars.push([t, ...COINS.map((c) => coins[c].close(t))].join(","));
    writeFileSync(`${sample}/blocks.csv.gz`, gzipSync(`${blocks.join("\n")}\n`, { level: 9 }));
    writeFileSync(`${sample}/bars.csv.gz`, gzipSync(`${bars.join("\n")}\n`, { level: 9 }));
  }
  console.log(JSON.stringify(result, null, 1).replace(/\n\s+(?=[\d\]])/g, " "));
}
