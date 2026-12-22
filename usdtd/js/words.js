// Every sentence and number of the page that depends on USDT.D.
import { day, hhmm, num, pct } from "../../js/format.js";
import { duration, price, signed, when } from "../../trend/js/words.js";
import { RULE, netOf } from "./rule.js";

export const share = (x) => pct(x * 100, 3);
export const isNew = ({ time }, now) => now - time < RULE.lateMs;

/** The trade that ended within the last day, unless a new one has begun. */
export function ended({ state: { position, trades } }, now) {
  const last = trades.at(-1);
  return !position && last && now - last.exitTime < RULE.lateMs ? last : null;
}

/** The word of the page, its colour, and what to do. */
export function verdict(market, now) {
  const { state: { position } } = market, over = ended(market, now);
  if (position && isNew(position, now)) return { word: "LONG", tone: "up", why: `ETH için LONG sinyali var. ${duration(position.time + RULE.lateMs - now)} içinde girebilirsin.` };
  if (position) return { word: "TUT", tone: "up", why: `ETH LONG ${duration(now - position.time)} önce başladı ve sürüyor. Açtıysan tut. Açmadıysan yeni sinyali bekle.` };
  if (over) return { word: "KAPAT", tone: "amb", why: `ETH LONG ${when(over.exitTime)} mumunda bitti: ${signed(netOf(over, over.exit))}. Hâlâ açıksa kapat. Açık değilse bekle.` };
  return { word: "BEKLE", tone: "mut", why: "LONG yok. Sinyal için 4 saatlik mum, USDT.D ortalamasının altındayken kapanmalı." };
}

/** What the open candle would do if it closed at this moment. Nothing is decided before its end. */
export function preview({ state: { position }, live, mean }, now) {
  const under = live.share < mean, what = position ? (under ? "LONG sürer" : "LONG biter") : under ? "LONG sinyali gelir" : "sinyal gelmez", end = live.t + RULE.barMs;
  return `Sonraki karar saati ${hhmm(end)}, ${duration(end - now)} kaldı. Fiyatlar böyle kalırsa ${what}.`;
}

export function rows({ state: { position }, live, mean }) {
  const market = [["USDT.D şimdi", share(live.share)], ["Ortalaması", share(mean)], ["ETH şimdi", price(live.price)]], turn = Math.round(live.turn);
  if (!position) return [...market, ["Yaklaşık LONG yeri", `${num(turn)} üstü`]];
  return [...market, ["Yaklaşık çıkış yeri", `${num(turn)} altı`], ["Sinyal fiyatı", price(position.entry)], ["Sinyalden beri", signed(netOf(position, live.price))], ["Güvenlik stopu", price(position.entry * (1 - RULE.stop))], ["Sinyal saati", when(position.time)]];
}

export const supplyNote = (since) => `USDT.D burada 12 büyük coinin OKX fiyatından hesaplanır. Coin ve USDT adetleri ${day(since)} ${new Date(since).getUTCFullYear()} tarihlidir ve sabittir, bu yüzden TradingView’daki sayıdan biraz farklı olabilir. Denemede de adetler yılda bir kez yenilendi.`;
