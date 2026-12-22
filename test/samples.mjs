// Hand-written messages in the documented exchange formats. Never served by the site.
const swap = { BTC: "BTC-USDT-SWAP", ETH: "ETH-USDT-SWAP" };
const price = { BTC: 80000, ETH: 2500 };
const text = JSON.stringify;

export const samples = {
  mexcIndex: (c, ts) => [text({ channel: "push.index.price", data: { price: price[c] * 1.0001, symbol: `${c}_USDT` }, symbol: `${c}_USDT`, ts })],
  okxCandle: (c, ts) => [text({ arg: { channel: "candle5m", instId: swap[c] }, data: [[String(ts - ts % 300000), "10", "12", "9", "11", "100", "1", "11", "0"]] })],
  okxPublic: (c, ts) => [
    text({ arg: { channel: "tickers", instId: swap[c] }, data: [{ instId: swap[c], last: String(price[c]), ts: String(ts) }] }),
    text({ arg: { channel: "index-tickers", instId: `${c}-USDT` }, data: [{ instId: `${c}-USDT`, idxPx: String(price[c]), ts: String(ts) }] }),
  ],
  binance: (c, ts) => [text({ stream: `${c.toLowerCase()}usdt@aggTrade`, data: { e: "aggTrade", E: ts, s: `${c}USDT`, p: String(price[c]), q: "1", m: false } })],
  bybit: (c, ts) => [text({ topic: `tickers.${c}USDT`, type: "delta", ts, data: { symbol: `${c}USDT` } })],
  coinbase: (c, ts) => [text({
    channel: "market_trades", timestamp: new Date(ts).toISOString(),
    events: [{ type: "update", trades: [{ product_id: `${c}-USD`, price: String(price[c]), size: "1", side: "BUY" }] }],
  })],
  hyperliquid: (c, ts) => [text({
    channel: "trades", data: [{ coin: c, side: "B", px: String(price[c]), sz: "0.1", time: ts, hash: "0x0", tid: 1, users: [`0x${"a".repeat(40)}`, `0x${"b".repeat(40)}`] }],
  })],
};

export function okxRest(now, limit, after = now + 1) {
  const first = Math.floor((after - 1) / 300000) * 300000;
  return { code: "0", msg: "", data: Array.from({ length: limit }, (_, k) => [String(first - k * 300000), "10", "12", "9", "11", "100", "1", "11", "1"]) };
}

export function mexcRest(now) {
  const time = Array.from({ length: 60 }, (_, k) => Math.floor(now / 60000) * 60 - (59 - k) * 60);
  return { success: true, code: 0, data: { time, close: time.map(() => 80000) } };
}
