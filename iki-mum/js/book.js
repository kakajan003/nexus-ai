// The account that follows the rule from one fixed candle on. Everyone who replays the same candles gets the same book.
import { RULE, freshState, step } from "./rule.js";

/** The first candle of the document's own test. */
export const START = Date.UTC(2026, 11, 1, 5, 45);

export const freshBook = () => ({ version: RULE.version, state: freshState(), wait: 0, raw: 0, signals: [], trades: [], dropped: [] });

/** Feeds one closed candle. Returns what `step` returns. */
export function feed(book, bar) {
  const last = book.state.bars.at(-1);
  if (last && bar.t <= last.t) return { exit: null, entry: null, dropped: null, signal: null };
  if (last && bar.t !== last.t + RULE.barMs) {
    // The exchange has no candle for a while. Nothing is joined across the hole, and an order is taken back; only an open trade stays open.
    book.state = { ...freshState(), position: book.state.position };
    book.wait = RULE.window;
  }
  const event = step(book.state, bar, book.wait === 0);
  if (book.wait) book.wait--;
  if (event.signal) {
    book.raw++;
    if (event.signal.passes) book.signals.push(event.signal);
  }
  if (event.exit) book.trades.push(event.exit);
  if (event.dropped) book.dropped.push({ ...event.dropped, endTime: bar.t });
  return event;
}

/** A stored book, or null when it is not one of ours. */
export function readBook(text) {
  try {
    const book = JSON.parse(text), { bars } = book.state;
    const whole = book.version === RULE.version && bars.length > 0 && Array.isArray(book.trades) && Array.isArray(book.signals) && Array.isArray(book.dropped)
      && bars.every((b, k) => [b.o, b.h, b.l, b.c, b.ha.o, b.ha.c].every(Number.isFinite) && (k === 0 || b.t === bars[k - 1].t + RULE.barMs));
    return whole ? book : null;
  } catch {
    return null;
  }
}
