import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { RULE, SETTLED, coinsWorth, netOf, nextMean, shareOf, step, turn } from "../usdtd/js/rule.js";
import { DEPTH, LISTED, Market } from "../usdtd/js/market.js";
import { COINS, SUPPLIES, replay } from "../tools/usdtd.mjs";
import { exchange, loadSample } from "../tools/usdtd-page.mjs";

const B = RULE.barMs, HOUR = 3600000, sample = loadSample(), answer = exchange(sample), newest = SUPPLIES.at(-1).supply, result = JSON.parse(readFileSync(new URL("../usdtd/deneme.json", import.meta.url), "utf8"));
const expected = readFileSync(new URL("../data/usdtd/expected.csv", import.meta.url), "utf8").trim().split("\n").slice(1).map((line) => line.split(",").map(Number));
const flat = ({ time, entry, exitTime, exit }) => [time, entry, exitTime, exit], pricesAt = (i) => Object.fromEntries(COINS.map((c) => [c, sample.closes[c][i]]));

/** The rule on every candle of the sample, from candle `first` on. */
function plain(supply, first, count = sample.closes.ETH.length) {
  const state = { position: null, trades: [] };
  let mean = null;
  for (let i = 0; i < count; i++) {
    const share = shareOf(pricesAt(i), supply);
    if (i >= first) step(state, { t: sample.start + i * B, price: sample.closes.ETH[i], share }, mean);
    mean = nextMean(mean, share);
  }
  return state;
}
const full = plain(newest, SETTLED);

/** The closes of the sample as the page gets them, counted. */
function source(clock) {
  const s = { calls: 0, down: null, unconfirmed: null };
  s.candles = async (coin, bar, ms, from, to) => {
    s.calls++;
    assert.deepEqual([bar, ms], ["4H", B]);
    if (s.down === coin) throw new Error("down");
    const list = answer(`https://x/candles?instId=${coin}-USDT-SWAP&after=${to}&limit=${(to - from) / ms}`, clock.now).data.map((r) => ({ t: Number(r[0]), c: Number(r[4]), closed: r[8] === "1" })).reverse();
    return s.unconfirmed === coin ? list.map((c, i) => (i === list.length - 2 ? { ...c, closed: false } : c)) : list;
  };
  return s;
}

test("the rule is frozen", () => {
  assert.deepEqual({ ...RULE }, { version: "usdtd-1.0", barMs: 14400000, length: 100, others: 1.55, dollars: 1.5, fee: 0.00055, lateMs: 86400000, stop: 0.05 });
  assert.ok(Object.isFrozen(RULE));
  assert.deepEqual([SETTLED, DEPTH, LISTED], [300, 1140, 600]);
});

test("USDT.D is USDT over the whole market, and the turn is where it meets the average", () => {
  const supply = { USDT: 100, BTC: 2, ETH: 10, SOL: 20 }, prices = { BTC: 200, ETH: 30, SOL: 5, XRP: 999 };
  assert.equal(coinsWorth(prices, supply), 400 + 300 + 1.55 * 100);
  assert.equal(shareOf(prices, supply), 100 / (855 + 150));
  for (const mean of [0.08, 0.0995, 0.12]) {
    const by = turn(prices, supply, mean), moved = Object.fromEntries(Object.entries(prices).map(([c, p]) => [c, p * by]));
    assert.ok(Math.abs(shareOf(moved, supply) - mean) < 1e-12);
    assert.equal(by > 1, mean < shareOf(prices, supply));
  }
});

test("a close under the average opens, a close at it or above closes, nothing else happens", () => {
  const state = { position: null, trades: [] }, at = (k, share, price) => step(state, { t: k * B, price, share }, 0.1);
  assert.deepEqual(at(0, 0.1, 50), { closed: null, opened: null });
  assert.deepEqual(at(1, 0.0999, 100), { closed: null, opened: { time: 2 * B, entry: 100 } });
  assert.deepEqual(at(2, 0.09, 120), { closed: null, opened: null });
  assert.deepEqual(at(3, 0.1, 110), { closed: { time: 2 * B, entry: 100, exit: 110, exitTime: 4 * B }, opened: null });
  assert.equal(state.position, null);
  assert.ok(Math.abs(netOf({ entry: 100 }, 110) - (0.99945 ** 2 * 1.1 - 1)) < 1e-12);
  assert.equal(nextMean(null, 0.1), 0.1);
  assert.ok(Math.abs(nextMean(0.1, 0.2) - (0.1 + 0.2 / 101)) < 1e-15);
});

test("the trades of the sample are those of the second, separate implementation", () => {
  assert.ok(expected.length > 50);
  assert.equal(full.position, null);
  assert.deepEqual(full.trades.map(flat), expected);
});

