import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { COINS } from "../dip/js/coins.js";
import { Interest } from "../dip/js/interest.js";
import { RULE, asks, exitOf, feed, freshState, netOf, wipeOf } from "../dip/js/rule.js";
import { DEPTH, Track, WAIT_MS, monthOf, together } from "../dip/js/track.js";
import { endOf, gone, headline, isOpenTo, reminder, signal, source as sourceLine } from "../dip/js/words.js";
import { COINS as TWELVE } from "../trend/js/coins.js";
import { replay } from "../tools/dip.mjs";
import { exchange, loadInterest, loadSample } from "../tools/dip-page.mjs";
import { OTHERS } from "../tools/trend.mjs";

const BAR = RULE.barMs, sample = loadSample(), interest = loadInterest(), answer = exchange(sample, interest), result = JSON.parse(readFileSync(new URL("../dip/deneme.json", import.meta.url), "utf8"));
const expected = readFileSync(new URL("../data/dip/expected.csv", import.meta.url), "utf8").trim().split("\n").slice(1).map((line) => line.split(","));
const flat = ({ time, entry, goal, stop, exitTime, exit }) => [time, entry, goal, stop, exitTime, exit];
const same = (a, b) => { assert.equal(a.length, b.length); a.forEach((x, i) => assert.ok(Math.abs(x / b[i] - 1) < 1e-12, `${x} is not ${b[i]}`)); };

/** The candles of the sample as the page gets them, counted. */
function source(clock) {
  const s = async (coin, bar, ms, from, to) => {
    s.calls++;
    if (s.down) throw new Error("down");
    return answer(`https://x/candles?instId=${coin}-USDT-SWAP&bar=${bar}&after=${to}&limit=${(to - from) / ms}`, clock.now).data.map((r) => { const [t, o, h, l, c] = r.slice(0, 5).map(Number); return { t, o, h, l, c, closed: r[8] === "1" }; }).reverse();
  };
  return Object.assign(s, { calls: 0, down: false });
}

/** Binance's rows of the sample, `late` ms after their time, and in the way the page asks for them: the newest ones, or those of a span. */
function rows(clock) {
  const known = (coin, t) => t <= clock.now - s.late && (interest[coin].has(t) || t >= sample[coin].at(-1).t), row = (coin, t) => [t, interest[coin].get(t) ?? 1000];
  const take = (coin, from, to) => { s.calls++; if (s.down) throw new Error("down"); const list = []; for (let t = from - from % BAR; t <= to; t += BAR) if (known(coin, t)) list.push(row(coin, t)); return list; };
  const s = { late: 0, down: false, calls: 0, newest: async (coin, count) => take(coin, clock.now - count * BAR, clock.now), between: async (coin, from, to) => take(coin, from, to) };
  return s;
}
const trackOf = (coin, clock, binance = rows(clock)) => { const okx = source(clock); return Object.assign(new Track(coin, okx, new Interest(coin, binance.newest)), { okx, binance }); };

test("the rule is frozen, and the page watches only coins it was measured on", () => {
  assert.deepEqual({ ...RULE }, { version: "dip-3.0", barMs: 300000, window: 50, near: 4, before: 40, apart: 5, fall: 0.08, stronger: 5, weak: 35, period: 14, back: 0.25, stop: 0.1, least: 0.003, hold: 100, warm: 200, fee: 0.00055, wiped: 0.02, wipedFall: 0.04, wipedBack: 0.5, hour: 12 });
  assert.ok(Object.isFrozen(RULE));
  assert.equal(new Set(COINS).size, 23);
  assert.ok(COINS.every((c) => [...TWELVE, ...OTHERS].includes(c)) && TWELVE.every((c) => COINS.includes(c)));
});

test("the trades of the sample are those of the second, separate implementation, with and without liquidation, with all three ways to end", () => {
  const ends = new Set(), kinds = new Set();
  for (const coin of Object.keys(sample)) {
    const { trades } = replay(sample[coin], interest[coin]), mine = expected.filter(([c]) => c === coin);
    assert.equal(trades.length, mine.length);
    trades.forEach((t, i) => { same(flat(t), mine[i].slice(1).map(Number)); ends.add(t.how); kinds.add(t.wiped); });
  }
  assert.deepEqual([...ends].sort(), ["goal", "stop", "time"]);
  assert.equal(kinds.size, 2);
});

