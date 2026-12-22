import { CANDLE_MS, HORIZONS, LADDER, LIVE, PROB, DET_VERSION, RULE_VERSION, SILENT_VERSION, ZONES } from "./config.js";
import { arrivalOdds, breakEven } from "./engine.js";

const MINUTE = 60000;
export const LABELS = { true: "Güçlü", false: "Normal" };

/** The entry window of one horizon: zones in order, until the first one that would not beat the payout. */
export function entryZones(horizon, strong, payout) {
  const probs = PROB[strong ? "strong" : "normal"][horizon], least = breakEven(payout);
  const zones = ZONES[horizon].map((end, k) => ({ end, prob: probs[k] }));
  const weak = zones.findIndex((z) => z.prob <= least);
  return weak < 0 ? zones : zones.slice(0, weak);
}

/** The calendar event that keeps a candle closing at `closeTime` from opening a signal, or null. */
export function eventNear(events, coin, closeTime) {
  const e = events.find((x) => x.coins.includes(coin) && Math.abs(x.timeMs - closeTime) <= LIVE.eventMs);
  return e ? { title: e.title, timeMs: e.timeMs } : null;
}

const empty = () => ({ entry: null, exit: null, result: null, resolvedBy: null });

function blank(ruleVersion, coin, side, openTime, now, event, horizon) {
  const closeTime = openTime + CANDLE_MS;
  return {
    id: `${ruleVersion}|${coin}|${closeTime}`, ruleVersion, coin, side, openTime, closeTime,
    lockedAt: now, late: now > closeTime + LIVE.lateMs, gated: event && { type: "event", ...event },
    src: null, p0: null, entry: null,
    h: Object.fromEntries(HORIZONS.map((h) => [h, { ...horizon(h), exitTime: closeTime + h * MINUTE, ...empty() }])),
    ladder: Object.fromEntries(LADDER.map((s) => [s, { entry: null, h: Object.fromEntries(HORIZONS.map((h) => [h, null])) }])),
    trades: [], det: {},
  };
}

/** The immutable record of a valid break. Only empty prices, results and the user's own trades may be filled in later. */
export function makeRecord(coin, evaluation, now, { payout, strength = null, event = null }) {
  const { side, openTime, close, level, atrPrev, ext, values, votes, net, run } = evaluation;
  const strong = strength?.strong ?? false;
  return {
    ...blank(RULE_VERSION, coin, side, openTime, now, event, (h) => {
      const zones = entryZones(h, strong, payout);
      return { prob: PROB[strong ? "strong" : "normal"][h][0], zones, shown: zones.length > 0 };
    }),
    payout, breakEven: breakEven(payout), strong,
    inputs: { close, level, atrPrev, ext, volRatio: values.volRatio, votes: { ...votes }, net, run, strength },
  };
}

/** A note of the silent rule. It carries no probability, because nobody is asked to act on it. */
export function makeSilentRecord(coin, note, now, { event = null }) {
  const { side, openTime, close, S, sigma, arms, score } = note;
  return { ...blank(SILENT_VERSION, coin, side, openTime, now, event, () => ({})), inputs: { close, S, sigma, arms, score } };
}

/** What the listeners saw at the close of a candidate. Settled like the others, to learn whether their answers mean anything. */
export function makeWitness(coin, { side, openTime, close, S, push }, det, now, { event = null, valid = false }) {
  return { ...blank(DET_VERSION, coin, side, openTime, now, event, () => ({})), inputs: { close, S, push, valid }, det };
}

/** Records written by site 0.2.0 had one entry window of a minute and no label. */
export function upgradeRecord(record) {
  if (record.trades) return record;
  for (const h of HORIZONS) {
    const target = record.h[h];
    target.zones = target.shown ? [{ end: MINUTE, prob: target.prob }] : [];
    target.entry = target.resolvedBy === "okx-live" ? record.entry.okx : target.resolvedBy ? record.p0 : null;
  }
  return Object.assign(record, { strong: null, gated: null, ladder: {}, trades: [] });
}

