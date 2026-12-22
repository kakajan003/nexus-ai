// Every sentence and number of the page that depends on the state of a coin.
import { hhmm, num, pct, shortDay } from "../../js/format.js";
import { RULE, netOf } from "./rule.js";

/** As many digits as the size of the price needs. */
export const price = (x) => num(x, x >= 1000 ? 1 : x >= 100 ? 2 : x >= 1 ? 3 : x >= 0.1 ? 4 : 5);
export const signed = (x, digits = 2) => `${x < 0 ? "−" : x > 0 ? "+" : ""}${pct(Math.abs(x) * 100, digits)}`;
export const usd = (x) => { const a = Math.abs(x); return `${x < 0 ? "−" : x > 0 ? "+" : ""}${num(a, a < 100 ? 2 : 0)} $`; };
export const when = (t) => `${shortDay(t)} ${hhmm(t)}`;
export const toneOf = (side) => (side === "LONG" ? "up" : "dn");

export function duration(ms) {
  const minutes = Math.max(0, Math.round(ms / 60000)), days = Math.floor(minutes / 1440), hours = Math.floor(minutes / 60) % 24;
  return days ? `${days} gün ${hours} saat` : hours ? `${hours} saat ${minutes % 60} dk` : `${minutes} dk`;
}

/** The way out of an open trade: it moves with the trend, never the entry. */
export const wayOut = ({ below, above }) => below ?? above;

export const isNew = ({ time }, now) => now - time < RULE.lateMs;

/** What a coin with a signal of the last hours says. */
export function signal({ coin, state: { position }, levels, price: last }, now) {
  const long = position.side === "LONG", out = wayOut(levels);
  return {
    coin, side: position.side,
    text: `${long ? "Yükseliş" : "Düşüş"} trendi başladı. ${duration(position.time + RULE.lateMs - now)} içinde girebilirsin.`,
    rows: [["Sinyal fiyatı", price(position.entry)], ["Şu an", price(last)], ["Stop", price(out)], ["Stop olursa", signed(netOf({ side: position.side, entry: last }, out), 1)], ["Sinyal saati", when(position.time)], ["Hedef", "Yok, trend bitene kadar"]],
  };
}

/** A coin of the list as three pairs of lines. */
export function line({ state: { position }, levels, price: last }, now) {
  if (position) {
    const net = netOf(position, last);
    return { tone: toneOf(position.side), state: position.side, since: isNew(position, now) ? "yeni" : `${duration(now - position.time)} önce`, net: signed(net), bad: net < 0, detail: [`stop ${price(wayOut(levels))}`, `giriş ${price(position.entry)}`] };
  }
  const away = (x) => pct(Math.max(0, Math.abs(x / last - 1) * 100), 1);
  return { tone: "mut", state: "BEKLE", since: "", net: "", bad: false, detail: [`LONG ${price(levels.above)}, ${away(levels.above)}`, `SHORT ${price(levels.below)}, ${away(levels.below)}`] };
}
