import test from "node:test";
import assert from "node:assert/strict";
import { Core } from "../js/core.js";
import { MemoryStore } from "../js/store.js";
import { why } from "../js/texts.js";
import { loadExpected } from "../tools/dataset.mjs";
import { market } from "./market.mjs";
import { VirtualWorld } from "./virtual.mjs";

const END = market.BTC.at(-1).t + 300000;
const DAY = 86400000;
const RESULT = { 1: "won", "-1": "lost", 0: "tie" };
const expected = loadExpected().filter((e) => e.valid === "1")
  .map((e) => ({ ...e, id: `core-1.0.0|${e.coin}|${Number(e.openTimeMs) + 300000}`, closeTime: Number(e.openTimeMs) + 300000 }));
const between = (from, to) => expected.filter((e) => e.closeTime > from && e.closeTime <= to);

const start = async (world, store = new MemoryStore()) => {
  const core = new Core({ env: world.env, store });
  await core.start();
  return core;
};

test("the last 24 hours lock exactly the expected signals, once each, with the expected results", async () => {
  const from = END - DAY, to = END - 1000;
  const world = new VirtualWorld(from + 1000), store = new MemoryStore();
  let adds = 0;
  const add = store.add.bind(store);
  store.add = (r) => { adds++; return add(r); };
  const core = await start(world, store);
  const states = new Set([core.view("BTC").state]);
  await world.runTo(to, () => {
    if (world.time % 5000 === 0) for (const coin of ["BTC", "ETH"]) states.add(core.view(coin).state);
  });
  const locked = [...store.signals.values()];
  const live = locked.filter((r) => r.closeTime > from);
  assert.deepEqual(live.map((r) => r.id).sort(), between(from, to).map((e) => e.id).sort());
  assert.ok(live.length > 5);
  assert.ok(live.every((r) => !r.late && r.lockedAt - r.closeTime < 3000));
  assert.equal(adds, locked.length);
  for (const r of locked) {
    const e = expected.find((x) => x.id === r.id);
    assert.equal(r.side, e.side);
    assert.ok(Math.abs(r.inputs.ext - e.ext) < 0.00001 && Math.abs(r.inputs.volRatio - e.volRatio) < 0.0001, r.id);
  }
  for (const r of live) {
    const e = expected.find((x) => x.id === r.id);
    for (const h of [10, 30, 60]) if (r.h[h].exitTime + 3000 < to) assert.equal(r.h[h].result, RESULT[e[`r${h}`]], `${r.id} ${h}`);
  }
  assert.deepEqual([...states].sort(), ["ARMED", "LATE", "LOADING", "RESULT", "SIGNAL", "WAIT"]);
});

const signal = between(END - DAY, END - 7200000)[0];
const { coin } = signal, close = signal.closeTime;

test("a reload keeps the open signal, and a second tab does not add another", async () => {
  const world = new VirtualWorld(close - 60000), store = new MemoryStore();
  await start(world, store);
  await world.runTo(close + 20000);
  const before = structuredClone(store.signals.get(signal.id));
  const second = await start(world, store);
  assert.equal(second.view(coin).state === "SIGNAL" && second.view(coin).record.lockedAt, before.lockedAt);
  await world.runTo(close + 11 * 60000);
  const after = store.signals.get(signal.id);
  for (const key of ["side", "lockedAt", "p0", "inputs", "payout"]) assert.deepEqual(after[key], before[key]);
  assert.equal(after.h[10].result, RESULT[signal.r10]);
});

test("a page that slept through the close shows LATE, never SIGNAL, and does not invent a result", async () => {
  const world = new VirtualWorld(close - 120000);
  const core = await start(world);
  await world.runTo(close - 100000);
  world.sleep(300000);
  const seen = new Set();
  await world.runTo(close + 11 * 60000, () => seen.add(core.view(coin).state));
  assert.ok(seen.has("LATE") && !seen.has("SIGNAL"));
  const record = core.records.get(signal.id);
  assert.deepEqual([record.late, record.p0, record.h[10].result], [true, null, "unresolved"]);
});

