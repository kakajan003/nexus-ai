import { rowOf } from "./book.js";
import { CANDLE_MS, COINS, DET, HORIZONS, LIVE, MAIN_HORIZON, OCTO, PAYOUT, RULE_VERSION, SILENT_VERSION } from "./config.js";
import { computeSeries, evaluateAt, measureToward } from "./engine.js";
import { Feeds, browserEnv } from "./feeds.js";
import { Listener } from "./listen.js";
import { octoAt, pushOf, tendency } from "./octo.js";
import { cardState, eventNear, fillEmpty, isSettled, makeRecord, makeSilentRecord, makeWitness, mergeRecord, settle, upgradeRecord } from "./signals.js";
import { quarterMove, strengthOf } from "./strength.js";

const TICK_MS = 250;
const MARKS = 150;

/** The whole pipeline without a screen: feeds -> engine -> locked signals -> settlement. */
export class Core {
  constructor({ env = browserEnv, store, onStuck = () => {}, silentRule = octoAt }) {
    Object.assign(this, {
      env, store, onStuck, silentRule, records: new Map(), open: new Map(), book: new Map(), bookVersion: 0, events: null,
      settings: { horizon: MAIN_HORIZON, payout: PAYOUT.initial, sound: false, mexcReady: false, listen: false }, storageFailed: !store.persistent,
    });
    this.feeds = new Feeds(env);
    this.listener = new Listener(env, () => this.feeds.now());
    this.coins = Object.fromEntries(COINS.map((c) => [c, {
      evaluated: 0, last: null, marks: [], skipped: new Set(), askedAt: 0, provisional: null, provisionalKey: "", silentAt: 0, note: null,
    }]));
  }

  async start() {
    this.startedAt = this.lastTick = this.resumedAt = this.env.now();
    const [saved] = await Promise.all([this.save(() => this.store.getSetting("screen")), this.save(() => this.loadRecords())]);
    if (HORIZONS.includes(saved?.horizon)) this.settings.horizon = saved.horizon;
    if (saved?.payout >= PAYOUT.min && saved.payout <= PAYOUT.max) this.settings.payout = saved.payout;
    for (const name of ["sound", "mexcReady", "listen"]) this.settings[name] = saved?.[name] === true;
    this.feeds.start();
    if (this.settings.listen) this.listener.start();
    this.tick();
  }

  async loadRecords() {
    for (const record of await this.store.all()) this.keep(upgradeRecord(record));
  }

  /** Puts a record into the book; only the recent and the unsettled ones stay in memory as a whole. */
  keep(record) {
    this.book.set(record.id, rowOf(record));
    this.bookVersion++;
    if (this.env.now() - record.closeTime < LIVE.recentMs) this.records.set(record.id, record);
    if (isSettled(record)) this.open.delete(record.id);
    else this.open.set(record.id, record);
  }

  change(settings) {
    Object.assign(this.settings, settings);
    this.save(() => this.store.setSetting("screen", { ...this.settings }));
    if (settings.listen === true) this.listener.start();
    if (settings.listen === false) this.listener.stop();
  }

  /** Runs one storage operation. A failure never stops the page, it only shows a notice. */
  async save(work) {
    try {
      const result = await work();
      this.storageFailed = !this.store.persistent;
      return result;
    } catch {
      this.storageFailed = true;
      return null;
    }
  }

  tick() {
    const wall = this.env.now();
    if (wall - this.lastTick > LIVE.jumpMs) this.resume();
    this.lastTick = wall;
    try {
      this.feeds.watch();
      for (const coin of COINS) { this.watchClose(coin); this.evaluate(coin); }
      this.settleAll();
      this.listener.tick();
    } finally {
      this.env.setTimeout(() => this.tick(), TICK_MS);
    }
  }

  /** Called on every return from the background; repeated calls for one return count once. */
  resume() {
    const wall = this.env.now();
    if (wall - this.resumedAt < 2000) return;
    this.resumedAt = wall;
    this.feeds.restart();
    this.listener.resume();
    this.env.setTimeout(() => {
      if (this.resumedAt === wall && this.feeds.stuck) this.onStuck();
    }, LIVE.stuckMs);
  }

  watchClose(coin) {
    const { feeds } = this, state = this.coins[coin];
    if (feeds.upToDate(coin)) return;
    const now = feeds.now(), boundary = Math.floor(now / CANDLE_MS) * CANDLE_MS, since = now - boundary;
    if (feeds.complete(coin) && since >= LIVE.confirmAskMs && now - state.askedAt >= LIVE.confirmAskMs) {
      state.askedAt = now;
      feeds.askLast(coin);
    }
    // A page that slept through the close did not fail to confirm it.
    const awakeSince = this.resumedAt + now - this.env.now();
    if (since >= LIVE.confirmGiveUpMs && awakeSince < boundary - LIVE.confirmGiveUpMs) state.skipped.add(boundary - CANDLE_MS);
  }

