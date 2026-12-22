import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { RULE, agreed, canTurn, netOf, nextMeans, sideAfter, tradesOf } from "../yon/js/rule.js";
import { DEPTH, LISTED_MS, Market } from "../yon/js/market.js";
import { SETTLED, shareOf } from "../usdtd/js/rule.js";
import { COINS, SUPPLIES } from "../tools/usdtd.mjs";
import { turnsOf } from "../tools/yon.mjs";
import { exchange, loadSample } from "../tools/yon-page.mjs";

const { barMs: M, blockMs: B } = RULE, HOUR = 3600000, sample = loadSample(), answer = exchange(sample), newest = SUPPLIES.at(-1).supply, result = JSON.parse(readFileSync(new URL("../yon/deneme.json", import.meta.url), "utf8"));
const expected = readFileSync(new URL("../data/yon/expected.csv", import.meta.url), "utf8").trim().split("\n").slice(1).map((line) => { const [time, side, price] = line.split(","); return { side: side === "LONG" ? 1 : -1, time: Number(time), price: Number(price) }; });
const { blocks, bars } = sample, end = bars.start + bars.count * M;

/** The candles of the sample as the page gets them, counted. */
function source(clock) {
  const s = { calls: 0, down: null, unconfirmed: null };
  s.candles = async (coin, bar, ms, from, to) => {
    s.calls++;
    if (s.down === coin) throw new Error("down");
    const list = answer(`https://x/candles?instId=${coin}-USDT-SWAP&bar=${bar}&after=${to}&limit=${(to - from) / ms}`, clock.now).data.map((r) => ({ t: Number(r[0]), h: Number(r[2]), l: Number(r[3]), c: Number(r[4]), closed: r[8] === "1" })).reverse();
    assert.ok(!list.length || list[0].t === from, `${bar} candles before the sample were asked for`);
    return s.unconfirmed === coin && bar === "5m" ? list.map((c) => ({ ...c, closed: c.closed && c.t + 2 * ms <= clock.now })) : list;
  };
  return s;
}
const opened = async (now) => { const s = source({ now }), market = new Market(newest, s); await market.update(now); return { s, market }; };
const history = async (market, now) => { while (await market.past(now)); };

test("the rule is frozen", () => {
  assert.deepEqual({ ...RULE }, { version: "yon-1.0", barMs: 300000, blockMs: 14400000, fee: 0.00055, lateMs: 14400000, stop: 0.08 });
  assert.ok(Object.isFrozen(RULE));
  assert.deepEqual([DEPTH, LISTED_MS], [SETTLED + 480, 30 * 24 * HOUR]);
});

test("only both together turn the side", () => {
  const means = { share: 0.1, btc: 50 };
  assert.deepEqual([[0.09, 51], [0.1, 50], [0.11, 51], [0.09, 50]].map(([s, b]) => agreed(s, b, means)), [1, -1, 0, 0]);
  assert.deepEqual([[0.09, 51], [0.11, 49], [0.11, 51], [0.09, 49]].map(([s, b]) => sideAfter(-1, s, b, means)), [1, -1, -1, -1]);
  assert.deepEqual(nextMeans(null, 0.1, 50), { share: 0.1, btc: 50 });
  assert.ok(Math.abs(nextMeans(means, 0.1, 151).btc - 52) < 1e-12);
});

test("turns become trades, and a SHORT earns when the price falls", () => {
  const list = tradesOf([{ side: -1, time: 1, price: 100 }, { side: 1, time: 2, price: 80 }]);
  assert.deepEqual(list, [{ side: -1, time: 1, entry: 100, exitTime: 2, exit: 80 }, { side: 1, time: 2, entry: 80, exitTime: null, exit: null }]);
  assert.ok(Math.abs(netOf(list[0], 80) - (0.99945 ** 2 * 1.2 - 1)) < 1e-12);
  assert.ok(Math.abs(netOf(list[1], 72) - (0.99945 ** 2 * 0.9 - 1)) < 1e-12);
});

