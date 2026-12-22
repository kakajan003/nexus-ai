// Every sentence and number of the page that depends on USDT.D and BTC.
import { num, pct } from "../../js/format.js";
import { duration, price, signed, when } from "../../trend/js/words.js";
import { share } from "../../usdtd/js/words.js";
import { RULE, netOf } from "./rule.js";

export const NAME = { 1: "LONG", "-1": "SHORT" };
export const toneOf = (side) => (side > 0 ? "up" : "dn");
export const isNew = ({ time }, now) => now - time < RULE.lateMs;

/** The word of the page, its colour, and what to do. */
export function verdict({ side, turns, pending }, now) {
  const last = turns.at(-1), name = NAME[side], tone = toneOf(side);
  if (!last) return { word: "BEKLE", tone: "mut", why: pending.length ? `Yön ${name}. Ne zaman başladığı aranıyor, o bulunana kadar girme.` : `Yön ${name}. 80 günden önce başladı, yeni sinyali bekle.` };
  if (isNew(last, now)) return { word: name, tone, why: `ETH için ${name} sinyali var. ${duration(last.time + RULE.lateMs - now)} içinde girebilirsin. ${NAME[-side]} açıksa önce onu kapat.` };
  return { word: "TUT", tone, why: `ETH ${name} ${duration(now - last.time)} önce başladı ve sürüyor. Açtıysan tut. Açmadıysan yeni sinyali bekle.` };
}

const btc = (x) => num(x), says = (long) => ({ word: NAME[long ? 1 : -1], tone: toneOf(long ? 1 : -1) });

/** The two needles: [name, now, average, what it says]. */
export const needles = ({ live, means }) => [["USDT.D", share(live.share), share(means.share), says(live.share < means.share)], ["BTC", btc(live.btc), btc(means.btc), says(live.btc > means.btc)]];

/** What is still missing for a turn. Nothing is decided before a 5-minute candle has closed. */
export function missing({ side, live, means }) {
  const other = -side, long = other > 0, need = [];
  if ((live.share < means.share) !== long) need.push(`USDT.D ${share(means.share)} ${long ? "altına inmeli" : "üstüne çıkmalı"}`);
  if ((live.btc > means.btc) !== long) need.push(`BTC ${btc(means.btc)} ${long ? "üstüne çıkmalı" : "altına inmeli"}`);
  if (!need.length) return `5 dakikalık mum böyle kapanırsa ${NAME[other]}’a döner.`;
  return `${NAME[other]}’a dönmesi için ${need.join(", ")}. 5 dakikalık mum orada kapanmalı.`;
}

export function rows({ turns, live }) {
  const last = turns.at(-1);
  if (!last) return [["ETH şimdi", price(live.price)]];
  return [["Sinyal fiyatı", price(last.price)], ["ETH şimdi", price(live.price)], ["Sinyalden beri", signed(netOf({ side: last.side, entry: last.price }, live.price))], ["Güvenlik stopu", price(last.price * (1 - last.side * RULE.stop))], ["Sinyal saati", when(last.time)]];
}