  /** A signal that nobody checked against the calendar would be worse than one that comes a few seconds later. */
  get calendarReady() {
    return this.events !== null || this.env.now() - this.startedAt >= LIVE.eventWaitMs;
  }

  /** The other coin's vote for the candle opened at `t`, from its closed candles or from the one that is just closing. */
  siblingMove(coin, t) {
    const other = COINS.find((c) => c !== coin), { run } = this.feeds.series[other], forming = this.feeds.forming[other];
    if (!run.length) return 0;
    const i = (t - run[0].t) / CANDLE_MS;
    if (i >= 0 && i < run.length) return quarterMove(run, i);
    return i === run.length && forming?.t === t ? quarterMove([...run.slice(-3), forming]) : 0;
  }

  evaluate(coin) {
    const { feeds } = this, state = this.coins[coin];
    if (!feeds.clockReady || !this.calendarReady || !feeds.complete(coin) || !feeds.upToDate(coin) || feeds.candleFeed(coin) !== "fresh") return;
    const { run } = feeds.series[coin];
    const last = run.length - 1;
    if (run[last].t <= state.evaluated) return;
    const now = feeds.now(), missing = Math.round((run[last].t - state.evaluated) / CANDLE_MS);
    const from = Math.max(OCTO.firstIndex, last - missing + 1);
    const series = computeSeries(run, from);
    for (let i = from; i <= last; i++) {
      const e = evaluateAt(series, i), closeTime = e.openTime + CANDLE_MS;
      const wanted = now - closeTime < LIVE.catchUpMs && !state.skipped.has(e.openTime);
      const event = eventNear(this.events ?? [], coin, closeTime);
      if (e.valid) {
        state.marks.push({ t: e.openTime, push: e.push });
        const strength = strengthOf(run, i, e.push, this.siblingMove(coin, e.openTime));
        if (wanted) this.lock(makeRecord(coin, e, now, { payout: this.settings.payout, strength, event }));
      }
      const note = this.silentRule(run, i, e);
      if (note?.pass && closeTime - this.lastSilent(coin, closeTime) >= OCTO.pauseMs) {
        state.silentAt = closeTime;
        if (wanted) this.lock(makeSilentRecord(coin, note, now, { event }));
      }
      if (i === last) {
        Object.assign(state, { last: e, note });
        // The trades of the last second arrive a moment after the close.
        if (note?.candidate && now - closeTime < DET.freshMs) this.env.setTimeout(() => this.bearWitness(coin, note, { event, valid: e.valid }), DET.waitMs);
      }
    }
    state.marks = state.marks.slice(-MARKS);
    state.evaluated = run[last].t;
  }

  /** Writes down who was pushing at the close of a candidate, when anything was heard at all. */
  bearWitness(coin, note, about) {
    const det = this.listener.witness(coin, note.push, note.openTime + CANDLE_MS);
    if (det && Object.values(det).some((d) => d.numbers)) this.lock(makeWitness(coin, note, det, this.feeds.now(), about));
  }

  /** The silent rule rests for 30 minutes after each of its signals, also across a reload. */
  lastSilent(coin, closeTime) {
    const stored = [...this.records.values()].filter((r) => r.ruleVersion === SILENT_VERSION && r.coin === coin && r.closeTime < closeTime);
    return Math.max(this.coins[coin].silentAt, ...stored.map((r) => r.closeTime));
  }

  async lock(record) {
    if (this.book.has(record.id)) return;
    this.keep(record);
    const stored = await this.save(() => this.store.add(structuredClone(record)));
    if (stored && stored.lockedAt !== record.lockedAt) this.keep(upgradeRecord(stored));
  }

  settleAll() {
    const now = this.feeds.now();
    for (const record of this.open.values()) {
      const indexAt = (ts) => this.feeds.indexAt(record.coin, ts), minuteAt = (ts) => this.feeds.minuteAt(record.coin, ts);
      if (settle(record, now, { indexAt, minuteAt })) this.update(record);
      if (isSettled(record)) this.open.delete(record.id);
    }
  }

  /** Writes what is new in a record. One that could not be stored when it was locked gets another chance here. */
  update(record) {
    const copy = structuredClone(record);
    this.book.set(record.id, rowOf(record));
    this.bookVersion++;
    return this.save(async () => {
      const { trades, ...stored } = await this.store.update(record.id, (r) => mergeRecord(upgradeRecord(r), copy)) ?? await this.store.add(copy);
      fillEmpty(record, stored);
    });
  }

