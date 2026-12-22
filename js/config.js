export const SITE_VERSION = "0.2.0";
export const RULE_VERSION = "core-1.0.0";
export const COINS = ["BTC", "ETH"];
export const HORIZONS = [10, 30, 60];
export const CANDLE_MS = 300000;

// Frozen under RULE_VERSION (SPEC.md section 3).
export const RULE = Object.freeze({
  smoothing: 14,
  bollWindow: 20, bollWidth: 2,
  rsiLow: 30, rsiHigh: 70,
  vwapDistance: 3,
  rangeWindow: 288, rangeLow: 0.1, rangeHigh: 0.9,
  volumeWindow: 20, volumeRatio: 2,
  levelWindow: 48,
  volaWindow: 1440, volaMinimum: 288,
  minExt: 0.3, maxVolRatio: 1.8, minNet: 1,
  runWindow: 3, minRun: 2,
});

export const PROB = Object.freeze({ 10: 64, 30: 63, 60: 58 });
export const PAYOUT = Object.freeze({ initial: 87, min: 60, max: 95 });

// [distance in ATR up to, close beyond 10/30/60, valid signal 10/30/60]
export const ARRIVAL = Object.freeze([
  [0.25, [48, 65, 76], [22, 29, 35]],
  [0.5, [36, 56, 67], [16, 24, 31]],
  [1, [22, 42, 55], [9, 18, 25]],
  [1.5, [10, 27, 41], [4, 11, 19]],
  [2, [4, 17, 30], [2, 8, 14]],
  [3, [2, 9, 20], [1, 5, 11]],
  [5, [0, 2, 8], [0, 2, 5]],
  [8, [0, 0, 2], [0, 0, 2]],
  [Infinity, [0, 0, 1], [0, 0, 1]],
]);

export const TIME_ZONE = "Asia/Ashgabat";
export const TEST_DURATION_MS = 60000;
export const REST_TIMEOUT_MS = 15000;
export const CLOCK_SAMPLES = 50;

const swaps = ["BTC-USDT-SWAP", "ETH-USDT-SWAP"];
const spots = ["BTC-USDT", "ETH-USDT"];
const args = (channel, ids) => ids.map((instId) => ({ channel, instId }));

export const SOCKETS = Object.freeze([
  {
    id: "mexcIndex", label: "MEXC endeksi", critical: true,
    url: "wss://contract.mexc.com/edge",
    subscribe: ["BTC_USDT", "ETH_USDT"].map((symbol) => (
      { method: "sub.index.price", param: { symbol }, gzip: false })),
    ping: JSON.stringify({ method: "ping" }), pingMs: 15000,
    // Pushed only on change. The longest silence measured was 4.2 s.
    slowMs: 6000, staleMs: 15000,
  },
  {
    id: "okxCandle", label: "OKX mumları", critical: true,
    url: "wss://ws.okx.com:8443/ws/v5/business",
    subscribe: [{ op: "subscribe", args: args("candle5m", swaps) }],
    ping: "ping", pingMs: 20000,
    slowMs: 4000, staleMs: 10000,
  },
  {
    id: "okxPublic", label: "OKX fiyat ve işlemler", critical: false,
    url: "wss://ws.okx.com:8443/ws/v5/public",
    subscribe: [{
      op: "subscribe",
      args: [
        ...args("tickers", swaps), ...args("trades", [...swaps, ...spots]),
        ...args("index-tickers", spots), ...args("open-interest", swaps),
        { channel: "liquidation-orders", instType: "SWAP" },
      ],
    }],
    // The live page asks only for what it shows; trades alone would cost about 100 MB an hour.
    liveSubscribe: [{ op: "subscribe", args: [...args("tickers", swaps), ...args("index-tickers", spots)] }],
    ping: "ping", pingMs: 20000,
    slowMs: 4000, staleMs: 10000,
  },
  {
    id: "binance", label: "Binance", critical: false,
    url: "wss://fstream.binance.com/market/stream?streams=btcusdt@aggTrade/ethusdt@aggTrade/btcusdt@forceOrder/ethusdt@forceOrder/btcusdt@markPrice@1s/ethusdt@markPrice@1s",
    subscribe: [], ping: null, pingMs: 0,
    slowMs: 10000, staleMs: 30000,
  },
  {
    id: "bybit", label: "Bybit", critical: false,
    url: "wss://stream.bybit.com/v5/public/linear",
    subscribe: [{
      op: "subscribe",
      args: ["allLiquidation.BTCUSDT", "allLiquidation.ETHUSDT", "tickers.BTCUSDT", "tickers.ETHUSDT"],
    }],
    ping: JSON.stringify({ op: "ping" }), pingMs: 20000,
    slowMs: 10000, staleMs: 30000,
  },
  {
    id: "coinbase", label: "Coinbase", critical: false,
    url: "wss://advanced-trade-ws.coinbase.com",
    subscribe: ["heartbeats", "market_trades"].map((channel) => (
      { type: "subscribe", product_ids: ["BTC-USD", "ETH-USD"], channel })),
    ping: null, pingMs: 0,
    slowMs: 10000, staleMs: 30000,
  },
]);

export const LIVE_FEEDS = ["mexcIndex", "okxCandle", "okxPublic"];
export const LIVE = Object.freeze({
  historyCandles: 1800, keepCandles: 2300, dayCandles: 288,
  firstPage: 300, repairPage: 100,
  retryMs: [1000, 2000, 4000, 8000, 15000], openTimeoutMs: 10000,
  confirmAskMs: 3000, confirmGiveUpMs: 10000,
  entryMs: 60000, armedMs: 90000, resultMs: 300000,
  // Time for index messages stamped before a moment to arrive.
  settleWaitMs: 1500,
  indexMemoryMs: 900000,
  // Older missed signals have no open horizon left.
  catchUpMs: 3600000,
  jumpMs: 5000, stuckMs: 6000,
  versionCheckMs: 600000,
});

const OKX_REST = "https://www.okx.com/api/v5/market";
const MEXC_REST = "https://contract.mexc.com/api/v1/contract/kline/index_price";
export const okxCandlesUrl = (instId, { after, limit = 300, history = false } = {}) =>
  `${OKX_REST}/${history ? "history-candles" : "candles"}?instId=${instId}&bar=5m&limit=${limit}${after ? `&after=${after}` : ""}`;
export const mexcIndexUrl = (symbol, startSec, endSec) =>
  `${MEXC_REST}/${symbol}?interval=Min1&start=${startSec}&end=${endSec}`;
