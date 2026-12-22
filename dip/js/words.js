// Every sentence and number of the page that depends on the state of a coin.
import { hhmm, minutes, num, pct } from "../../js/format.js";
import { duration, price, signed } from "../../trend/js/words.js";
import { RULE, netOf } from "./rule.js";

/** A signal can be taken for two candles, and a trade that has ended is named for half an hour. */
export const FRESH_MS = 2 * RULE.barMs, ENDED_MS = 6 * RULE.barMs;
/** From a fall of 6% on the page says that a dip may come. It is only a warning and decides nothing. */
export const NEAR = 0.06;

/** Can the open trade still be entered? Not when it has reached an end, nor when the selling place is as close as the rule itself refuses. */
export const isOpenTo = ({ state: { position }, touched, price: last }, now) => position !== null && touched === null && now - position.time < FRESH_MS && position.goal > last * (1 + RULE.least);

export function signal({ coin, price: last, state: { position: p } }, now) {
  return {
    coin, text: `En dip ${price(p.low)}. Girmek için ${minutes(p.time + FRESH_MS - now)} kaldı.`,
    rows: [["Giriş", price(p.entry)], ["Şu an", price(last)], ["Satış yeri", price(p.goal)], ["Satışta kazanç", signed(netOf({ entry: last }, p.goal))], ["Stop", price(p.stop)], ["Stopta zarar", signed(netOf({ entry: last }, p.stop), 1)], ["En geç kapat", hhmm(p.lastTime)], ["Düşüş", pct(p.fall * 100, 1)]],
  };
}

const ENDS = { goal: "satış yerine geldi", stop: "stop oldu", time: "süresi doldu" };

/** How the last trade of a coin ended, or ends right now: { trade, at, how, price }, or null while it runs. The end of its time hangs on the clock, so it also stands when the line is lost. */
export function endOf({ touched, state: { position, trades } }, now) {
  if (!position) { const last = trades.at(-1); return last ? { trade: last, at: last.exitTime, how: last.how, price: last.exit } : null; }
  if (touched !== null) return { trade: position, at: now, how: touched >= position.goal ? "goal" : "stop", price: touched };
  return now >= position.lastTime ? { trade: position, at: position.lastTime, how: "time", price: null } : null;
}

/** What somebody who took the trade has to know. Null when there is nothing left to say. */
export function reminder(track, now, old) {
  const { coin, price: last, state: { position } } = track, end = endOf(track, now);
  if (end) return now - end.at >= ENDED_MS ? null : `${coin} ${ENDS[end.how]}${end.price === null ? "" : `, ${price(end.price)}`}. Hâlâ açıksa şimdi kapat.${end.price === null ? "" : ` Sonuç ${signed(netOf(end.trade, end.price))}.`}`;
  return position ? `${coin} açık. Satış yeri ${price(position.goal)}, stop ${price(position.stop)}. En geç ${hhmm(position.lastTime)} saatinde kapat, ${duration(position.lastTime - now)} kaldı. ${old ? "Fiyat eski." : `Şu an ${signed(netOf(position, last))}.`}` : null;
}

/** The big word and the sentence under it. `behind` coins have no fresh data. */
export function headline({ fresh, signals, behind }) {
  const missing = behind ? ` ${behind} coin daha yükleniyor.` : "", near = fresh.filter((t) => !t.state.position && t.fall >= NEAR).sort((a, b) => b.fall - a.fall);
  if (!fresh.length) return { word: "BEKLE", tone: "mut", text: "Veri eski. Bağlantı gelene kadar bu sayfaya göre işlem yapma." };
  if (signals.length) return { word: "", tone: "mut", text: `${signals.length} yeni sinyal var.${missing}` };
  if (near.length) return { word: "HAZIRLAN", tone: "amb", text: `${near.slice(0, 5).map((t) => `${t.coin} ${pct(t.fall * 100, 1)}`).join(", ")} düştü. Dip belli olursa sinyal gelir. Daha girme.${missing}` };
  return { word: "BEKLE", tone: "mut", text: `Yeni sinyal yok.${missing}` };
}

/** A coin of the list: its fall, its RSI, and its trade when one is open. */
export function line({ price: last, fall, rsi, state: { position } }) {
  return {
    fall: pct(fall * 100, 1), tone: fall >= NEAR ? "amb" : "mut", rsi: num(rsi),
    detail: position ? [`LONG ${signed(netOf(position, last))}`, `satış ${price(position.goal)}`, `stop ${price(position.stop)}`] : [],
  };
}
