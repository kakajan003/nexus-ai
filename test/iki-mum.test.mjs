import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { START, feed, freshBook, readBook } from "../iki-mum/js/book.js";
import { RULE, closed, entryOf, fillOf, freshState, heikinAshi, liquidity, netOf, step } from "../iki-mum/js/rule.js";
import { mergeTicker } from "../iki-mum/js/funding.js";
import { fundingOf, liquidationMove, readAmount, resultOf, totalOf } from "../iki-mum/js/money.js";
import { decision, duration, settle, usd } from "../iki-mum/js/words.js";
import { account, buildTest, loadBars, loadRates } from "../tools/iki-mum.mjs";

const bars = loadBars(), M = RULE.barMs, near = (a, b, by = 0.01) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);
const expected = gunzipSync(readFileSync(new URL("../data/iki-mum/expected.csv.gz", import.meta.url))).toString().trim().split("\n").slice(1).map((l) => l.split(","));

test("two years: every signal, target, count, order, entry and exit is the one of the separate implementation", () => {
  const { all, book } = account(bars), trades = new Map(book.trades.map((t) => [t.signalTime, [t.time, t.entry.toFixed(6), t.exitTime, t.exit.toFixed(6)]]));
  assert.equal(all.length, 1342);
  assert.equal(expected.length, all.length);
  all.forEach((s, k) => assert.deepEqual(
    [s.time, s.side, s.close.toFixed(2), s.target.toFixed(6), s.level.toFixed(6), s.above, s.below, Number(s.ordered), ...(trades.get(s.time) ?? ["", "", "", ""])].map(String), expected[k]));
  assert.deepEqual([book.trades.length, book.trades.filter((t) => t.hit).length, book.dropped.length], [185, 118, 89]);
});

test("the document's own rows: the two signals on real OKX candles, and the net of all thirteen trades", () => {
  const { all } = account(bars.filter((b) => b.t >= START)), at = (d, h, m) => Date.UTC(2026, 11, d, h, m);
  for (const [time, close, target] of [[at(19, 21, 0), 1557.14, 1572.4104], [at(22, 2, 15), 1495, 1512.8804]]) {
    const x = all.find((y) => y.time === time);
    assert.deepEqual([x.side, x.close, x.passes, x.ordered], ["LONG", close, true, true]);
    near(x.target, target);
  }
  const last = all.find((x) => x.time === at(22, 2, 15));
  assert.deepEqual([last.above, last.below], [4, 2]);
  const S = "SHORT", L = "LONG";
  const rows = [[S, 1523.1, 1505.7692, 1.027], [S, 1575.5038, 1562.1906, 0.734], [S, 1363.1168, 1317.1476, 3.259], [L, 1398.795, 1415.1137, 1.055], [L, 1454.19, 1468.5327, 0.875],
    [L, 1473.05, 1480.522, 0.397], [L, 1443.005, 1449.4972, 0.339], [S, 1478, 1418.323, 3.923], [S, 1486.865, 1479.8503, 0.361], [S, 1383, 1348.4053, 2.389], [L, 1358.73, 1364.2836, 0.298], [L, 1557.14, 1572.4104, 0.87], [L, 1495, 1512.8804, 1.085]];
  for (const [side, entry, exit, net] of rows) near(netOf(side, entry, exit) * 100, net, 0.0006);
  near(rows.reduce((e, [side, entry, exit]) => e * (1 + netOf(side, entry, exit)), 1000), 1178.54, 0.5);
});

test("Heikin Ashi: seed, recursion, extremes", () => {
  const a = heikinAshi({ o: 10, h: 14, l: 9, c: 12 }, null);
  assert.deepEqual(a, { o: 11, h: 14, l: 9, c: 11.25 });
  assert.deepEqual(heikinAshi({ o: 20, h: 21, l: 19, c: 20 }, a), { o: 11.125, h: 21, l: 11.125, c: 20 });
});

