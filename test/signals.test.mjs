import test from "node:test";
import assert from "node:assert/strict";
import { cardState, currentZone, entryZones, eventNear, isSettled, makeRecord, mergeRecord, recordState, settle, upgradeRecord } from "../js/signals.js";
import { CandleSeries } from "../js/candles.js";

const T = 1797909000000, CLOSE = T + 300000, MIN = 60000;
const votes = { vRsi: -1, vBoll: 0, vVwap: -1, vRange: 0, vVol: -1 };
const evaluation = { side: "SHORT", openTime: T, close: 101, level: 100, atrPrev: 2, ext: 0.5, values: { volRatio: 1.2 }, votes, net: 3, run: 3 };
const strongOne = { votes: {}, score: 7, strong: true };
const event = { title: "ABD enflasyonu (TÜFE)", timeMs: CLOSE + 10 * MIN };
const record = (now = CLOSE + 500, { payout = 87, strength = strongOne, gate = null, ...change } = {}) => (
  makeRecord("BTC", { ...evaluation, ...change }, now, { payout, strength, event: gate }));
const context = (now, more = {}) => ({
  records: [], now, horizon: 10, payout: 87, loaded: true, feed: "fresh", upToDate: true, last: null, skipped: false, provisional: null,
  strength: strongOne, event: null, tendency: { side: "SHORT", prob: 53, word: "çok zayıf" }, levels: { up: 110, down: 90, atr: 10 }, price: 105, ...more,
});

test("record states follow the clock, each horizon with its own entry window", () => {
  const r = record();
  const at = (seconds, h = 10) => recordState(r, h, CLOSE + seconds * 1000);
  assert.deepEqual([at(-1), at(0), at(119.9), at(120), at(599), at(600), at(899), at(900)],
    [null, "SIGNAL", "SIGNAL", "LATE", "LATE", "RESULT", "RESULT", null]);
  assert.deepEqual([at(299.9, 30), at(300, 30), at(299.9, 60), at(900, 30)], ["SIGNAL", "LATE", "SIGNAL", "LATE"]);
  assert.equal(recordState(record(CLOSE + 301000), 30, CLOSE + 301000), "LATE");
  assert.deepEqual([record(CLOSE + 300000).late, record(CLOSE + 300001).late], [false, true]);
});

test("the probability falls with every zone, and a zone below break-even closes the window", () => {
  const probs = (h, strong, payout) => entryZones(h, strong, payout).map((z) => [z.end / 1000, z.prob]);
  assert.deepEqual(probs(30, true, 87), [[60, 58], [180, 57], [300, 57]]);
  assert.deepEqual(probs(30, false, 87), [[60, 55], [180, 55], [300, 54]]);
  assert.deepEqual(probs(10, false, 87), [[60, 55], [120, 54]]);
  assert.deepEqual(probs(60, false, 87), [], "53 is not above 53.5");
  assert.deepEqual(probs(30, false, 85), [[60, 55], [180, 55]], "54.05 is needed");
  const r = record(CLOSE, { strength: null });
  const zone = (seconds) => currentZone(r, 30, CLOSE + seconds * 1000)?.prob ?? null;
  assert.deepEqual([0, 59.9, 60, 180, 299.9, 300].map(zone), [55, 55, 55, 54, 54, null]);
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
  assert.equal(state(CLOSE + 210000, { provisional: valid, horizon: 60, strength: { strong: false } }), "WAIT");
  assert.equal(state(CLOSE + 210000, { provisional: valid, event }), "WAIT", "no getting ready for a signal that will not open");
  for (const more of [{ loaded: false }, { feed: "lost" }, { upToDate: false }, { provisional: valid }]) {
    assert.equal(state(CLOSE + 1000, { ...more, records: [record()] }), "SIGNAL");
  }
});

