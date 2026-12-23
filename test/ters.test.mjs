import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LONG, RULE, SHORT, feed, freshState, goalOf, netOf, stopOf } from "../ters/js/rule.js";
import { DEPTH, LISTED, Track, replay, together } from "../ters/js/track.js";
import { rows, verdict } from "../ters/js/words.js";
import { replayAll } from "../tools/ters.mjs";
import { exchange, loadSample } from "../tools/ters-page.mjs";

const M = RULE.barMs, H = 60 * M, parts = loadSample(), answer = exchange(parts), result = JSON.parse(readFileSync(new URL("../ters/deneme.json", import.meta.url), "utf8"));
const expected = readFileSync(new URL("../data/ters/expected.csv", import.meta.url), "utf8").trim().split("\n").slice(1).map((line) => line.split(","));
const flat = ({ side, time, entry, exitTime, exit, reason }) => [side > 0 ? "LONG" : "SHORT", String(time), String(entry), String(exitTime), exit.toFixed(6), reason];
const quiet = (n, c = 100, from = 0) => Array.from({ length: n }, (_, i) => ({ t: (from + i) * M, h: c, l: c, c }));
const bar = (i, c, h = c, l = c) => ({ t: i * M, h, l, c });
const run = (bars, state = freshState()) => { for (const b of bars) feed(state, b); return state; };

/** The candles of the sample as the page gets them, counted. */
function source(clock) {
  const s = async (name, ms, from, to) => {
    s.calls++;
    if (s.down) throw new Error("down");
    return answer(`https://x/candles?bar=${name}&after=${to}&limit=${(to - from) / ms}`, clock.now).data.map((r) => ({ t: Number(r[0]), h: Number(r[2]), l: Number(r[3]), c: Number(r[4]), closed: r[8] === "1" })).reverse();
  };
  return Object.assign(s, { calls: 0, down: false });
}

test("the rule is frozen", () => {
  assert.deepEqual({ ...RULE }, { version: "ters-1.0", barMs: 60000, back: 120, move: 0.073, goal: 0.042, stop: 0.15, fee: 0.00055 });
  assert.ok(Object.isFrozen(RULE));
});

test("a close 7.3% above the lowest price of two hours sells, 7.3% below the highest buys, less does nothing", () => {
  assert.deepEqual(run([...quiet(120), bar(120, 107.31)]).position, { side: SHORT, time: 121 * M, entry: 107.31 });
  assert.deepEqual(run([...quiet(120), bar(120, 92.69)]).position, { side: LONG, time: 121 * M, entry: 92.69 });
  assert.equal(run([...quiet(120), bar(120, 107.29)]).position, null);
  assert.equal(run([...quiet(120), bar(120, 92.71)]).position, null);
  // The price of the wick is no close, but it is the end the move is measured from.
  assert.equal(run([...quiet(120), bar(120, 100, 108, 92)]).position, null);
  assert.equal(run([...quiet(120), bar(120, 100, 100, 95), bar(121, 101.95)]).position.side, SHORT);
});

test("the window is this candle and the 119 before it, and it has to be full", () => {
  const low = bar(0, 90);
  assert.equal(run([low, ...quiet(118, 95, 1), bar(119, 95), bar(120, 97)]).position, null);
  assert.equal(run([quiet(1, 95)[0], bar(1, 90), ...quiet(118, 95, 2), bar(120, 97)]).position.side, SHORT);
  assert.equal(run([...quiet(118), bar(118, 108)]).position, null);
});

test("a move asks once, both at once ask for nothing, and a hole begins anew", () => {
  const s = run([...quiet(120), bar(120, 108), bar(121, 104, 108, 103.6)]);
  assert.equal(s.trades.length, 0);
  assert.equal(run([...quiet(120), bar(120, 108), bar(121, 103.4, 108, 103.3), bar(122, 108)]).trades[0].reason, "goal");
  // The candle that ends a trade may begin the next one, but only when the price had come back inside.
  assert.equal(run([...quiet(120), bar(120, 108), bar(121, 108, 108, 103)]).position, null);
  assert.equal(run([...quiet(120), bar(120, 108), bar(121, 105), bar(122, 108, 108, 103)]).position.time, 123 * M);
  assert.equal(run([...quiet(120), bar(120, 107.4, 116, 100)]).position, null);
  assert.equal(run([...quiet(120), bar(121, 108)]).position, null);
});

test("out at the goal or at the stop, and the stop counts when one candle holds both", () => {
  const start = [...quiet(120), bar(120, 92)], { position: p } = run(start);
  assert.ok(Math.abs(goalOf(p) - 92 * 1.042) < 1e-9 && Math.abs(stopOf(p) - 92 * 0.85) < 1e-9);
  assert.deepEqual(run([...start, bar(121, 93, 96, 92)]).trades[0], { side: LONG, time: 121 * M, entry: 92, exit: goalOf(p), reason: "goal", exitTime: 122 * M });
  assert.equal(run([...start, bar(121, 93, 96, 78)]).trades[0].reason, "stop");
  assert.equal(run([...start, ...quiet(3000, 90, 121)]).trades.length, 0);
  assert.ok(Math.abs(netOf({ side: SHORT, entry: 100 }, 95.8) - (0.99945 ** 2 * 1.042 - 1)) < 1e-12);
});

test("the trades of the sample are those of the second, separate implementation", () => {
  assert.deepEqual(parts.flatMap((bars) => replayAll(bars)[0].trades).map(flat), expected);
  assert.deepEqual(expected.map((r) => r[5]), ["goal", "goal", "goal", "goal", "stop"]);
});

