// Counting over all stored records. Works on small rows, so months of records stay cheap.
import { COINS, DET_VERSION, HORIZONS, LADDER, MAIN_HORIZON, RULE_VERSION, SILENT_VERSION, TRIAL } from "./config.js";
import { breakEven } from "./engine.js";

export function rowOf(record) {
  const pick = (of) => Object.fromEntries(HORIZONS.map((h) => [h, of(h)]));
  return {
    id: record.id, coin: record.coin, side: record.side, closeTime: record.closeTime, silent: record.ruleVersion === SILENT_VERSION, witness: record.ruleVersion === DET_VERSION,
    strong: record.strong ?? null, event: Boolean(record.gated), late: record.late,
    results: pick((h) => record.h[h].result), minute: pick((h) => record.ladder[60]?.h[h] ?? null),
    trades: record.trades.map((t) => ({ ...t, id: record.id, coin: record.coin, side: record.side, final: t.own ?? t.result })),
  };
}

/** Ties give the money back, so they are counted but never part of the rate. */
export function count(results) {
  const n = (x) => results.filter((r) => r === x).length;
  const won = n("won"), lost = n("lost");
  return { won, lost, tied: n("tie"), settled: won + lost, rate: won + lost ? won / (won + lost) * 100 : null };
}

const mine = (rows) => rows.filter((r) => !r.silent && !r.witness && !r.event);

/** How many candidates of "Kim itiyor?" have ended. */
export const witnessed = (rows) => rows.filter((r) => r.witness && !r.event && ["won", "lost"].includes(r.results[MAIN_HORIZON])).length;

/** The numbers of "Karne, Canlı" for one horizon. */
export function liveRecord(rows, horizon) {
  const core = mine(rows), results = (list, key = "results") => count(list.map((r) => r[key][horizon]));
  const trades = rows.flatMap((r) => r.trades).sort((a, b) => b.at - a.at);
  return {
    research: results(core),
    strong: results(core.filter((r) => r.strong === true)),
    normal: results(core.filter((r) => r.strong === false)),
    silent: results(rows.filter((r) => r.silent && !r.event)),
    event: results(rows.filter((r) => !r.silent && !r.witness && r.event)),
    // Only signals that this phone showed in time could have been entered.
    executable: results(core.filter((r) => !r.late), "minute"),
    away: core.filter((r) => r.late).length,
    trades, own: count(trades.filter((t) => t.horizon === horizon).map((t) => t.final)),
    // BTC and ETH often signal together; one 10-minute slot is one independent piece of evidence.
    slots: new Set(core.filter((r) => ["won", "lost"].includes(r.results[horizon])).map((r) => Math.floor(r.closeTime / 600000))).size,
    latest: [...core].sort((a, b) => b.closeTime - a.closeTime || a.coin.localeCompare(b.coin)).slice(0, 12),
  };
}

/** Trial until 100 settled signals, then "stop" whenever the last 100 are below break-even. */
export function stopLight(rows, payout) {
  const settled = mine(rows).filter((r) => ["won", "lost"].includes(r.results[MAIN_HORIZON])).sort((a, b) => a.closeTime - b.closeTime);
  if (settled.length < TRIAL) return { state: "trial", n: settled.length };
  const { rate } = count(settled.slice(-TRIAL).map((r) => r.results[MAIN_HORIZON]));
  return { state: rate < breakEven(payout) ? "stop" : "go", n: settled.length, rate };
}

const RESULTS = ["won", "lost", "tie", "unresolved", null];
const finite = (x) => typeof x === "number" && Number.isFinite(x);
const price = (x) => x === null || (finite(x) && x > 0);

/** Throws unless an imported record looks exactly like one of ours. Its values reach the page, so nothing is assumed. */
export function checkRecord(r) {
  const fail = () => { throw new Error("Bu dosya bir NEXUS kaydı değil"); };
  const need = (ok) => { if (!ok) fail(); };
  need(r && typeof r === "object" && [RULE_VERSION, SILENT_VERSION, DET_VERSION].includes(r.ruleVersion) && COINS.includes(r.coin));
  need(["LONG", "SHORT"].includes(r.side) && finite(r.closeTime) && r.id === `${r.ruleVersion}|${r.coin}|${r.closeTime}`);
  need(finite(r.openTime) && finite(r.lockedAt) && typeof r.late === "boolean" && [true, false, null, undefined].includes(r.strong));
  need(price(r.p0) && Array.isArray(r.trades) && r.ladder && r.h && r.inputs && typeof r.inputs === "object");
  need(r.gated === null || (r.gated?.type === "event" && typeof r.gated.title === "string" && finite(r.gated.timeMs)));
  const { inputs } = r, { strength } = inputs;
  const notes = r.ruleVersion !== RULE_VERSION;
  need(r.ruleVersion !== DET_VERSION || (r.det && Object.keys(r.det).length && Object.values(r.det).every((d) => ["TRAP", "REAL", "NONE"].includes(d?.out))));
  need(notes || (["ext", "volRatio", "net", "run"].every((k) => finite(inputs[k])) && inputs.votes && typeof inputs.votes === "object"));
  need(notes || (finite(r.payout) && finite(r.breakEven) && (!strength || (finite(strength.score) && typeof strength.strong === "boolean"))));
  for (const h of HORIZONS) need(r.h[h] && RESULTS.includes(r.h[h].result) && finite(r.h[h].exitTime) && price(r.h[h].exit) && price(r.h[h].entry));
  for (const h of HORIZONS) {
    const { zones } = r.h[h];
    need(notes || (Array.isArray(zones) && zones.every((z) => finite(z.end) && finite(z.prob)) && finite(r.h[h].prob)));
  }
  for (const [step, { h }] of Object.entries(r.ladder)) need(LADDER.includes(Number(step)) && HORIZONS.every((x) => RESULTS.includes(h[x])));
  for (const t of r.trades) need(finite(t.at) && finite(t.exitTime) && HORIZONS.includes(t.horizon) && RESULTS.includes(t.result) && RESULTS.includes(t.own ?? null) && price(t.exit));
  return r;
}