test("the percentage on the card says what it stands for", () => {
  const prob = (now, more) => cardState(context(now, more)).prob;
  assert.equal(prob(CLOSE + 1000), 53);
  assert.equal(prob(CLOSE + 1000, { feed: "lost" }), null);
  assert.equal(prob(CLOSE + 1000, { loaded: false, tendency: null }), null);
  assert.equal(prob(CLOSE + 210000, { provisional: { valid: true, side: "SHORT" }, horizon: 30 }), 58);
  const during = (seconds) => prob(CLOSE + seconds * 1000, { records: [record()], horizon: 30 });
  assert.deepEqual([during(5), during(100), during(250), during(400)], [58, 57, 57, 58]);
  assert.equal(prob(CLOSE + 1000, { records: [record(CLOSE, { gate: event })] }), null);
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
  const gated = record(CLOSE, { payout: 75 });
  assert.deepEqual([10, 30, 60].map((h) => gated.h[h].shown), [false, true, false], "57.1 is needed, the numbers are 57, 58, 56");
  const card = cardState(context(CLOSE + 1000, { records: [gated], horizon: 60 }));
  assert.deepEqual([card.word, card.gated, card.prob], ["BEKLE", true, 56]);
});

test("calendar gate: 30 minutes before and after, for five minutes on the card, never over an open signal", () => {
  const events = [{ ...event, coins: ["BTC"], lines: [] }];
  const near = (minutes, coin = "BTC") => eventNear(events, coin, event.timeMs + minutes * MIN);
  assert.deepEqual([near(-30), near(30)], [event, event]);
  assert.deepEqual([near(-30.1), near(30.1), near(0, "ETH"), eventNear([], "BTC", 1)], [null, null, null, null]);
  const gated = record(CLOSE, { gate: event });
  assert.deepEqual(gated.gated, { type: "event", ...event });
  const card = cardState(context(CLOSE + 1000, { records: [gated] }));
  assert.deepEqual([card.state, card.word, card.dimmed, card.strong], ["EVENT", "BEKLE", false, null]);
  assert.equal(cardState(context(CLOSE + 300000, { records: [gated] })).state, "WAIT");
  const older = record(CLOSE - 300000, { openTime: T - 300000 });
  const both = cardState(context(CLOSE + 1000, { records: [gated, older], horizon: 30 }));
  assert.deepEqual([both.record.id, both.others], [older.id, 0]);
});

test("the newest record is shown and the others are counted", () => {
  const older = record(CLOSE - 299000, { openTime: T - 300000 });
  const card = cardState(context(CLOSE + 1000, { records: [older, record()] }));
  assert.deepEqual([card.record.closeTime, card.others], [CLOSE, 1]);
});

const index = (mexc, okx = null) => ({ mexc, okx });
const never = () => undefined;

test("settlement: won, lost, tie, never mixed sources, never changed", () => {
  const run = (entry, exit, side = "SHORT") => {
    const r = record(CLOSE + 500, { side }), at = (indexAt, minuteAt = never) => ({ indexAt, minuteAt });
    assert.equal(settle(r, CLOSE + 1000, at(() => entry)), false);
    settle(r, CLOSE + 1500, at(() => entry));
    settle(r, CLOSE + 10 * MIN + 1500, at(() => exit, () => null));
    return r;
  };
  assert.equal(run(index(100), index(99)).h[10].result, "won");
  assert.equal(run(index(100), index(99), "LONG").h[10].result, "lost");
  assert.equal(run(index(100), index(100)).h[10].result, "tie");
  assert.equal(run(index(100), index(null, 99)).h[10].result, "unresolved");
  const backup = run(index(100, 100.1), index(null, 100.05)).h[10];
  assert.deepEqual([backup.entry, backup.exit, backup.result, backup.resolvedBy], [100.1, 100.05, "won", "okx-live"]);
  const done = run(index(100), index(99)), copy = structuredClone(done.h[10]);
  settle(done, CLOSE + 11 * MIN, { indexAt: () => index(500), minuteAt: never });
  assert.deepEqual([done.p0, done.h[10], done.h[30].result], [100, copy, null]);
  const stored = structuredClone(done);
  mergeRecord(stored, run(index(7), index(8)));
  assert.deepEqual([stored.p0, stored.h[10]], [100, copy]);
});

