import { loadExpected } from "./dataset.mjs";

/** A recorded signal of the last day that settled, used to open the site at interesting moments. */
const signals = loadExpected().filter((e) => e.valid === "1" && e.r60 !== "");
const chosen = signals.findLast((e, k) => !signals.some((x, j) => j !== k && x.coin === e.coin && Math.abs(x.openTimeMs - e.openTimeMs) < 4500000));
export const SIGNAL = { coin: chosen.coin, side: chosen.side, close: Number(chosen.openTimeMs) + 300000, r10: Number(chosen.r10) };
