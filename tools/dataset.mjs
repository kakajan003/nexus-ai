import { readFileSync } from "node:fs";
import { computeSeries, evaluateAt } from "../js/engine.js";
import { CANDLE_MS, HORIZONS } from "../js/config.js";

export const FIRST_INDEX = 600;
const read = (name) => readFileSync(new URL(`../data/${name}`, import.meta.url), "utf8")
  .trim().split(/\r?\n/).map((line) => line.split(","));

export function loadCandles() {
  const coins = {};
  for (const [coin, ...cells] of read("candles-5m.csv").slice(1)) {
    const [t, o, h, l, c, v] = cells.map(Number);
    (coins[coin] ??= []).push({ t, o, h, l, c, v });
  }
  return coins;
}

export function loadExpected() {
  const [header, ...rows] = read("expected-signals.csv");
  return rows.map((row) => Object.fromEntries(header.map((name, k) => [name, row[k]])));
}

/** Every break from FIRST_INDEX on, ordered by time and then BTC before ETH. */
export function findBreaks(coins) {
  const breaks = [];
  for (const [coin, candles] of Object.entries(coins)) {
    const series = computeSeries(candles);
    for (let i = FIRST_INDEX; i < candles.length; i++) {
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
