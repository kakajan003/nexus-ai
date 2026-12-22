// Turns raw exchange messages into { coins, ts, index, channel } or null when they carry no usable data.
// Candle messages add `candles`, ticker messages add `last`.

const number = (x) => (x === null || x === "" || typeof x === "boolean" ? NaN : Number(x));
const positive = (x) => number(x) > 0 && Number.isFinite(number(x));
const coinOf = (name) => (/^(BTC|ETH)/.exec(String(name ?? "").toUpperCase())?.[1] ?? null);

function result(channel, coin, ts, index = null) {
  return { channel, coins: coin ? [coin] : [], ts: Number.isFinite(number(ts)) ? number(ts) : null, index };
}

function mexc(m) {
  if (m.channel !== "push.index.price" || !positive(m.data?.price)) return null;
  const coin = coinOf(m.data.symbol ?? m.symbol);
  return coin && result(m.channel, coin, m.ts, number(m.data.price));
}

/** One OKX candle row, or null. Volume is volCcy, index 6. */
export function okxRow(row) {
  if (!Array.isArray(row) || row.length < 9 || !row.slice(0, 5).every(positive)) return null;
  const v = number(row[6]);
  if (!Number.isFinite(v) || v < 0) return null;
  const [t, o, h, l, c] = row.slice(0, 5).map(Number);
  return { t, o, h, l, c, v, confirmed: String(row[8]) === "1" };
}

/** One closed one-minute OKX index candle as [its end, its close], or null. */
export function okxIndexMinute(row) {
  if (!Array.isArray(row) || !positive(row[0]) || !positive(row[4]) || String(row[5]) !== "1") return null;
  return [number(row[0]) + 60000, number(row[4])];
}

function okxCandle(m) {
  if (m.arg?.channel !== "candle5m" || !Array.isArray(m.data)) return null;
  const candles = m.data.map(okxRow).filter(Boolean);
  return candles.length ? { ...result("candle5m", coinOf(m.arg.instId), null), candles } : null;
}

function okxPublic(m) {
  const channel = m.arg?.channel, d = m.data?.[0];
  if (!d) return null;
  if (channel === "liquidation-orders") {
    const known = m.data.find((x) => /^(BTC|ETH)-USDT-SWAP$/.test(x.instId));
    return known ? result(channel, coinOf(known.instId), null) : null;
  }
  const field = { tickers: "last", trades: "px", "index-tickers": "idxPx", "open-interest": "oi" }[channel];
  if (!field || !positive(d[field])) return null;
  const parsed = result(channel, coinOf(m.arg.instId), d.ts, channel === "index-tickers" ? number(d.idxPx) : null);
  return channel === "tickers" ? { ...parsed, last: number(d.last) } : parsed;
}

function binance(m) {
  const d = m.data;
  if (d?.e === "forceOrder") return positive(d.o?.p) ? result(d.e, coinOf(d.o.s), d.E) : null;
  if (!["aggTrade", "markPriceUpdate"].includes(d?.e) || !positive(d.p)) return null;
  return result(d.e, coinOf(d.s), d.E);
}

function bybit(m) {
  const [channel, symbol] = String(m.topic ?? "").split(".");
  if (!["tickers", "allLiquidation"].includes(channel) || !m.data) return null;
  return result(channel, coinOf(symbol), m.ts);
}

function coinbase(m) {
  if (m.channel !== "market_trades") return null;
  const trades = (m.events ?? []).flatMap((e) => e.trades ?? []).filter((t) => positive(t.price));
  if (!trades.length) return null;
  const coins = [...new Set(trades.map((t) => coinOf(t.product_id)).filter(Boolean))];
  return { ...result(m.channel, null, Date.parse(m.timestamp)), coins };
}

function hyperliquid(m) {
  if (m.channel !== "trades" || !Array.isArray(m.data)) return null;
  const trades = m.data.filter((t) => positive(t.px)), coins = [...new Set(trades.map((t) => coinOf(t.coin)).filter(Boolean))];
  // Trades of the past come first, so their time says nothing about the clock.
  return coins.length ? { ...result(m.channel, null, null), coins } : null;
}

/** Bybit's open interest -> [[time, coins]]. */
export function parseInterest(body) {
  if (!Array.isArray(body?.result?.list)) throw new Error("no list");
  return body.result.list.map((x) => [Number(x.timestamp), Number(x.openInterest)]).filter(([t, x]) => t > 0 && x > 0);
}

const PARSERS = { mexcIndex: mexc, okxCandle, okxPublic, binance, bybit, coinbase, hyperliquid };

/** Throws on malformed JSON; the caller counts it. */
export function parseMessage(feedId, text) {
  if (text === "pong") return null;
  return PARSERS[feedId](JSON.parse(text)) || null;
}

/** An exchange's refusal of a subscription, as short text, or null. */
export function subscriptionError(text) {
  if (text === "pong") return null;
  const m = JSON.parse(text);
  const failed = m.event === "error" || m.channel === "rs.error" || m.type === "error" || m.success === false;
  return failed ? String(m.msg ?? m.message ?? m.ret_msg ?? m.data ?? "bilinmeyen hata").slice(0, 120) : null;
}

/** OKX REST candles, newest first, as { count, newest, gaps }. */
export function parseOkxRows(body) {
  if (body?.code !== "0" || !Array.isArray(body.data)) throw new Error(`OKX kodu ${body?.code}`);
  const times = body.data.map(okxRow).filter(Boolean).map((c) => c.t);
  const gaps = times.slice(1).filter((t, k) => times[k] - t !== 300000).length;
  return { count: times.length, newest: times[0] ?? null, gaps };
}

/** MEXC Min1 index candles; their times are in seconds. */
export function parseMexcRows(body) {
  const { time, close } = body?.data ?? {};
  if (body?.success !== true || !Array.isArray(time) || !Array.isArray(close)) throw new Error(`MEXC kodu ${body?.code}`);
  const times = time.filter((t, k) => positive(t) && positive(close[k])).map((t) => t * 1000);
  return { count: times.length, newest: times.length ? Math.max(...times) : null, gaps: 0 };
}
