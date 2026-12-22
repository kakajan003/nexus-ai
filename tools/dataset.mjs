import { readFileSync } from "node:fs";
import { computeSeries, evaluateAt } from "../js/engine.js";
import { CANDLE_MS, HORIZONS } from "../js/config.js";

export const FIRST_INDEX = 600;
const read = (name) => readFileSync(new URL(`../data/${name}`, import.meta.url), "utf8")
  .trim().split(/\r?\n/).map((line) => line.split(","));

/** `folder` is "" for the first package's 94 days or "octo/" for the second package's 181 days. */
export function loadCandles(folder = "") {
  const coins = {};
  for (const [coin, ...cells] of read(`${folder}candles-5m.csv`).slice(1)) {
    const [t, o, h, l, c, v] = cells.map(Number);
    (coins[coin] ??= []).push({ t, o, h, l, c, v });
  }
  return coins;
}

function loadTable(name) {
  const [header, ...rows] = read(name);
  return rows.map((row) => Object.fromEntries(header.map((column, k) => [column, row[k]])));
}

export const loadExpected = () => loadTable("expected-signals.csv");
export const loadOctoExpected = () => loadTable("octo/expected-signals.csv");
export const loadCoreExpected = () => loadTable("octo/expected-core.csv");
/** Two years of signals, produced by tools/history.mjs. */
export const loadHistory = () => loadTable("history-2y.csv").map((row) => ({ ...row, closeTime: Number(row.closeTimeMs) }));

/** Every break from `firstIndex` on, ordered by time and then BTC before ETH. */
export function findBreaks(coins, firstIndex = FIRST_INDEX) {
  const breaks = [];
  for (const [coin, candles] of Object.entries(coins)) {
    const series = computeSeries(candles);
    for (let i = firstIndex; i < candles.length; i++) {
      const e = evaluateAt(series, i);
      if (!e.side) continue;
      const results = {};
      for (const h of HORIZONS) {
        const exit = candles[i + h * 60000 / CANDLE_MS];
        // Adding 0 turns -0 into 0.
        results[h] = exit ? Math.sign(-e.push * (exit.c - e.close)) + 0 : null;
      }
      breaks.push({ coin, ...e, results });
    }
  }
  return breaks.sort((a, b) => a.openTime - b.openTime || a.coin.localeCompare(b.coin));
}