test("no turn of the sample hides in a 4-hour candle that is not read", () => {
  let means = null, side = null, skipped = 0;
  const get = (table, i, key) => Object.fromEntries(COINS.map((c) => [c, table.columns[key(c)][i]]));
  for (let i = 0; i < blocks.count; i++) {
    const first = (blocks.start + i * B - bars.start) / M;
    if (first >= 0) {
      const possible = side === null || canTurn(side, get(blocks, i, (c) => `${c}.h`), get(blocks, i, (c) => `${c}.l`), newest, means), before = side;
      let turned = false;
      for (let k = first; k < first + B / M; k++) { const p = get(bars, k, (c) => c); side = sideAfter(side, shareOf(p, newest), p.BTC, means) || null; turned ||= before !== null && side !== before; }
      assert.ok(possible || !turned);
      skipped += possible ? 0 : 1;
    }
    const last = get(blocks, i, (c) => `${c}.c`);
    means = nextMeans(means, shareOf(last, newest), last.BTC);
  }
  assert.ok(skipped > 200, `${skipped} skipped`);
});

test("the page finds the turns of the second, separate implementation, whenever it is opened", async () => {
  assert.equal(expected.length, 27);
  const from = Date.UTC(2026, 9, 25), moments = [...Array.from({ length: 16 }, (_, k) => from + Math.floor((end - from) * k / 16) + 7000), ...expected.slice(-8).map((t) => t.time + 5000)];
  for (const now of moments) {
    const name = new Date(now).toISOString(), { s, market } = await opened(now), known = expected.filter((t) => t.time <= now), first = s.calls;
    assert.equal(market.side, known.at(-1).side, name);
    assert.ok(first <= 3 * COINS.length, `${first} calls before the direction is there`);
    await history(market, now);
    assert.deepEqual(market.turns, known.slice(-market.turns.length), name);
    assert.ok(market.turns[0].time <= now - LISTED_MS, name);
    assert.ok(s.calls <= 20 * COINS.length, `${s.calls} calls`);
  }
});

test("staying open, sleeping and losing one coin all lead to the same turns", async () => {
  const clock = { now: Date.UTC(2026, 9, 20, 14, 31, 5) }, s = source(clock), market = new Market(newest, s), last = Date.UTC(2026, 10, 7, 22, 0, 5), snap = () => JSON.stringify([market.turns, market.side, market.blocks.length, market.means, market.next, market.pending.length]);
  let k = 0;
  while (clock.now < last) {
    s.down = k % 7 === 3 ? "SUI" : null;
    s.unconfirmed = k % 7 === 5 ? "XRP" : null;
    const before = snap();
    await market.update(clock.now).then(() => assert.equal(s.down, null), () => assert.equal(snap(), before));
    if (k % 3 === 0) await market.past(clock.now).catch(() => assert.ok(s.down));
    clock.now += [HOUR, 10000, 9 * HOUR, 3 * M, 17 * HOUR][k++ % 5];
  }
  Object.assign(s, { down: null, unconfirmed: null });
  clock.now = last;
  await market.update(last);
  await history(market, last);
  assert.deepEqual(market.turns, expected.slice(-market.turns.length));
  assert.ok(market.turns.length >= 8);
  assert.equal(market.blocks.at(-1).t, Date.UTC(2026, 10, 7, 16));
});

test("the measurement finds the same turns with the supplies of the page", () => {
  const coins = Object.fromEntries(COINS.map((c) => [c, { start: blocks.start, close: (t) => (t >= bars.start ? bars.columns[c][(t - bars.start) / M] : blocks.columns[`${c}.c`][(t + M - B - blocks.start) / B]) }]));
  const turns = turnsOf(coins, [{ from: new Date(bars.start).toISOString().slice(0, 10), supply: newest }], end);
  // The first turn only finds the side.
  assert.deepEqual(turns.slice(1), expected);
});

test("the numbers of the page belong to this rule, and it says what they show", () => {
  const { before, after, years, open } = result;
  assert.equal(result.version, RULE.version);
  assert.deepEqual(years.map(([y]) => y), [2020, 2021, 2022, 2023, 2024, 2025, 2026]);
  assert.equal(after.long.trades + after.short.trades, after.trades);
  assert.ok(open === null || open.side === 1 || open.side === -1);
  for (const { worth, late, stops, goals, days } of [before, after]) {
    assert.ok(late[240] > worth * 0.85 && stops[8] > worth * 0.95);
    assert.ok(Object.values(goals).every((x) => x < worth));
    assert.ok(days * 24 * HOUR <= (DEPTH - SETTLED) * B - LISTED_MS);
  }
  assert.ok(after.stops[5] < after.worth && after.late[1440] < after.worth && before.short.worth < 1000);
});