  /** The user says that this signal was really entered, now and for this horizon. */
  openTrade(id, horizon) {
    const record = this.records.get(id), now = this.feeds.now();
    if (!record || record.gated || record.trades.some((t) => t.horizon === horizon)) return;
    record.trades.push({
      at: now, horizon, entry: this.feeds.indexAt(record.coin, now), exitTime: now + horizon * 60000, exit: null, result: null, resolvedBy: null, own: null,
    });
    this.open.set(id, record);
    this.saveTrades(record);
  }

  /** Takes back a tap by mistake. The signal itself stays. */
  cancelTrade(id, horizon) {
    const record = this.records.get(id);
    if (!record) return;
    record.trades = record.trades.filter((t) => t.horizon !== horizon || t.result);
    this.saveTrades(record);
  }

  /** What the exchange really paid beats our own index. */
  async correctTrade(id, at, own) {
    const record = this.records.get(id) ?? (await this.save(() => this.store.all()))?.map(upgradeRecord).find((r) => r.id === id);
    const trade = record?.trades.find((t) => t.at === at);
    if (!trade) return;
    trade.own = own;
    this.saveTrades(record);
  }

  saveTrades(record) {
    const trades = structuredClone(record.trades);
    this.book.set(record.id, rowOf(record));
    this.bookVersion++;
    return this.save(() => this.store.update(record.id, (r) => { upgradeRecord(r).trades = trades; }));
  }

  async exportRecords() {
    return (await this.store.all()).map(upgradeRecord).sort((a, b) => a.closeTime - b.closeTime);
  }

  /** Adds records by id. What is already known only gets its empty places filled. Returns how many were new. */
  async importRecords(list) {
    let added = 0;
    for (const record of list) {
      const known = await this.store.update(record.id, (r) => mergeRecord(upgradeRecord(r), record));
      if (!known) added++;
      this.keep(known ?? await this.store.add(record));
    }
    return added;
  }

  /** The forming candle judged as if it closed now, at most once per change. */
  provisional(coin) {
    const { run } = this.feeds.series[coin];
    const state = this.coins[coin], forming = this.feeds.forming[coin], last = run.at(-1);
    if (!last || !this.feeds.complete(coin)) return null;
    // Between a close and its confirmation the finished candle stays on the screen.
    if (!this.feeds.upToDate(coin) && state.provisional) return state.provisional;
    // Until its first message the new candle is only assumed to stand still; `known` keeps that off the chart.
    const known = forming?.t === last.t + CANDLE_MS;
    const live = known ? forming : { t: last.t + CANDLE_MS, o: last.c, h: last.c, l: last.c, c: last.c, v: 0 };
    const key = `${live.t}|${live.c}|${live.h}|${live.l}|${live.v}`;
    if (key !== state.provisionalKey) {
      const candles = [...run, live], i = run.length;
      const series = computeSeries(candles, i);
      const evaluation = evaluateAt(series, i);
      const levels = { up: evaluation.values.levelUp, down: evaluation.values.levelDn, atr: series.atr[i - 1] };
      const push = evaluation.push || (levels.up - live.c <= live.c - levels.down ? 1 : -1);
      state.provisionalKey = key;
      state.provisional = {
        evaluation, levels, candle: live, known, toward: { ...measureToward(series, i, push), broke: Boolean(evaluation.side) },
        strength: strengthOf(candles, i, push, this.siblingMove(coin, live.t)), push: pushOf(candles, i)?.S ?? null, note: this.silentRule(candles, i, evaluation),
      };
    }
    return state.provisional;
  }

  /** Everything the screen needs for one coin and horizon. */
  view(coin, horizon = this.settings.horizon) {
    const { feeds } = this, state = this.coins[coin];
    const provisional = this.provisional(coin);
    const now = feeds.now();
    const upToDate = feeds.upToDate(coin), closing = Math.floor(now / CANDLE_MS) * CANDLE_MS + CANDLE_MS;
    const card = cardState({
      records: [...this.records.values()].filter((r) => r.coin === coin && r.ruleVersion === RULE_VERSION), now, horizon, payout: this.settings.payout,
      loaded: Boolean(provisional), feed: feeds.candleFeed(coin), upToDate, last: state.last,
      skipped: state.last !== null && state.skipped.has(state.last.openTime),
      provisional: provisional?.evaluation, strength: provisional?.strength, event: eventNear(this.events ?? [], coin, closing),
      tendency: provisional ? tendency(provisional.push, horizon) : null, levels: provisional?.levels, price: provisional?.candle.c,
    });
    return {
      coin, horizon, now, ...card, provisional, marks: state.marks, price: feeds.price(coin),
      progress: Math.min(feeds.series[coin].run.length, LIVE.historyCandles),
      closed: feeds.series[coin].run, heardAt: feeds.heardAt(coin),
    };
  }
}
