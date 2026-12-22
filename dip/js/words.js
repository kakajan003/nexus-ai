// Every sentence and number of the page that depends on the state of a coin.
import { hhmm, minutes, num, pct } from "../../js/format.js";
import { duration, price, signed } from "../../trend/js/words.js";
import { RULE, netOf } from "./rule.js";

/** A signal can be taken for two candles, and a trade that has ended is named for half an hour. */
export const FRESH_MS = 2 * RULE.barMs, ENDED_MS = 6 * RULE.barMs;
/** From a fall of 6% on, or of 3% where positions were wiped out, the page says that a dip may come. It is only a warning and decides nothing. */
const NEAR = 0.06, WIPED_NEAR = 0.03, isWiped = (wipe) => wipe !== null && wipe >= RULE.wiped;
const isNear = ({ fall, wipe }) => fall >= (isWiped(wipe) ? WIPED_NEAR : NEAR);
/** What the open interest did within the hour. It is never above the highest value it is compared with. */
export const gone = (wipe) => (wipe === null ? "–" : `${wipe >= 0.0005 ? "−" : ""}${pct(wipe * 100, 1)}`);

/** Can the open trade still be entered? Not when it has reached an end, nor when the selling place is as close as the rule itself refuses. */
export const isOpenTo = ({ state: { position }, touched, price: last }, now) => position !== null && touched === null && now - position.time < FRESH_MS && position.goal > last * (1 + RULE.least);

export function signal({ coin, price: last, state: { position: p } }, now) {
  const zone = p.wipe === null ? "Likidasyon verisi yok." : p.wiped ? "Likidasyon bölgesi: evet." : "Likidasyon bölgesi: hayır, sert düşüş.";
  return {
    coin, text: `En dip ${price(p.low)}. ${zone} Girmek için ${minutes(p.time + FRESH_MS - now)} kaldı.`,
    rows: [["Giriş", price(p.entry)], ["Şu an", price(last)], ["Satış yeri", price(p.goal)], ["Satışta kazanç", signed(netOf({ entry: last }, p.goal))], ["Stop", price(p.stop)], ["Stopta zarar", signed(netOf({ entry: last }, p.stop), 1)], ["En geç kapat", hhmm(p.lastTime)], ["Düşüş", pct(p.fall * 100, 1)], ["Açık pozisyon, 1 saatte", gone(p.wipe)]],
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
  const missing = behind ? ` ${behind} coin daha yükleniyor.` : "", near = fresh.filter((t) => !t.state.position && isNear(t)).sort((a, b) => b.fall - a.fall);
  if (!fresh.length) return { word: "BEKLE", tone: "mut", text: "Veri eski. Bağlantı gelene kadar bu sayfaya göre işlem yapma." };
  if (signals.length) return { word: "", tone: "mut", text: `${signals.length} yeni sinyal var.${missing}` };
  if (near.length) return { word: "HAZIRLAN", tone: "amb", text: `${near.slice(0, 5).map((t) => `${t.coin} ${pct(t.fall * 100, 1)}${isWiped(t.wipe) ? " (likidasyon var)" : ""}`).join(", ")} düştü. Dip belli olursa sinyal gelir. Daha girme.${missing}` };
  return { word: "BEKLE", tone: "mut", text: `Yeni sinyal yok.${missing}` };
}

/** The line about the open interest: `rows` are the times of the last row of each coin, null for a coin without one. */
export function source(rows, now) {
  const known = rows.filter((t) => t !== null), old = known.filter((t) => now - t > 3 * RULE.barMs).length + rows.length - known.length;
  if (!known.length) return "Likidasyon verisi okunamıyor. Sayfa şimdilik yalnızca %8 ve üstü düşüşlere bakıyor.";
  return `Likidasyon verisi: Binance, son ${hhmm(Math.max(...known))}.${old ? ` ${old} coinde veri eksik.` : ""}`;
}

/** A coin of the list: its fall, its RSI, its open interest, and its trade when one is open. */
export function line({ price: last, fall, rsi, wipe, state: { position } }) {
  return {
    fall: pct(fall * 100, 1), tone: isNear({ fall, wipe }) ? "amb" : "mut", rsi: num(rsi), wipe: gone(wipe), wipeTone: isWiped(wipe) ? "amb" : "mut",
    detail: position ? [`LONG ${signed(netOf(position, last))}`, `satış ${price(position.goal)}`, `stop ${price(position.stop)}`] : [],
  };
}
