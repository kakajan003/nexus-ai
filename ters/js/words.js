// Every sentence and number of the page that depends on the state of ETH.
import { hhmm, minutes, pct } from "../../js/format.js";
import { duration, price, signed, when } from "../../trend/js/words.js";
import { LONG, RULE, goalOf, netOf, stopOf } from "./rule.js";

/** A signal can be taken for half an hour, and a trade that has ended is named for four hours. */
export const FRESH_MS = 30 * RULE.barMs, ENDED_MS = 240 * RULE.barMs;
/** From a move of 5.5% on the page says that a signal may come. It is only a warning and decides nothing. */
const NEAR = 0.055;
export const NAME = { 1: "LONG", [-1]: "SHORT" };
export const toneOf = (side) => (side === LONG ? "up" : "dn");
const LIMIT = pct(RULE.move * 100, 1);

/** The trade that is open, or the one that ended last. The candle that still runs already ends a trade whose goal or stop it has touched. */
export function current({ state: { position, trades }, ahead }, now) {
  if (position && ahead.trades.length) return { over: { ...ahead.trades[0], exitTime: now, running: true } };
  if (position) return { open: position };
  const last = trades.at(-1);
  return last && now - last.exitTime < ENDED_MS ? { over: last } : {};
}
/** Keeps the sign and the number on one line. */
const whole = (x) => x.replace("%", "\u2060%");
export const isFresh = ({ time }, now) => now - time < FRESH_MS;

/** How far ETH is from the lowest or the highest price of two hours, whichever is farther. Rounded down, so that the page never shows 7.3% before it is reached. */
export function moveOf(track) {
  const { high, low } = track.edges(), up = track.price / low - 1, down = 1 - track.price / high, rises = up >= down, size = Math.max(up, down);
  return { rises, size, shown: pct(Math.floor(size * 1000 + 1e-9) / 10, 1) };
}

export function verdict(track, now) {
  const { open, over } = current(track, now), { state: { beyond }, ahead } = track, move = moveOf(track), side = move.rises ? -1 : 1, went = `ETH 2 saatte ${move.shown} ${move.rises ? "yükseldi" : "düştü"}.`;
  if (open && isFresh(open, now)) return { word: NAME[open.side], tone: toneOf(open.side), why: `ETH 2 saatte ${LIMIT} ${open.side === LONG ? "düştü" : "yükseldi"}, işlem ters yönde. Girmek için ${minutes(open.time + FRESH_MS - now)} kaldı. Girince hedefi ve stopu hemen borsaya yaz.` };
  if (open) return { word: "TUT", tone: toneOf(open.side), why: `${NAME[open.side]} ${duration(now - open.time)} önce başladı ve sürüyor. Açtıysan hedefi veya stopu bekle. Açmadıysan artık girme.` };
  if (ahead.position && !track.state.position) return { word: "HAZIRLAN", tone: "amb", why: `Bu dakika böyle kapanırsa ${NAME[ahead.position.side]} sinyali gelir. Daha girme.` };
  if (over) return { word: "KAPAT", tone: "amb", why: `${NAME[over.side]} ${over.running ? "şimdi" : `saat ${hhmm(over.exitTime)} olunca`} ${over.reason === "goal" ? "hedefe ulaştı" : "stop oldu"}: ${whole(signed(netOf(over, over.exit)))}. Hâlâ açıksa kapat. Açık değilse bekle.` };
  if (move.rises ? beyond?.up : beyond?.down) return { word: "BEKLE", tone: "mut", why: `${went} Bu hareketin sinyali geçti. Yenisi için fiyatın önce geri dönmesi gerekir.` };
  if (move.size >= NEAR) return { word: "HAZIRLAN", tone: "amb", why: `${went} ${LIMIT} olursa ${NAME[side]} sinyali gelir. Daha girme.` };
  return { word: "BEKLE", tone: "mut", why: `Şu an işlem yok. ETH 2 saatte ${LIMIT} yükselir veya düşerse sinyal gelir.` };
}

export function rows(track, now) {
  const { open } = current(track, now), { price: last } = track;
  if (!open) {
    const { above, below } = track.edges(), { rises, shown } = moveOf(track);
    return [["ETH şimdi", price(last)], ["2 saatte hareket", `${rises ? "+" : "−"}${shown}`], ["SHORT sinyali", `${price(above)} üstü`], ["LONG sinyali", `${price(below)} altı`]];
  }
  const goal = goalOf(open), stop = stopOf(open), late = { side: open.side, entry: last };
  return [["Giriş", price(open.entry)], ["ETH şimdi", price(last)], ["Hedef", price(goal)], ["Stop", price(stop)],
    ...(isFresh(open, now) ? [["Şimdi girersen hedefte", signed(netOf(late, goal))], ["Şimdi girersen stopta", signed(netOf(late, stop))]] : [["Sinyalden beri", signed(netOf(open, last))]]), ["Sinyal saati", when(open.time)]];
}

/** What a finished trade says in a table: how it ended and after how long. */
export const ending = ({ reason, time, exitTime }) => `${reason === "goal" ? "hedef" : "stop"}, ${duration(exitTime - time)}`;