// A bar whose Heikin Ashi close is exactly `c`: with o = h = l = c the shape is a line, so the state is set by hand instead.
const flat = (t, p) => ({ t, o: p, h: p, l: p, c: p });
const prepared = (more) => {
  const s = freshState();
  for (let k = 0; k < 8; k++) step(s, flat(k * M, 100));
  return Object.assign(s, { pivotHigh: null, pivotLow: null, up: null, down: null }, more);
};

test("bar 1 uses the level up either way, and bar 2 must be the very next one", () => {
  const s = prepared({ pivotHigh: 101 });
  step(s, flat(8 * M, 104));
  assert.deepEqual([s.pivotHigh, s.up.level, s.up.open, s.up.high], [null, 101, 100, 104]);
  step(s, flat(9 * M, 103));
  assert.equal(s.up, null);
  assert.equal(step(s, flat(10 * M, 120)).signal, null, "a pause of one bar ends the setup");
  // A bearish bar above the level: its Heikin Ashi open is still higher.
  const w = prepared({ pivotHigh: 99 });
  w.bars.at(-1).ha = { o: 110, h: 110, l: 100, c: 110 };
  step(w, flat(8 * M, 105));
  assert.deepEqual([w.pivotHigh, w.up], [null, null]);
});

test("no majority of pools, no order; an open trade blocks; an exit and a new order may share a bar", () => {
  const signal = (more) => { const s = prepared({ up: { level: 101, open: 100, high: 103 }, ...more }); return [s, step(s, flat(8 * M, 110))]; };
  const [s, none] = signal({});
  assert.deepEqual([none.signal.side, none.signal.target, none.signal.vote, none.signal.passes, s.order, s.position], ["LONG", 116, 0, false, null, null]);
  // One untaken high at 112 makes the vote LONG.
  const high = (state) => { state.bars[4] = { ...state.bars[4], h: 112 }; return state; };
  const free = high(prepared({ up: { level: 101, open: 100, high: 103 } }));
  assert.equal(step(free, flat(8 * M, 110)).signal.ordered, true);
  assert.deepEqual([free.position, free.order], [null, { side: "LONG", time: 8 * M, target: 116, level: 101, above: 1, below: 0 }], "a signal alone opens nothing");
  const held = (target) => high(prepared({ up: { level: 101, open: 100, high: 103 }, position: { side: "LONG", time: 0, entry: 100, target, worst: 0 } }));
  const busy = held(200), sameBar = held(105);
  assert.deepEqual([step(busy, flat(8 * M, 110)).signal.ordered, busy.position.target, busy.order], [false, 200, null]);
  const both = step(sameBar, flat(8 * M, 110));
  assert.deepEqual([both.exit.exit, both.signal.ordered, sameBar.position, sameBar.order.level], [110, true, null, 101]);
  const second = high(prepared({ up: { level: 101, open: 100, high: 103 }, order: { side: "SHORT", time: 7 * M, target: 50, level: 200 } }));
  step(second, flat(8 * M, 110));
  assert.deepEqual([second.order.side, second.order.level], ["LONG", 101], "a newer signal takes the place of a waiting order");
});

