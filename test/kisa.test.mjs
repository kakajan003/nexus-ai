import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { RULE } from "../yon/js/rule.js";
import { Market } from "../yon/js/market.js";
import { DEPTH, LISTED_MS, QUICK, Quick, endOf, feed, freshState, moveOf, signalOf, touched } from "../yon/js/quick.js";
import { COINS, SUPPLIES } from "../tools/usdtd.mjs";
import { tradesOf } from "../tools/kisa.mjs";
import { exchange, loadSample } from "../tools/yon-page.mjs";

const { barMs: M, blockMs: B } = RULE, HOUR = 3600000, sample = loadSample(), answer = exchange(sample), newest = SUPPLIES.at(-1).supply, result = JSON.parse(readFileSync(new URL("../yon/kisa.json", import.meta.url), "utf8")), lines = (name) => readFileSync(new URL(`../data/yon/${name}`, import.meta.url), "utf8").trim().split("\n").slice(1).map((line) => line.split(","));
const expected = lines("kisa.csv").map((x) => { const [side, time, entry, exitTime, exit] = x.map(Number); return { side, time, entry, exitTime, exit }; }), turns = lines("expected.csv").map(([time, side]) => ({ side: side === "LONG" ? 1 : -1, time: Number(time) }));
const { blocks, bars, eth } = sample, end = bars.start + bars.count * M;
const plain = (list) => list.map(({ side, time, entry, exitTime, exit }) => ({ side, time, entry, exitTime, exit: Number(exit.toFixed(6)) })), wanted = plain(expected);

const source = (clock) => ({ calls: 0, async candles(coin, bar, ms, from, to) {
  this.calls++;
  const list = answer(`https://x/candles?instId=${coin}-USDT-SWAP&bar=${bar}&after=${to}&limit=${(to - from) / ms}`, clock.now).data.map((r) => ({ t: Number(r[0]), h: Number(r[2]), l: Number(r[3]), c: Number(r[4]), closed: r[8] === "1" })).reverse();
  assert.ok(!list.length || list[0].t === from, `${bar} candles before the sample were asked for`);
  return list;
} });

test("the rule of the short trades is frozen", () => {
  assert.deepEqual({ ...QUICK }, { version: "kisa-1.0", bars: 12, normal: 288, times: 4.5, goal: 0.05, stop: 0.02, hold: 144, lateMs: 1800000 });
  assert.ok(Object.isFrozen(QUICK));
  assert.ok(DEPTH - QUICK.normal - LISTED_MS / M > QUICK.hold, "the list begins after a trade that was open at the start");
});

test("a move is measured in normal hours, and only the direction of the page turns it into a signal", () => {
  const logs = Array.from({ length: 289 }, (_, i) => (i % 2) * 0.001);
  assert.equal(moveOf(logs.slice(1)), 0);
  assert.equal(moveOf(logs), 0);
  logs[288] -= 0.02;
  assert.ok(Math.abs(moveOf(logs) - -0.02 / Math.sqrt((287 * 1e-6 + 0.021 ** 2) / 288 * 12)) < 1e-9);
  assert.deepEqual([[-4.6, 1], [-4.6, -1], [4.6, -1], [4.6, 1], [-4.5, 1]].map(([move, side]) => signalOf(move, side)), [1, 0, -1, 0, 0]);
});

test("the stop counts before the goal, and the time ends what neither did", () => {
  const long = { side: 1, time: 0, entry: 100 }, short = { side: -1, time: 0, entry: 100 };
  assert.deepEqual([touched(long, { h: 105, l: 99 }), touched(long, { h: 106, l: 98 }), touched(long, { h: 104.9, l: 98.1 })], [{ exit: 105, reason: "goal" }, { exit: 98, reason: "stop" }, null]);
  assert.deepEqual([touched(short, { h: 101, l: 95 }), touched(short, { h: 102, l: 94 })], [{ exit: 95, reason: "goal" }, { exit: 102, reason: "stop" }]);
  const state = { ...freshState(), open: long }, quiet = { share: 0.1, h: 101, l: 99.5, c: 100.5 };
  for (let k = 0; k < QUICK.hold; k++) { assert.ok(state.open); feed(state, { t: k * M, ...quiet }, 1); }
  assert.deepEqual(state.trades, [{ ...long, exit: 100.5, reason: "time", exitTime: endOf(long) }]);
});