test("OKX candles lost: STALE while waiting, dimmed while a signal is open, and recovery", async () => {
  const world = new VirtualWorld(close - 120000);
  const core = await start(world);
  await world.runTo(close - 100000);
  world.kill("okxCandle");
  await world.runTo(close - 80000);
  assert.equal(core.view(coin).state, "STALE");
  world.revive("okxCandle");
  await world.runTo(close + 10000);
  assert.deepEqual([core.view(coin).state, core.view(coin).stale], ["SIGNAL", false]);
  world.kill("okxCandle");
  await world.runTo(close + 40000);
  const view = core.view(coin);
  assert.deepEqual([view.state, view.word, view.stale, view.dimmed], ["SIGNAL", signal.side, true, true]);
});

test("MEXC lost: signals go on with the OKX index; prices feed lost: nothing stops", async () => {
  for (const id of ["mexcIndex", "okxPublic"]) {
    const world = new VirtualWorld(close - 60000);
    world.dead.add(id);
    const core = await start(world);
    await world.runTo(close + 11 * 60000);
    const record = core.records.get(signal.id), src = id === "mexcIndex" ? "okx" : "mexc";
    assert.deepEqual([record.src, record.h[10].result, record.h[10].resolvedBy], [src, RESULT[signal.r10], `${src}-live`]);
    assert.ok(core.view(coin).price > 0);
    assert.equal(core.feeds.sockets[id].status, "Engelli");
  }
});

test("a close that OKX never confirms gives no signal; one confirmed by REST does", async () => {
  for (const restDown of [true, false]) {
    const world = new VirtualWorld(close - 60000);
    const core = await start(world);
    await world.runTo(close - 30000);
    Object.assign(world, { noConfirm: true, restDown });
    await world.runTo(close + 9000);
    assert.equal(core.records.has(signal.id), !restDown);
    await world.runTo(close + 15000);
    if (restDown) assert.deepEqual([core.view(coin).state, core.view(coin).unconfirmed], ["STALE", true]);
    world.restDown = false;
    await world.runTo(close + 40000);
    assert.equal(core.records.has(signal.id), !restDown);
    if (restDown) assert.equal(why(core.view(coin)).text, "Mum kapanışı doğrulanamadı");
  }
});

test("the second between a close and its confirmation is calm", async () => {
  const world = new VirtualWorld(close - 60000);
  const core = await start(world);
  await world.runTo(close - 1000);
  const { levels } = core.view(coin).provisional;
  world.noConfirm = true;
  await world.runTo(close + 2000);
  const view = core.view(coin);
  assert.deepEqual([view.state, view.word, why(view).text], ["WAIT", "BEKLE", "Mum kapandı, doğrulanıyor."]);
  assert.equal(view.provisional.levels, levels);
});

test("waking up offline says so, waking up online loads; a stuck socket asks for one reload", async () => {
  const wake = async (change) => {
    const world = new VirtualWorld(close - 200000);
    let stuck = 0;
    const core = new Core({ env: world.env, store: new MemoryStore(), onStuck: () => { stuck++; } });
    await core.start();
    await world.runTo(close - 190000);
    world.sleep(60000);
    change(world);
    await world.runTo(world.time + 1000);
    const first = core.view(coin).state;
    await world.runTo(world.time + 7000);
    return [first, core.view(coin).state, stuck];
  };
  const all = ["mexcIndex", "okxCandle", "okxPublic"];
  assert.deepEqual(await wake((w) => { w.restDown = true; all.forEach((id) => w.dead.add(id)); }), ["LOADING", "STALE", 0]);
  assert.deepEqual((await wake(() => {})).slice(2), [0]);
  assert.equal((await wake((w) => { w.frozen = true; }))[2], 1);
});

