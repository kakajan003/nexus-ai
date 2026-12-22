import test from "node:test";
import assert from "node:assert/strict";
import { arrivalOdds, breakEven, computeSeries, evaluateAt, evaluateLast, evaluateProvisional } from "../js/engine.js";
import { HORIZONS } from "../js/config.js";
import { findBreaks, loadCandles, loadExpected } from "../tools/dataset.mjs";

const coins = loadCandles();
const breaks = findBreaks(coins);
const expected = loadExpected();

test("finds exactly the expected breaks and valid signals", () => {
  assert.equal(breaks.length, 2433);
  assert.equal(breaks.filter((b) => b.valid).length, 1029);
  const key = (coin, time) => `${coin}|${time}`;
  assert.deepEqual(
    breaks.map((b) => key(b.coin, b.openTime)).sort(),
    expected.map((e) => key(e.coin, e.openTimeMs)).sort(),
  );
});

test("every field of every break matches expected-signals.csv", () => {
  const found = new Map(breaks.map((b) => [`${b.coin}|${b.openTime}`, b]));
  for (const e of expected) {
    const id = `${e.coin}|${e.openTimeMs}`, b = found.get(id);
    assert.equal(b.side, e.side, id);
    assert.equal(b.level, Number(e.level), id);
    assert.equal(b.close, Number(e.close), id);
    for (const name of ["vRsi", "vBoll", "vVwap", "vRange", "vVol"]) assert.equal(b.votes[name], Number(e[name]), `${id} ${name}`);
    assert.equal(b.net, Number(e.net), id);
    assert.equal(b.run, Number(e.run), id);
    assert.equal(b.valid, e.valid === "1", id);
    assert.ok(Math.abs(b.ext - Number(e.ext)) <= 0.000002, `${id} ext`);
    assert.ok(Math.abs(b.values.volRatio - Number(e.volRatio)) <= 0.000002, `${id} volRatio`);
    for (const h of HORIZONS) assert.equal(b.results[h], e[`r${h}`] === "" ? null : Number(e[`r${h}`]), `${id} r${h}`);
  }
});

test("a candle's evaluation never depends on later candles", () => {
  const candles = coins.BTC.slice(0, 3000);
  const series = computeSeries(candles);
  for (const i of [600, 1500, 2400]) assert.deepEqual(evaluateLast(candles.slice(0, i + 1)), evaluateAt(series, i));
  assert.deepEqual(evaluateProvisional(candles.slice(0, 2999), candles[2999]), evaluateAt(series, 2999));
});

test("too little history gives no signal", () => {
  assert.equal(evaluateLast([]), null);
  for (const n of [1, 2, 30, 100, 288]) assert.equal(evaluateLast(coins.ETH.slice(0, n)).valid, false);
});

test("arrival odds and break-even", () => {
  assert.deepEqual(arrivalOdds(0, 10), { close: 48, valid: 22 });
  assert.deepEqual(arrivalOdds(0.25, 60), { close: 76, valid: 35 });
  assert.deepEqual(arrivalOdds(0.2501, 30), { close: 56, valid: 24 });
  assert.deepEqual(arrivalOdds(20, 60), { close: 1, valid: 1 });
  assert.equal(arrivalOdds(-0.1, 10), null);
  assert.equal(arrivalOdds(NaN, 10), null);
  assert.ok(Math.abs(breakEven(87) - 53.4759) < 0.0001);
});