test("the open interest counts from the highest value of the last hour, and too few rows are unknown, not zero", () => {
  const of = (values) => new Map(values.map((x, k) => [(12 - k) * BAR, x]).filter(([, x]) => x !== null).map(([t, x]) => [t, x])), full = Array(13).fill(100);
  const at = 12 * BAR;
  assert.equal(wipeOf(of(full), at), 0);
  assert.ok(Math.abs(wipeOf(of([97, ...full.slice(1)]), at) - 0.03) < 1e-12);
  // The last row may be missing for ten minutes, then nothing is known.
  assert.ok(Math.abs(wipeOf(of([null, null, 96, ...full.slice(3)]), at) - 0.04) < 1e-12);
  assert.equal(wipeOf(of([null, null, null, ...full.slice(3)]), at), null);
  assert.equal(wipeOf(of([...full.slice(0, 8), null, null, null, null, null]), at), null);
  assert.equal(wipeOf(new Map(), at), null);
  assert.deepEqual([0.0312, 0.0002, null].map(gone), ["−%3,1", "%0,0", "–"]);
});

test("a fall of 4% needs a liquidation, a fall of 8% does not, and only a dip asks for the open interest", () => {
  for (const coin of Object.keys(sample)) {
    const blind = replay(sample[coin]).trades, state = freshState();
    assert.ok(blind.every((t) => t.fall >= RULE.fall && t.wipe === null && !t.wiped && Math.abs(t.goal - (t.low + (t.low / (1 - t.fall) - t.low) / 4)) < 1e-9));
    for (const t of replay(sample[coin], interest[coin]).trades) {
      assert.ok(t.wiped ? t.wipe >= 0.02 && t.fall >= 0.04 : t.wipe < 0.02 && t.fall >= 0.08);
      assert.ok(Math.abs(t.goal - (t.low + (t.low / (1 - t.fall) - t.low) / (t.wiped ? 2 : 4))) < 1e-9);
    }
    let asked = 0;
    for (const bar of sample[coin]) {
      const before = JSON.stringify(state), hangs = asks(state, bar);
      assert.equal(JSON.stringify(state), before);
      let wanted = false;
      feed(state, bar, () => { wanted = true; return null; });
      assert.ok(!hangs || wanted);
      asked += Number(hangs);
    }
    assert.ok(asked > 0 && asked < 30, `${coin} ${asked}`);
  }
  assert.ok(replay(sample.ETH, interest.ETH).trades.some((t) => t.wiped && t.fall < RULE.fall));
});

test("a trade ends at its goal or its stop, a jump at the price it opens with, and the stop counts when both were touched", () => {
  const p = { goal: 110, stop: 90 }, bar = (o, h, l) => ({ o, h, l });
  assert.equal(exitOf(p, bar(100, 109.9, 90.1)), null);
  assert.equal(exitOf(p, bar(100, 110, 95)), 110);
  assert.equal(exitOf(p, bar(100, 105, 90)), 90);
  assert.equal(exitOf(p, bar(100, 111, 89)), 90);
  assert.equal(exitOf(p, bar(112, 113, 89)), 112);
  assert.equal(exitOf(p, bar(85, 111, 84)), 85);
  assert.ok(Math.abs(netOf({ entry: 100 }, 102) - (0.99945 ** 2 * 1.02 - 1)) < 1e-12);
});

test("a signal needs 200 candles, a green candle, and speaks once for a low", () => {
  const [first] = replay(sample.HYPE).trades, bars = sample.HYPE, i = (first.time - bars[0].t) / BAR - 1;
  const opened = (list) => { const s = freshState(); let last; for (const b of list) last = feed(s, b).opened; return last; };
  assert.equal(opened(bars.slice(0, i + 1)).time, first.time);
  assert.equal(opened(bars.slice(i - 199, i + 1)), null);
  assert.equal(opened([...bars.slice(0, i), { ...bars[i], o: bars[i].c }]), null);
  const s = freshState();
  for (const b of bars.slice(0, i + 1)) feed(s, b);
  const { c, l } = bars[i], next = { t: bars[i].t + BAR, o: c, h: s.position.goal, l: Math.max(l, c * 0.999), c: c * 1.0005 };
  const { closed, opened: again } = feed(s, next);
  assert.equal(closed.how, "goal");
  assert.equal(again, null);
});