const outcome = (side, entry, exit) => {
  const move = (exit - entry) * (side === "LONG" ? 1 : -1);
  return move > 0 ? "won" : move < 0 ? "lost" : "tie";
};

/** Entry and exit must come from the same index, or their difference would look like a move. */
function fromPushes(side, entry, exit) {
  const src = ["mexc", "okx"].find((s) => entry[s] !== null && exit[s] !== null);
  return src ? { entry: entry[src], exit: exit[src], result: outcome(side, entry[src], exit[src]), resolvedBy: `${src}-live` } : null;
}

/** The answer for one entry and exit, null while it is not known yet. */
function judge(side, entry, start, end, { indexAt, minuteAt }) {
  const live = fromPushes(side, entry, indexAt(end));
  if (live) return live;
  const lost = { ...empty(), result: "unresolved" };
  if (start % MINUTE) return lost;
  const from = minuteAt(start), to = minuteAt(end);
  if (from === null || to === null) return lost;
  return from && to ? { entry: from, exit: to, result: outcome(side, from, to), resolvedBy: "okx-1m" } : null;
}

function settleTrade(trade, side, now, sources) {
  if (trade.result || now < trade.exitTime + LIVE.settleWaitMs) return false;
  let answer = fromPushes(side, trade.entry, sources.indexAt(trade.exitTime));
  if (!answer) {
    // The phone was probably showing the exchange's app. The nearest full minute of the same index is close enough to
    // suggest a result, which the user can correct.
    const { okx } = trade.entry, exit = okx === null ? null : sources.minuteAt(Math.round(trade.exitTime / MINUTE) * MINUTE);
    if (exit === undefined) return false;
    answer = exit ? { exit, result: outcome(side, okx, exit), resolvedBy: "okx-1m" } : { exit: null, result: "unresolved", resolvedBy: null };
  }
  Object.assign(trade, { exit: answer.exit, result: answer.result, resolvedBy: answer.resolvedBy });
  return true;
}

/**
 * Fills whatever is due and still empty; returns true when something changed. `indexAt(ts)` gives the pushed
 * { mexc, okx } prices, `minuteAt(ts)` a one-minute candle's (see Feeds).
 */
export function settle(record, now, sources) {
  let changed = false;
  const change = (target, values) => { Object.assign(target, values); changed = true; };
  for (const step of [0, ...Object.keys(record.ladder).map(Number)]) {
    const start = record.closeTime + step * 1000, holder = step ? record.ladder[step] : record;
    if (now < start + LIVE.settleWaitMs) continue;
    if (!holder.entry) change(holder, { entry: sources.indexAt(start) });
    for (const h of HORIZONS) {
      const end = start + h * MINUTE, known = step ? holder.h[h] : holder.h[h].result;
      if (known || now < end + LIVE.settleWaitMs) continue;
      const answer = judge(record.side, holder.entry, start, end, sources);
      if (answer) change(step ? holder.h : holder.h[h], step ? { [h]: answer.result } : answer);
    }
  }
  if (record.entry && record.p0 === null) {
    const src = ["mexc", "okx"].find((s) => record.entry[s] !== null), minute = src ? null : sources.minuteAt(record.closeTime);
    if (src || minute) change(record, { src: src ?? "okx-1m", p0: src ? record.entry[src] : minute });
  }
  for (const trade of record.trades) if (settleTrade(trade, record.side, now, sources)) changed = true;
  return changed;
}

/** True when nothing in the record is still waiting for a price. */
export function isSettled(record) {
  return HORIZONS.every((h) => record.h[h].result && Object.values(record.ladder).every((step) => step.h[h]))
    && record.trades.every((t) => t.result);
}

/** Copies values into the empty places of a stored record. Anything already there stays as it is. */
export function fillEmpty(stored, settled) {
  for (const [key, value] of Object.entries(settled)) {
    if (value === null || value === undefined) continue;
    if (stored[key] === null || stored[key] === undefined) stored[key] = structuredClone(value);
    else if (typeof value === "object" && typeof stored[key] === "object") fillEmpty(stored[key], value);
  }
}

