// USDT.D and BTC on every closed 5-minute candle, with only the candles read that can decide something. The newest are read first, so the direction of this moment comes before the history.
import { SETTLED, shareOf } from "../../usdtd/js/rule.js";
import { RULE, agreed, canTurn, nextMeans, sideAfter } from "./rule.js";

const { barMs, blockMs } = RULE, FULL = 6;
/** 130 days of 4-hour candles: 50 for the averages to settle, 80 in which the turns are looked for. No trade ever lasted longer than 49 days, and the page lists 30. */
export const DEPTH = SETTLED + 480;
export const LISTED_MS = 30 * 86400000;

export class Market {
  constructor(supply, source) {
    Object.assign(this, { supply, source, coins: Object.keys(supply).filter((c) => c !== "USDT"), blocks: [], means: null, side: null, turns: [], pending: [], closes: [], kept: [], start: null, next: null, live: null, heardAt: null });
  }

  read(bar, ms, from, to, now) { return Promise.all(this.coins.map((coin) => this.source.candles(coin, bar, ms, from, to, now))); }

  /** Finished 5-minute candles of every coin, never asked for twice unless a request failed. */
  async bars(from, to, now) {
    const kept = this.keeps(from, to) ?? this.ask(from, to, now);
    return (await kept.lists).map((list) => list.slice((from - kept.from) / barMs, (to - kept.from) / barMs));
  }
  keeps(from, to) { return this.kept.find((k) => k.from <= from && to <= k.to); }
  ask(from, to, now) {
    const kept = { from, to, lists: this.read("5m", barMs, from, to, now) };
    this.kept.push(kept);
    kept.lists.catch(() => { this.kept = this.kept.filter((k) => k !== kept); });
    return kept;
  }

  /** Asks for the candles of the list before they are needed, neighbouring spans in one request. OKX counts old candles apart from new ones, so both can come at the same time. */
  hurry(now) {
    for (let k = this.pending.length - 1; k >= 0 && this.pending[k].to > now - LISTED_MS; k--) {
      const { from, to } = this.pending[k];
      if (this.keeps(from, to)) continue;
      k = this.pending.findIndex((p) => to - p.from <= FULL * blockMs);
      this.ask(this.pending[k].from, to, now);
    }
  }
  pick(lists, i, key) { return Object.fromEntries(this.coins.map((coin, k) => [coin, lists[k][i][key]])); }

  add(t, prices) {
    const block = { t, price: prices.ETH, share: shareOf(prices, this.supply), btc: prices.BTC, means: this.means };
    this.means = nextMeans(this.means, block.share, block.btc);
    this.blocks.push(block);
    return block;
  }

  /** The finished 4-hour candles, and from them the spans in which the side may have turned. */
  async open(now) {
    const to = now - now % blockMs, lists = await this.read("4H", blockMs, to - DEPTH * blockMs, to, now);
    if (lists.some((list) => list.length < DEPTH || list.some((c) => !c.closed))) throw new Error("The last candle is not confirmed yet");
    let side = null, span = null;
    for (let i = 0; i < DEPTH; i++) {
      const block = this.add(lists[0][i].t, this.pick(lists, i, "c"));
      if (i < SETTLED) continue;
      // At a close where both agree the side is certain, whatever came before. A span begins after such a close, so spans do not need each other.
      const certain = agreed(block.share, block.btc, block.means) || null;
      if (side === null && !span) { side = certain; continue; }
      if (side !== null && !canTurn(side, this.pick(lists, i, "h"), this.pick(lists, i, "l"), this.supply, block.means)) { span = null; continue; }
      if (!span) this.pending.push(span = { from: block.t, side });
      span.to = block.t + blockMs;
      side = certain;
      if (side !== null && span.to - span.from >= FULL * blockMs) span = null;
    }
    Object.assign(this, { side, start: to, next: to });
  }

  /** ETH and USDT.D at the end of one 5-minute candle, for the short trades. */
  closeOf(lists, i) {
    const { t, h, l, c } = lists[this.coins.indexOf("ETH")][i];
    return { t, h, l, c, share: shareOf(this.pick(lists, i, "c"), this.supply) };
  }

  /** Every turn after this moment has been found. */
  get known() { return this.pending.at(-1)?.to ?? 0; }

  /** The side at a moment that is `known`. Before the first turn that was found it was the other one. */
  sideAt(time) { return this.turns.findLast((x) => x.time <= time)?.side ?? (this.turns.length ? -this.turns[0].side : this.side); }

  /** The side if the open candle closed at this moment. */
  closing() { return sideAfter(this.side, this.live.share, this.live.btc, this.means); }

  /** The side after every close of a span: what turned it, and where it ended. */
  walk(lists, from, count, side) {
    const turns = [];
    for (let i = 0; i < count; i++) {
      const t = from + i * barMs, prices = this.pick(lists, i, "c"), { means } = this.blocks[Math.floor((t - this.blocks[0].t) / blockMs)] ?? this, after = sideAfter(side, shareOf(prices, this.supply), prices.BTC, means);
      if (after !== side) turns.push({ side: after, time: t + barMs, price: prices.ETH });
      side = after;
      if ((t + barMs) % blockMs === 0 && t >= this.next) this.add(t + barMs - blockMs, prices);
    }
    return { turns, side };
  }

  /** Reads the newest span that is still missing. False when nothing more is needed. */
  async past(now) {
    const span = this.pending.at(-1);
    if (!span) return false;
    const lists = await this.bars(span.from, span.to, now), { turns, side } = this.walk(lists, span.from, (span.to - span.from) / barMs, span.side);
    this.pending.pop();
    this.side ??= side;
    this.turns.unshift(...turns);
    // One turn before the list is enough: the first trade of the list begins there.
    if (this.turns.length && this.turns[0].time <= now - LISTED_MS) this.pending = [];
    return this.pending.length > 0;
  }

  /** Reads what is new up to `now`. Whatever fails leaves everything as it was, and the next call goes on from there. */
  async update(now) {
    if (!this.blocks.length) {
      try { await this.open(now); } catch (e) { Object.assign(this, { blocks: [], means: null, pending: [] }); throw e; }
    }
    while (this.side === null) await this.past(now);
    const from = this.next, lists = await this.read("5m", barMs, from, now - now % barMs + barMs, now), closed = Math.min(...lists.map((list) => { const open = list.findIndex((c) => !c.closed); return open < 0 ? list.length : open; }));
    const { turns, side } = this.walk(lists, from, closed, this.side);
    this.turns.push(...turns);
    for (let i = 0; i < closed; i++) this.closes.push(this.closeOf(lists, i));
    Object.assign(this, { side, next: from + closed * barMs });
    // For a moment after a close the new candle does not exist yet; until then the last price stands.
    const prices = Object.fromEntries(this.coins.map((coin, k) => [coin, lists[k].at(-1)?.c ?? this.live?.prices[coin] ?? null]));
    if (Object.values(prices).includes(null)) throw new Error("No price yet");
    const eth = lists[this.coins.indexOf("ETH")].at(-1), begun = eth?.t === this.next;
    this.live = { t: this.next, prices, price: prices.ETH, h: begun ? eth.h : prices.ETH, l: begun ? eth.l : prices.ETH, share: shareOf(prices, this.supply), btc: prices.BTC };
    this.heardAt = now;
  }
}
