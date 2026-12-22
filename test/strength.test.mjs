import test from "node:test";
import assert from "node:assert/strict";
import { directionVotes, quarterMove, strengthOf } from "../js/strength.js";
import { loadCandles, loadCoreExpected, loadHistory } from "../tools/dataset.mjs";

const START = 1781791800000 - 1781791800000 % 3600000;
/** `move(k)` is the close of candle k. */
const series = (n, move) => Array.from({ length: n }, (_, k) => {
  const c = move(k), o = k ? move(k - 1) : c;
  return { t: START + k * 300000, o, c, h: Math.max(o, c) + 0.01, l: Math.min(o, c) - 0.01, v: 1 };
});
const wave = (k) => 1000 + Math.sin(k * 2.4) * 2;

test("a steady rise at the end turns every direction vote up, a fall down", () => {
  for (const sign of [1, -1]) {
    const candles = series(720, (k) => 1000 + (k < 700 ? Math.sin(k * 2.4) * 2 : 0) + sign * Math.max(0, k - 640) * 0.8);
    const { rsi, ...votes } = directionVotes(candles, 719, sign);
    assert.deepEqual(Object.values(votes), Array(7).fill(sign), JSON.stringify(votes));
    assert.ok(rsi !== sign);
    const { score, strong } = strengthOf(candles, 719, sign, sign);
    assert.ok(score >= 6 && strong);
    assert.equal(strengthOf(candles, 719, -sign, sign).score, -score);
    assert.equal(strengthOf(candles, 719, -sign, sign).strong, false);
  }
});

test("blocks of 15 and 60 minutes use only finished ones", () => {
  const candles = series(720, wave), at = (i) => directionVotes(candles, i, 0);
  const jump = candles.map((c, k) => (k === 717 ? { ...c, c: 5000, h: 5001 } : c));
  // Candle 717 opens a new quarter of an hour: its close may move momentum, but not the finished-quarter vote.
  assert.equal(directionVotes(jump, 717, 0).pressure, at(717).pressure);
  assert.equal(directionVotes(jump, 717, 0).hour, at(717).hour);
  assert.notEqual(directionVotes(jump, 719, 0).momentum, undefined);
});

test("too little history gives no label", () => {
  assert.equal(strengthOf(series(600, wave), 599, 1, 0), null);
  assert.notEqual(strengthOf(series(601, wave), 600, 1, 0), null);
});

test("the other coin's vote", () => {
  assert.deepEqual([quarterMove(series(5, (k) => k + 1)), quarterMove(series(5, (k) => 9 - k)), quarterMove(series(3, wave))], [1, -1, 0]);
});

test("the two-year file holds exactly the package's valid breaks with their results, and the label of this code", () => {
  const coins = loadCandles("octo/"), first = coins.BTC[1500].t, last = coins.BTC.at(-1).t;
  const rows = loadHistory().filter((r) => r.rule === "core" && r.closeTime - 300000 >= first && r.closeTime - 300000 <= last);
  const valid = loadCoreExpected().filter((e) => e.valid === "1"), mark = { 1: "+", "-1": "-", 0: "0" };
  assert.deepEqual(rows.map((r) => [r.coin, r.closeTime, r.side]), valid.map((e) => [e.coin, Number(e.openTimeMs) + 300000, e.side]));
  let compared = 0;
  rows.forEach((r, k) => {
    [10, 30, 60].forEach((h, j) => {
      // The package's candles end a few hours earlier, so it leaves its last results empty.
      if (valid[k][`r${h}`] === "") return;
      compared++;
      assert.equal(r.okx[j], mark[valid[k][`r${h}`]], `${r.closeTime} ${h}`);
    });
    const candles = coins[r.coin], other = coins[r.coin === "BTC" ? "ETH" : "BTC"], i = (r.closeTime - 300000 - candles[0].t) / 300000;
    const label = strengthOf(candles, i, r.side === "SHORT" ? 1 : -1, quarterMove(other, i));
    assert.equal(String(Number(label.strong)), r.strong, `${r.coin} ${r.closeTime}`);
  });
  assert.ok(compared > 2186 * 3 - 20);
});
