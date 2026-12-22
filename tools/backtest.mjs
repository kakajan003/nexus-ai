import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { COINS, HORIZONS, RULE_VERSION } from "../js/config.js";
import { FIRST_INDEX, findBreaks, loadCandles } from "./dataset.mjs";

const WEEK_MS = 7 * 86400000;

function tally(signals, horizon) {
  const results = signals.map((s) => s.results[horizon]);
  const count = (x) => results.filter((r) => r === x).length;
  return { won: count(1), lost: count(-1), tied: count(0) };
}

function longestLosingStreak(signals, horizon) {
  let now = 0, longest = 0;
  for (const s of signals) {
    if (s.results[horizon] === 1) now = 0;
    if (s.results[horizon] === -1) longest = Math.max(longest, ++now);
  }
  return longest;
}

export function buildPerformance(coins = loadCandles()) {
  const breaks = findBreaks(coins);
  const signals = breaks.filter((b) => b.valid);
  const candles = coins.BTC;
  const start = candles[FIRST_INDEX].t;
  const weekOf = (s) => Math.floor((s.openTime - start) / WEEK_MS);
  const weeks = Math.max(...signals.map(weekOf)) + 1;
  const horizons = {};
  for (const h of HORIZONS) {
    horizons[h] = {
      total: tally(signals, h),
      coins: Object.fromEntries(COINS.map((c) => [c, tally(signals.filter((s) => s.coin === c), h)])),
      longestLosingStreak: longestLosingStreak(signals, h),
      weekly: Array.from({ length: weeks }, (_, w) => (
        { startMs: start + w * WEEK_MS, ...tally(signals.filter((s) => weekOf(s) === w), h) })),
    };
  }
  return {
    ruleVersion: RULE_VERSION,
    source: "OKX 5m candles, settled on candle closes",
    fromMs: candles[0].t,
    toMs: candles.at(-1).t + 300000,
    breaks: breaks.length,
    validSignals: signals.length,
    horizons,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const performance = buildPerformance();
  writeFileSync(new URL("../data/performance.json", import.meta.url), `${JSON.stringify(performance, null, 1)}\n`);
  console.log(`${performance.breaks} breaks, ${performance.validSignals} valid`);
  for (const h of HORIZONS) {
    const { total, coins, longestLosingStreak: streak } = performance.horizons[h];
    const text = ({ won, lost, tied }) => `${won}/${lost}/${tied}`;
    console.log(`${h} min: ${text(total)}  BTC ${text(coins.BTC)}  ETH ${text(coins.ETH)}  longest losing streak ${streak}`);
  }
}
