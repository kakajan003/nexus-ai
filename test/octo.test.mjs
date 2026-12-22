import test from "node:test";
import assert from "node:assert/strict";
import { HORIZONS, OCTO, TENDENCY } from "../js/config.js";
import { computeSeries, evaluateAt } from "../js/engine.js";
import { octoAt, tendency } from "../js/octo.js";
import { findBreaks, loadCandles, loadCoreExpected, loadOctoExpected } from "../tools/dataset.mjs";

const coins = loadCandles("octo/");
const close = (a, b, id) => assert.ok(Math.abs(a - Number(b)) <= 0.000002, id);

function replay(candles, from = OCTO.firstIndex) {
  const series = computeSeries(candles, from), found = [];
  let last = -Infinity;
  for (let i = from; i < candles.length; i++) {
    const note = octoAt(candles, i, evaluateAt(series, i));
    if (!note.candidate) continue;
    const signal = note.pass && candles[i].t - last >= OCTO.pauseMs;
    if (signal) last = candles[i].t;
    found.push({ ...note, i, signal });
  }
  return found;
}
const notes = { BTC: replay(coins.BTC), ETH: replay(coins.ETH) };

test("181 days: the deciding rule finds the package's 4,961 breaks and 2,186 valid ones", () => {
  const breaks = findBreaks(coins, OCTO.firstIndex), expected = loadCoreExpected();
  assert.deepEqual([breaks.length, breaks.filter((b) => b.valid).length], [4961, 2186]);
  const found = new Map(breaks.map((b) => [`${b.coin}|${b.openTime}`, b]));
  assert.equal(expected.length, breaks.length);
  for (const e of expected) {
    const id = `${e.coin}|${e.openTimeMs}`, b = found.get(id);
    assert.deepEqual([b.side, b.level, b.close, b.net, b.run, Number(b.valid)], [e.side, ...[e.level, e.close, e.net, e.run, e.valid].map(Number)], id);
    assert.deepEqual(Object.values(b.votes), [e.vRsi, e.vBoll, e.vVwap, e.vRange, e.vVol].map(Number), id);
    close(b.ext, e.ext, id);
    close(b.values.volRatio, e.volRatio, id);
    for (const h of HORIZONS) assert.equal(b.results[h], e[`r${h}`] === "" ? null : Number(e[`r${h}`]), `${id} ${h}`);
  }
});

test("the silent rule matches every one of its 8,832 candidates", () => {
  const expected = loadOctoExpected();
  assert.equal(expected.length, 8832);
  assert.deepEqual([notes.BTC.length + notes.ETH.length, [...notes.BTC, ...notes.ETH].filter((n) => n.signal).length], [8832, 1068]);
  for (const coin of ["BTC", "ETH"]) {
    expected.filter((e) => e.coin === coin).forEach((e, k) => {
      const n = notes[coin][k], id = `${coin}|${e.openTimeMs}`, { arms } = n;
      assert.deepEqual([String(n.openTime), n.side, String(Number(n.pass)), String(Number(n.signal))], [e.openTimeMs, e.side, e.pass, e.signal], id);
      assert.deepEqual([arms.break12h, arms.core, arms.morning, arms.afternoon, arms.usOpen, arms.funding].map(String),
        [e.break12h, e.core, e.morning, e.afternoon, e.usOpen, e.funding], id);
      close(n.S, e.S, id);
      close(n.score, e.score, id);
      close(arms.volume, e.volScore, id);
    });
  }
});

test("a cold start from 1,800 candles gives the silent rule's same signals for its last day", () => {
  for (const coin of ["BTC", "ETH"]) {
    const tail = coins[coin].slice(-1800), from = tail.at(-288).t;
    const signals = (list) => list.filter((n) => n.signal && n.openTime >= from).map((n) => n.openTime);
    assert.deepEqual(signals(replay(tail)), signals(notes[coin]));
  }
});

test("tendency goes against the push and stays honest", () => {
  assert.deepEqual(tendency(0.1, 30), { side: "SHORT", prob: 50, word: "yazı tura" });
  assert.deepEqual(tendency(-0.25, 10), { side: "LONG", prob: 51, word: "yazı tura" });
  assert.deepEqual(tendency(-1.2, 30), { side: "LONG", prob: 53, word: "çok zayıf" });
  assert.deepEqual(tendency(9, 60), { side: "SHORT", prob: 53, word: "zayıf, sinyal değil" });
  assert.equal(tendency(null, 10), null);
  assert.equal(tendency(NaN, 10), null);
});

test("the tendency table is not better than what the unseen days of these candles gave", () => {
  const seen = TENDENCY.map(() => ({ 10: [0, 0], 30: [0, 0], 60: [0, 0] }));
  for (const candles of Object.values(coins)) for (let i = OCTO.firstIndex; i < candles.length - 12; i += 3) {
    const { S } = octoAt(candles, i, { push: 0, valid: false, values: { rv: 1 } });
    const row = seen[TENDENCY.findIndex(([limit]) => Math.abs(S) < limit)];
    for (const h of HORIZONS) {
      const move = candles[i + h / 5].c - candles[i].c;
      if (move) row[h][Number(Math.sign(move) === -Math.sign(S))]++;
    }
  }
  TENDENCY.forEach(([limit, probs], k) => HORIZONS.forEach((h) => {
    const [no, yes] = seen[k][h], rate = yes / (yes + no) * 100, noise = 196 * Math.sqrt(0.25 / (yes + no));
    assert.ok(probs[h] <= rate + noise, `${limit} ${h}: ${rate}`);
  }));
});
