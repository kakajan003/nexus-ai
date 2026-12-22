import { CandleSeries } from "./candles.js";
import { CANDLE_MS, CLOCK_SAMPLES, COINS, LIVE, LIVE_FEEDS, REST_TIMEOUT_MS, SOCKETS, okxCandlesUrl, okxIndexMinutesUrl } from "./config.js";
import { okxIndexMinute, okxRow, parseMessage } from "./messages.js";

export const browserEnv = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id),
  openSocket: (url) => new WebSocket(url),
  getJson: async (url) => {
    const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(REST_TIMEOUT_MS) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  },
};

const retryDelay = (failures) => LIVE.retryMs[Math.min(Math.max(failures, 1), LIVE.retryMs.length) - 1];

/** One WebSocket that keeps itself alive. Ages, not socket state, decide whether it works. */
export class LiveSocket {
  constructor(feed, env, onMessage, onOpen, parse = parseMessage) {
    Object.assign(this, {
      feed, env, onMessage, onOpen, parse, socket: null, generation: 0, failures: 0, everOpened: false, open: false,
      lastAt: null, coinAt: {}, aliveAt: env.now(), errors: 0, timer: null, pingTimer: null,
    });
  }

  start() {
    const mine = ++this.generation;
    const { env } = this;
    this.open = false;
    this.aliveAt = env.now();
    env.clearTimeout(this.timer);
    env.clearTimeout(this.pingTimer);
    const old = this.socket;
    this.socket = null;
    try { old?.close(); } catch { this.errors++; }
    let socket;
    const fail = () => {
      if (mine !== this.generation) return;
      this.failures++;
      this.open = false;
      this.generation++;
      env.clearTimeout(this.timer);
      env.clearTimeout(this.pingTimer);
      this.timer = env.setTimeout(() => this.start(), retryDelay(this.failures));
      try { socket?.close(); } catch { this.errors++; }
    };
    try {
      socket = this.socket = env.openSocket(this.feed.url);
    } catch {
      fail();
      return;
    }
    this.timer = env.setTimeout(() => { if (!this.open) fail(); }, LIVE.openTimeoutMs);
    socket.onopen = () => {
      if (mine !== this.generation) return;
      this.open = this.everOpened = true;
      this.aliveAt = env.now();
      try {
        for (const message of this.feed.liveSubscribe ?? this.feed.subscribe) socket.send(JSON.stringify(message));
      } catch {
        fail();
        return;
      }
      if (this.feed.ping) this.ping(mine);
      this.onOpen(this.feed.id);
    };
    socket.onmessage = (e) => { if (mine === this.generation) this.receive(e.data); };
    socket.onclose = fail;
  }

  ping(mine) {
    this.pingTimer = this.env.setTimeout(() => {
      if (mine !== this.generation) return;
      try { this.socket.send(this.feed.ping); } catch { this.errors++; }
      this.ping(mine);
    }, this.feed.pingMs);
  }

  receive(text) {
    try {
      const message = this.parse(this.feed.id, text);
      if (!message) return;
      this.lastAt = this.aliveAt = this.env.now();
      this.failures = 0;
      for (const coin of message.coins) this.coinAt[coin] = this.lastAt;
      this.onMessage(this.feed.id, message);
    } catch {
      this.errors++;
    }
  }

  stop() {
    this.generation++;
    this.open = false;
    this.env.clearTimeout(this.timer);
    this.env.clearTimeout(this.pingTimer);
    try { this.socket?.close(); } catch { this.errors++; }
  }

  /** A socket that is open but silent is replaced. */
  watch() {
    if (!this.open || this.env.now() - this.aliveAt <= this.feed.staleMs * 1.5) return;
    this.failures++;
    this.start();
  }

  age(coin) {
    const at = coin ? this.coinAt[coin] : this.lastAt;
    return at === undefined || at === null ? Infinity : Math.max(0, this.env.now() - at);
  }

  stale(coin) { return this.age(coin) > this.feed.staleMs; }

  /** Forgets the past, so that a return from the background looks like a first start. */
  reset() {
    Object.assign(this, { failures: 0, everOpened: false, lastAt: null, coinAt: {} });
    this.start();
  }

  get status() {
    if (this.lastAt === null) return this.failures < 3 ? "Bağlanıyor" : this.everOpened ? "Veri yok" : "Engelli";
    const age = Math.max(...COINS.map((c) => this.age(c)));
    return age > this.feed.staleMs ? "Eski" : age > this.feed.slowMs ? "Yavaş" : "Bağlı";
  }
}