test("the order: LONG waits for the fall to the broken level, SHORT for the rise, at the open when the price jumped over it", () => {
  const long = { side: "LONG", level: 100 }, short = { side: "SHORT", level: 100 };
  assert.deepEqual([entryOf(long, { o: 103, h: 104, l: 100.1 }), entryOf(long, { o: 103, h: 104, l: 100 }), entryOf(long, { o: 98, h: 104, l: 97 })], [null, 100, 98]);
  assert.deepEqual([entryOf(short, { o: 97, h: 99.9, l: 90 }), entryOf(short, { o: 97, h: 100, l: 90 }), entryOf(short, { o: 102, h: 104, l: 99 })], [null, 100, 102]);
  const waiting = () => prepared({ order: { side: "LONG", time: 7 * M, target: 110, level: 100, above: 2, below: 1 } }), bar = (k, o, h, l, c) => ({ t: k * M, o, h, l, c });
  const s = waiting();
  assert.deepEqual([step(s, bar(8, 105, 106, 101, 105)).entry, s.order.level], [null, 100]);
  // Reaches the level and the target in one bar: the trade begins, the target counts from the next bar on.
  const { entry, exit } = step(s, bar(9, 105, 111, 99, 104));
  assert.deepEqual([exit, entry.time, entry.signalTime, entry.entry, entry.worst, s.order], [null, 9 * M, 7 * M, 100, -0.010000000000000009, null]);
  const done = step(s, bar(10, 104, 110, 103, 109)).exit;
  assert.deepEqual([done.hit, done.exit, done.time], [true, 110, 9 * M]);
  const gone = waiting(), end = step(gone, bar(8, 105, 110, 101, 109));
  assert.deepEqual([end.entry, end.dropped.late, gone.order, gone.position], [null, false, null, null], "the target came first");
  const old = waiting();
  for (let k = 8; k < 107; k++) assert.equal(step(old, flat(k * M, 105)).dropped, null, `bar ${k - 7}`);
  assert.equal(step(old, flat(107 * M, 105)).dropped.late, true);
  assert.equal(old.order, null);
  const last = waiting();
  for (let k = 8; k < 107; k++) step(last, flat(k * M, 105));
  assert.equal(step(last, flat(107 * M, 99)).entry.entry, 99, "the last bar still counts");
});

test("pools: strict swings, 3%, not taken, 24 hours", () => {
  const list = Array.from({ length: 110 }, (_, k) => ({ t: k * M, o: 100, h: 100.5, l: 99.5, c: 100 }));
  const vote = (change) => { const x = structuredClone(list); change(x); const { above, below, vote: v } = liquidity(x); return [above, below, v]; };
  assert.deepEqual(vote(() => {}), [0, 0, 0]);
  assert.deepEqual(vote((x) => { x[50].h = 102; }), [1, 0, 1]);
  assert.deepEqual(vote((x) => { x[50].h = 103.1; }), [0, 0, 0]);
  assert.deepEqual(vote((x) => { x[50].h = 102; x[80].h = 102; }), [1, 0, 1], "an equal high takes the older one");
  assert.deepEqual(vote((x) => { x[107].h = 102; }), [0, 0, 0], "three bars after it have to be closed");
  assert.deepEqual(vote((x) => { x[106].l = 98; }), [0, 1, -1]);
  assert.deepEqual([vote((x) => { x[13].h = 102; }), vote((x) => { x[12].h = 102; })], [[1, 0, 1], [0, 0, 0]]);
});

test("the target order fills at the open when the price jumped over it", () => {
  const long = { side: "LONG", target: 105 }, short = { side: "SHORT", target: 95 };
  assert.deepEqual([fillOf(long, { o: 107, h: 108, l: 106 }), fillOf(long, { o: 100, h: 105, l: 99 }), fillOf(long, { o: 100, h: 104.9, l: 90 })], [107, 105, null]);
  assert.deepEqual([fillOf(short, { o: 94, h: 96, l: 93 }), fillOf(short, { o: 100, h: 101, l: 95 }), fillOf(short, { o: 100, h: 130, l: 95.1 })], [94, 95, null]);
});

test("no target within 100 bars: out at the close of bar 100, not one bar earlier, whatever it costs", () => {
  const run = (last) => {
    const s = prepared({ position: { side: "LONG", time: 7 * M, entry: 100, target: 200, worst: 0 } });
    for (let k = 8; k < 107; k++) assert.equal(step(s, flat(k * M, 90)).exit, null, `bar ${k - 7}`);
    return step(s, last).exit;
  };
  const end = run(flat(107 * M, 95));
  assert.deepEqual([end.hit, end.exit, end.exitTime, end.net < -0.05], [false, 95, 107 * M, true]);
  near(end.worst, -0.1, 1e-9);
  assert.equal(run(flat(107 * M, 101)).hit, false, "in profit it ends as well");
  const late = run({ t: 107 * M, o: 100, h: 200, l: 100, c: 150 });
  assert.deepEqual([late.hit, late.exit], [true, 200], "a touch in the last bar still counts");
});

