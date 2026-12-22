import { CANDLE_MS, HORIZONS, LIVE, PROB, RULE_VERSION } from "./config.js";
import { arrivalOdds, breakEven } from "./engine.js";

const passesPayout = (horizon, payout) => PROB[horizon] > breakEven(payout);

/** The immutable record of a valid break. Only empty entry and exit prices may be filled in later. */
export function makeRecord(coin, evaluation, now, payout) {
  const { side, openTime, close, level, atrPrev, ext, values, votes, net, run } = evaluation;
  const closeTime = openTime + CANDLE_MS;
  return {
    id: `${RULE_VERSION}|${coin}|${closeTime}`, ruleVersion: RULE_VERSION, coin, side, openTime, closeTime,
    lockedAt: now, late: now > closeTime + LIVE.entryMs, payout, breakEven: breakEven(payout),
    inputs: { close, level, atrPrev, ext, volRatio: values.volRatio, votes: { ...votes }, net, run },
    src: null, p0: null, entry: null, ladder: null,
    h: Object.fromEntries(HORIZONS.map((h) => [h, {
      prob: PROB[h], shown: passesPayout(h, payout), exitTime: closeTime + h * 60000,
      exit: null, result: null, resolvedBy: null,
    }])),
    actual: null, det: {},
  };
}

/** Fills whatever is due and still empty. `indexAt(ts)` gives { mexc, okx }. Returns true when something changed. */
export function settle(record, now, indexAt) {
  let changed = false;
  if (!record.entry && now >= record.closeTime + LIVE.settleWaitMs) {
    record.entry = indexAt(record.closeTime);
    record.src = record.entry.mexc !== null ? "mexc" : record.entry.okx !== null ? "okx" : null;
    record.p0 = record.src && record.entry[record.src];
    changed = true;
  }
  for (const h of HORIZONS) {
    const target = record.h[h];
    if (!record.entry || target.result || now < target.exitTime + LIVE.settleWaitMs) continue;
    const exit = indexAt(target.exitTime);
    // Entry and exit must come from the same index, or their difference would look like a move.
    const src = ["mexc", "okx"].find((s) => record.entry[s] !== null && exit[s] !== null);
    if (src) {
      const move = (exit[src] - record.entry[src]) * (record.side === "LONG" ? 1 : -1);
      target.exit = exit[src];
      target.result = move > 0 ? "won" : move < 0 ? "lost" : "tie";
      target.resolvedBy = `${src}-live`;
    } else {
      target.result = "unresolved";
    }
    changed = true;
  }
  return changed;
}

/** Copies settled values into a stored record without touching anything that is already there. */
export function mergeSettled(stored, settled) {
  if (!stored.entry && settled.entry) {
    stored.entry = settled.entry;
    stored.src = settled.src;
    stored.p0 = settled.p0;
  }
  for (const h of HORIZONS) if (!stored.h[h].result && settled.h[h].result) stored.h[h] = settled.h[h];
}

/** SIGNAL, LATE, RESULT or null when the record is over for this horizon. */
export function recordState(record, horizon, now) {
  const { exitTime } = record.h[horizon];
  if (now >= exitTime + LIVE.resultMs || now < record.closeTime) return null;
  if (now >= exitTime) return "RESULT";
  return !record.late && now < record.closeTime + LIVE.entryMs ? "SIGNAL" : "LATE";
}

/**
 * What one card shows. `context`: records, now, horizon, payout, loaded, feed (see Feeds.candleFeed),
 * upToDate (the last close is confirmed), last (evaluation of the last closed candle), skipped (it was confirmed
 * too late to count), provisional (evaluation of the forming candle), levels { up, down, atr }, price.
 */
export function cardState(context) {
  const { records, now, horizon, payout, loaded, feed, upToDate, last, skipped, provisional, levels, price } = context;
  const open = records.map((record) => ({ record, state: recordState(record, horizon, now) }))
    .filter((x) => x.state).sort((a, b) => b.record.closeTime - a.record.closeTime);
  if (open.length) {
    const [{ record, state }, ...others] = open;
    const gated = !record.h[horizon].shown;
    return {
      state, record, gated, word: gated ? "BEKLE" : record.side, stale: feed !== "fresh",
      dimmed: state === "LATE" || feed !== "fresh", others: others.filter((x) => x.state !== "RESULT").length,
    };
  }
  const idle = (state, more = {}) => ({ state, word: "BEKLE", record: null, gated: false, stale: state === "STALE", dimmed: false, others: 0, ...more });
  if (feed === "lost") return idle("STALE");
  if (!loaded || feed === "starting") return idle("LOADING");
  if (!upToDate) return now % CANDLE_MS < LIVE.confirmGiveUpMs ? idle("WAIT", { closing: true }) : idle("STALE", { unconfirmed: true });

  const toClose = CANDLE_MS - now % CANDLE_MS;
  if (provisional?.valid && toClose <= LIVE.armedMs && passesPayout(horizon, payout)) {
    return idle("ARMED", { side: provisional.side, toClose });
  }
  const up = (levels.up - price) / levels.atr, down = (price - levels.down) / levels.atr;
  return idle("WAIT", {
    toClose, near: up <= down ? 1 : -1, beyond: up < 0 ? 1 : down < 0 ? -1 : 0,
    odds: { up: arrivalOdds(up, horizon), down: arrivalOdds(down, horizon) },
    skipped, failedBreak: last?.side && !last.valid ? last : null,
  });
}
