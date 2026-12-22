import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildPerformance } from "../tools/backtest.mjs";

const performance = buildPerformance();
const list = ({ won, lost, tied }) => [won, lost, tied];

test("backtest totals, coin split and losing streaks", () => {
  const { horizons } = performance;
  assert.deepEqual(list(horizons[10].total), [671, 356, 2]);
  assert.deepEqual(list(horizons[30].total), [632, 395, 0]);
  assert.deepEqual(list(horizons[60].total), [595, 429, 1]);
  assert.deepEqual(list(horizons[10].coins.BTC), [364, 205, 1]);
  assert.deepEqual(list(horizons[10].coins.ETH), [307, 151, 1]);
  assert.deepEqual([10, 30, 60].map((h) => horizons[h].longestLosingStreak), [11, 12, 16]);
});

test("weekly bars add up to the totals", () => {
  for (const { total, weekly } of Object.values(performance.horizons)) {
    for (const key of ["won", "lost", "tied"]) assert.equal(weekly.reduce((n, w) => n + w[key], 0), total[key]);
  }
});

test("data/performance.json is up to date", () => {
  assert.deepEqual(JSON.parse(readFileSync(new URL("../data/performance.json", import.meta.url), "utf8")), performance);
});
