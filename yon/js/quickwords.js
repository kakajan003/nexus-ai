// Every sentence and number of the short trades.
import { hhmm, num, pct } from "../../js/format.js";
import { duration, price, signed, when } from "../../trend/js/words.js";
import { QUICK, endOf, goalOf, stopOf } from "./quick.js";
import { RULE, netOf } from "./rule.js";
import { NAME, toneOf } from "./words.js";

const { barMs } = RULE, HOURS = QUICK.hold * barMs / 3600000;
const WAY = { goal: "hedefe ulaştı", stop: "stop oldu", time: `${HOURS} saati doldurdu` };

export const isFresh = ({ time }, now) => now - time < QUICK.lateMs;

/** The trade that is open, or the one that ended in the last four hours. The open candle already ends a trade whose goal or stop it has touched. */
export function current(quick, now) {
  const { open, trades } = quick.state, { end } = quick.ahead(), last = trades.at(-1);
  if (open && end) return { over: { ...open, ...end, exitTime: null } };
  if (open) return { open };
  return last && now - last.exitTime < RULE.lateMs ? { over: last } : {};
}

export function verdict(quick, now) {
  const { open, over } = current(quick, now), { signal } = quick.ahead();
  if (open && isFresh(open, now)) return { word: NAME[open.side], tone: toneOf(open.side), why: `Kısa ${NAME[open.side]} sinyali var. ${duration(open.time + QUICK.lateMs - now)} içinde girebilirsin. Hedefi ve stopu hemen borsaya yaz.` };
  if (open) return { word: "TUT", tone: toneOf(open.side), why: `Kısa ${NAME[open.side]} ${duration(now - open.time)} önce başladı ve sürüyor. Hedef veya stop gelmezse saat ${hhmm(endOf(open))} olunca kapat. Açmadıysan bekle.` };
  if (signal && !quick.state.open) return { word: "HAZIRLAN", tone: "amb", why: `5 dakikalık mum böyle kapanırsa kısa ${NAME[signal]} sinyali gelir. Daha girme.` };
  if (over) return { word: "KAPAT", tone: "amb", why: `Kısa ${NAME[over.side]} ${over.exitTime ? `saat ${hhmm(over.exitTime)} mumunda ` : ""}${WAY[over.reason]}: ${signed(netOf(over, over.exit))}. Hâlâ açıksa kapat. Açık değilse bekle.` };
  return { word: "BEKLE", tone: "mut", why: "Kısa işlem yok. USDT.D 1 saat içinde sert hareket edince sinyal gelir." };
}

/** Rounded down, so that the page never shows the needed size before it is reached. */
const size = (move) => num(Math.floor(Math.abs(move) * 10) / 10, 1);

/** How far USDT.D has moved, and what is missing for a signal. */
export function movement(quick) {
  const { move, side } = quick.ahead(), fell = move < 0, moved = `USDT.D son 1 saatte normalin ${size(move)} katı ${fell ? "düştü" : "yükseldi"}.`;
  if (quick.state.open) return `${moved} Bu işlem bitmeden yenisi başlamaz.`;
  if (Math.abs(move) <= QUICK.times) return `${moved} Ana yön ${NAME[side]} olduğu için ${num(QUICK.times, 1)} katından çok ${side > 0 ? "düşmesi" : "yükselmesi"} gerekir.`;
  return fell === side > 0 ? moved : `${moved} Ama ana yön ${NAME[side]}, bu yüzden sinyal yok.`;
}

export function rows(quick, last, now) {
  const { open } = current(quick, now);
  if (!open) return [];
  return [["Sinyal fiyatı", price(open.entry)], ["ETH şimdi", price(last)], ["Hedef", price(goalOf(open))], ["Stop", price(stopOf(open))], ["Sinyalden beri", signed(netOf(open, last))], ["En geç kapatma", when(endOf(open))]];
}

/** What a finished trade says in a table: how it ended and after how long. */
export const ending = ({ reason, time, exitTime }) => `${{ goal: "hedef", stop: "stop", time: "süre" }[reason]}, ${duration(exitTime - time)}`;

export const rules = [
  `Giriş: USDT.D son 1 saatte normalin ${num(QUICK.times, 1)} katından çok hareket etmeli ve ana yön aynı tarafı göstermeli. Düşerse LONG, yükselirse SHORT. “Normal”, son 24 saatin ortalama hareketidir.`,
  `Hedef girişten ${pct(QUICK.goal * 100)}, stop ${pct(QUICK.stop * 100)} uzaktadır. İkisi de gelmezse işlem ${HOURS} saat sonra kapanır. Ana yön dönse bile kısa işlem bunları bekler.`,
  "Aynı anda tek kısa işlem olur. Yenisi ancak eskisi bitince gelir.",
];
