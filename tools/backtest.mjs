import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { COINS, HORIZONS, PROB, RULE_VERSION, SILENT_VERSION, ZONES } from "../js/config.js";
import { findBreaks, loadCandles, loadHistory } from "./dataset.mjs";

const DAY_MS = 86400000;
/** No rule and no constant was made from a day before the second package's first candle. */
export const UNSEEN_UNTIL = 1781791800000;
const CODES = { "+": 1, "-": -1, 0: 0 };

export function tally(results) {
  const count = (x) => results.filter((r) => r === x).length;
  return { won: count(1), lost: count(-1), tied: count(0) };
}

/** `results` ordered by time and then BTC before ETH; ties are ignored. */
export function longestLosingStreak(results) {
  let now = 0, longest = 0;
  for (const r of results) {
    if (r === 1) now = 0;
    if (r === -1) longest = Math.max(longest, ++now);
  }
  return longest;
}

/** Signals of the unseen days. `at(row, horizon, delay)` is the result of an entry `delay` minutes after the close. */
export function unseenSignals(rows = loadHistory()) {
  return rows.filter((r) => r.closeTime < UNSEEN_UNTIL);
}
export const at = (row, horizon, delay = 0) => CODES[row[`m${horizon}`][delay]] ?? null;

const rate = ({ won, lost }) => won / (won + lost) * 100;

/** Mean hit rate of the minutes inside each entry zone, in percent. */
export function zoneRates(rows, horizon) {
  const byMinute = [0, 1, 2, 3, 4, 5].map((d) => rate(tally(rows.map((r) => at(r, horizon, d)))));
  return ZONES[horizon].map((end, k, ends) => {
    const inside = byMinute.slice((ends[k - 1] ?? 0) / 60000, end / 60000 + 1);
    return inside.reduce((sum, x) => sum + x, 0) / inside.length;
  });
}

/**
 * The numbers the site may show: what these days gave, rounded down. The label was chosen by looking at these same
 * days, so one more point is taken from its better half.
 */
export function shownRates(rows, label, horizon) {
  const strong = label === "strong", chosen = rows.filter((r) => r.rule === "core" && r.strong === String(Number(strong)));
  return zoneRates(chosen, horizon).map((x) => Math.floor(x - Number(strong)));
}

export function buildPerformance(rows = loadHistory(), firstPackage = findBreaks(loadCandles()).filter((b) => b.valid)) {
  const unseen = unseenSignals(rows), core = unseen.filter((r) => r.rule === "core"), octo = unseen.filter((r) => r.rule === "octo");
  const month = (r) => new Date(r.closeTime).toISOString().slice(0, 7);
  const months = [...new Set(core.map(month))].sort();
  const horizons = {};
  for (const h of HORIZONS) {
    const total = (list) => tally(list.map((r) => at(r, h)));
    horizons[h] = {
      total: total(core),
      strong: total(core.filter((r) => r.strong === "1")),
      normal: total(core.filter((r) => r.strong === "0")),
      minuteLate: tally(core.map((r) => at(r, h, 1))),
      silent: total(octo),
      coins: Object.fromEntries(COINS.map((c) => [c, total(core.filter((r) => r.coin === c))])),
      longestLosingStreak: longestLosingStreak(core.map((r) => at(r, h))),
      monthly: months.map((m) => ({ startMs: Date.parse(`${m}-01T00:00:00Z`), ...total(core.filter((r) => month(r) === m)) })),
      firstPackage: tally(firstPackage.map((s) => s.results[h])),
    };
  }
  return {
    ruleVersion: RULE_VERSION, silentVersion: SILENT_VERSION,
    source: "Signals from OKX 5m swap candles, results from Binance 1m spot closes",
    fromMs: core[0].closeTime, toMs: UNSEEN_UNTIL, days: Math.floor((UNSEEN_UNTIL - core[0].closeTime) / DAY_MS),
    horizons,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const performance = buildPerformance();
  writeFileSync(new URL("../data/performance.json", import.meta.url), `${JSON.stringify(performance, null, 1)}\n`);
  const core = unseenSignals().filter((r) => r.rule === "core"), text = (t) => `${t.won}/${t.lost}/${t.tied} = ${rate(t).toFixed(1)}%`;
  console.log(`${performance.days} days no rule had seen, ${core.length} signals`);
  for (const h of HORIZONS) {
    const p = performance.horizons[h];
    for (const name of ["total", "strong", "normal", "minuteLate", "silent", "firstPackage"]) console.log(`${h} min ${name.padEnd(12)} ${text(p[name])}`);
    for (const label of ["strong", "normal"]) console.log(`${h} min shown for ${label}: ${shownRates(unseenSignals(), label, h).join(" ")}, config ${PROB[label][h].join(" ")}`);
  }
}
