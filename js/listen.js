// The extra sockets of "Kim itiyor?". They have nothing to do with feeds.js: whatever happens here, the signals go on.
import { CANDLE_MS, COINS, LISTENERS, openInterestUrl } from "./config.js";
import { witness } from "./detectors.js";
import { LiveSocket } from "./feeds.js";
import { parseInterest } from "./messages.js";
import { Tape } from "./tape.js";
import { parseTape } from "./tape-messages.js";

const REPAIR_MS = 5000, RETRY_MS = 60000;

export class Listener {
  constructor(env, now) {
    Object.assign(this, { env, now, on: false, sockets: {}, tapes: {}, bytes: 0, repairedAt: 0, second: 0, interestAt: 0 });
  }

  start() {
    if (this.on) return;
    Object.assign(this, { on: true, bytes: 0, interestAt: 0, tapes: Object.fromEntries(COINS.map((c) => [c, new Tape()])) });
    this.sockets = Object.fromEntries(LISTENERS.map((feed) => [feed.id, new LiveSocket(feed, this.env, (id, m) => this.hear(id, m), (id) => this.lose(id), (id, text) => {
      this.bytes += text.length;
      return parseTape(id, text);
    })]));
    for (const socket of Object.values(this.sockets)) socket.start();
  }

  stop() {
    this.on = false;
    for (const socket of Object.values(this.sockets)) socket.stop();
    Object.assign(this, { sockets: {}, tapes: {} });
  }

  /** After a return from the background everything before it has a hole. */
  resume() {
    if (!this.on) return;
    for (const id of Object.keys(this.sockets)) { this.lose(id); this.sockets[id].reset(); }
    this.interestAt = 0;
  }

  lose(id) { for (const tape of Object.values(this.tapes)) tape.lost(id); }

  hear(id, { coins, events }) {
    if (!this.on) return;
    const now = this.now();
    for (const coin of coins) this.tapes[coin].heard(id, now);
    // Every event is taken, also after a broken book.
    const whole = events.map((e) => this.tapes[e.coin].take(id, e)).every(Boolean);
    if (whole || now - this.repairedAt < REPAIR_MS) return;
    this.repairedAt = now;
    this.lose(id);
    this.sockets[id].start();
  }

  tick() {
    if (!this.on) return;
    const now = this.now(), second = Math.floor(now / 1000);
    if (second === this.second) return;
    this.second = second;
    for (const [id, socket] of Object.entries(this.sockets)) {
      socket.watch();
      if (!socket.open || socket.stale()) this.lose(id);
    }
    for (const tape of Object.values(this.tapes)) tape.depth.watch(now);
    if (now >= this.interestAt) this.askInterest(now);
  }

  async askInterest(now) {
    // The number of a candle's end is out a little later.
    this.interestAt = Math.floor(now / CANDLE_MS) * CANDLE_MS + CANDLE_MS + 5000;
    const { tapes } = this;
    try {
      await Promise.all(COINS.map(async (coin) => {
        const pages = await Promise.all([now, now - 200 * CANDLE_MS].map((end) => this.env.getJson(openInterestUrl(coin, end))));
        tapes[coin].oi = pages.flatMap(parseInterest);
      }));
    } catch {
      this.interestAt = now + RETRY_MS;
    }
  }

  /** How many of the sockets are delivering. */
  get alive() { return Object.values(this.sockets).filter((s) => s.open && !s.stale()).length; }

  witness(coin, push, T) { return this.on ? witness(this.tapes[coin], push, T) : null; }
}