test("the page finds the open trade of the full history whenever it is opened", async () => {
  let open = 0;
  for (const coin of ["ALGO", "HYPE", "NEAR"]) {
    const { trades } = replay(sample[coin], interest[coin]), begin = sample[coin][0].t;
    for (let i = DEPTH + 3; i < sample[coin].length; i += 23) {
      const clock = { now: begin + i * BAR + 90000 }, track = trackOf(coin, clock);
      await track.update(clock.now);
      const trade = trades.find((t) => t.time <= clock.now && t.exitTime > begin + i * BAR) ?? null;
      assert.equal(track.state.position?.time ?? null, trade?.time ?? null, `${coin} ${new Date(clock.now).toISOString()}`);
      assert.equal(track.price, sample[coin][i].c);
      open += Number(trade !== null);
    }
  }
  assert.ok(open > 5);
});

test("staying open, sleeping and losing the line all lead to the same trades", async () => {
  const [a, z] = [sample.ALGO[0].t, sample.ALGO.at(-1).t], clock = { now: a + 100 * BAR }, track = trackOf("ALGO", clock), s = track.okx;
  track.binance.late = 20000;
  for (let k = 0; clock.now < z; k++) {
    s.down = k % 9 === 4;
    track.binance.down = k % 5 === 1;
    const before = JSON.stringify(track.state);
    await track.update(clock.now).then(() => assert.ok(!s.down), () => { assert.ok(s.down); assert.equal(JSON.stringify(track.state), before); });
    clock.now += [8000, 8000, 5 * 60000, 8000, 47 * 60000, 8000, 200 * 60000][k % 7];
  }
  s.down = track.binance.down = false;
  clock.now = z + BAR + 30000;
  await track.update(clock.now);
  const whole = replay(sample.ALGO, interest.ALGO).trades;
  assert.equal(track.state.trades.length, whole.length);
  track.state.trades.forEach((t, i) => same(flat(t), flat(whole[i])));
});

test("a dip waits for the open interest of its candle, two minutes at most, and then the row before it decides", async () => {
  const trade = replay(sample.ETH, interest.ETH).trades.find((t) => t.wiped), clock = { now: trade.time - 4000 }, seen = [];
  const run = async (late, until) => {
    const track = trackOf("ETH", clock);
    clock.now = trade.time - 4000;
    track.binance.late = late;
    for (; clock.now < trade.time + until; clock.now += 8000) { await track.update(clock.now); if (track.state.position) { seen.push([late, clock.now - trade.time]); return track; } }
    return track;
  };
  const soon = await run(50000, 300000);
  assert.deepEqual(flat({ ...trade, ...soon.state.position }), flat(trade));
  assert.ok(seen[0][1] >= 50000 && seen[0][1] < 60000, String(seen));
  // While it waits the price goes on, and nothing asks for a trade.
  const waiting = await run(3600000, WAIT_MS - 8000);
  assert.equal(waiting.state.position, null);
  assert.ok(waiting.waiting && !isOpenTo(waiting, clock.now));
  assert.equal(waiting.price, sample.ETH.find((b) => b.t === trade.time).c);
  // Rows that stay away for an hour tell nothing, and a fall under 8% is then no signal.
  await run(3600000, WAIT_MS + 60000);
  assert.equal(seen.length, 1);
});

test("without Binance the page goes on with the falls of 8%, and it reads a coin again when Binance answers", async () => {
  const [stopped] = replay(sample.ALGO, interest.ALGO).trades.filter((t) => t.how === "stop"), clock = { now: stopped.time + 60000 }, track = trackOf("ALGO", clock);
  track.binance.down = true;
  await track.update(clock.now);
  const blind = replay(sample.ALGO.filter((b) => b.t < stopped.time)).position;
  assert.equal(track.wipe, null);
  assert.deepEqual([track.blind, track.state.position?.wiped, track.state.position?.goal], [true, false, blind.goal]);
  track.binance.down = false;
  clock.now += 8000;
  await track.update(clock.now);
  // A coin asks twice a minute, not at every look.
  assert.ok(track.blind);
  clock.now += 24000;
  await track.update(clock.now);
  assert.deepEqual([track.blind, track.state.position.wiped, track.state.position.goal], [false, true, stopped.goal]);
  assert.match(sourceLine([null, null], 0), /^Likidasyon verisi okunamıyor\. Sayfa şimdilik yalnızca %8/);
  assert.equal(sourceLine([1796322300000, 1796322000000], 1796322400000), "Likidasyon verisi: Binance, son 23:25.");
  assert.match(sourceLine([1796322300000, null], 1796322400000), / 1 coinde veri eksik\.$/);
});