test("the year comes from few requests and holds the same trades", async () => {
  const clock = { now: Date.UTC(2026, 7, 21, 11, 20, 5) }, s = source(clock), to = clock.now - clock.now % H, { state, next } = await replay(s, to - LISTED, to, clock.now);
  assert.deepEqual(state.trades.map(flat), expected);
  assert.equal(next, to);
  assert.ok(s.calls <= 14, `${s.calls} calls`);
  const late = { ...state.trades.at(-1), exitTime: next + M };
  assert.deepEqual(together({ trades: state.trades, to: next }, { trades: [state.trades.at(-1), late] }), [...state.trades, late]);
});

test("the page finds the open trade and the last ones whenever it is opened", async () => {
  let open = 0;
  for (const bars of parts) {
    const all = replayAll(bars)[0], trades = [...all.trades];
    for (let i = 130; i < bars.length; i += 97) {
      const clock = { now: bars[i].t + 7000 }, track = new Track(source(clock));
      await track.update(clock.now);
      const trade = trades.find((t) => t.time <= bars[i].t && t.exitTime > bars[i].t) ?? null, mine = track.state.position;
      assert.equal(mine?.time ?? null, trade?.time ?? null, new Date(clock.now).toISOString());
      assert.deepEqual(track.state.trades.map(flat), trades.filter((t) => t.exitTime <= bars[i].t).map(flat));
      assert.equal(track.price, bars[i].c);
      assert.equal(track.next, bars[i].t);
      const window = bars.slice(i - 119, i + 1), { above, below } = track.edges();
      assert.ok(Math.abs(above - Math.min(...window.map((b) => b.l)) * 1.073) < 1e-9 && Math.abs(below - Math.max(...window.map((b) => b.h)) * 0.927) < 1e-9);
      open += Number(mine !== null);
    }
  }
  assert.ok(open > 40);
});

test("staying open, sleeping and losing the line all lead to the same trades", async () => {
  const [bars] = parts, clock = { now: bars[200].t + 5000 }, s = source(clock), track = new Track(s), end = bars.at(-1).t + 5000;
  for (let k = 0; clock.now < end; k++) {
    s.down = k % 9 === 4;
    const before = JSON.stringify([track.state, track.next, track.ahead]);
    await track.update(clock.now).then(() => assert.ok(!s.down), () => { assert.ok(s.down); assert.equal(JSON.stringify([track.state, track.next, track.ahead]), before); });
    clock.now += [5000, 5000, 61000, 5000, 7 * M, 5000, 95 * M][k % 7];
  }
  s.down = false;
  clock.now = end;
  await track.update(end);
  assert.deepEqual(track.state.trades.map(flat), expected.slice(0, 4));
});

test("the page warns before a signal, names the trade, and never asks for a late entry", async () => {
  const at = async (now) => { const track = new Track(source({ now })); await track.update(now); return { ...verdict(track, now), rows: Object.fromEntries(rows(track, now)) }; };
  const [, time] = expected[2].map(Number), before = await at(time - 30000), fresh = await at(time + 5000), later = await at(time + 40 * M), over = await at(Number(expected[2][3]) + 5000);
  assert.deepEqual([before.word, before.why], ["HAZIRLAN", "Bu dakika böyle kapanırsa SHORT sinyali gelir. Daha girme."]);
  assert.equal(fresh.word, "SHORT");
  assert.match(fresh.why, /^ETH 2 saatte %7,3 yükseldi, işlem ters yönde\. Girmek için 29:55 kaldı\./);
  assert.deepEqual([fresh.rows.Giriş, fresh.rows.Hedef, fresh.rows.Stop], ["2.269,0", "2.173,7", "2.609,4"]);
  assert.ok("Şimdi girersen hedefte" in fresh.rows);
  assert.deepEqual([later.word, "Şimdi girersen hedefte" in later.rows], ["TUT", false]);
  assert.match(later.why, /^SHORT 40 dk önce başladı ve sürüyor\. .* Açmadıysan artık girme\.$/);
  assert.match(over.why, /^SHORT saat 19:59 olunca hedefe ulaştı: \+\u2060%4,09\. Hâlâ açıksa kapat\. Açık değilse bekle\.$/);
  const calm = await at(Date.UTC(2026, 0, 20, 12, 0, 30));
  assert.deepEqual([calm.word, calm.rows["2 saatte hareket"]], ["BEKLE", "+%0,0"]);
});

test("the numbers of the page belong to this rule, and what the page says about them is true", () => {
  const { all, year, years, stops, late, wiped, days } = result;
  assert.equal(result.version, RULE.version);
  assert.deepEqual(years.map(([y]) => y), [2020, 2021, 2022, 2023, 2024, 2025, 2026]);
  assert.equal(years.reduce((a, [, n]) => a + n, 0), all.trades);
  assert.equal(all.long.trades + all.short.trades, all.trades);
  assert.equal(years.filter(([, , , x]) => x < 1000).length, 2);
  assert.ok(all.long.worth > 2 * all.short.worth);
  assert.ok(stops.every(([stop, a, b]) => stop === RULE.stop || (a < all.worth && b < year.worth)));
  assert.ok(late.find(([m]) => m === 30)[2] > 1000);
  assert.ok(wiped.find(([k]) => k === 7)[1] >= all.trades - all.won);
  assert.ok(days * 86400000 < DEPTH / 2);
});
