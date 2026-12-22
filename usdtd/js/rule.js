// The USDT.D rule: ETH LONG while the share of USDT in the crypto market is under its own average on 4-hour closes. Frozen like the other rules of this site.
export const RULE = Object.freeze({ version: "usdtd-1.0", barMs: 14400000, length: 100, others: 1.55, dollars: 1.5, fee: 0.00055, lateMs: 86400000, stop: 0.05 });

/** Candles after which the first value of the average no longer counts for a decision. */
export const SETTLED = 300;

/** Dollars in the coins, at these prices. BTC and ETH are themselves; the ten others stand for every other coin too. `supply` names the coins that count. */
export function coinsWorth(prices, supply) {
  let main = 0, other = 0;
  for (const coin in supply) {
    if (coin === "BTC" || coin === "ETH") main += prices[coin] * supply[coin];
    else if (coin !== "USDT") other += prices[coin] * supply[coin];
  }
  return main + RULE.others * other;
}

/** USDT.D: USDT as a part of the whole market, in which the other stablecoins count as half of USDT. */
export const shareOf = (prices, supply) => supply.USDT / (coinsWorth(prices, supply) + RULE.dollars * supply.USDT);

/** The average after one more close. Before the first one it is that close. */
export const nextMean = (mean, share) => (mean === null ? share : mean + 2 / (RULE.length + 1) * (share - mean));

/** One closed 4-hour candle against the average of the candles before it. `state` is { position, trades }; returns what happened: { closed, opened }. */
export function step(state, { t, price, share }, mean) {
  const time = t + RULE.barMs, happened = { closed: null, opened: null };
  if (state.position && share >= mean) {
    happened.closed = { ...state.position, exit: price, exitTime: time };
    state.trades.push(happened.closed);
    state.position = null;
  } else if (!state.position && share < mean) state.position = happened.opened = { time, entry: price };
  return happened;
}

/** By how much all coins together must move until USDT.D meets the average: 0.98 is a fall of 2%. */
export const turn = (prices, supply, mean) => supply.USDT * (1 / mean - RULE.dollars) / coinsWorth(prices, supply);

/** Result of a trade at price `at`, both fees taken off, without funding. */
export const netOf = ({ entry }, at) => (1 - RULE.fee) ** 2 * at / entry - 1;
