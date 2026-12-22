import test from "node:test";
import assert from "node:assert/strict";
import { Depth } from "../js/depth.js";
import { DETECTORS, positionChange, witness } from "../js/detectors.js";
import { detectorLine, pushSummary } from "../js/push-texts.js";
import { Tape } from "../js/tape.js";
import { parseTape } from "../js/tape-messages.js";

const T = Date.UTC(2026, 11, 22, 12, 0), S = 1000, M = 60 * S, SOURCES = ["okxTape", "binance", "bybit", "coinbase", "hyperliquid"];
/** A tape that has listened to everything for two hours. */
const listening = (fill = () => {}) => { const t = new Tape(); for (const s of SOURCES) t.heard(s, T - 120 * M); fill(t); return t; };
const swap = (t, at, usd, side, price = 100) => t.take("okxTape", { kind: "swap", t: at, usd, side, price, size: 1 });
const ask = (id, tape, push = 1) => DETECTORS[id](tape, push, T);

/** Prices at the start, a minute before the end and at the end, with money of the push side in both parts. */
const pushTape = (middle, end, before, last, push = 1) => listening((t) => {
  swap(t, T - 301 * S, 0, push, 100);
  swap(t, T - 62 * S, before, push, middle);
  swap(t, T - 2 * S, last, push, end);
});

test("Yorgunluk: much money that moves nothing, or money that still moves the price", () => {
  // 1% for 400 before; at least 50 in the last minute, and at most half the effect per dollar.
  assert.equal(ask("fatigue", pushTape(101, 101.05, 400, 100)).out, "TRAP");
  assert.equal(ask("fatigue", pushTape(101, 102.2, 400, 100)).out, "REAL");
  assert.equal(ask("fatigue", pushTape(101, 101.2, 400, 100)).out, "NONE", "between half and the whole effect");
  assert.equal(ask("fatigue", pushTape(101, 101, 400, 40)).out, "NONE", "too little money in the last minute");
  assert.equal(ask("fatigue", pushTape(99, 98.95, 400, 100, -1), -1).out, "TRAP", "the same downwards");
  assert.equal(ask("fatigue", pushTape(99, 98.95, 400, 100, -1), 1).numbers, null, "nobody bought");
});

test("Likidasyon: a burst that is over, one that goes on, and no burst", () => {
  const hit = (t, source, at, usd, side = 1) => t.take(source, { kind: "liquidation", t: at, usd, side });
  // 12 times 100 in the hour before: the mean of five minutes is 100.
  const hour = (t) => { for (let k = 1; k <= 12; k++) hit(t, "bybit", T - 5 * M - k * 5 * M + S, 100); };
  const run = (more, tape = listening((t) => { hour(t); more(t); })) => ask("liquidation", tape);
  assert.deepEqual(run((t) => { hit(t, "bybit", T - 200 * S, 150); hit(t, "okxTape", T - 190 * S, 150); }), { out: "TRAP", numbers: { now: 300, last: 0, mean: 100, sources: 3 } });
  assert.equal(run((t) => { hit(t, "bybit", T - 200 * S, 150); hit(t, "binance", T - 5 * S, 150); }).out, "REAL");
  assert.equal(run((t) => { hit(t, "bybit", T - 200 * S, 200); hit(t, "bybit", T - 5 * S, 100); }).out, "NONE", "a third in the last minute");
  assert.equal(run((t) => hit(t, "bybit", T - 200 * S, 299)).out, "NONE", "below three times the mean");
  assert.equal(run((t) => hit(t, "bybit", T - 200 * S, 900, -1)).out, "NONE", "longs are not liquidated by a rise");
  assert.equal(ask("liquidation", listening()).out, "NONE", "silence is not a burst");
  const young = new Tape();
  for (const s of SOURCES) young.heard(s, T - 64 * M);
  assert.equal(ask("liquidation", young).numbers, null, "an hour and five minutes are needed");
});

test("Pozisyon: against the usual movement of its last 24 hours", () => {
  // Alternating steps of 0.1%: the usual hour is about 0.35%.
  const list = (last, n = 289) => Array.from({ length: n }, (_, k) => [T - k * 5 * M, 1000 * (k % 2 ? 1 : 1.001) * (k ? 1 : last)]);
  const of = (last, n) => { const t = new Tape(); t.oi = list(last, n); return ask("position", t); };
  assert.deepEqual([of(0.99).out, of(1.01).out, of(1.0005).out], ["TRAP", "REAL", "NONE"]);
  assert.equal(of(0.99, 97).out, "TRAP");
  assert.equal(of(0.99, 96).numbers, null, "less than 8 hours");
  assert.equal(positionChange(list(1).slice(2), T), null, "too old");
  assert.ok(positionChange(list(1).slice(1), T), "the number of this close may still be on its way");
});

