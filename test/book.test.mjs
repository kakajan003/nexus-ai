import test from "node:test";
import assert from "node:assert/strict";
import { checkRecord, count, liveRecord, rowOf, stopLight } from "../js/book.js";
import { makeRecord, makeSilentRecord } from "../js/signals.js";

const T = 1797909000000, SLOT = 600000;
const evaluation = (k) => ({ side: "LONG", openTime: T + k * SLOT, close: 1, level: 1, atrPrev: 1, ext: 1, values: { volRatio: 1 }, votes: {}, net: 1, run: 2 });
const make = (k, result, { coin = "BTC", strong = false, event = null, late = false } = {}) => {
  const r = makeRecord(coin, evaluation(k), T + k * SLOT + 300000 + (late ? 400000 : 500), { payout: 87, strength: { score: strong ? 7 : 1, strong }, event });
  for (const h of [10, 30, 60]) { r.h[h].result = result; r.ladder[60].h[h] = result === "won" ? "lost" : "won"; }
  return r;
};
const rows = (list) => list.map(rowOf);

test("counting: ties and unresolved ones never enter the rate", () => {
  assert.deepEqual(count(["won", "won", "lost", "tie", "unresolved", null]), { won: 2, lost: 1, tied: 1, settled: 3, rate: 2 / 3 * 100 });
  assert.equal(count(["tie", null]).rate, null);
});

test("the live record keeps rules, labels, event signals, late ones and trades apart", () => {
  const silent = makeSilentRecord("BTC", { side: "SHORT", openTime: T, close: 1, S: 2, sigma: 1, arms: {}, score: 0.5 }, T + 300500, {});
  silent.h[30].result = "lost";
  const event = { title: "x", timeMs: T };
  const traded = make(3, "won", { strong: true });
  traded.trades.push({ at: 5, horizon: 30, result: "lost", own: "won" }, { at: 6, horizon: 10, result: "won", own: null });
  const r = liveRecord(rows([make(0, "won", { strong: true }), make(0, "lost", { coin: "ETH" }), make(1, "won", { late: true }), make(2, "won", { event }), traded, silent]), 30);
  assert.deepEqual([r.research.won, r.research.lost], [3, 1]);
  assert.deepEqual([r.strong.won, r.normal.won, r.normal.lost], [2, 1, 1]);
  assert.deepEqual([r.silent.lost, r.silent.won, r.event.won], [1, 0, 1]);
  assert.deepEqual([r.executable.won, r.executable.lost, r.away], [1, 2, 1], "one minute later, and only what the phone showed in time");
  assert.deepEqual([r.own.won, r.own.lost, r.trades.length], [1, 0, 2]);
  assert.equal(r.slots, 3, "BTC and ETH in the same ten minutes are one");
  assert.ok(r.latest.every((s) => !s.event && !s.silent) && r.latest[0].closeTime >= r.latest.at(-1).closeTime);
});

test("stop light: trial below 100, then the last 100 against break-even", () => {
  const of = (results) => stopLight(rows(results.map((x, k) => make(k, x))), 87);
  const mix = (won, lost) => [...Array(won).fill("won"), ...Array(lost).fill("lost")];
  assert.deepEqual(of(mix(60, 39)), { state: "trial", n: 99 });
  assert.equal(of([...mix(60, 39), "tie", "unresolved"]).state, "trial");
  assert.equal(of(mix(53, 47)).state, "stop");
  assert.equal(of(mix(54, 46)).state, "go");
  assert.equal(of([...mix(100, 0), ...mix(50, 50)]).state, "stop", "only the last 100 count");
  assert.equal(of([...mix(0, 100), ...mix(60, 40)]).state, "go", "and it recovers");
});

test("broken or hostile records are refused", () => {
  const broken = [
    (r) => { r.id = "x"; }, (r) => { r.coin = "<img>"; }, (r) => { r.side = "<b>"; }, (r) => { r.closeTime = "1"; }, (r) => { r.h[30].result = "<i>"; },
    (r) => { r.h[10].exit = "5"; }, (r) => { delete r.h[60]; }, (r) => { r.trades = [{ at: 1, horizon: 5 }]; }, (r) => { r.ladder.x = r.ladder[60]; },
    (r) => { r.gated = { type: "event", title: 1, timeMs: 1 }; }, (r) => { r.h[10].zones = [{ end: 1, prob: "<b>" }]; }, (r) => { r.ruleVersion = "core-9"; },
    (r) => { delete r.inputs.votes; }, (r) => { r.inputs.ext = "<b>"; }, (r) => { r.inputs.strength = { score: "9" }; }, (r) => { r.payout = null; },
  ];
  for (const [k, breakIt] of broken.entries()) {
    const r = make(0, "won");
    checkRecord(r);
    breakIt(r);
    assert.throws(() => checkRecord(r), undefined, String(k));
  }
  for (const nothing of [null, undefined, 5, "x", {}]) assert.throws(() => checkRecord(nothing));
});
