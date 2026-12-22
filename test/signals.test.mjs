import test from "node:test";
import assert from "node:assert/strict";
import { cardState, makeRecord, mergeSettled, recordState, settle } from "../js/signals.js";
import { CandleSeries } from "../js/candles.js";

const T = 1797909000000, CLOSE = T + 300000, MIN = 60000;
const votes = { vRsi: -1, vBoll: 0, vVwap: -1, vRange: 0, vVol: -1 };
const evaluation = { side: "SHORT", openTime: T, close: 101, level: 100, atrPrev: 2, ext: 0.5, values: { volRatio: 1.2 }, votes, net: 3, run: 3 };
const record = (now = CLOSE + 500, payout = 87, change = {}) => makeRecord("BTC", { ...evaluation, ...change }, now, payout);
const context = (now, more = {}) => ({
  records: [], now, horizon: 10, payout: 87, loaded: true, feed: "fresh", upToDate: true, last: null, skipped: false, provisional: null,
  levels: { up: 110, down: 90, atr: 10 }, price: 105, ...more,
});

test("record states follow the clock", () => {
  const r = record();
  const at = (seconds, h = 10) => recordState(r, h, CLOSE + seconds * 1000);
  assert.deepEqual([at(-1), at(0), at(59.9), at(60), at(599), at(600), at(899), at(900)],
    [null, "SIGNAL", "SIGNAL", "LATE", "LATE", "RESULT", "RESULT", null]);
  assert.equal(at(900, 30), "LATE");
  assert.equal(recordState(record(CLOSE + 61000), 10, CLOSE + 61000), "LATE");
});

test("idle states and their precedence", () => {
  const state = (now, more) => cardState(context(now, more)).state;
  const valid = { valid: true, side: "SHORT" };
  assert.equal(state(CLOSE + 100000, { loaded: false }), "LOADING");
  assert.equal(state(CLOSE + 100000, { feed: "starting" }), "LOADING");
  assert.equal(state(CLOSE + 100000, { feed: "lost" }), "STALE");
  assert.equal(state(CLOSE + 100000, { feed: "lost", loaded: false }), "STALE");
  assert.equal(state(CLOSE + 9999, { upToDate: false, provisional: valid }), "WAIT");
  assert.equal(state(CLOSE + 10000, { upToDate: false }), "STALE");
  assert.equal(state(CLOSE + 209999, { provisional: valid }), "WAIT");
  assert.equal(state(CLOSE + 210000, { provisional: valid }), "ARMED");
  assert.equal(cardState(context(CLOSE + 210000, { provisional: valid })).word, "BEKLE");
  assert.equal(state(CLOSE + 210000, { provisional: valid, payout: 60, horizon: 60 }), "WAIT");
  for (const more of [{ loaded: false }, { feed: "lost" }, { upToDate: false }, { provisional: valid }]) {
    assert.equal(state(CLOSE + 1000, { ...more, records: [record()] }), "SIGNAL");
  }
});

test("waiting: nearer level, beyond a level, failed break", () => {
  const near = cardState(context(CLOSE + 1000));
  assert.deepEqual([near.near, near.beyond, near.odds.up.close], [1, 0, 36]);
  assert.equal(cardState(context(CLOSE + 1000, { price: 92 })).near, -1);
  assert.equal(cardState(context(CLOSE + 1000, { price: 111 })).beyond, 1);
  const last = { side: "SHORT", valid: false, openTime: T, conditions: {} };
  assert.equal(cardState(context(CLOSE + 1000, { last })).failedBreak, last);
  assert.equal(cardState(context(CLOSE + 1000, { last: { side: null, valid: false } })).failedBreak, null);
});

test("payout gate is taken from the moment of locking", () => {
  const gated = record(CLOSE, 70);
  assert.deepEqual([10, 30, 60].map((h) => gated.h[h].shown), [true, true, false]);
  const card = cardState(context(CLOSE + 1000, { records: [gated], horizon: 60 }));
  assert.deepEqual([card.word, card.gated], ["BEKLE", true]);
});

test("the newest record is shown and the others are counted", () => {
  const older = { ...record(CLOSE - 300000 + 500), id: "older", closeTime: CLOSE - 300000 };
  older.h[10] = { ...older.h[10], exitTime: CLOSE - 300000 + 10 * MIN };
  const card = cardState(context(CLOSE + 1000, { records: [older, record()] }));
  assert.equal(card.record.closeTime, CLOSE);
  assert.equal(card.others, 1);
});

test("settlement: won, lost, tie, unresolved, never mixed sources, never changed", () => {
  const run = (entry, exit, side = "SHORT") => {
    const r = record(CLOSE + 500, 87, { side });
    assert.equal(settle(r, CLOSE + 1000, () => entry), false);
    settle(r, CLOSE + 1500, () => entry);
    settle(r, CLOSE + 10 * MIN + 1500, () => exit);
    return r;
  };
  const index = (mexc, okx = null) => ({ mexc, okx });
  assert.equal(run(index(100), index(99)).h[10].result, "won");
  assert.equal(run(index(100), index(99), "LONG").h[10].result, "lost");
  assert.equal(run(index(100), index(100)).h[10].result, "tie");
  assert.equal(run(index(100), index(null, 99)).h[10].result, "unresolved");
  assert.deepEqual(run(index(100, 100.1), index(null, 100.05)).h[10], { ...record().h[10], exit: 100.05, result: "won", resolvedBy: "okx-live" });
  const done = run(index(100), index(99)), copy = structuredClone(done.h[10]);
  settle(done, CLOSE + 11 * MIN, () => index(500));
  assert.deepEqual([done.p0, done.h[10], done.h[30].result], [100, copy, null]);
  const stored = structuredClone(done);
  mergeSettled(stored, run(index(7), index(8)));
  assert.deepEqual([stored.p0, stored.h[10]], [100, copy]);
});

test("candle series: duplicates, disorder and gaps", () => {
  const s = new CandleSeries(), c = (k, close = k) => ({ t: k * 300000, c: close });
  s.add([c(3), c(1), c(2), c(5)]);
  assert.deepEqual(s.run.map((x) => x.c), [5]);
  s.add([c(4), c(2, 99)]);
  assert.deepEqual(s.run.map((x) => x.c), [1, 2, 3, 4, 5]);
});
