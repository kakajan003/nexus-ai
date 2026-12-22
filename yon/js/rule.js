// The direction rule: ETH LONG or SHORT when USDT.D and BTC agree, looked at on every 5-minute close. Frozen like the other rules of this site.
import { nextMean, shareOf } from "../../usdtd/js/rule.js";

export const RULE = Object.freeze({ version: "yon-1.0", barMs: 300000, blockMs: 14400000, fee: 0.00055, lateMs: 14400000, stop: 0.08 });

/** The averages of USDT.D and BTC after one more finished 4-hour candle, the same average as in usdtd/. Null stands for "none yet". */
export const nextMeans = (means, share, btc) => ({ share: nextMean(means?.share ?? null, share), btc: nextMean(means?.btc ?? null, btc) });

/** 1 when both say LONG, -1 when both say SHORT, 0 when they disagree. */
export function agreed(share, btc, means) {
  if (share < means.share && btc > means.btc) return 1;
  return share >= means.share && btc <= means.btc ? -1 : 0;
}

/** The side after a close. Only both together can turn it. */
export const sideAfter = (side, share, btc, means) => agreed(share, btc, means) || side;

/** Whether a turn away from `side` is possible inside a 4-hour candle with these highest and lowest prices. If not, its 5-minute candles need not be read. */
export function canTurn(side, high, low, supply, means) {
  if (side < 0) return high.BTC > means.btc && shareOf(high, supply) < means.share;
  return low.BTC <= means.btc && shareOf(low, supply) >= means.share;
}

/** Result of a trade at price `at`, both fees taken off, without funding. */
export const netOf = ({ side, entry }, at) => (1 - RULE.fee) ** 2 * (1 + side * (at / entry - 1)) - 1;

/** Every turn ends one trade and begins the next: { side, time, entry, exitTime, exit }. The last one is still open. */
export const tradesOf = (turns) => turns.map((t, i) => ({ side: t.side, time: t.time, entry: t.price, exitTime: turns[i + 1]?.time ?? null, exit: turns[i + 1]?.price ?? null }));