/** The same for a whole record: the user's trades are matched by the moment they were entered. */
export function mergeRecord(stored, { trades, ...rest }) {
  fillEmpty(stored, rest);
  for (const trade of trades) {
    const known = stored.trades.find((t) => t.at === trade.at);
    if (known) fillEmpty(known, trade);
    else stored.trades.push(structuredClone(trade));
  }
}

/** EVENT, SIGNAL, LATE, RESULT, or null when the record is over for this horizon. */
export function recordState(record, horizon, now) {
  const { exitTime, zones } = record.h[horizon], age = now - record.closeTime;
  if (age < 0) return null;
  if (record.gated) return age < LIVE.resultMs ? "EVENT" : null;
  if (now >= exitTime + LIVE.resultMs) return null;
  if (now >= exitTime) return "RESULT";
  return !record.late && age < (zones.at(-1)?.end ?? 0) ? "SIGNAL" : "LATE";
}

/** The entry zone the clock is in, or null when the window is over. */
export function currentZone(record, horizon, now) {
  const { zones } = record.h[horizon], k = zones.findIndex((z) => now - record.closeTime < z.end);
  return k < 0 ? null : { ...zones[k], k };
}

/**
 * What one card shows. `context`: records, now, horizon, payout, loaded, feed (see Feeds.candleFeed),
 * upToDate (the last close is confirmed), last (evaluation of the last closed candle), skipped (it was confirmed
 * too late to count), provisional (evaluation of the forming candle) and its strength, event (calendar event that would
 * keep the forming candle from opening a signal), tendency, levels { up, down, atr }, price.
 */
export function cardState(context) {
  const { records, now, horizon, payout, loaded, feed, upToDate, last, skipped, provisional, strength, event, tendency, levels, price } = context;
  const open = records.map((record) => ({ record, state: recordState(record, horizon, now) })).filter((x) => x.state)
    .sort((a, b) => (a.state === "EVENT") - (b.state === "EVENT") || b.record.closeTime - a.record.closeTime);
  const stale = feed !== "fresh";
  if (open.length) {
    const [{ record, state }, ...others] = open;
    const target = record.h[horizon], event = state === "EVENT", gated = !event && !target.shown, wait = event || gated;
    const zone = state === "SIGNAL" ? currentZone(record, horizon, now) : null;
    return {
      state, record, gated, zone, word: wait ? "BEKLE" : record.side, stale, dimmed: !wait && (state === "LATE" || stale),
      prob: event ? null : zone?.prob ?? target.prob, strong: wait ? null : record.strong,
      others: others.filter((x) => ["SIGNAL", "LATE"].includes(x.state)).length,
      stillOpen: state === "LATE" ? HORIZONS.filter((h) => recordState(record, h, now) === "SIGNAL") : [],
    };
  }
  const idle = (state, more = {}) => ({
    state, word: "BEKLE", record: null, gated: false, zone: null, stale: state === "STALE", dimmed: false, others: 0,
    stillOpen: [], strong: null, prob: null, ...more,
  });
  if (feed === "lost") return idle("STALE");
  if (!loaded || feed === "starting") return idle("LOADING");
  if (!upToDate) return now % CANDLE_MS < LIVE.confirmGiveUpMs ? idle("WAIT", { closing: true }) : idle("STALE", { unconfirmed: true });

  const toClose = CANDLE_MS - now % CANDLE_MS;
  if (provisional?.valid && !event && toClose <= LIVE.armedMs) {
    const [zone] = entryZones(horizon, strength?.strong ?? false, payout);
    if (zone) return idle("ARMED", { side: provisional.side, strong: strength?.strong ?? false, toClose, tendency, prob: zone.prob });
  }
  const up = (levels.up - price) / levels.atr, down = (price - levels.down) / levels.atr;
  return idle("WAIT", {
    toClose, near: up <= down ? 1 : -1, beyond: up < 0 ? 1 : down < 0 ? -1 : 0, event, tendency, prob: tendency?.prob ?? null,
    odds: { up: arrivalOdds(up, horizon), down: arrivalOdds(down, horizon) },
    skipped, failedBreak: last?.side && !last.valid ? last : null,
  });
}
