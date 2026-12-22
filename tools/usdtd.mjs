// Runs the rule of usdtd/ over the 4-hour closes since April 2020 and writes usdtd/deneme.json, the numbers its page shows.
// Usage: node tools/usdtd.mjs <folder written by tools/trend-data.py> [file for all trades] [file for a sample of the closes]
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { RULE, SETTLED, netOf, nextMean, shareOf, step } from "../usdtd/js/rule.js";

const M = 300000, H = 3600000, CAPITAL = 1000, WARM_UP = 600, SAMPLE = Date.UTC(2025, 8, 20), YEARS = [2020, 2021, 2022, 2023, 2024, 2025, 2026], CHOSEN_BEFORE = 2024;
export const SUPPLIES = JSON.parse(readFileSync(new URL("../usdtd/arz.json", import.meta.url), "utf8"));
export const COINS = Object.keys(SUPPLIES.at(-1).supply).filter((c) => c !== "USDT");

/** 5-minute candles without holes: { t, h, l, c } as columns. */
function load(folder, coin) {
  const bytes = readFileSync(`${folder}/${coin}.bin`), x = new Float64Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length)), n = x.length / 5, start = x[0];
  for (let i = 1; i < n; i++) if (x[i * 5] !== start + i * M) throw new Error(`${coin}: hole at ${x[i * 5]}`);
  return { start, end: start + n * M, low: (t) => x[(t - start) / M * 5 + 3], close: (t) => x[(t - start) / M * 5 + 4] };
}

/** USDT.D of one row of supplies on every 4-hour candle of [from, to), with only the coins that had SETTLED candles before the row began. */
export function sharesOf(closes, { from, supply }, warmUp, to) {
  const begin = Date.parse(from), used = Object.fromEntries(Object.entries(supply).filter(([c]) => c === "USDT" || closes[c].start <= begin - SETTLED * RULE.barMs));
  const list = [];
  for (let t = Math.max(begin - warmUp * RULE.barMs, ...Object.keys(used).filter((c) => c !== "USDT").map((c) => Math.ceil(closes[c].start / RULE.barMs) * RULE.barMs)); t < to; t += RULE.barMs) {
    const prices = Object.fromEntries(Object.keys(used).filter((c) => c !== "USDT").map((c) => [c, closes[c].at(t)]));
    list.push({ t, price: prices.ETH, share: shareOf(prices, used) });
  }
  return list;
}

/** Year after year with the supplies known when it began, as the page would have done it: { position, trades, bars }. */
export function replay(closes, rows, to) {
  const state = { position: null, trades: [], bars: [] };
  rows.forEach((row, i) => {
    const begin = Date.parse(row.from), end = Math.min(to, i + 1 < rows.length ? Date.parse(rows[i + 1].from) : to);
    let mean = null;
    for (const bar of begin < end ? sharesOf(closes, row, WARM_UP, end) : []) {
      if (bar.t >= begin) { step(state, bar, mean); state.bars.push(bar); }
      mean = nextMean(mean, bar.share);
    }
  });
  return state;
}

const round = (x, digits = 2) => Number(x.toFixed(digits)) + 0, mean = (list) => list.reduce((a, b) => a + b, 0) / list.length, grow = (list) => Math.round(list.reduce((a, x) => a * (1 + x), CAPITAL)), yearOf = (t) => new Date(t).getUTCFullYear();

/** The whole account in every trade at `x` times its size: [x, what 1000 dollars became, deepest fall in percent]. */
function borrowed(nets, x) {
  let money = CAPITAL, top = CAPITAL, fall = 0;
  for (const net of nets) { money = Math.max(0, money * (1 + x * net)); top = Math.max(top, money); fall = Math.max(fall, 1 - money / top); }
  return [x, Math.round(money), round(fall * 100, 0)];
}

