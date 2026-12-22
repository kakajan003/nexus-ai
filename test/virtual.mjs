import { LISTENERS, SOCKETS } from "../js/config.js";
import { messages, restCandles, tape } from "./market.mjs";

/** A clock, sockets and REST that run as fast as the machine allows. */
export class VirtualWorld {
  constructor(start) {
    Object.assign(this, { time: start, timers: new Map(), nextId: 1, sockets: new Set(), dead: new Set(), openingMs: {}, frozen: false, restDown: false, phoneError: 0, noConfirm: false });
    this.env = {
      now: () => this.time + this.phoneError,
      setTimeout: (fn, ms) => { const id = this.nextId++; this.timers.set(id, { at: this.time + ms, fn }); return id; },
      clearTimeout: (id) => this.timers.delete(id),
      openSocket: (url) => this.open([...SOCKETS, ...LISTENERS].find((s) => s.url === url).id),
      getJson: async (url) => {
        if (this.restDown) throw new TypeError("Load failed");
        return restCandles(url, this.time);
      },
    };
  }

  open(id) {
    const socket = { id, live: false, send: (text) => { if (text.includes("\"books\"")) socket.id = "okxTape"; }, close: () => this.sockets.delete(socket) };
    this.env.setTimeout(() => {
      if (this.frozen) return;
      if (this.dead.has(id)) { socket.onclose?.(); return; }
      socket.live = true;
      this.sockets.add(socket);
      socket.onopen();
    }, this.openingMs[id] ?? 100);
    return socket;
  }

  /** Kills a feed: its socket closes and new ones fail. */
  kill(id) {
    this.dead.add(id);
    for (const s of [...this.sockets]) if (s.id === id) { this.sockets.delete(s); s.onclose(); }
  }

  revive(id) { this.dead.delete(id); }

  async runTo(end, each = () => {}) {
    while (this.time < end) {
      const second = Math.min((Math.floor(this.time / 1000) + 1) * 1000, end);
      for (;;) {
        let next = null;
        for (const [id, t] of this.timers) if (t.at <= second && (!next || t.at < next.at)) next = { id, ...t };
        if (!next) break;
        this.time = Math.max(this.time, next.at);
        this.timers.delete(next.id);
        next.fn();
      }
      this.time = second;
      for (const socket of [...this.sockets]) {
        for (const coin of ["BTC", "ETH"]) for (const data of (messages[socket.id] ?? tape[socket.id])(coin, this.time)) {
          if (!(this.noConfirm && socket.id === "okxCandle" && data.endsWith('"1"]]}'))) socket.onmessage({ data });
        }
      }
      await new Promise(setImmediate);
      each();
    }
  }

  /** The page sleeps: time passes, nothing runs, and what piled up arrives late before every socket dies. */
  sleep(ms) {
    const piled = this.time + 1000;
    this.time += ms;
    for (const socket of this.sockets) {
      for (let k = 0; k < 30; k++) for (const data of (messages[socket.id] ?? tape[socket.id])("BTC", piled + k)) socket.onmessage({ data });
    }
    this.sockets.clear();
  }
}
