import test from "node:test";
import assert from "node:assert/strict";
import { checkRecord, liveRecord, rowOf, stopLight, witnessed } from "../js/book.js";
import { LISTENERS } from "../js/config.js";
import { Core } from "../js/core.js";
import { DETECTORS } from "../js/detectors.js";
import { MemoryStore } from "../js/store.js";
import { loadExpected } from "../tools/dataset.mjs";
import { market } from "./market.mjs";
import { VirtualWorld } from "./virtual.mjs";

const END = market.BTC.at(-1).t + 300000, M = 60000;
const signal = loadExpected().filter((e) => e.valid === "1").map((e) => ({ coin: e.coin, closeTime: Number(e.openTimeMs) + 300000 })).find((e) => e.closeTime > END - 86400000);
const { coin, closeTime: close } = signal;

const begin = async (world, listen, store = new MemoryStore()) => {
  await store.setSetting("screen", { listen });
  const core = new Core({ env: world.env, store });
  core.events = [];
  await core.start();
  return { core, store };
};
const ofRule = (store, name) => [...store.signals.values()].filter((r) => r.ruleVersion.startsWith(name));

/** Runs around a signal and writes down everything a decision consists of. */
async function hour({ listen = true, spoil = () => {}, from = close - 75 * M, to = close + 12 * M } = {}) {
  const world = new VirtualWorld(from), { core, store } = await begin(world, listen), seen = [];
  spoil(core, world);
  await world.runTo(to, () => {
    if (world.time % 10000) return;
    const { state, word, prob, record, tendency } = core.view(coin);
    seen.push(JSON.stringify([world.time, state, word, prob, record?.id, tendency]));
  });
  return { core, store, world, seen, decisions: [seen, JSON.stringify([...ofRule(store, "core"), ...ofRule(store, "octo")])] };
}

test("whatever the detectors say, and also when they break, every decision and record stays the same", async () => {
  const force = (answer) => (core) => { core.listener.witness = answer; };
  const all = (out) => () => Object.fromEntries(Object.keys(DETECTORS).map((id) => [id, { out, numbers: { forced: 1 } }]));
  const [off, on, trap, real, dead] = await Promise.all([
    hour({ listen: false }), hour(), hour({ spoil: force(all("TRAP")) }), hour({ spoil: force(all("REAL")) }),
    hour({ spoil: (_, world) => { for (const { id } of LISTENERS) if (id !== "okxTape") world.kill(id); } }),
  ]);
  assert.ok(ofRule(off.store, "core").length > 0, "a signal is in this hour");
  assert.equal(ofRule(off.store, "det").length, 0);
  for (const run of [on, trap, real, dead]) {
    assert.ok(ofRule(run.store, "det").length > 0);
    assert.deepEqual(run.decisions, off.decisions);
  }
  assert.ok(Object.values(ofRule(trap.store, "det")[0].det).every((d) => d.out === "TRAP"));
});

test("a candidate is written down once, with what was heard, is settled, and never counts as a signal", async () => {
  const { core, store } = await hour({ to: close + 62 * M }), notes = ofRule(store, "det"), first = notes.find((r) => r.coin === coin && r.closeTime === close);
  assert.equal(new Set(notes.map((r) => r.id)).size, notes.length);
  assert.deepEqual([first.inputs.valid, first.late, Object.keys(first.det).length], [true, false, 7]);
  assert.ok(Object.values(first.det).every((d) => d.numbers), "after 75 minutes every source has enough");
  assert.equal(first.det.position.out, "NONE");
  for (const id of ["10", "30", "60"]) assert.ok(["won", "lost", "tie"].includes(first.h[id].result));
  const rows = [...core.book.values()], without = rows.filter((r) => !r.witness);
  assert.ok(witnessed(rows) > 0);
  assert.deepEqual(liveRecord(rows, 30), liveRecord(without, 30));
  assert.deepEqual(stopLight(rows, 87), stopLight(without, 87));
  assert.deepEqual(checkRecord(JSON.parse(JSON.stringify(first))), first);
  assert.throws(() => checkRecord({ ...first, det: { wallet: { out: "<b>" } } }));
  assert.equal(rowOf(first).witness, true);
});

test("sources that were not heard long enough say nothing", async () => {
  const { store } = await hour({ from: close - 3 * M, to: close + 10000 });
  const [note] = ofRule(store, "det").filter((r) => r.closeTime === close);
  for (const id of ["fatigue", "liquidation", "spot", "book", "wallet", "lonely"]) assert.equal(note.det[id].numbers, null, id);
});

test("switching off closes the sockets; sleep and a broken book make a source start again", async () => {
  const world = new VirtualWorld(close - 60 * M), { core } = await begin(world, true), { listener } = core;
  const open = () => [...world.sockets].filter((s) => !["mexcIndex", "okxCandle", "okxPublic"].includes(s.id)).length;
  await world.runTo(close - 50 * M);
  assert.deepEqual([listener.alive, open(), listener.bytes > 0], [5, 5, true]);
  assert.ok(Object.values(listener.sockets).every((s) => s.errors === 0), "nothing is sent to an exchange that wants no ping");
  const from = listener.tapes[coin].since.okxTape, other = listener.tapes[coin].since.bybit;
  listener.hear("okxTape", { coins: [coin], events: [{ kind: "book", coin, full: false, seq: 5, previous: 4, asks: [], bids: [] }] });
  await world.runTo(close - 49 * M);
  assert.ok(listener.tapes[coin].since.okxTape > from);
  assert.equal(listener.tapes[coin].since.bybit, other);
  world.sleep(20 * M);
  await world.runTo(world.time + 10000);
  assert.ok(listener.tapes[coin].since.bybit > other + 19 * M);
  core.change({ listen: false });
  await world.runTo(world.time + 5000);
  assert.deepEqual([listener.on, open(), listener.alive], [false, 0, 0]);
  assert.equal(core.feeds.sockets.okxCandle.status, "Bağlı");
});