function facts(trades) {
  const nets = trades.map((t) => t.net), wins = nets.filter((x) => x > 0), rest = nets.filter((x) => x <= 0), held = trades.map((t) => t.exitTime - t.time).sort((a, b) => a - b);
  let run = 0, longest = 0;
  for (const x of nets) { run = x > 0 ? 0 : run + 1; longest = Math.max(longest, run); }
  return {
    trades: nets.length, wins: round(wins.length / nets.length * 100, 0), gain: round(mean(wins) * 100), loss: round(mean(rest) * 100), worth: grow(nets), run: longest, worst: round(Math.min(...nets) * 100, 1), deep: round(Math.min(...trades.map((t) => t.worst)) * -100, 1),
    withoutBest: grow([...nets].sort((a, b) => a - b).slice(0, -3)), hours: Math.round(held[held.length >> 1] / H), days: round(held.at(-1) / H / 24, 0), late: Object.fromEntries(Object.entries(trades[0].late).map(([h]) => [h, grow(trades.map((t) => t.late[h]))])), stops: Object.fromEntries(Object.entries(trades[0].stops).map(([s]) => [s, grow(trades.map((t) => t.stops[s]))])),
    leverage: [2, 3, 5, 10].map((x) => borrowed(nets, x)),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , folder, list, sample] = process.argv;
  if (!folder || !existsSync(folder)) throw new Error("Usage: node tools/usdtd.mjs <folder of candles> [file for all trades] [file for a sample]");
  const five = Object.fromEntries(COINS.map((c) => [c, load(folder, c)])), eth = five.ETH, to = Math.floor(eth.end / RULE.barMs) * RULE.barMs;
  const closes = Object.fromEntries(COINS.map((c) => [c, { start: five[c].start, at: (t) => five[c].close(t + RULE.barMs - M) }]));
  // A row that begins after the last candle is only for the page.
  const state = replay(closes, SUPPLIES.filter((r) => Date.parse(r.from) < to), to), rates = JSON.parse(readFileSync(`${folder}/ETH.fund.json`, "utf8"));
  const paid = (a, b) => rates.reduce((sum, [t, r]) => (t >= a && t < b ? sum + r : sum), 0), last = state.bars.at(-1);
  if (state.position) state.trades.push({ ...state.position, exit: last.price, exitTime: last.t + RULE.barMs, open: true });
  for (const t of state.trades) {
    const at = (x) => eth.close(Math.min(x, to) - M), funding = -paid(t.time, t.exitTime);
    t.net = netOf(t, t.exit) + funding;
    t.worst = 0;
    t.stops = {};
    for (let x = t.time; x < t.exitTime; x += M) t.worst = Math.min(t.worst, eth.low(x) / t.entry - 1);
    for (const s of [3, 5, 8, 10]) t.stops[s] = t.worst <= -s / 100 ? netOf(t, t.entry * (1 - s / 100)) + Math.min(0, funding) : t.net;
    t.late = Object.fromEntries([1, 2, 4, 8, 12, 24, 48].map((h) => [h, t.time + h * H < t.exitTime ? netOf({ entry: at(t.time + h * H) }, t.exit) - paid(t.time + h * H, t.exitTime) : 0]));
  }
  // The account at every 4-hour close, an open trade at its price of that moment; the deepest fall uses the lows in between.
  let money = CAPITAL, top = CAPITAL, k = 0;
  const falls = { before: 0, after: 0 }, ends = {}, holds = {};
  for (const bar of state.bars) {
    const end = bar.t + RULE.barMs, year = yearOf(bar.t);
    const t = state.trades[k], inside = t && bar.t >= t.time, value = (p, until) => money * (1 + netOf(t, p) - paid(t.time, until));
    let low = money, now = money;
    if (inside) {
      let l = Infinity;
      for (let x = bar.t; x < end; x += M) l = Math.min(l, eth.low(x));
      low = value(l, end); now = value(bar.price, end);
      if (end >= t.exitTime) { money *= 1 + t.net; now = money; k++; }
    }
    falls[year < CHOSEN_BEFORE ? "before" : "after"] = Math.max(falls[year < CHOSEN_BEFORE ? "before" : "after"], 1 - Math.min(low, now) / top);
    top = Math.max(top, now);
    ends[year] = now; holds[year] = bar.price;
  }
  const first = state.bars[0], startPrice = closes.ETH.at(first.t - RULE.barMs), years = YEARS.map((y, i) => [y, Math.round(CAPITAL * ends[y] / (i ? ends[y - 1] : CAPITAL)), Math.round(CAPITAL * holds[y] / (i ? holds[y - 1] : startPrice))]);
  const split = Date.UTC(CHOSEN_BEFORE, 0, 1), before = state.trades.filter((t) => t.time < split), after = state.trades.filter((t) => t.time >= split);
  const result = { version: RULE.version, from: first.t, to, before: { ...facts(before), fall: round(falls.before * 100, 0) }, after: { ...facts(after), fall: round(falls.after * 100, 0), hold: Math.round(CAPITAL * holds[2026] / holds[2023]) }, years };
  writeFileSync(new URL("../usdtd/deneme.json", import.meta.url), `${JSON.stringify(result)}\n`);
  if (list) writeFileSync(list, state.trades.map((t) => [t.time, t.entry, t.exitTime, t.exit, t.net.toFixed(8)].join(",")).join("\n"));
  if (sample) {
    const rows = [["t", ...COINS].join(",")];
    for (let t = SAMPLE; t < to; t += RULE.barMs) rows.push([t, ...COINS.map((c) => closes[c].at(t))].join(","));
    writeFileSync(sample, gzipSync(`${rows.join("\n")}\n`, { level: 9 }));
  }
  console.log(JSON.stringify(result, null, 1).replace(/\n\s+(?=[\d\]])/g, " "));
}
