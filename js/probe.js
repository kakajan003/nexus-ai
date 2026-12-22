import { parseMessage, subscriptionError } from "./messages.js";

const RETRY_MS = [1000, 2000, 4000, 8000, 15000];
const OPEN_TIMEOUT_MS = 10000;
const LIVE = ["Bağlı", "Yavaş"];

/** Watches one WebSocket for the length of the test. Never throws. */
export class SocketProbe {
  constructor(feed, onData = () => {}) {
    Object.assign(this, {
      feed, onData, socket: null, timers: new Set(), stopped: false, failures: 0, drops: 0, opened: false,
      openMs: null, firstMs: null, lastAt: null, longestSilence: 0, count: 0, parseErrors: 0, error: null,
      channels: {}, coinAt: {}, coinSilence: {},
    });
  }

  start() {
    this.startedAt = performance.now();
    this.connect();
  }

  later(fn, ms) {
    const id = setTimeout(() => { this.timers.delete(id); fn(); }, ms);
    this.timers.add(id);
    return id;
  }

  connect() {
    if (this.stopped) return;
    let ended = false, opened = false, ping = null;
    const begun = performance.now();
    const end = () => {
      if (ended) return;
      ended = true;
      clearInterval(ping);
      if (this.stopped) return;
      if (opened) this.drops++; else this.failures++;
      this.later(() => this.connect(), RETRY_MS[Math.min(this.failures + this.drops, RETRY_MS.length) - 1]);
    };
    let socket;
    try {
      socket = new WebSocket(this.feed.url);
    } catch (e) {
      this.error = e.name;
      end();
      return;
    }
    this.socket = socket;
    this.later(() => { if (!opened) { end(); socket.close(); } }, OPEN_TIMEOUT_MS);
    socket.onopen = () => {
      if (ended || this.stopped) { socket.close(); return; }
      opened = true;
      this.opened = true;
      this.openMs ??= performance.now() - begun;
      for (const message of this.feed.subscribe) socket.send(JSON.stringify(message));
      if (this.feed.ping) {
        ping = setInterval(() => {
          if (this.stopped) clearInterval(ping);
          else if (socket.readyState === WebSocket.OPEN) socket.send(this.feed.ping);
        }, this.feed.pingMs);
      }
    };
    socket.onmessage = (e) => { if (!ended && !this.stopped) this.receive(e.data); };
    socket.onclose = end;
  }

  receive(text) {
    try {
      const refusal = subscriptionError(text);
      if (refusal) this.error = refusal;
      const message = parseMessage(this.feed.id, text);
      if (!message) return;
      const now = performance.now();
      this.count++;
      this.firstMs ??= now - this.startedAt;
      if (this.lastAt !== null) this.longestSilence = Math.max(this.longestSilence, now - this.lastAt);
      this.lastAt = now;
      this.channels[message.channel] = (this.channels[message.channel] ?? 0) + 1;
      for (const coin of message.coins) {
        if (coin in this.coinAt) this.coinSilence[coin] = Math.max(this.coinSilence[coin] ?? 0, now - this.coinAt[coin]);
        this.coinAt[coin] = now;
      }
      this.onData(message);
    } catch {
      this.parseErrors++;
    }
  }

  stop() {
    if (this.stopped) return;
    this.stopped = true;
    this.stoppedAt = performance.now();
    for (const id of this.timers) clearTimeout(id);
    this.socket?.close();
  }

  snapshot() {
    const now = this.stoppedAt ?? performance.now();
    const openSilence = (at) => (at === undefined || at === null ? 0 : now - at);
    const silence = this.lastAt === null ? null : Math.max(this.longestSilence, openSilence(this.lastAt));
    const coins = Object.keys(this.coinAt).sort();
    const coinSilence = Object.fromEntries(coins.map((c) => [c, Math.max(this.coinSilence[c] ?? 0, openSilence(this.coinAt[c]))]));
    let status;
    if (!this.opened) status = this.stopped || this.failures >= 3 ? "Engelli" : "Deneniyor";
    else if (coins.length < 2) status = this.stopped ? "Veri yok" : "Deneniyor";
    else status = silence > this.feed.slowMs || this.drops ? "Yavaş" : "Bağlı";
    return {
      status, works: LIVE.includes(status), openMs: this.openMs, firstMs: this.firstMs, count: this.count,
      perSecond: this.count / Math.max((now - this.startedAt) / 1000, 1), silence, coinSilence, coins,
      parseErrors: this.parseErrors, drops: this.drops, failures: this.failures, error: this.error, channels: this.channels,
    };
  }
}

const timed = (fetchFn, url, options, ms) => fetchFn(url, { cache: "no-store", ...options, signal: AbortSignal.timeout(ms) });

/** Checks one REST address. A refused read is retried without CORS to tell "blocked by CORS" from "unreachable". */
export async function probeRest({ url, parse, timeoutMs, crossOrigin = true, minRows = 1 }, fetchFn = (...a) => fetch(...a)) {
  const started = performance.now();
  const done = (fields) => ({
    status: "Engelli", works: false, http: null, cors: "–", rows: null, newest: null, gaps: 0, error: null,
    ms: performance.now() - started, ...fields,
  });
  let response;
  try {
    response = await timed(fetchFn, url, {}, timeoutMs);
  } catch (e) {
    if (!crossOrigin || e.name === "TimeoutError") return done({ error: e.name });
    try {
      await timed(fetchFn, url, { mode: "no-cors" }, timeoutMs);
      return done({ cors: "engelli", error: "CORS" });
    } catch {
      return done({ error: "ulaşılamadı" });
    }
  }
  const cors = crossOrigin ? "açık" : "gerekmez";
  if (!response.ok) return done({ http: response.status, cors, error: `HTTP ${response.status}` });
  try {
    const { count, newest, gaps } = parse(await response.json());
    const works = count >= minRows && gaps === 0;
    return done({ status: works ? "Bağlı" : "Veri yok", works, http: response.status, cors, rows: count, newest, gaps });
  } catch (e) {
    return done({ status: "Veri yok", http: response.status, cors, error: String(e.message).slice(0, 120) });
  }
}
