import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { HORIZONS, PROB, RULE } from "../js/config.js";
import { UNSEEN_UNTIL, buildPerformance, longestLosingStreak, shownRates, tally, unseenSignals } from "../tools/backtest.mjs";
import { findBreaks, loadCandles, loadHistory } from "../tools/dataset.mjs";

const signals = findBreaks(loadCandles()).filter((b) => b.valid), rows = loadHistory();
const performance = buildPerformance(rows, signals);
const list = ({ won, lost, tied }) => [won, lost, tied];
const results = (h, coin) => signals.filter((s) => !coin || s.coin === coin).map((s) => s.results[h]);

test("the first package's 94 days: totals, coin split and losing streaks", () => {
  assert.deepEqual(HORIZONS.map((h) => list(tally(results(h)))), [[671, 356, 2], [632, 395, 0], [595, 429, 1]]);
  assert.deepEqual(["BTC", "ETH"].map((c) => list(tally(results(10, c)))), [[364, 205, 1], [307, 151, 1]]);
  assert.deepEqual(HORIZONS.map((h) => longestLosingStreak(results(h))), [11, 12, 16]);
  assert.deepEqual(HORIZONS.map((h) => list(performance.horizons[h].firstPackage)), [[671, 356, 2], [632, 395, 0], [595, 429, 1]]);
});

test("the past record holds only days that no rule had seen", () => {
  const unseen = unseenSignals(rows);
  assert.ok(unseen.every((r) => r.closeTime < UNSEEN_UNTIL));
  assert.ok(UNSEEN_UNTIL <= loadCandles("octo/").BTC[0].t && UNSEEN_UNTIL < loadCandles().BTC[0].t);
  for (const p of Object.values(performance.horizons)) {
    for (const parts of [Object.values(p.coins), [p.strong, p.normal], p.monthly]) {
      for (const key of ["won", "lost", "tied"]) assert.equal(parts.reduce((n, x) => n + x[key], 0), p.total[key]);
    }
  }
});

test("no shown percentage is higher than what those days gave", () => {
  for (const label of ["strong", "normal"]) for (const h of HORIZONS) {
    assert.deepEqual(PROB[label][h], shownRates(unseenSignals(rows), label, h), `${label} ${h}`);
  }
});

test("the deciding rule's constants are the ones of core-1.0.0", () => {
  assert.deepEqual({ ...RULE }, {
    smoothing: 14, bollWindow: 20, bollWidth: 2, rsiLow: 30, rsiHigh: 70, vwapDistance: 3, rangeWindow: 288, rangeLow: 0.1, rangeHigh: 0.9,
    volumeWindow: 20, volumeRatio: 2, levelWindow: 48, volaWindow: 1440, volaMinimum: 288, minExt: 0.3, maxVolRatio: 1.8, minNet: 1, runWindow: 3, minRun: 2,
  });
});

test("data/performance.json is up to date", () => {
  assert.deepEqual(JSON.parse(readFileSync(new URL("../data/performance.json", import.meta.url), "utf8")), performance);
});