test("Cüzdan: one hand, a crowd, and something between; only the push side counts", () => {
  const who = (k) => `0x${String(k).padStart(40, "0")}`;
  const run = (sizes) => ask("wallet", listening((t) => sizes.forEach((usd, k) => t.take("hyperliquid", { kind: "wallet", t: T - 100 * S, usd, side: 1, who: who(k) }))));
  assert.deepEqual([run([40, 30, 30]).out, run([40, 30, 30]).numbers.who], ["TRAP", who(0)]);
  assert.equal(run(Array(20).fill(5)).out, "REAL");
  assert.equal(run([39, 31, 30]).out, "NONE");
  assert.equal(run([]).numbers, null);
  const other = listening((t) => { t.take("hyperliquid", { kind: "wallet", t: T - 50 * S, usd: 900, side: -1, who: who(1) }); for (let k = 0; k < 20; k++) t.take("hyperliquid", { kind: "wallet", t: T - 40 * S, usd: 5, side: 1, who: who(k + 2) }); });
  assert.deepEqual([ask("wallet", other, 1).out, ask("wallet", other, -1).out], ["REAL", "TRAP"]);
});

test("Spot: futures alone, or real buyers behind them", () => {
  const run = (swapNet, spotNet, push = 1) => ask("spot", listening((t) => {
    for (const [kind, net] of [["swap", swapNet], ["spot", spotNet]]) for (const side of [1, -1]) t.take("okxTape", { kind, t: T - 100 * S, usd: 50 * (1 + side * net), side, price: 100, size: 1 });
  }), push);
  assert.deepEqual([run(0.2, -0.05).out, run(0.2, 0.2).out, run(0.2, 0.05).out, run(0.05, -0.2).out], ["TRAP", "REAL", "NONE", "NONE"]);
  assert.equal(run(-0.2, 0.05, -1).out, "TRAP");
  assert.equal(ask("spot", listening()).numbers, null);
});

test("Tek borsa: OKX alone, or everywhere", () => {
  const run = (moves, push = 1) => ask("lonely", listening((t) => {
    for (const [source, move] of Object.entries(moves)) for (const [at, price] of [[T - 300 * S, 100], [T - 2 * S, 100 * (1 + move)]]) t.take(source, { kind: source === "okxTape" ? "swap" : "price", t: at, price, usd: 1, side: 1, size: 1 });
  }), push);
  assert.equal(run({ okxTape: 0.01, binance: 0.004, bybit: 0.005, coinbase: 0.02 }).out, "TRAP");
  assert.equal(run({ okxTape: 0.01, binance: 0.0095, bybit: 0.0091, coinbase: 0 }).out, "REAL");
  assert.equal(run({ okxTape: 0.01, binance: 0.007, bybit: 0.007 }).out, "NONE");
  assert.equal(run({ okxTape: -0.01, binance: -0.004, bybit: -0.004 }, -1).out, "TRAP");
  assert.equal(run({ okxTape: -0.01, binance: 0, bybit: 0 }).out, "NONE", "OKX did not go that way");
  assert.equal(run({ okxTape: 0.01, binance: 0.01 }).numbers, null, "one witness is not enough");
});

/** Twenty levels a side around 100, and a big ask at 100.1. */
const book = (wall, seq = 1) => ({ kind: "book", full: true, seq, previous: -1, asks: Array.from({ length: 20 }, (_, k) => [+(100.01 + k / 100).toFixed(2), k === 9 ? wall : 10]), bids: Array.from({ length: 20 }, (_, k) => [+(99.99 - k / 100).toFixed(2), 10]) });
const wallTape = (traded, seconds = 30, left = 5) => listening((t) => {
  const at = T - 100 * S;
  for (let k = 0; k <= seconds; k++) { t.take("okxTape", book(100)); t.depth.watch(at + k * S); }
  if (traded) t.take("okxTape", { kind: "swap", t: at, usd: 1, side: 1, price: 100.1, size: traded });
  for (let k = 1; k < 3; k++) { t.take("okxTape", book(left)); t.depth.watch(at + (seconds + k) * S); }
});

test("Emir defteri: a big level that was pulled, one that was eaten, and the rest", () => {
  assert.deepEqual(ask("book", wallTape(10)), { out: "TRAP", numbers: { price: 100.1, size: 100, share: 0.1 } });
  assert.equal(ask("book", wallTape(60)).out, "REAL");
  assert.equal(ask("book", wallTape(40)).out, "NONE", "partly eaten, partly pulled");
  assert.equal(ask("book", wallTape(10, 8)).out, "NONE", "it stood for less than ten seconds");
  assert.equal(ask("book", wallTape(10, 30, 25)).out, "NONE", "it only became smaller");
  assert.equal(ask("book", wallTape(10), -1).out, "NONE", "it was not ahead of a fall");
  assert.equal(ask("book", listening()).numbers, null);
});

test("Emir defteri: a level that left the part of the book we are sent was not pulled", () => {
  const far = (k) => ({ ...book(100), asks: book(100).asks.map(([p, s]) => [+(p - k).toFixed(2), s]).filter(([p]) => p !== 100.1), bids: book(100).bids.map(([p, s]) => [+(p - k).toFixed(2), s]) });
  const t = listening((x) => {
    for (let k = 0; k <= 30; k++) { x.take("okxTape", book(100)); x.depth.watch(T - 100 * S + k * S); }
    for (let k = 31; k < 34; k++) { x.take("okxTape", far(0.15)); x.depth.watch(T - 100 * S + k * S); }
  });
  assert.equal(t.depth.events.length, 0);
});