test("what the open candle touches shows at once, with the numbers the closed candle gives later", () => {
  const upTo = (at) => { const book = freshBook(); for (const b of bars.filter((x) => x.t >= START && x.t < at)) feed(book, b); return [book, bars.find((b) => b.t === at)]; };
  const quiet = (b) => ({ ...b, h: b.o, l: b.o, c: b.o });
  // Entry of the signal of 19 December 21:00, its target, and the signal of 22 December that ran away.
  for (const [at, before, check] of [
    [Date.UTC(2026, 11, 20, 2, 30), "order", (now, later) => { assert.deepEqual(now.position, later.state.position); assert.equal(now.position.entry, now.position.level); }],
    [Date.UTC(2026, 11, 20, 13, 0), "position", (now, later) => { assert.equal(now.position, null); assert.deepEqual(now.trades, later.trades); }],
    [Date.UTC(2026, 11, 22, 3, 0), "order", (now, later) => { assert.equal(now.position, null); assert.deepEqual([now.order, now.missed.time], [null, later.dropped.at(-1).time]); }],
  ]) {
    const [book, bar] = upTo(at), copy = JSON.stringify(book);
    assert.equal(settle(book, quiet(bar))[before], book.state[before]);
    assert.ok(book.state[before]);
    const now = settle(book, bar);
    assert.equal(JSON.stringify(book), copy);
    feed(book, bar);
    check(now, book);
  }
});

test("money: size, liquidation, funding, and never more than the margin", () => {
  // 10x LONG at 100 with 0.5% maintenance: 10 of margin, gone near 90.5.
  near(liquidationMove("LONG", 10) * 100, 9.498, 0.001);
  near(liquidationMove("SHORT", 10) * 100, 9.393, 0.001);
  near(liquidationMove("LONG", 100) * 100, 0.448, 0.001);
  assert.ok(liquidationMove("LONG", 1) === 1);
  const trade = { side: "LONG", net: 0.01, worst: -0.05, funding: -0.001 };
  near(resultOf(trade, 10, 200).money, 18, 1e-9);
  assert.deepEqual(resultOf(trade, 20, 200), { wiped: true, money: -200 });
  assert.deepEqual(resultOf({ side: "SHORT", net: -0.6, worst: -0.4 }, 2, 50), { wiped: false, money: -50 });
  const all = totalOf([trade, { ...trade, worst: -0.2 }], 10, 100);
  assert.deepEqual([all.wiped, Math.round(all.money)], [1, -91]);
  // Open from the close of the entry bar to the close of the exit bar; LONG pays a positive rate.
  const rates = [[M, 0.5], [2 * M, 0.001], [3 * M, -0.0004], [5 * M, 0.5]], held = { time: M, exitTime: 4 * M };
  near(fundingOf({ side: "LONG", ...held }, rates), -0.0006, 1e-12);
  near(fundingOf({ side: "SHORT", ...held }, rates), 0.0006, 1e-12);
  assert.equal(fundingOf({ side: "SHORT", ...held }, []), 0);
  assert.deepEqual(["100", " 1.500 ", "12,5", "12.5", "1.234.567", "20 $", "", "0", "abc", "-5", "1e9"].map(readAmount), [100, 1500, 12.5, 12.5, null, 20, null, null, null, null, null]);
  assert.deepEqual([usd(12.345), usd(-1234.5), usd(0)], ["+12,35 $", "−1.235 $", "0,00 $"]);
});