test("the page finds the trades of the second, separate implementation, whenever it is opened", async () => {
  assert.equal(expected.length, 15);
  const from = Date.UTC(2026, 9, 25), moments = [...Array.from({ length: 14 }, (_, k) => from + Math.floor((end - from) * k / 14) + 7000), ...expected.slice(-4).flatMap((t) => [t.time + 5000, t.exitTime - M + 5000, t.exitTime + 5000])];
  let open = 0;
  for (const now of moments) {
    const name = new Date(now).toISOString(), s = source({ now }), market = new Market(newest, s), quick = new Quick(market);
    await market.update(now);
    for (let more = true; more;) { await quick.load(now); more = !quick.state && await market.past(now); }
    await quick.load(now);
    assert.ok(s.calls <= 12 * COINS.length, `${s.calls} calls before the short trades are there`);
    const running = wanted.find((t) => t.time <= now && t.exitTime > now), listed = (list) => list.filter((t) => t.exitTime >= now - LISTED_MS && t.exitTime <= now);
    assert.deepEqual(listed(plain(quick.state.trades)), listed(wanted), name);
    assert.deepEqual(quick.state.open, running ? { side: running.side, time: running.time, entry: running.entry } : null, name);
    open += running ? 1 : 0;
  }
  assert.ok(open >= 8);
});

test("a page that stays open, or sleeps for hours, comes to the same trades", async () => {
  const clock = { now: Date.UTC(2026, 9, 25, 14, 31, 5) }, s = source(clock), market = new Market(newest, s), quick = new Quick(market);
  await market.update(clock.now);
  // The history is read beside the live prices, as on the page.
  const history = async () => { market.hurry(clock.now); while (await market.past(clock.now)) await quick.load(clock.now); await quick.load(clock.now); };
  await Promise.all([history(), (async () => { for (let k = 0; k < 3; k++) { clock.now += 5 * M; await market.update(clock.now); quick.advance(); } })()]);
  for (let k = 0; clock.now < end; clock.now += [HOUR, 10000, 9 * HOUR, 3 * M, 17 * HOUR][k++ % 5]) { await market.update(clock.now); quick.advance(); }
  const since = (list) => list.filter((t) => t.time > Date.UTC(2026, 9, 25, 14, 30) && t.exitTime < end - 24 * HOUR);
  assert.deepEqual(since(plain(quick.state.trades)), since(wanted));
  assert.ok(since(wanted).length >= 3);
});

test("the measurement finds the same trades with the supplies of the page", () => {
  const at = (column) => (t) => column[(t - bars.start) / M], coins = Object.fromEntries(COINS.map((c) => [c, { start: blocks.start, close: at(bars.columns[c]) }]));
  Object.assign(coins.ETH, { high: at(eth.columns.h), low: at(eth.columns.l) });
  const [state] = tradesOf(coins, [{ from: "2026-09-11", supply: newest }], [{ side: -turns[0].side, time: 0 }, ...turns], end);
  assert.deepEqual(plain(state.trades), wanted);
});

test("the numbers of the page belong to this rule, and it says what they show", () => {
  const { before, after, years, limits, last } = result;
  assert.equal(result.version, QUICK.version);
  assert.deepEqual(years.map(([y]) => y), [2020, 2021, 2022, 2023, 2024, 2025, 2026]);
  assert.equal(years.reduce((a, [, n]) => a + n, 0), before.trades + after.trades);
  assert.equal(after.long.trades + after.short.trades, after.trades);
  assert.deepEqual(limits.at(-1), [QUICK.hold * M / HOUR, before.worth, after.worth]);
  assert.ok(limits.slice(0, -1).every(([, a, b]) => a < before.worth && b < after.worth));
  assert.equal(last.length, 10);
  assert.ok(years.at(-1)[2] < after.worth / 2 && after.late[15] < after.worth && after.late[30] < after.late[15] && after.slip < after.worth);
});