test("an order book with a missing change is not used until a new full one comes", () => {
  const d = new Depth(), change = (seq, previous, size) => d.apply({ full: false, seq, previous, asks: [[100.02, size]], bids: [] });
  assert.equal(change(2, 1, 5), false, "a change before the first book");
  assert.equal(d.apply(book(10, 10)), true);
  assert.deepEqual([change(12, 10, 0), d.asks.has(100.02)], [true, false]);
  assert.equal(change(12, 12, 7), true, "a sign of life");
  assert.equal(change(3, 12, 8), true, "the exchange started counting again");
  assert.equal(change(9, 5, 1), false);
  assert.equal(d.asks.get(100.02), 8);
});

test("a source that fell silent or came back counts from its return", () => {
  const t = listening((x) => { swap(x, T - 301 * S, 1, 1); swap(x, T - 3 * S, 1, 1); });
  t.lost("okxTape");
  t.heard("okxTape", T - 100 * S);
  assert.ok(["fatigue", "spot", "book", "lonely"].every((id) => ask(id, t).numbers === null));
  assert.deepEqual(Object.values(witness(new Tape(), 1, T)).map((x) => x.out), Array(7).fill("NONE"));
});

test("messages: sides, contract sizes and wallets; foreign text never passes", () => {
  const read = (id, m) => parseTape(id, JSON.stringify(m))?.events ?? null, a = `0x${"aB".repeat(20)}`, b = `0x${"c".repeat(40)}`;
  const trade = (instId, more = {}) => ({ arg: { channel: "trades", instId }, data: [{ instId, px: "2000", sz: "3", side: "sell", ts: "5000", ...more }] });
  assert.deepEqual(read("okxTape", trade("ETH-USDT-SWAP")), [{ kind: "swap", coin: "ETH", t: 5000, usd: 600, price: 2000, size: 3, side: -1 }]);
  assert.deepEqual([read("okxTape", trade("BTC-USDT-SWAP"))[0].usd, read("okxTape", trade("BTC-USDT"))[0].usd], [60, 6000]);
  assert.equal(read("okxTape", trade("ETH-USDT", { px: "" })), null);
  const liquidated = (side) => read("okxTape", { arg: { channel: "liquidation-orders" }, data: [{ instId: "DOGE-USDT-SWAP", details: [{ side, sz: "1", bkPx: "1", ts: "1" }] }, { instId: "BTC-USDT-SWAP", details: [{ side, sz: "2", bkPx: "50000", ts: "7" }] }] });
  assert.deepEqual(liquidated("buy"), [{ kind: "liquidation", coin: "BTC", t: 7, usd: 1000, side: 1 }], "a short was liquidated, by a rise");
  assert.equal(read("bybit", { topic: "allLiquidation.ETHUSDT", data: [{ T: 1, s: "ETHUSDT", S: "Buy", v: "2", p: "10" }] })[0].side, -1, "a long was liquidated");
  assert.equal(read("binance", { data: { e: "forceOrder", E: 1, o: { s: "ETHUSDT", S: "SELL", q: "1", p: "10" } } })[0].side, -1);
  assert.deepEqual(read("binance", { data: { e: "markPriceUpdate", E: 1, s: "BTCUSDT", p: "9" } }), [{ kind: "price", coin: "BTC", t: 1, price: 9 }]);
  assert.equal(read("bybit", { topic: "tickers.ETHUSDT", ts: 1, data: { fundingRate: "1" } }), null);
  const hl = (more) => read("hyperliquid", { channel: "trades", data: [{ coin: "BTC", side: "B", px: "10", sz: "2", time: 1, users: [a, b], ...more }] });
  assert.deepEqual([hl()[0].who, hl()[0].side, hl({ side: "A" })[0].who, hl({ side: "A" })[0].side], [a.toLowerCase(), 1, b, -1]);
  assert.deepEqual([hl({ users: ["<img src=x>", b] }), hl({ users: undefined }), hl({ coin: "BTCX" })], [null, null, null]);
  assert.equal(parseTape("bybit", "pong"), null);
  assert.throws(() => parseTape("bybit", "{"));
});

test("the card says what is missing instead of guessing", () => {
  const empty = witness(new Tape(), 1, T);
  assert.match(pushSummary(empty, 1), /^Dinleniyor/);
  for (const [id, d] of Object.entries(empty)) assert.equal(detectorLine(id, d).word, "Bekliyor");
  const line = detectorLine("wallet", { out: "TRAP", numbers: { largest: 0.61, five: 0.8, wallets: 9, total: 1, who: `0x12ab${"0".repeat(32)}cd34` } });
  assert.deepEqual([line.word, line.text], ["Tuzak izi", "Hyperliquid’de bu yöndeki paranın %61 kadarı tek cüzdandan, ilk beşten %80. Tek elden itme: 0x12ab…cd34."]);
  assert.equal(pushSummary({ ...empty, wallet: { out: "TRAP", numbers: {} } }, -1), "Son itme aşağı. 1 tuzak izi, 0 gerçek itme izi.");
});
