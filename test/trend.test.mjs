import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { COINS } from "../trend/js/coins.js";
import { RULE, WARM_UP, canAct, levelsAt, netOf, step, triggers } from "../trend/js/rule.js";
import { Track } from "../trend/js/track.js";
import { OTHERS, hoursOf, replay } from "../tools/trend.mjs";
import { exchange, loadSample } from "../tools/trend-page.mjs";

const M = RULE.barMs, H = RULE.hourMs, sample = loadSample(), answer = exchange(sample), result = JSON.parse(readFileSync(new URL("../trend/deneme.json", import.meta.url), "utf8"));
const expected = readFileSync(new URL("../data/trend/expected.csv", import.meta.url), "utf8").trim().split("\n").slice(1).map((line) => line.split(","));
const flat = ({ side, time, entry, exitTime, exit }) => [side, time, entry, exitTime, exit].map(String);

/** The candles of the sample as the page gets them, counted. */
function source(clock) {
  const s = { calls: 0, down: false };
  const read = (bar, ms) => async (coin, from, to) => {
    s.calls++;
    if (s.down) throw new Error("down");
    const rows = answer(`https://x/candles?instId=${coin}-USDT-SWAP&bar=${bar}&after=${to}&limit=${(to - from) / ms}`, clock.now).data.map((r) => ({ t: Number(r[0]), h: Number(r[2]), l: Number(r[3]), c: Number(r[4]), closed: r[8] === "1" })).reverse();
    return ms === H ? rows.filter((r) => r.closed) : rows;
  };
  return Object.assign(s, { hoursBetween: read("1H", H), barsBetween: read("5m", M) });
}

test("the rule is frozen", () => {
  assert.deepEqual({ ...RULE }, { version: "trend-1.0", barMs: 300000, hourMs: 3600000, dayMs: 86400000, enter: 120, leave: 60, days: 20, fee: 0.00055, lateMs: 14400000 });
  assert.ok(Object.isFrozen(RULE));
  assert.equal(WARM_UP, 504);
});

test("levels come from finished hours, the mean from the last closes of 20 finished days", () => {
  const start = Date.UTC(2026, 0, 1), hours = Array.from({ length: 24 * 22 }, (_, i) => ({ t: start + i * H, h: 100 + i, l: 50 + i, c: 75 + i })), i = 24 * 20 + 5;
  const lv = levelsAt(hours, i);
  assert.deepEqual([lv.top, lv.bottom, lv.high, lv.low], [100 + i - 1, 50 + i - 120, 100 + i - 1, 50 + i - 60]);
  let sum = 0;
  for (let d = 0; d < 20; d++) sum += 75 + d * 24 + 23;
  assert.ok(Math.abs(lv.mean - sum / 20) < 1e-9);
  // The hour itself and what comes after it change nothing.
  const other = hours.map((x, k) => (k >= i ? { ...x, h: 9999, l: 1, c: 5 } : x));
  assert.deepEqual(levelsAt(other, i), lv);
  assert.deepEqual(levelsAt(hours.slice(0, i), i, hours[i].t), lv);
  assert.equal(levelsAt(hours, 24 * 20 - 1), null);
});

test("a close beyond a level acts, a wick does not; the mean can hold an entry back", () => {
  const lv = { top: 110, bottom: 90, high: 105, low: 95, mean: 100 }, state = { position: null, trades: [] }, bar = (c, t = 0) => ({ t, h: 200, l: 1, c });
  assert.deepEqual(step(state, bar(110), lv), { closed: null, opened: null });
  assert.equal(step(state, bar(110.1), { ...lv, mean: 111 }).opened, null);
  assert.deepEqual(step(state, bar(110.1), lv).opened, { side: "LONG", time: M, entry: 110.1 });
  assert.equal(step(state, bar(95, M), lv).closed, null);
  assert.deepEqual(step(state, bar(94.9, 2 * M), lv), { closed: { side: "LONG", time: M, entry: 110.1, exit: 94.9, exitTime: 3 * M }, opened: null });
  // One close can end a trade and begin the opposite one.
  step(state, bar(120, 3 * M), lv);
  const both = step(state, bar(80, 4 * M), lv);
  assert.deepEqual([both.closed.side, both.opened.side, both.opened.entry], ["LONG", "SHORT", 80]);
  assert.deepEqual(triggers(state.position, lv), { below: null, above: 105 });
  assert.equal(canAct(state.position, { h: 105, l: 1 }, lv), false);
  assert.equal(canAct(null, { h: 110, l: 90 }, lv), false);
  assert.equal(canAct(null, { h: 110.1, l: 100 }, lv), true);
  assert.ok(Math.abs(netOf({ side: "SHORT", entry: 100 }, 90) - (0.99945 ** 2 * 1.1 - 1)) < 1e-12);
});