const perCoin = (make) => Object.fromEntries(COINS.map((c) => [c, make(c)]));

/** Sockets, clock, candle history and index prices. Knows nothing about signals. */
export class Feeds {
  constructor(env = browserEnv) {
    this.env = env;
    this.offsets = [];
    this.steadyOffset = null;
    this.series = perCoin(() => new CandleSeries());
    this.forming = perCoin(() => null);
    this.lastPrice = perCoin(() => null);
    this.index = { mexc: perCoin(() => []), okx: perCoin(() => []) };
    this.minutes = perCoin(() => new Map());
    this.wanted = perCoin(() => new Set());
    Object.assign(this, { minuteAt: this.minuteAt.bind(this), askingMinutes: false, nextMinutes: 0, minuteFailures: 0 });
    this.repairing = perCoin(() => true);
    this.fillRun = perCoin(() => 0);
    this.sockets = Object.fromEntries(LIVE_FEEDS.map((id) => [id, new LiveSocket(
      SOCKETS.find((s) => s.id === id), env, (...a) => this.onMessage(...a), (feedId) => this.onOpen(feedId))]));
  }

  start() {
    for (const socket of Object.values(this.sockets)) socket.start();
    for (const coin of COINS) this.fill(coin);
  }

  now() {
    return this.env.now() + (this.offsets.length ? Math.max(...this.offsets) : 0);
  }

  /** True once an exchange has told the time. The phone's own clock is used only when none of them can be reached. */
  get clockReady() {
    return this.offsets.length > 0 || [this.sockets.mexcIndex, this.sockets.okxPublic].every((s) => s.failures > 0);
  }

  onOpen(feedId) {
    if (feedId === "okxCandle") for (const coin of COINS) this.fill(coin);
  }

  onMessage(feedId, message) {
    const [coin] = message.coins;
    if (message.ts !== null) {
      this.offsets.push(message.ts - this.env.now());
      if (this.offsets.length > CLOCK_SAMPLES) this.offsets.shift();
    }
    if (!coin) return;
    if (message.last) this.lastPrice[coin] = message.last;
    if (message.index !== null && message.ts !== null) {
      const list = this.index[feedId === "mexcIndex" ? "mexc" : "okx"][coin];
      const late = list.length && list.at(-1).ts > message.ts;
      list.push({ ts: message.ts, price: message.index });
      if (late) list.sort((a, b) => a.ts - b.ts);
      while (list[0].ts < message.ts - LIVE.indexMemoryMs) list.shift();
    }
    for (const candle of message.candles ?? []) {
      if (candle.confirmed) this.series[coin].add([candle]);
      if (!candle.confirmed && candle.t > (this.series[coin].last?.t ?? 0)) this.forming[coin] = candle;
      else if (this.forming[coin]?.t <= candle.t) this.forming[coin] = null;
    }
  }

  async page(coin, options) {
    const body = await this.env.getJson(okxCandlesUrl(`${coin}-USDT-SWAP`, options));
    if (body?.code !== "0" || !Array.isArray(body.data)) throw new Error("OKX");
    const rows = body.data.map(okxRow).filter(Boolean);
    this.series[coin].add(rows.filter((c) => c.confirmed));
    return rows;
  }

  /** Loads the newest page, then older ones until the unbroken run is long enough. Retries until it succeeds. */
  async fill(coin, failures = 0) {
    const mine = failures ? this.fillRun[coin] : ++this.fillRun[coin];
    const series = this.series[coin];
    this.repairing[coin] = true;
    try {
      await this.page(coin, { limit: series.run.length ? LIVE.repairPage : LIVE.firstPage });
      let history = false;
      while (mine === this.fillRun[coin] && series.run.length < LIVE.historyCandles) {
        const oldest = series.run[0]?.t;
        if (!oldest) throw new Error("OKX");
        await this.page(coin, { after: oldest, limit: history ? LIVE.repairPage : LIVE.firstPage, history });
        if (series.run[0].t < oldest) continue;
        // The recent endpoint ends after about 1,440 candles.
        if (history) throw new Error("OKX");
        history = true;
      }
      if (mine === this.fillRun[coin]) this.repairing[coin] = false;
    } catch {
      if (mine !== this.fillRun[coin]) return;
      this.env.setTimeout(() => {
        if (mine === this.fillRun[coin]) this.fill(coin, failures + 1);
      }, retryDelay(failures + 1));
    }
  }

  /** Asks for the last 3 candles when the live channel did not confirm a close. */
  async askLast(coin) {
    try { await this.page(coin, { limit: 3 }); } catch { this.sockets.okxCandle.errors++; }
  }

