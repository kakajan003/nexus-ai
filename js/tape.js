// What the listening sockets said about one coin during the last minutes, in seconds.
import { DET } from "./config.js";
import { Depth } from "./depth.js";

/** Sums per second. `buy` and `sell` are dollars of the aggressive side, `price` the last one of that second. */
class Seconds {
  constructor(keepMs) { Object.assign(this, { keep: keepMs / 1000, list: [] }); }

  at(t) {
    const s = Math.floor(t / 1000), { list } = this;
    let k = list.length;
    while (k && list[k - 1].s > s) k--;
    if (!k || list[k - 1].s !== s) list.splice(k++, 0, { s, buy: 0, sell: 0, price: null });
    while (list.length && list[0].s < list.at(-1).s - this.keep) { list.shift(); k--; }
    return list[k - 1] ?? null;
  }

  add(t, usd, side) {
    const cell = this.at(t);
    if (cell) cell[side > 0 ? "buy" : "sell"] += usd;
  }

  setPrice(t, price) {
    const cell = this.at(t);
    if (cell) cell.price = price;
  }

  /** Sums over [from, to). */
  sum(from, to) {
    let buy = 0, sell = 0;
    for (const x of this.list) if (x.s >= from / 1000 && x.s < to / 1000) { buy += x.buy; sell += x.sell; }
    return { buy, sell };
  }

  /** The last price before a moment. */
  priceAt(t) { return this.list.findLast((x) => x.price !== null && x.s < t / 1000)?.price ?? null; }
}

export class Tape {
  constructor() {
    Object.assign(this, {
      swap: new Seconds(DET.keepMs), spot: new Seconds(DET.keepMs), liquidated: {}, prices: {}, wallets: [], oi: [], depth: new Depth(),
      // Since when each source has been heard without a break.
      since: {},
    });
  }

  heard(source, now) { this.since[source] ??= now; }

  lost(source) {
    delete this.since[source];
    if (source === "okxTape") this.depth.clear();
  }

  covers(source, from) { return this.since[source] !== undefined && this.since[source] <= from; }

  /** Returns false only for an order book that has lost a change. */
  take(source, e) {
    if (e.kind === "swap" || e.kind === "spot") this[e.kind].add(e.t, e.usd, e.side);
    if (e.kind === "swap") this.depth.trade(e.price, e.size, e.side);
    if (e.kind === "swap" || e.kind === "price") (this.prices[source] ??= new Seconds(DET.keepMs)).setPrice(e.t, e.price);
    // `side` is the push that liquidates: shorts are closed by a rise.
    if (e.kind === "liquidation") (this.liquidated[source] ??= new Seconds(DET.liquidation.memoryMs)).add(e.t, e.usd, e.side);
    if (e.kind === "wallet") {
      this.wallets.push(e);
      while (this.wallets[0].t < e.t - DET.keepMs) this.wallets.shift();
    }
    return e.kind !== "book" || this.depth.apply(e);
  }
}