test("the measurement of a year is the rule with the supplies of that year", () => {
  const row = SUPPLIES.find((r) => r.from === "2026-01-01"), closes = Object.fromEntries(COINS.map((c) => [c, { start: sample.start, at: (t) => sample.closes[c][(t - sample.start) / B] }]));
  const year = replay(closes, [row], sample.end), first = (Date.parse(row.from) - sample.start) / B;
  assert.equal(year.bars.length, sample.closes.ETH.length - first);
  assert.deepEqual(year.trades.map(flat), plain(row.supply, first).trades.map(flat));
  // A coin that is too young when the year begins does not count in it.
  const young = replay({ ...closes, HYPE: { start: Date.parse(row.from) - (SETTLED - 1) * B, at: () => NaN } }, [row], sample.end);
  assert.ok(young.bars.every((b) => b.share > 0));
});

test("the page finds the trades of the full history, whenever it is opened", async () => {
  const from = sample.start + DEPTH * B + 1, moments = [...Array.from({ length: 30 }, (_, k) => from + Math.floor((sample.end - from) * k / 30)), ...full.trades.slice(-6).flatMap((t) => [t.time + 5000, t.exitTime + 5000])].filter((t) => t >= from);
  for (const now of moments) {
    const clock = { now }, s = source(clock), market = new Market(newest, s), name = new Date(now).toISOString();
    await market.update(now);
    const open = full.trades.find((t) => t.time <= now && t.exitTime > now) ?? null, since = (list) => list.filter((t) => t.exitTime <= now && t.exitTime >= now - (DEPTH - LISTED) * B).map(flat);
    assert.equal(market.state.position?.time ?? null, open?.time ?? null, name);
    assert.deepEqual(since(market.state.trades), since(full.trades), name);
    assert.equal(s.calls, COINS.length);
  }
});

test("staying open, sleeping and losing one coin all lead to the same trades", async () => {
  const clock = { now: Date.UTC(2026, 9, 1, 14, 30, 5) }, s = source(clock), market = new Market(newest, s), end = Date.UTC(2026, 11, 21, 22, 0, 5);
  let k = 0;
  while (clock.now < end) {
    s.down = k % 7 === 3 ? "SUI" : null;
    s.unconfirmed = k % 7 === 5 ? "XRP" : null;
    const before = JSON.stringify([market.state, market.bars.length, market.mean, market.heardAt]);
    await market.update(clock.now).then(() => assert.equal(s.down, null), () => assert.equal(JSON.stringify([market.state, market.bars.length, market.mean, market.heardAt]), before));
    clock.now += [HOUR, 10000, 9 * HOUR, 30 * HOUR, 2 * HOUR][k++ % 5];
  }
  Object.assign(s, { down: null, unconfirmed: null });
  clock.now = end;
  await market.update(clock.now);
  const since = (list) => list.filter((t) => t.time > Date.UTC(2026, 9, 1)).map(flat);
  assert.ok(since(full.trades).length >= 4);
  assert.deepEqual(since(market.state.trades), since(full.trades));
});

test("a candle that one coin has not confirmed yet stops the page until it is there", async () => {
  const clock = { now: Date.UTC(2026, 11, 15, 8, 0, 1) }, s = source(clock), market = new Market(newest, s);
  s.unconfirmed = "BTC";
  await assert.rejects(market.update(clock.now), /not confirmed/);
  assert.equal(market.heardAt, null);
  s.unconfirmed = null;
  await market.update(clock.now);
  assert.equal(market.heardAt, clock.now);
  assert.equal(market.bars.at(-1).t, Date.UTC(2026, 11, 15, 4));
});

test("the supplies are complete, and the numbers of the page belong to this rule", () => {
  assert.deepEqual(COINS, ["BTC", "ETH", "BNB", "XRP", "SOL", "TRX", "DOGE", "ADA", "LINK", "AVAX", "SUI", "HYPE"]);
  SUPPLIES.forEach(({ from, supply }, i) => {
    assert.ok(!i || from > SUPPLIES[i - 1].from);
    assert.ok(["USDT", "BTC", "ETH"].every((c) => c in supply) && Object.entries(supply).every(([c, x]) => c in newest && Number.isFinite(x) && x > 0));
  });
  assert.equal(result.version, RULE.version);
  assert.deepEqual(result.years.map(([y]) => y), [2020, 2021, 2022, 2023, 2024, 2025, 2026]);
  // What the page says: a day late and a stop 5% under the entry did no harm in either period, 3% did; no trade outlasts the days the page reads before its list.
  for (const { worth, late, stops, days } of [result.before, result.after]) {
    assert.ok(late[4] > worth * 0.9 && late[24] > worth * 0.9 && stops[5] > worth * 0.9 && stops[3] < worth * 0.9);
    assert.ok(days <= (LISTED - SETTLED) * B / 86400000);
  }
});