test("Bybit's ticker: a full message, then only what changed; foreign and empty fields change nothing", () => {
  const first = mergeTicker({}, { topic: "tickers.ETHUSDT", type: "snapshot", data: { fundingRate: "-0.00005", nextFundingTime: "1797926400000", fundingIntervalHour: "8" } });
  assert.deepEqual(first, { rate: -0.00005, next: 1797926400000, hours: 8 });
  assert.deepEqual(mergeTicker(first, { topic: "tickers.ETHUSDT", type: "delta", data: { fundingRate: "0.0001" } }), { ...first, rate: 0.0001 });
  assert.deepEqual(mergeTicker(first, { topic: "tickers.ETHUSDT", type: "delta", data: { fundingRate: "", markPrice: "1" } }), first);
  assert.equal(mergeTicker(first, { topic: "tickers.BTCUSDT", type: "snapshot", data: { fundingRate: "0.3" } }), first);
  assert.equal(mergeTicker(first, { op: "pong" }), first);
});

test("a stored book goes on exactly like one that never stopped; old candles and foreign text change nothing", () => {
  const list = bars.filter((b) => b.t >= START), whole = freshBook();
  for (const b of list) feed(whole, b);
  let parts = freshBook();
  list.forEach((b, k) => { feed(parts, b); if (k % 97 === 0) parts = readBook(JSON.stringify(parts)); });
  assert.deepEqual(parts, whole);
  const before = JSON.stringify(whole);
  for (const b of list.slice(-5)) feed(whole, b);
  assert.equal(JSON.stringify(whole), before);
  for (const wrong of [null, "", "{}", "[]", before.replace(RULE.version, "x"), before.replace(/"bars":\[.*?\],"pivotHigh"/, "\"bars\":[],\"pivotHigh\"")]) assert.equal(readBook(wrong), null);
  const state = freshState();
  step(state, bars[0]);
  assert.throws(() => step(state, bars[2]), /does not follow/);
});

test("a hole in the candles is never joined: setups and orders end, an open trade stays, 24 hours without entries", () => {
  const list = bars.filter((b) => b.t >= START), upTo = (t) => { const book = freshBook(), hole = list.findIndex((b) => b.t === t); for (const b of list.slice(0, hole)) feed(book, b); return [book, hole]; };
  const [book, hole] = upTo(Date.UTC(2026, 11, 10, 0, 0)), open = { ...book.state.position };
  assert.equal(open.side, "LONG");
  feed(book, list[hole + 4]);
  assert.deepEqual([book.state.bars.length, book.state.position.entry, book.wait], [1, open.entry, 95]);
  assert.equal(book.state.up, null);
  const [waiting, next] = upTo(Date.UTC(2026, 11, 20, 0, 0));
  assert.equal(waiting.state.order.side, "LONG");
  feed(waiting, list[next + 4]);
  assert.deepEqual([waiting.state.order, waiting.state.position], [null, null]);
  // The same hole while nothing is open: no order before the window is full again.
  const quiet = freshBook();
  feed(quiet, list[0]);
  let first = null;
  for (const b of list.slice(10)) { const { signal } = feed(quiet, b); if (signal?.ordered) first ??= signal.time; }
  assert.ok(first >= list[10 + 96].t);
});

test("the numbers on the page are the ones this code gets, and they are not hidden", () => {
  const shown = JSON.parse(readFileSync(new URL("../iki-mum/deneme.json", import.meta.url), "utf8"));
  const rates = loadRates();
  assert.ok(rates[0][0] <= bars[0].t + 8 * 3600000 && rates.at(-1)[0] >= bars.at(-1).t - 8 * 3600000, "funding covers the two years");
  assert.ok(rates.every(([t], k) => k === 0 || t - rates[k - 1][0] <= 8 * 3600000), "without a hole");
  assert.deepEqual(buildTest(bars, rates), shown);
  assert.deepEqual([shown.targets, shown.closed, shown.dropped, shown.trades.length, shown.starts.filter((s) => s.worth < 1000).length], [118, 67, 89, 185, 20]);
  assert.deepEqual([shown.worth, shown.maker, shown.alone.hit, shown.toss.hit], [988, 1098, 63.1, 61.4]);
});

