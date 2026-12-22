// Two years of closed candles from the exchanges' public addresses -> data/history-2y.csv, every signal with its results.
// Usage: node tools/history.mjs [cache folder]. The download takes about ten minutes and is kept in the cache folder.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { COINS, HORIZONS, OCTO } from "../js/config.js";
import { computeSeries, evaluateAt } from "../js/engine.js";
import { octoAt } from "../js/octo.js";
import { quarterMove, strengthOf } from "../js/strength.js";

const END = Date.UTC(2026, 11, 22, 6), START = END - 730 * 86400000;
const folder = process.argv[2] ?? fileURLToPath(new URL("../.cache/", import.meta.url));
const DELAYS = [0, 1, 2, 3, 4, 5];
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

async function getJson(url) {
  for (let wait = 1000; ; wait *= 2) {
    try {
      const response = await fetch(url);
      if (response.ok) return await response.json();
    } catch { /* Asked again below. */ }
    if (wait > 64000) throw new Error(`No answer from ${url}`);
    await sleep(wait);
  }
}

const SOURCES = {
  okx: {
    step: 300000, page: 300, columns: 5, workers: 2, gapMs: 260,
    async rows(coin, from, to) {
      const rows = [];
      for (let after = to; after > from;) {
        const { data } = await getJson(`https://www.okx.com/api/v5/market/history-candles?instId=${coin}-USDT-SWAP&bar=5m&limit=300&after=${after}`);
        if (!data?.length) break;
        rows.push(...data.map((r) => [r[0], r[1], r[2], r[3], r[4], r[6]].map(Number)));
        after = Number(data.at(-1)[0]);
      }
      return rows;
    },
  },
  bin: {
    step: 60000, page: 1000, columns: 6, workers: 4, gapMs: 120,
    async rows(coin, from, to) {
      const data = await getJson(`https://data-api.binance.vision/api/v3/klines?symbol=${coin}USDT&interval=1m&limit=1000&startTime=${from}&endTime=${to - 1}`);
      return data.map((r) => [r[0], r[1], r[2], r[3], r[4], r[5], r[9]].map(Number));
    },
  },
};

/** One flat table of numbers per source and coin; a missing candle stays NaN. */
async function table(name, coin) {
  const file = `${folder}/${name}-${coin}.bin`, { step, page, columns, workers, gapMs, rows } = SOURCES[name];
  if (existsSync(file)) {
    const bytes = readFileSync(file);
    return new Float64Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
  }
  const n = (END - START) / step, cells = new Float64Array(n * columns).fill(NaN);
  let next = 0;
  await Promise.all(Array.from({ length: workers }, async () => {
    while (next < n) {
      const first = next;
      next += page;
      const pause = sleep(gapMs);
      for (const [t, ...values] of await rows(coin, START + first * step, Math.min(END, START + (first + page) * step))) {
        const at = (t - START) / step;
        if (at >= 0 && at < n) cells.set(values.slice(0, columns), at * columns);
      }
      await pause;
    }
  }));
  mkdirSync(folder, { recursive: true });
  writeFileSync(file, Buffer.from(cells.buffer));
  return cells;
}

const MARKS = { 1: "+", "-1": "-", 0: "0" };
const mark = (side, entry, exit) => (entry > 0 && exit > 0 ? MARKS[Math.sign(exit - entry) * side] : ".");

function signals(coin, candles, sibling, minute) {
  const series = computeSeries(candles), lines = [];
  let paused = 0;
  for (let i = OCTO.firstIndex; i < candles.length; i++) {
    const core = evaluateAt(series, i), octo = octoAt(candles, i, core), close = candles[i].t + 300000;
    const add = (rule, side, label) => {
      const up = side === "LONG" ? 1 : -1, m = (close - START) / 60000 - 1;
      const okx = HORIZONS.map((h) => mark(up, candles[i].c, candles[i + h / 5]?.c)).join("");
      const late = HORIZONS.map((h) => DELAYS.map((d) => mark(up, minute(m + d), minute(m + d + h))).join(""));
      lines.push([rule, coin, close, side, label, okx, ...late]);
    };
    if (core.valid) add("core", core.side, Number(strengthOf(candles, i, core.push, quarterMove(sibling, i)).strong));
    if (octo.pass && close - paused >= OCTO.pauseMs) { paused = close; add("octo", octo.side, ""); }
  }
  return lines;
}

const jobs = COINS.flatMap((coin) => ["okx", "bin"].map((name) => [name, coin]));
const loaded = Object.fromEntries(await Promise.all(jobs.map(async ([name, coin]) => [`${name}-${coin}`, await table(name, coin)])));
const candles = Object.fromEntries(COINS.map((coin) => {
  const cells = loaded[`okx-${coin}`];
  return [coin, Array.from({ length: cells.length / 5 }, (_, i) => {
    const [o, h, l, c, v] = cells.subarray(i * 5, i * 5 + 5);
    if (!(c > 0)) throw new Error(`${coin}: a candle is missing at ${START + i * 300000}`);
    return { t: START + i * 300000, o, h, l, c, v };
  })];
}));
const lines = COINS.flatMap((coin, k) => signals(coin, candles[coin], candles[COINS[1 - k]], (m) => loaded[`bin-${coin}`][m * 6 + 3]));
lines.sort((a, b) => a[2] - b[2] || a[1].localeCompare(b[1]) || a[0].localeCompare(b[0]));
const header = "rule,coin,closeTimeMs,side,strong,okx,m10,m30,m60";
writeFileSync(new URL("../data/history-2y.csv", import.meta.url), `${header}\n${lines.map((l) => l.join(",")).join("\n")}\n`);
console.log(`${lines.length} signals`);