test("messages that piled up during sleep do not turn the clock back", async () => {
  const world = new VirtualWorld(close - 60000);
  const core = await start(world);
  await world.runTo(close + 20000);
  world.sleep(300000);
  assert.ok(core.feeds.now() < world.time - 200000);
  // Measured between the return and the first fresh message, when a late signal could be taken for a new one.
  const errors = [], states = [];
  for (const ms of [10, 300, 900]) {
    world.env.setTimeout(() => { errors.push(Math.abs(core.feeds.now() - world.time)); states.push(core.view(coin).state); }, ms);
  }
  await world.runTo(world.time + 1000);
  assert.ok(errors.length === 3 && Math.max(...errors) < 100, String(errors));
  assert.ok(!states.includes("SIGNAL"), String(states));
});

test("a storage failure shows a notice and disappears when storage works again", async () => {
  const world = new VirtualWorld(close - 60000), store = new MemoryStore();
  store.persistent = true;
  const add = store.add.bind(store);
  store.add = async () => { throw new Error("Connection to Indexed Database server lost"); };
  const core = await start(world, store);
  await world.runTo(close + 1000);
  assert.deepEqual([core.storageFailed, core.view(coin).state], [true, "SIGNAL"]);
  store.add = add;
  core.change({ payout: 80 });
  await world.runTo(close + 3000);
  assert.equal(core.storageFailed, false);
  // Nothing may be lost silently: the signal reaches the storage at its next change.
  assert.deepEqual([...store.signals.values()].map((r) => [r.id, r.p0 > 0]), [[signal.id, true]]);
});

test("closes missed one after another on a dead connection give no signal", async () => {
  const world = new VirtualWorld(close - 60000);
  const core = await start(world);
  await world.runTo(close - 30000);
  world.kill("okxCandle");
  world.restDown = true;
  await world.runTo(close + 12 * 60000);
  world.revive("okxCandle");
  world.restDown = false;
  await world.runTo(close + 13 * 60000);
  assert.ok(["WAIT", "ARMED"].includes(core.view(coin).state));
  assert.equal(core.records.has(signal.id), false);
});

test("a candle that was never heard is not passed off as known", async () => {
  const world = new VirtualWorld(close - 60000);
  world.dead.add("okxCandle");
  const core = await start(world);
  await world.runTo(close - 55000);
  assert.deepEqual([core.view(coin).provisional.known, core.view(coin).heardAt], [false, null]);
  world.revive("okxCandle");
  await world.runTo(close - 20000);
  assert.deepEqual([core.view(coin).provisional.known, core.view(coin).heardAt], [true, close - 20000]);
});

test("a wrong phone clock changes nothing", async () => {
  const world = new VirtualWorld(close - 60000);
  world.phoneError = -95000;
  const core = await start(world);
  await world.runTo(close + 5000);
  assert.ok(Math.abs(core.records.get(signal.id).lockedAt - close) < 3000);
  assert.equal(core.view(coin).state, "SIGNAL");
});

test("a wrong phone clock cannot make a late signal look new while the exchanges' clocks are on their way", async () => {
  for (const reachable of [true, false]) {
    const world = new VirtualWorld(close + 70000);
    world.phoneError = -95000;
    for (const id of ["mexcIndex", "okxPublic"]) {
      if (reachable) world.openingMs[id] = 4000;
      else world.dead.add(id);
    }
    const core = await start(world), states = new Set();
    await world.runTo(close + 80000, () => states.add(core.view(coin).state));
    assert.equal(core.records.has(signal.id), true);
    if (reachable) assert.deepEqual([core.records.get(signal.id).late, states.has("SIGNAL"), states.has("LATE")], [true, false, true]);
  }
});

test("history survives a REST outage at the start", async () => {
  const world = new VirtualWorld(close - 120000);
  world.restDown = true;
  const core = await start(world);
  await world.runTo(close - 100000);
  assert.deepEqual([core.view(coin).state, core.view(coin).progress < 1800], ["LOADING", true]);
  world.restDown = false;
  await world.runTo(close - 60000);
  assert.notEqual(core.view(coin).state, "LOADING");
});
