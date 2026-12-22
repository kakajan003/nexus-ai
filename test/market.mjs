// The recorded candles of data/candles-5m.csv, played back as exchange messages. Used by tests and tools only.
import { loadCandles } from "../tools/dataset.mjs";

const CANDLE = 300000, STEP = 300000;
const text = JSON.stringify;
export const market = loadCandles();
const START = market.BTC[0].t;
const at = (coin, t) => market[coin][(t - START) / CANDLE];
const cells = (c, confirm) => [c.t, c.o, c.h, c.l, c.c, c.v * 100, c.v, c.v * c.c, confirm].map(String);

/** Straight line from open to close; at a boundary it is the finished candle's close. */
export function priceAt(coin, ts) {
  const t = Math.ceil(ts / CANDLE) * CANDLE - CANDLE;
  const c = at(coin, t);
  const u = (ts - t) / CANDLE;
  return u === 1 ? c.c : c.o + (c.c - c.o) * u;
}

/** The candle as far as it has formed at `now`; its last third already looks finished. */
export function formingAt(coin, now) {
  const c = at(coin, Math.floor(now / STEP) * STEP);
  if (!c) return null;
  if (now - c.t >= CANDLE * 2 / 3) return c;
  const price = c.o + (c.c - c.o) * 0.2;
  return { t: c.t, o: c.o, h: Math.max(c.o, price), l: Math.min(c.o, price), c: price, v: c.v * 0.2 };
}

export const messages = {
  mexcIndex: (coin, now) => [text({ channel: "push.index.price", symbol: `${coin}_USDT`, ts: now, data: { symbol: `${coin}_USDT`, price: priceAt(coin, now) } })],
  okxCandle: (coin, now) => {
    const forming = formingAt(coin, now), closed = at(coin, Math.floor(now / CANDLE) * CANDLE - CANDLE);
    const message = (c, confirm) => text({ arg: { channel: "candle5m", instId: `${coin}-USDT-SWAP` }, data: [cells(c, confirm)] });
    return [...(now % CANDLE < 3000 && closed ? [message(closed, "1")] : []), ...(forming ? [message(forming, "0")] : [])];
  },
  okxPublic: (coin, now) => [
    text({ arg: { channel: "tickers", instId: `${coin}-USDT-SWAP` }, data: [{ last: String(formingAt(coin, now)?.c ?? priceAt(coin, now)), ts: String(now) }] }),
    text({ arg: { channel: "index-tickers", instId: `${coin}-USDT` }, data: [{ idxPx: String(priceAt(coin, now)), ts: String(now) }] }),
  ],
};

/** One-minute index candles: newest first, older than `after`, at most 100, only finished ones confirmed. */
function restMinutes(q, now) {
  const coin = q.get("instId").slice(0, 3), data = [];
  let open = Math.min(Number(q.get("after")) - 60000, Math.floor(now / 60000) * 60000);
  for (; data.length < 100 && open >= START; open -= 60000) {
    const end = open + 60000, price = String(priceAt(coin, Math.min(end, now)));
    data.push([String(open), price, price, price, price, end <= now ? "1" : "0"]);
  }
  return { code: "0", msg: "", data };
}

/** Answers like OKX: newest first, the recent endpoint reaches back 1,440 candles. */
export function restCandles(url, now) {
  const q = new URL(url).searchParams, history = url.includes("history-candles");
  if (url.includes("history-index-candles")) return restMinutes(q, now);
  const coin = q.get("instId").slice(0, 3);
  const current = Math.floor(now / CANDLE) * CANDLE;
  let t = Math.min(q.has("after") ? Number(q.get("after")) - CANDLE : current, history ? current - CANDLE : current);
  const floor = history ? START : current - 1440 * CANDLE;
  const data = [];
  for (const limit = Math.min(Number(q.get("limit")), history ? 100 : 300); data.length < limit && t >= floor; t -= CANDLE) {
    const c = at(coin, t);
    if (c) data.push(t === current ? cells(formingAt(coin, now), "0") : cells(c, "1"));
  }
  return { code: "0", msg: "", data };
}