test("the last 30 days come from few requests and hold the same trades, each once", async () => {
  const clock = { now: Date.UTC(2026, 11, 11, 0, 0, 30) };
  for (const coin of Object.keys(sample)) {
    const s = source(clock), binance = rows(clock), all = replay(sample[coin], interest[coin]).trades, month = await monthOf(coin, clock.now, s, binance.between);
    assert.equal(month.length, all.length, coin);
    month.forEach((t, i) => same(flat(t), flat(all[i])));
    // All five-minute candles of 30 days would be 29 pages.
    assert.ok(s.calls <= 6 && binance.calls <= 5, `${s.calls} and ${binance.calls} calls`);
    const blind = replay(sample[coin]).trades, without = await monthOf(coin, clock.now, source(clock));
    assert.deepEqual(without.map((t) => t.time), blind.map((t) => t.time));
    assert.deepEqual(together(month, { trades: month.slice(-1), position: null }), month);
    assert.deepEqual(together(month, { trades: [], position: { ...month.at(-1), exitTime: undefined } }), month.slice(0, -1));
  }
});

test("a signal can be taken for ten minutes, not after an end was touched and not next to the selling place", () => {
  const position = { time: 0, entry: 100, low: 99, goal: 103, stop: 89.1, lastTime: 100 * BAR }, t = (x = {}) => ({ coin: "NEAR", price: 100.5, touched: null, state: { position, trades: [] }, ...x });
  assert.ok(isOpenTo(t(), 599999));
  assert.ok(!isOpenTo(t(), 600000));
  assert.ok(!isOpenTo(t({ touched: 103 }), 1000));
  assert.ok(!isOpenTo(t({ price: 102.8 }), 1000));
  assert.equal(endOf(t(), 1000), null);
  assert.equal(endOf(t({ touched: 89.1 }), 1000).how, "stop");
  assert.match(reminder(t({ touched: 103 }), 1000, false), /^NEAR satış yerine geldi, 103,00\. Hâlâ açıksa şimdi kapat\. Sonuç \+%2,89\.$/);
  // The end of its time hangs on the clock: it also stands without a line.
  assert.match(reminder(t(), 100 * BAR, true), /^NEAR süresi doldu\. Hâlâ açıksa şimdi kapat\.$/);
  assert.equal(reminder(t(), 106 * BAR, true), null);
});

test("the page warns before a signal and never asks for a trade on old data", () => {
  const coin = (name, fall, wipe = null) => ({ coin: name, fall, wipe, state: { position: null } });
  assert.deepEqual(headline({ fresh: [coin("ETH", 0.061), coin("SOL", 0.09), coin("BTC", 0.01)], signals: [], behind: 0 }), { word: "HAZIRLAN", tone: "amb", text: "SOL %9,0, ETH %6,1 düştü. Dip belli olursa sinyal gelir. Daha girme." });
  assert.deepEqual(headline({ fresh: [coin("ETH", 0.059)], signals: [], behind: 0 }), { word: "BEKLE", tone: "mut", text: "Yeni sinyal yok." });
  // Where positions were wiped out the warning comes from 3% on.
  assert.equal(headline({ fresh: [coin("ETH", 0.031, 0.024), coin("SOL", 0.031, 0.019)], signals: [], behind: 0 }).text, "ETH %3,1 (likidasyon var) düştü. Dip belli olursa sinyal gelir. Daha girme.");
  assert.match(headline({ fresh: [], signals: [], behind: 23 }).text, /^Veri eski/);
});

test("the numbers of the page belong to this rule, and what the page says about them is true", () => {
  const { unseen, main, other, kinds, rare, coins } = result;
  assert.equal(result.version, RULE.version);
  for (const { years } of [main, other]) assert.deepEqual(years.map(([y]) => y), [2022, 2023, 2024, 2025, 2026]);
  assert.equal(unseen.trades, main.trades + other.trades);
  // "Bir stop, yaklaşık 7 kazancı siler": a stop costs about 10% and more, a win brings `gain`.
  assert.ok(Math.abs(11.5 / unseen.gain - 7) < 0.5);
  assert.equal(kinds.wiped.trades + kinds.hard.trades, rare.trades);
  assert.ok(kinds.wiped.net > 0 && kinds.hard.net > 0);
  assert.equal(rare.trades, coins.filter(([c]) => COINS.includes(c)).reduce((sum, [, n]) => sum + n, 0));
  assert.deepEqual(unseen.late.map(([m]) => m), [5, 10]);
  assert.ok(unseen.late.every(([, , net]) => net > 0));
  assert.ok(coins.every(([, n], i) => i === 0 || coins[i - 1][1] >= n));
});
