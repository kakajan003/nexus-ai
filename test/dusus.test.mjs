import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { RULE, change, feed, freshState, netOf } from "../dusus/js/rule.js";
import { Track, monthOf, together } from "../dusus/js/track.js";
import { headline } from "../dusus/js/words.js";
import { replay } from "../tools/dusus.mjs";
import { exchange, loadSample } from "../tools/dusus-page.mjs";

const M = RULE.barMs, sample = loadSample(), answer = exchange(sample), result = JSON.parse(readFileSync(new URL("../dusus/deneme.json", import.meta.url), "utf8"));
const expected = readFileSync(new URL("../data/dusus/expected.csv", import.meta.url), "utf8").trim().split("\n").slice(1).map((line) => line.split(","));
const flat = ({ time, entry, exitTime, exit }) => [time, entry, exitTime, exit];
const quiet = (n, c = 100, from = 0) => Array.from({ length: n }, (_, i) => ({ t: (from + i) * M, h: c + 1, l: c - 1, c }));

/** The candles of the sample as the page gets them, counted. */
function source(clock) {
  const s = async (coin, bar, ms, from, to) => {
    s.calls++;
    if (s.down) throw new Error("down");
    return answer(`https://x/candles?instId=${coin}-USDT-SWAP&bar=${bar}&after=${to}&limit=${(to - from) / ms}`, clock.now).data.map((r) => ({ t: Number(r[0]), h: Number(r[2]), l: Number(r[3]), c: Number(r[4]), closed: r[8] === "1" })).reverse();
  };
  return Object.assign(s, { calls: 0, down: false });
}

test("the rule is frozen", () => {
  assert.deepEqual({ ...RULE }, { version: "dusus-1.0", barMs: 60000, back: 15, fall: 0.03, hold: 60, fee: 0.00055 });
  assert.ok(Object.isFrozen(RULE));
});

test("a minute that closes 3% below the close 15 minutes earlier buys; less, too early, a rise or a dead market do not", () => {
  const after = (bars, bar) => { const s = freshState(); for (const b of bars) feed(s, b); return feed(s, { t: bars.length * M, h: 200, l: 1, ...bar }).opened; };
  assert.deepEqual(after(quiet(15), { c: 97 }), { time: 16 * M, entry: 97, move: 97 / 100 - 1, exitTime: 76 * M });
  assert.equal(after(quiet(15), { c: 97.01 }), null);
  assert.equal(after(quiet(14), { c: 90 }), null);
  assert.equal(after(quiet(15), { c: 104 }), null);
  assert.equal(after(quiet(15), { c: 90, h: 90, l: 90 }), null);
  // The candle 15 back counts, not the one 16 back or 14 back.
  assert.equal(after([{ t: 0, h: 121, l: 119, c: 120 }, ...quiet(15, 100, 1)], { c: 98 }), null);
});

test("out at the close 60 minutes later, one trade at a time, and the next may begin at that same close", () => {
  const s = freshState(), bars = [...quiet(15), ...Array.from({ length: 70 }, (_, i) => ({ t: (15 + i) * M, h: 200, l: 1, c: 96 - i * 0.5 }))], events = bars.map((b) => feed(s, b));
  const opened = events.map((e, i) => (e.opened ? i : -1)).filter((i) => i >= 0), closed = events.findIndex((e) => e.closed);
  assert.deepEqual(opened, [15, 75]);
  assert.equal(closed, 75);
  assert.deepEqual(flat(s.trades[0]), [16 * M, 96, 76 * M, 66]);
  assert.equal(s.position.entry, 66);
  assert.ok(Math.abs(netOf({ entry: 100 }, 102) - (0.99945 ** 2 * 1.02 - 1)) < 1e-12);
});

test("the trades of the sample are those of the second, separate implementation", () => {
  for (const coin of ["ETH", "HYPE"]) assert.deepEqual(replay(sample[coin]).trades.map(flat), expected.filter(([c]) => c === coin).map((r) => r.slice(1).map(Number)));
});