  upToDate(coin) {
    const start = Math.floor(this.now() / CANDLE_MS) * CANDLE_MS;
    return (this.series[coin].last?.t ?? 0) >= start - CANDLE_MS;
  }

  complete(coin) {
    return !this.repairing[coin] && this.series[coin].run.length >= LIVE.historyCandles;
  }

  /** "starting" until the candle channel has delivered once after a start or return, then "fresh" or "lost". */
  candleFeed(coin) {
    const socket = this.sockets.okxCandle;
    if (!(coin in socket.coinAt) && socket.status === "Bağlanıyor") return "starting";
    return socket.stale(coin) ? "lost" : "fresh";
  }

  /** When the candle channel last said something about this coin, in exchange time. */
  heardAt(coin) {
    const at = this.sockets.okxCandle.coinAt[coin];
    return at === undefined ? null : at + this.now() - this.env.now();
  }

  /** "mexc", "okx" when it stands in for MEXC, or null when no index is alive. */
  indexSource(coin) {
    if (!this.sockets.mexcIndex.stale(coin)) return "mexc";
    const newest = this.index.okx[coin].at(-1);
    return newest && this.now() - newest.ts <= this.sockets.okxPublic.feed.staleMs ? "okx" : null;
  }

  /** Index at a past moment from both sources; null where that source was silent for too long. */
  indexAt(coin, ts) {
    const read = (list, staleMs) => {
      const push = list.findLast((p) => p.ts <= ts);
      return push && ts - push.ts <= staleMs ? push.price : null;
    };
    return {
      mexc: read(this.index.mexc[coin], this.sockets.mexcIndex.feed.staleMs),
      okx: read(this.index.okx[coin], this.sockets.okxPublic.feed.staleMs),
    };
  }

  /**
   * The OKX index at a full minute, from its one-minute candles: a number, null when OKX has none, undefined while
   * it is being fetched. Asking for it is what gets it fetched.
   */
  minuteAt(coin, ts) {
    const known = this.minutes[coin].get(ts);
    if (known === undefined && this.now() >= ts + LIVE.minuteWaitMs) this.wanted[coin].add(ts);
    return known;
  }

  async askMinutes() {
    const coin = COINS.find((c) => this.wanted[c].size);
    if (!coin || this.askingMinutes || this.env.now() < this.nextMinutes) return;
    const wanted = this.wanted[coin], minutes = this.minutes[coin], first = Math.min(...wanted), before = first + 99 * 60000;
    this.askingMinutes = true;
    try {
      const body = await this.env.getJson(okxIndexMinutesUrl(`${coin}-USDT`, before));
      if (body?.code !== "0" || !Array.isArray(body.data)) throw new Error("OKX");
      for (const [end, close] of body.data.map(okxIndexMinute).filter(Boolean)) minutes.set(end, close);
      for (const ts of [...wanted]) {
        if (!minutes.has(ts) && ts < before && this.now() > ts + LIVE.minuteLostMs) minutes.set(ts, null);
        if (minutes.has(ts)) wanted.delete(ts);
      }
      this.minuteFailures = 0;
      // A minute that OKX has not published yet is asked for again a little later.
      this.nextMinutes = this.env.now() + (wanted.has(first) ? retryDelay(3) : LIVE.minuteGapMs);
    } catch {
      this.nextMinutes = this.env.now() + retryDelay(++this.minuteFailures);
    } finally {
      this.askingMinutes = false;
    }
  }

  price(coin) {
    const { okxPublic } = this.sockets;
    return (okxPublic.stale(coin) ? null : this.lastPrice[coin]) ?? this.forming[coin]?.c ?? this.series[coin].last?.c ?? null;
  }

  /** Runs several times a second while the page is awake. */
  watch() {
    if (this.offsets.length) this.steadyOffset = Math.max(...this.offsets);
    for (const socket of Object.values(this.sockets)) socket.watch();
    this.askMinutes();
  }

  /** After a return from the background nothing that was open can be trusted. */
  restart() {
    // Messages that piled up while the page slept carry old times and would turn the clock back.
    this.offsets = this.steadyOffset === null ? [] : [this.steadyOffset];
    for (const coin of COINS) this.repairing[coin] = true;
    for (const socket of Object.values(this.sockets)) socket.reset();
    for (const coin of COINS) this.fill(coin);
  }

  /** A critical socket that neither opened nor failed. One that fails keeps retrying and needs no help. */
  get stuck() {
    return [this.sockets.okxCandle, this.sockets.mexcIndex].some((s) => !s.open && s.failures === 0);
  }
}
