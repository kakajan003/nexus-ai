// Every sentence and number of the page that depends on the state of a coin.
import { hhmm, minutes, num, pct } from "../../js/format.js";
import { price, signed } from "../../trend/js/words.js";
import { RULE, netOf } from "./rule.js";

/** A signal can be taken for five minutes, and a trade that has run out is named for a quarter of an hour. */
export const FRESH_MS = 5 * RULE.barMs, ENDED_MS = 15 * RULE.barMs;
/** From a fall of 2% on the page says that a signal may come. It is only a warning and decides nothing. */
export const NEAR = 0.02;

export const isFresh = ({ time }, now) => now - time < FRESH_MS;

export function signal({ coin, price: last, state: { position } }, now) {
  return {
    coin, text: `Fiyat 15 dakikada ${pct(-position.move * 100, 1)} düştü. Girmek için ${minutes(position.time + FRESH_MS - now)} kaldı.`,
    rows: [["Sinyal fiyatı", price(position.entry)], ["Şu an", price(last)], ["Kapatma saati", hhmm(position.exitTime)], ["Kapatmaya kalan", minutes(position.exitTime - now)]],
  };
}

/** What somebody who took the trade has to know. It hangs on the clock, so it also stands when the line is lost. Null when there is nothing left to say. */
export function reminder({ coin, price: last, state: { position, trades } }, now, old) {
  const ended = position ? null : trades.at(-1), trade = position ?? ended;
  if (!trade || now - trade.exitTime >= ENDED_MS) return null;
  if (now >= trade.exitTime) return `${coin} süresi doldu, ${hhmm(trade.exitTime)}. Hâlâ açıksa şimdi kapat.${ended ? ` Sonuç ${signed(netOf(ended, ended.exit))}.` : ""}`;
  return `${coin} açık, ${hhmm(trade.exitTime)} saatinde kapat. Kalan ${minutes(trade.exitTime - now)}, ${old ? "fiyat eski" : `şu an ${signed(netOf(trade, last))}`}.`;
}

/** The big word and the sentence under it. `behind` coins have no fresh data. */
export function headline({ fresh, signals, behind }) {
  const missing = behind ? ` ${behind} coin daha yükleniyor.` : "", near = fresh.filter((t) => !t.state.position && t.move <= -NEAR).sort((a, b) => a.move - b.move);
  if (!fresh.length) return { word: "BEKLE", tone: "mut", text: "Veri eski. Bağlantı gelene kadar bu sayfaya göre işlem yapma." };
  if (signals.length) return { word: "", tone: "mut", text: `${signals.length} yeni sinyal var.${missing}` };
  if (near.length) return { word: "HAZIRLAN", tone: "amb", text: `${near.map((t) => `${t.coin} ${pct(-t.move * 100, 1)}`).join(", ")} düştü. ${near[0].move <= -RULE.fall ? "Bu dakika böyle kapanırsa sinyal gelir." : `Düşüş ${pct(RULE.fall * 100)} olursa sinyal gelir.`} Daha girme.${missing}` };
  return { word: "BEKLE", tone: "mut", text: `Şu an sert düşüş yok.${missing}` };
}

/** A coin of the list. */
export function line({ price: last, move, trigger, state: { position } }, now) {
  if (position) {
    const net = netOf(position, last);
    return { main: "LONG", tone: "up", small: `${num(Math.ceil((position.exitTime - now) / 60000))} dk kaldı`, side: signed(net), sideTone: net < 0 ? "dn" : "up", detail: [`giriş ${price(position.entry)}`, `kapanış ${hhmm(position.exitTime)}`] };
  }
  return { main: signed(move), tone: move <= -NEAR ? "amb" : "mut", small: "", side: price(trigger), sideTone: "mut", detail: [] };
}