test("the trades of the sample are those of the second, separate implementation", () => {
  for (const coin of ["ETH", "XRP"]) {
    const { trades, position } = replay(sample[coin]), last = sample[coin].at(-1);
    if (position) trades.push({ ...position, exit: last.c, exitTime: last.t + M });
    assert.deepEqual(trades.map(flat), expected.filter(([c]) => c === coin).map((r) => r.slice(1).map((x, i) => (i ? String(Number(x)) : x))));
  }
});

test("the page finds the same open trade as the full history, whenever it is opened, with few requests", async () => {
  const from = sample.ETH[0].t + 1200 * H, to = sample.ETH.at(-1).t, full = Object.fromEntries(["ETH", "XRP"].map((coin) => [coin, replay(sample[coin])]));
  for (let k = 0; k < 24; k++) {
    const coin = k % 2 ? "XRP" : "ETH", clock = { now: from + Math.floor((to - from) * k / 24) + 7000 }, s = source(clock), track = new Track(coin, s);
    await track.update(clock.now);
    const { trades, position } = full[coin], open = [...trades, ...(position ? [position] : [])].find((t) => t.time <= clock.now && !(t.exitTime <= clock.now)) ?? null;
    assert.equal(track.state.position?.time ?? null, open?.time ?? null, `${coin} ${new Date(clock.now).toISOString()}`);
    assert.ok(s.calls <= 20, `${s.calls} calls`);
  }
});

test("staying open, sleeping and losing the line all lead to the same trades", async () => {
  const clock = { now: Date.UTC(2026, 11, 11, 14, 30, 5) }, s = source(clock), track = new Track("XRP", s), end = Date.UTC(2026, 11, 21, 23, 0, 5), all = replay(sample.XRP).trades;
  let k = 0;
  while (clock.now < end) {
    s.down = k % 7 === 3;
    const before = JSON.stringify(track.state);
    await track.update(clock.now).then(() => assert.ok(!s.down), () => { assert.ok(s.down); assert.equal(JSON.stringify(track.state), before); });
    clock.now += [M, M / 5, 2 * M, 11 * H, 40 * M][k++ % 5];
  }
  s.down = false;
  clock.now = end;
  await track.update(clock.now);
  const since = track.state.trades.filter((t) => t.time > Date.UTC(2026, 11, 1));
  assert.ok(since.length > 0);
  assert.deepEqual(since, all.filter((t) => t.time > Date.UTC(2026, 11, 1) && t.exitTime <= clock.now));
});

test("an hour that OKX has not confirmed yet stops the coin until it is there", async () => {
  const clock = { now: Date.UTC(2026, 11, 15, 10, 0, 1) }, s = source(clock), late = { ...s, hoursBetween: async (...a) => (await s.hoursBetween(...a)).slice(0, -1) }, track = new Track("ETH", late);
  await assert.rejects(track.update(clock.now), /not confirmed/);
  assert.equal(track.heardAt, null);
  track.source = s;
  await track.update(clock.now);
  assert.equal(track.heardAt, clock.now);
});

test("the numbers of the page belong to this rule and to coins that do not overlap", () => {
  assert.equal(result.version, RULE.version);
  assert.deepEqual([result.main.coins, result.other.coins], [COINS.length, OTHERS.length]);
  assert.equal(COINS.filter((c) => OTHERS.includes(c)).length, 0);
  for (const { years } of [result.main, result.other]) assert.deepEqual(years.map(([y]) => y), [2020, 2021, 2022, 2023, 2024, 2025, 2026]);
  // What the page says about coming four hours late and about a stop order.
  for (const { net, late, stopped } of [result.main, result.other]) assert.ok(late >= net && stopped > 0 && stopped < net);
  assert.equal(hoursOf(sample.ETH).length, sample.ETH.length / 12);
});