test("the card: a signal says where to enter, the entry and the end say so, fresh only for two minutes and only on live data", () => {
  const upTo = (t) => { const book = freshBook(); for (const b of bars.filter((x) => x.t >= START && x.t <= t)) feed(book, b); return book; };
  const book = upTo(Date.UTC(2026, 11, 19, 21, 0)), close = Date.UTC(2026, 11, 19, 21, 15), card = (more) => decision({ book, forming: null, now: close + 1000, stale: false, liquidity: null, ...more });
  assert.deepEqual([card().word, card().tone, card().fresh, card().lead], ["LONG", "amb", true, "Yeni sinyal, daha girme."]);
  assert.match(card().text, /^Fiyat 1\.548,61 seviyesine inince gir\./);
  assert.deepEqual([card({ now: close + 120000 }).fresh, card({ stale: true }).fresh, card({ now: close + 120000 }).lead], [false, false, "Sinyal var, giriş bekleniyor."]);
  assert.deepEqual(card().rows.at(-1), ["Gelmezse biter", "21 Ara 03:15"]);
  const forming = { t: close, o: 1556, h: 1557, l: 1548, c: 1549 }, entered = card({ forming });
  assert.deepEqual([entered.word, entered.tone, entered.fresh, entered.lead], ["LONG", "up", true, "Giriş geldi."]);
  assert.match(entered.text, /kural 1\.548,61 fiyatından girdi/);
  assert.deepEqual(entered.rows.at(-1), ["Değmezse kapanır", "21 Ara 03:30"]);
  assert.match(card({ forming, now: close + 1020001 }).text, /Giriş anı geçti/);
  const missed = card({ forming: { t: close, o: 1556, h: 1573, l: 1555, c: 1570 } });
  assert.deepEqual([missed.word, missed.lead, missed.fresh], ["BEKLE", "Sinyal bitti.", false]);
  const open = upTo(Date.UTC(2026, 11, 20, 2, 30)), hit = decision({ book: open, forming: { t: Date.UTC(2026, 11, 20, 2, 45), o: 1550, h: 1573, l: 1550, c: 1570 }, now: Date.UTC(2026, 11, 20, 2, 50), stale: false, liquidity: null });
  assert.deepEqual([hit.word, hit.lead], ["KAPANDI", "Hedefe değdi."]);
  // A SHORT waits above the price.
  const short = { ...book, state: { ...book.state, order: { side: "SHORT", time: close - M, target: 1400, level: 1600, above: 0, below: 2 } } };
  assert.match(decision({ book: short, forming: null, now: close, stale: false, liquidity: null }).text, /1\.600,00 seviyesine çıkınca gir/);
  // The bar after an end says how it ended.
  const last = book.state.bars.at(-1), after = (more) => decision({ book: { ...book, state: { ...book.state, order: null }, ...more }, forming: null, now: close, stale: false, liquidity: null }).text;
  assert.match(after({ trades: [closed({ side: "LONG", time: 0, entry: 100, target: 200, worst: -0.1 }, { ...last, c: 95 }, null)] }), /^Son işlem 100 mumda kapandı: −%5,1\d\. /);
  assert.match(after({ dropped: [{ endTime: last.t, late: false }] }), /^Son sinyal bitti: fiyat geri gelmeden hedefe gitti\. /);
  assert.match(after({ dropped: [{ endTime: last.t, late: true }] }), /^Son sinyal bitti: fiyat 100 mumda geri gelmedi\. /);
  assert.deepEqual([duration(90 * 60000), duration(49 * 3600000), duration(5 * 60000)], ["1 saat 30 dk", "2 gün 1 saat", "5 dk"]);
});
