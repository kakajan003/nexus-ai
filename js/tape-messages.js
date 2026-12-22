// Raw messages of the listening sockets -> { coins, events } for tape.js, or null. Foreign text ends here: only numbers and checked addresses go on.
import { COINS } from "./config.js";

const CONTRACT = { BTC: 0.01, ETH: 0.1 };
const above = (x) => { const n = typeof x === "string" || typeof x === "number" ? Number(x) : NaN; return Number.isFinite(n) && n > 0 ? n : null; };
const coinOf = (name) => COINS.find((c) => String(name ?? "").toUpperCase().startsWith(c)) ?? null;
/** null when any of the numbers is missing. */
const event = (kind, coin, numbers, more = {}) => (coin && Object.values(numbers).every((x) => x !== null) ? { kind, coin, ...numbers, ...more } : null);
const rows = (list) => (Array.isArray(list) ? list : []).map(([p, s]) => [Number(p), Number(s)]).filter(([p, s]) => p > 0 && s >= 0);

function okxTape(m) {
  const channel = m.arg?.channel, id = String(m.arg?.instId ?? ""), coin = coinOf(id), data = Array.isArray(m.data) ? m.data : [];
  if (channel === "trades") {
    return data.map((d) => {
      const size = above(d.sz), price = above(d.px), swap = id.endsWith("-SWAP"), side = { buy: 1, sell: -1 }[d.side];
      return side && event(swap ? "swap" : "spot", coin, { t: above(d.ts), usd: size && price ? size * price * (swap ? CONTRACT[coin] : 1) : null, price, size }, { side });
    });
  }
  if (channel === "books") {
    return data.map((d) => ({ kind: "book", coin, full: m.action === "snapshot", asks: rows(d.asks), bids: rows(d.bids), seq: Number(d.seqId), previous: Number(d.prevSeqId) }));
  }
  if (channel !== "liquidation-orders") return [];
  return data.filter((d) => /^(BTC|ETH)-USDT-SWAP$/.test(d.instId)).flatMap((d) => (d.details ?? []).map((x) => {
    const who = coinOf(d.instId), size = above(x.sz), price = above(x.bkPx), side = { buy: 1, sell: -1 }[x.side];
    return side && event("liquidation", who, { t: above(x.ts), usd: size && price ? size * price * CONTRACT[who] : null }, { side });
  }));
}

function binance({ data: d }) {
  if (d?.e === "markPriceUpdate") return [event("price", coinOf(d.s), { t: above(d.E), price: above(d.p) })];
  const o = d?.e === "forceOrder" ? d.o : null, size = above(o?.q), price = above(o?.p), side = { BUY: 1, SELL: -1 }[o?.S];
  return side && size && price ? [event("liquidation", coinOf(o.s), { t: above(d.E), usd: size * price }, { side })] : [];
}

function bybit(m) {
  const [channel, symbol] = String(m.topic ?? "").split(".");
  if (channel === "tickers") return [event("price", coinOf(symbol), { t: above(m.ts), price: above(m.data?.lastPrice) })];
  if (channel !== "allLiquidation" || !Array.isArray(m.data)) return [];
  // "Buy" is the side of the position: a long was liquidated.
  return m.data.map((d) => {
    const size = above(d.v), price = above(d.p), side = { Buy: -1, Sell: 1 }[d.S];
    return side && event("liquidation", coinOf(d.s), { t: above(d.T), usd: size && price ? size * price : null }, { side });
  });
}

function coinbase(m) {
  if (m.channel !== "market_trades") return [];
  return (m.events ?? []).filter((e) => e.type === "update").flatMap((e) => e.trades ?? [])
    .map((t) => event("price", coinOf(t.product_id), { t: above(Date.parse(m.timestamp)), price: above(t.price) }));
}

/** `users` is [buyer, seller]; side B means that the buyer was the aggressive one. */
function hyperliquid(m) {
  if (m.channel !== "trades" || !Array.isArray(m.data)) return [];
  return m.data.map((t) => {
    const size = above(t.sz), price = above(t.px), side = { B: 1, A: -1 }[t.side], who = String(t.users?.[side > 0 ? 0 : 1]).toLowerCase();
    return side && /^0x[0-9a-f]{40}$/.test(who) && COINS.includes(t.coin) ? event("wallet", t.coin, { t: above(t.time), usd: size && price ? size * price : null }, { side, who }) : null;
  });
}

const READERS = { okxTape, binance, bybit, coinbase, hyperliquid };

/** Throws on malformed JSON; the caller counts it. */
export function parseTape(feedId, text) {
  if (text === "pong") return null;
  const events = READERS[feedId](JSON.parse(text)).filter(Boolean);
  return events.length ? { coins: [...new Set(events.map((e) => e.coin))], events } : null;
}