test("what the page slept through is settled from one-minute candles, both ends from the same ones", () => {
  const r = record(CLOSE + 40 * MIN), minutes = new Map([[CLOSE, 100], [CLOSE + 10 * MIN, 99]]);
  const sources = { indexAt: () => index(null), minuteAt: (ts) => minutes.get(ts) };
  settle(r, CLOSE + 40 * MIN, sources);
  assert.deepEqual([r.src, r.p0, r.h[10].result, r.h[10].resolvedBy, r.h[30].result], ["okx-1m", 100, "won", "okx-1m", null], "30 minutes still waits for its candle");
  assert.equal(isSettled(r), false);
  minutes.set(CLOSE + 30 * MIN, null);
  settle(r, CLOSE + 41 * MIN, sources);
  assert.equal(r.h[30].result, "unresolved", "the exchange has no such candle");
  assert.deepEqual([r.ladder[15].h[10], r.ladder[60].h[10]], ["unresolved", null]);
});

test("the ladder follows later entries, each to its own exit", () => {
  const r = record(), price = (ts) => 100 - Math.abs((ts - CLOSE) / MIN - 5) * 0.1;
  const sources = { indexAt: (ts) => index(price(ts)), minuteAt: never };
  for (let ts = CLOSE; ts <= CLOSE + 70 * MIN; ts += 15000) settle(r, ts, sources);
  assert.ok(isSettled(r));
  assert.deepEqual([r.h[10].result, r.ladder[60].h[10], r.ladder[300].h[10]], ["tie", "won", "won"]);
  assert.equal(r.ladder[30].entry.mexc, price(CLOSE + 30000));
});

test("the user's trade: own exit, a suggestion when the phone was elsewhere", () => {
  const trade = (entry) => ({ at: CLOSE + 40000, horizon: 10, entry, exitTime: CLOSE + 40000 + 10 * MIN, exit: null, result: null, resolvedBy: null, own: null });
  const run = (entry, exit, minute) => {
    const r = record();
    r.trades.push(trade(entry));
    settle(r, CLOSE + 12 * MIN, { indexAt: (ts) => (ts === r.trades[0].exitTime ? exit : index(1)), minuteAt: () => minute });
    return [r.trades[0].result, r.trades[0].resolvedBy];
  };
  assert.deepEqual(run(index(100, 100), index(99, 99)), ["won", "mexc-live"]);
  assert.deepEqual(run(index(100, 100), index(null), 101), ["lost", "okx-1m"]);
  assert.deepEqual(run(index(100, 100), index(null), undefined), [null, null]);
  assert.deepEqual(run(index(100), index(null), 99), ["unresolved", null]);
});

test("a record of site 0.2.0 keeps its result and its numbers", () => {
  const old = {
    id: `core-1.0.0|BTC|${CLOSE}`, ruleVersion: "core-1.0.0", coin: "BTC", side: "SHORT", openTime: T, closeTime: CLOSE, lockedAt: CLOSE + 400, late: false,
    payout: 87, breakEven: 53.5, inputs: { votes }, src: "mexc", p0: 100, entry: { mexc: 100, okx: 100.2 }, ladder: null, actual: null, det: {},
    h: Object.fromEntries([10, 30, 60].map((h) => [h, { prob: 64, shown: true, exitTime: CLOSE + h * MIN, exit: h === 10 ? 99 : null, result: h === 10 ? "won" : null, resolvedBy: h === 10 ? "okx-live" : null }])),
  };
  const r = upgradeRecord(structuredClone(old));
  assert.deepEqual([r.h[10].result, r.h[10].entry, r.h[30].entry, r.strong, r.trades], ["won", 100.2, null, null, []]);
  assert.deepEqual([recordState(r, 30, CLOSE + 59000), recordState(r, 30, CLOSE + 61000)], ["SIGNAL", "LATE"]);
  settle(r, CLOSE + 30 * MIN + 2000, { indexAt: () => index(90), minuteAt: never });
  assert.deepEqual([r.h[10].exit, r.h[30].result], [99, "won"]);
  assert.equal(upgradeRecord(r), r);
});

test("candle series: duplicates, disorder and gaps", () => {
  const s = new CandleSeries(), c = (k, close = k) => ({ t: k * 300000, c: close });
  s.add([c(3), c(1), c(2), c(5)]);
  assert.deepEqual(s.run.map((x) => x.c), [5]);
  s.add([c(4), c(2, 99)]);
  assert.deepEqual(s.run.map((x) => x.c), [1, 2, 3, 4, 5]);
});