test("the page finds the open trade of the full history whenever it is opened, and measures the open minute against the right close", async () => {
  const full = Object.fromEntries(["ETH", "HYPE"].map((coin) => [coin, replay(sample[coin]).trades])), first = sample.ETH[0].t;
  let open = 0;
  for (let k = 0; k < 200; k++) {
    const coin = k % 2 ? "HYPE" : "ETH", i = 400 + k * 19, clock = { now: first + i * M + 7000 }, s = source(clock), track = new Track(coin, s);
    await track.update(clock.now);
    const trade = full[coin].find((t) => t.time <= clock.now && t.exitTime > clock.now) ?? null;
    assert.equal(track.state.position?.time ?? null, trade?.time ?? null, new Date(clock.now).toISOString());
    assert.equal(track.price, sample[coin][i].c);
    assert.ok(Math.abs(track.move - (sample[coin][i].c / sample[coin][i - 15].c - 1)) < 1e-12);
    assert.ok(Math.abs(track.trigger - sample[coin][i - 15].c * 0.97) < 1e-9);
    assert.equal(s.calls, 1);
    open += Number(trade !== null);
  }
  assert.ok(open > 5);
});

test("staying open, sleeping and losing the line all lead to the same trades", async () => {
  const clock = { now: Date.UTC(2026, 11, 3, 8, 0, 5) }, s = source(clock), track = new Track("HYPE", s), end = Date.UTC(2026, 11, 5, 23, 50, 5);
  for (let k = 0; clock.now < end; k++) {
    s.down = k % 9 === 4;
    const before = JSON.stringify(track.state);
    await track.update(clock.now).then(() => assert.ok(!s.down), () => { assert.ok(s.down); assert.equal(JSON.stringify(track.state), before); });
    clock.now += [5000, 5000, 61000, 5000, 7 * M, 5000, 95 * M][k % 7];
  }
  s.down = false;
  clock.now = end;
  await track.update(end);
  assert.deepEqual(track.state.trades, replay(sample.HYPE).trades);
});

test("the last 30 days come from few requests and hold the same trades, each once", async () => {
  const clock = { now: Date.UTC(2026, 11, 5, 23, 59, 30) };
  for (const coin of ["ETH", "HYPE"]) {
    const s = source(clock), all = replay(sample[coin]).trades, month = await monthOf(coin, clock.now, s);
    assert.deepEqual(month, all);
    // One request for the quarters and one for each time they moved 3%. All minutes would be 144 pages.
    assert.ok(s.calls <= 12, `${s.calls} calls`);
    assert.deepEqual(together(month, { trades: all.slice(-1), position: null }), all);
    assert.deepEqual(together(month, { trades: [], position: all.at(-1) }), all.slice(0, -1));
  }
});

test("the page warns before a signal and never asks for a trade on old data", () => {
  const coin = (name, move) => ({ coin: name, move, state: { position: null } });
  assert.deepEqual(headline({ fresh: [coin("ETH", -0.021), coin("SOL", -0.025), coin("BTC", 0.04)], signals: [], behind: 0 }), { word: "HAZIRLAN", tone: "amb", text: "SOL %2,5, ETH %2,1 düştü. Düşüş %3 olursa sinyal gelir. Daha girme." });
  assert.match(headline({ fresh: [coin("ETH", -0.034)], signals: [], behind: 11 }).text, /^ETH %3,4 düştü\. Bu dakika böyle kapanırsa sinyal gelir\. Daha girme\. 11 coin daha yükleniyor\.$/);
  assert.equal(headline({ fresh: [coin("ETH", -0.019)], signals: [], behind: 0 }).word, "BEKLE");
  assert.match(headline({ fresh: [], signals: [], behind: 12 }).text, /^Veri eski/);
});

test("the numbers of the page belong to this rule, and what the page says about them is true", () => {
  assert.equal(result.version, RULE.version);
  for (const { years } of [result.main, result.other]) { assert.deepEqual(years.map(([y]) => y), [2020, 2021, 2022, 2023, 2024, 2025, 2026]); assert.ok(years.every(([, worth]) => worth > 1000)); }
  assert.ok(result.minute.late.find(([m]) => m === 5)[1] > 0);
  assert.ok(result.minute.worstDay[1] < 0);
  assert.ok(Math.abs(change(quiet(16), 97) + 0.03) < 1e-12);
});
