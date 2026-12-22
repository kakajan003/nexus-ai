// The OKX order book of one coin, and the big levels in it: did the market trade through them, or were they taken away?
import { DET } from "./config.js";

const K = DET.book;
const median = (list) => { const s = [...list].sort((a, b) => a - b); return s[Math.floor((s.length - 1) / 2)]; };

export class Depth {
  constructor() { this.clear(); }

  clear() { Object.assign(this, { asks: new Map(), bids: new Map(), seq: null, walls: new Map(), events: [] }); }

  /** Applies a full book or a change. Returns false when a change is missing; then only a new full book helps. */
  apply({ full, asks, bids, seq, previous }) {
    if (full) { this.asks.clear(); this.bids.clear(); } else if (this.seq === null || previous !== this.seq) return false;
    this.seq = seq;
    for (const [side, rows] of [[this.asks, asks], [this.bids, bids]]) {
      for (const [price, size] of rows) if (size > 0) side.set(price, size); else side.delete(price);
    }
    return true;
  }

  /** `side` is the taker's: a buyer trades against the asks. */
  trade(price, size, side) {
    const wall = this.walls.get(`${side > 0 ? "asks" : "bids"}|${price}`);
    if (wall) wall.traded += size;
  }

  /** Once a second: finds new big levels near the price and follows the known ones. */
  watch(now) {
    if (this.seq === null || !this.asks.size || !this.bids.size) return;
    const ask = Math.min(...this.asks.keys()), bid = Math.max(...this.bids.keys()), middle = (ask + bid) / 2;
    // OKX sends 400 levels a side. A level that the price has left behind disappears from them too, and that says nothing.
    const edge = { asks: Math.max(...this.asks.keys()), bids: Math.min(...this.bids.keys()) };
    for (const [key, wall] of this.walls) {
      const size = this[wall.book].get(wall.price) ?? 0;
      wall.most = Math.max(wall.most, size);
      if (size === 0 && (wall.book === "asks" ? wall.price > edge.asks : wall.price < edge.bids)) this.walls.delete(key);
      else if (wall.gone) {
        // The trades that ate a level arrive around the same time as the book without it.
        const share = wall.traded / wall.most, out = share < K.pulledShare ? "TRAP" : share >= K.eatenShare ? "REAL" : null;
        if (out) this.events.push({ t: wall.gone, book: wall.book, out, price: wall.price, size: wall.most, share });
        this.walls.delete(key);
      } else if (size <= wall.most * (1 - K.shrink)) {
        if (now - wall.since >= K.aliveMs) wall.gone = now; else this.walls.delete(key);
      } else if (Math.abs(wall.price / middle - 1) > K.reach) this.walls.delete(key);
    }
    for (const [book, near] of [["asks", (p) => p <= middle * (1 + K.reach)], ["bids", (p) => p >= middle * (1 - K.reach)]]) {
      const levels = [...this[book]].filter(([p]) => near(p));
      if (levels.length < K.levels) continue;
      const [price, size] = levels.reduce((a, b) => (b[1] > a[1] ? b : a)), key = `${book}|${price}`;
      if (size >= K.times * median(levels.map((l) => l[1])) && !this.walls.has(key)) this.walls.set(key, { book, price, since: now, most: size, traded: 0, gone: null });
    }
    while (this.events.length && this.events[0].t <= now - DET.keepMs) this.events.shift();
  }

  /** What happened last to a big level ahead of the push, in (from, to]. */
  lastEvent(push, from, to) {
    return this.events.findLast((e) => e.book === (push > 0 ? "asks" : "bids") && e.t > from && e.t <= to) ?? null;
  }
}
