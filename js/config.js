export const SITE_VERSION = "0.4.0";
export const RULE_VERSION = "core-1.0.0";
export const SILENT_VERSION = "octo-2.0.0";
export const DET_VERSION = "det-2.0.0";
export const COINS = ["BTC", "ETH"];
export const HORIZONS = [10, 30, 60];
export const MAIN_HORIZON = 30;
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

// The label beside a signal (SPEC.md 3.8). It never makes or stops a signal, it only chooses the probability.
export const STRENGTH = Object.freeze({
  minimum: 600, dayWindow: 288, momentum: 0.25, quarterCloses: 80, hourCloses: 49,
  rsiWindow: 120, rsiLength: 14, pressure: 0.1, strongFrom: 6,
});

// Frozen under SILENT_VERSION (SPEC.md 3.9). Takes notes only.
export const OCTO = Object.freeze({
  firstIndex: 1500, sigmaWindow: 1440, halfLife: 144, lengths: [1, 2, 3, 6],
  minPush: 1.5, pushLimit: 4, volumeMin: -1, volumeMax: 2.5, longLevel: 144, fundingMinutes: 30,
  weights: {
    base: 0.29, core: 0.06, push: -0.09, volume: 0.07, morning: 0.24, afternoon: 0.36, usOpen: -0.32, break12h: 0.17, funding: -0.2,
  },
  threshold: 0.44, pauseMs: 1800000,
});

// "Kim itiyor?", frozen under DET_VERSION (SPEC.md section 8) before any data existed. Takes notes only.
export const DET = Object.freeze({
  keepMs: 660000, freshMs: 60000, waitMs: 2000, enough: 600,
  fatigue: { lastMs: 60000, volume: 0.5, impact: 0.5 },
  liquidation: { lastMs: 60000, meanMs: 3600000, memoryMs: 4200000, times: 3, over: 0.2, going: 0.5 },
  position: { limit: 0.5, hour: 12, window: 288, minimum: 96 },
  wallet: { share: 0.4 },
  spot: { net: 0.1 },
  book: { reach: 0.003, times: 5, aliveMs: 10000, shrink: 0.8, pulledShare: 0.2, eatenShare: 0.6, levels: 10 },
  lonely: { trap: 0.5, real: 0.9 },
});

// Percent for an entry inside each zone (SPEC.md 4), and where each zone ends after the candle close.
export const PROB = Object.freeze({
  strong: { 10: [57, 55], 30: [58, 57, 57], 60: [56, 55, 55] },
  normal: { 10: [55, 54], 30: [55, 55, 54], 60: [53, 53, 53] },
});
export const ZONES = Object.freeze({ 10: [60000, 120000], 30: [60000, 180000, 300000], 60: [60000, 180000, 300000] });

// [size of the push up to, percent for 10/30/60, words]
export const TENDENCY = Object.freeze([
  [0.25, { 10: 50, 30: 50, 60: 50 }, "yazı tura"],
  [0.5, { 10: 51, 30: 51, 60: 51 }, "yazı tura"],
  [1, { 10: 53, 30: 52, 60: 51 }, "çok zayıf"],
  [1.5, { 10: 54, 30: 53, 60: 52 }, "çok zayıf"],
  [Infinity, { 10: 55, 30: 54, 60: 53 }, "zayıf, sinyal değil"],
]);
// Seconds after the close at which an entry is also followed, to see what a delay costs.
export const LADDER = Object.freeze([15, 30, 60, 120, 180, 300]);
/** Settled live signals before the site trusts itself; the same number is the window of the stop light. */
export const TRIAL = 100;
export const ENOUGH = 30;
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
  {
    id: "hyperliquid", label: "Hyperliquid", critical: false,
    url: "wss://api.hyperliquid.xyz/ws",
    subscribe: COINS.map((coin) => ({ method: "subscribe", subscription: { type: "trades", coin } })),
    ping: JSON.stringify({ method: "ping" }), pingMs: 20000,
    slowMs: 10000, staleMs: 30000,
  },
]);

const socketOf = (id) => SOCKETS.find((s) => s.id === id);
/** Opened only while "Kim itiyor?" listens. */
export const LISTENERS = Object.freeze([
  {
    ...socketOf("okxPublic"), id: "okxTape", label: "OKX işlemler ve emir defteri",
    liveSubscribe: [{ op: "subscribe", args: [...args("trades", [...swaps, ...spots]), ...args("books", swaps), { channel: "liquidation-orders", instType: "SWAP" }] }],
  },
  // Without aggTrade: the price of every second is enough here and saves most of the traffic.
  { ...socketOf("binance"), url: "wss://fstream.binance.com/market/stream?streams=btcusdt@forceOrder/ethusdt@forceOrder/btcusdt@markPrice@1s/ethusdt@markPrice@1s" },
  socketOf("bybit"), socketOf("coinbase"), socketOf("hyperliquid"),
]);

export const LIVE_FEEDS = ["mexcIndex", "okxCandle", "okxPublic"];
export const LIVE = Object.freeze({
  historyCandles: 1800, keepCandles: 2300, dayCandles: 288,
  firstPage: 300, repairPage: 100,
  retryMs: [1000, 2000, 4000, 8000, 15000], openTimeoutMs: 10000,
  confirmAskMs: 3000, confirmGiveUpMs: 10000,
  // After the last zone a signal is too old to enter for every horizon.
  lateMs: 300000, armedMs: 90000, resultMs: 300000,
  // No signal is opened this close to a calendar event, before or after.
  eventMs: 1800000, eventWaitMs: 5000,
  // Time for index messages stamped before a moment to arrive.
  settleWaitMs: 1500,
  indexMemoryMs: 900000,
  // Signals of candles that closed while the page was away are still written down, marked as late.
  catchUpMs: 86400000,
  // One-minute index candles settle what the page slept through.
  minuteWaitMs: 8000, minuteGapMs: 300, minuteLostMs: 600000,
  // Records younger than this stay in memory as a whole.
  recentMs: 172800000,
  jumpMs: 5000, stuckMs: 6000,
  versionCheckMs: 600000,
});

const OKX_REST = "https://www.okx.com/api/v5/market";
/** Newest first and older than `before`; a row is [open time, o, h, l, c, confirmed]. */
export const okxIndexMinutesUrl = (instId, before) => `${OKX_REST}/history-index-candles?instId=${instId}&bar=1m&limit=100&after=${before}`;
const MEXC_REST = "https://contract.mexc.com/api/v1/contract/kline/index_price";
export const okxCandlesUrl = (instId, { after, limit = 300, history = false } = {}) =>
  `${OKX_REST}/${history ? "history-candles" : "candles"}?instId=${instId}&bar=5m&limit=${limit}${after ? `&after=${after}` : ""}`;
/** Newest first, 200 rows of five minutes that end at `end`. */
export const openInterestUrl = (coin, end) => `https://api.bybit.com/v5/market/open-interest?category=linear&symbol=${coin}USDT&intervalTime=5min&limit=200&endTime=${end}`;
export const mexcIndexUrl = (symbol, startSec, endSec) =>
  `${MEXC_REST}/${symbol}?interval=Min1&start=${startSec}&end=${endSec}`;
