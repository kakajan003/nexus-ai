// What an amount and a leverage would have made of a trade: an isolated ETHUSDT position on Bybit, in its smallest risk tier.
import { RULE } from "./rule.js";

export const LEVERAGES = [1, 2, 3, 5, 10, 20, 50, 100];
const MAINTENANCE = 0.005;

/** How far the price may go against the entry, as a share of it, before the exchange closes the position. */
export function liquidationMove(side, x) {
  const sign = side === "LONG" ? 1 : -1, rest = 1 - sign / x;
  return Math.abs(rest * (1 + sign * RULE.fee) / (1 - sign * MAINTENANCE) - 1);
}

/** Funding received (+) or paid (-) while the trade was open, as a share of its size. `rates` is a list of [time, rate]. */
export function fundingOf({ side, time, exitTime }, rates) {
  const from = time + RULE.barMs, to = exitTime + RULE.barMs;
  let paid = 0;
  for (const [t, rate] of rates) if (t >= from && t < to) paid += rate;
  return paid === 0 ? 0 : side === "LONG" ? -paid : paid;
}

/** { money, wiped } for one trade { side, net, worst, funding } with `amount` dollars of margin. More than the margin cannot be lost. */
export function resultOf({ side, net, worst, funding = 0 }, x, amount) {
  const wiped = -worst >= liquidationMove(side, x);
  return { wiped, money: wiped ? -amount : Math.max(-amount, amount * x * (net + funding)) };
}

/** The same amount in every trade. */
export function totalOf(trades, x, amount) {
  const results = trades.map((t) => resultOf(t, x, amount));
  return { money: results.reduce((sum, r) => sum + r.money, 0), wiped: results.filter((r) => r.wiped).length };
}

/** A typed amount in dollars, "1.500", "1500" or "12,5", or null. */
export function readAmount(text) {
  const plain = text.trim().replace(/\s|\$/g, ""), dotted = /^\d{1,3}(\.\d{3})+(,\d+)?$/.test(plain);
  const value = Number((dotted ? plain.replaceAll(".", "") : plain).replace(",", "."));
  return plain && Number.isFinite(value) && value >= 1 && value <= 1e6 ? value : null;
}
