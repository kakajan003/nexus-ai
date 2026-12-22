import { CANDLE_MS, COINS, HORIZONS, LIVE, PAYOUT } from "./config.js";
import { computeSeries, evaluateAt, measureToward } from "./engine.js";
import { Feeds, browserEnv } from "./feeds.js";
import { cardState, makeRecord, mergeSettled, settle } from "./signals.js";

const TICK_MS = 250;
const CHART_CANDLES = 150;

/** The whole pipeline without a screen: feeds -> engine -> locked signals -> settlement. */
export class Core {
  constructor({ env = browserEnv, store, onStuck = () => {} }) {
    Object.assign(this, { env, store, onStuck, settings: { horizon: HORIZONS[0], payout: PAYOUT.initial }, records: new Map(), storageFailed: !store.persistent });
    this.feeds = new Feeds(env);
    this.coins = Object.fromEntries(COINS.map((c) => [c, {
      evaluated: 0, last: null, marks: [], skipped: new Set(), askedAt: 0, provisional: null, provisionalKey: "",
    }]));
  }

  async start() {
    this.lastTick = this.resumedAt = this.env.now();
    const [saved] = await Promise.all([this.save(() => this.store.getSetting("screen")), this.save(() => this.loadRecords())]);
    if (HORIZONS.includes(saved?.horizon)) this.settings.horizon = saved.horizon;
    if (saved?.payout >= PAYOUT.min && saved.payout <= PAYOUT.max) this.settings.payout = saved.payout;
    this.feeds.start();
    this.tick();
  }

  async loadRecords() {
    const since = this.env.now() - LIVE.catchUpMs * 26;
    for (const record of await this.store.recent(since)) this.records.set(record.id, record);
  }

  change(settings) {
    Object.assign(this.settings, settings);
    this.save(() => this.store.setSetting("screen", { ...this.settings }));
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
    this.save(() => this.loadRecords());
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

  evaluate(coin) {
    const { feeds } = this, state = this.coins[coin];
    if (!feeds.clockReady || !feeds.complete(coin) || !feeds.upToDate(coin) || feeds.candleFeed(coin) !== "fresh") return;
    const { run } = feeds.series[coin];
    const last = run.length - 1;
    if (run[last].t <= state.evaluated) return;
    const now = feeds.now();
    const series = computeSeries(run, Math.max(0, last - CHART_CANDLES));
    for (let i = last - CHART_CANDLES; i <= last; i++) {
      const e = evaluateAt(series, i);
      const missed = e.openTime > state.evaluated && now - (e.openTime + CANDLE_MS) < LIVE.catchUpMs;
      if (missed && e.valid && !state.skipped.has(e.openTime)) this.lock(coin, e, now);
      if (i === last) state.last = e;
      if (e.valid && !state.marks.some((m) => m.t === e.openTime)) state.marks.push({ t: e.openTime, push: e.push });
    }
    state.marks = state.marks.slice(-CHART_CANDLES);
    state.evaluated = run[last].t;
  }

  async lock(coin, evaluation, now) {
    const record = makeRecord(coin, evaluation, now, this.settings.payout);
    if (this.records.has(record.id)) return;
    this.records.set(record.id, record);
    const stored = await this.save(() => this.store.add(structuredClone(record)));
    if (stored && stored.lockedAt !== record.lockedAt) this.records.set(record.id, stored);
  }

  settleAll() {
    const now = this.feeds.now();
    for (const record of this.records.values()) {
      if (HORIZONS.every((h) => record.h[h].result)) continue;
      if (!settle(record, now, (ts) => this.feeds.indexAt(record.coin, ts))) continue;
      const settled = structuredClone(record);
      this.save(async () => {
        // A record that could not be stored when it was locked gets another chance here.
        const stored = await this.store.update(record.id, (r) => mergeSettled(r, settled)) ?? await this.store.add(settled);
        mergeSettled(record, stored);
      });
    }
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
      state.provisional = { evaluation, levels, candle: live, known, toward: { ...measureToward(series, i, push), broke: Boolean(evaluation.side) } };
    }
    return state.provisional;
  }

  /** Everything the screen needs for one coin and horizon. */
  view(coin, horizon = this.settings.horizon) {
    const { feeds } = this, state = this.coins[coin];
    const provisional = this.provisional(coin);
    const now = feeds.now();
    const upToDate = feeds.upToDate(coin);
    const card = cardState({
      records: [...this.records.values()].filter((r) => r.coin === coin), now, horizon, payout: this.settings.payout,
      loaded: Boolean(provisional), feed: feeds.candleFeed(coin), upToDate, last: state.last,
      skipped: state.last !== null && state.skipped.has(state.last.openTime),
      provisional: provisional?.evaluation, levels: provisional?.levels, price: provisional?.candle.c,
    });
    return {
      coin, horizon, now, ...card, provisional, marks: state.marks, price: feeds.price(coin),
      progress: Math.min(feeds.series[coin].run.length, LIVE.historyCandles),
      closed: feeds.series[coin].run, heardAt: feeds.heardAt(coin),
    };
  }
}
