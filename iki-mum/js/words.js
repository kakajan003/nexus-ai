// Every sentence of the page that depends on the state of the rule.
import { hhmm, num, pct, shortDay } from "../../js/format.js";
import { RULE, adverse, closed, entryOf, fillOf, lastBar, netOf, opened } from "./rule.js";

const FRESH_MS = 120000;
export const price = (x) => num(x, 2);
export const signed = (x, digits = 2) => `${x < 0 ? "−" : x > 0 ? "+" : ""}${pct(Math.abs(x) * 100, digits)}`;
export const when = (t) => `${shortDay(t)} ${hhmm(t)}`;
export const closeOf = (t) => t + RULE.barMs;

export function duration(ms) {
  const minutes = Math.max(0, Math.round(ms / 60000)), days = Math.floor(minutes / 1440), hours = Math.floor(minutes / 60) % 24;
  return days ? `${days} gün ${hours} saat` : hours ? `${hours} saat ${minutes % 60} dk` : `${minutes} dk`;
}

/** Plus or minus dollars. */
export const usd = (x) => { const a = Math.abs(x), digits = a < 100 ? 2 : 0; return `${x < 0 ? "−" : x > 0 ? "+" : ""}${num(a, digits)} $`; };

/** The book as it stands this second: what the open candle has touched counts at once. `missed` is an order whose target was reached without it. */
export function settle(book, forming) {
  const { position, order } = book.state, { trades } = book;
  if (position) {
    const filled = forming ? fillOf(position, forming) : null;
    if (filled === null) return { trades, position, order: null, missed: null };
    return { trades: [...trades, closed({ ...position, worst: Math.min(position.worst, adverse(position, forming)) }, forming, filled)], position: null, order: null, missed: null };
  }
  const entry = order && forming ? entryOf(order, forming) : null;
  if (entry !== null) return { trades, position: opened(order, forming, entry), order: null, missed: null };
  const missed = order && forming && fillOf(order, forming) !== null ? order : null;
  return { trades, position: null, order: missed ? null : order, missed };
}

const pools = ({ above, below }) => `üstte ${above}, altta ${below}`;
const agrees = (side, { above, below }) => (side === "LONG" ? above > below : below > above);
const toneOf = (side) => (side === "LONG" ? "up" : "dn");

function openTrade(position, last, now, stale) {
  const fresh = !stale && now < closeOf(position.time) + FRESH_MS, passed = Math.floor((now - closeOf(position.time)) / RULE.barMs);
  return {
    word: position.side, tone: toneOf(position.side), fresh, lead: fresh ? "Giriş geldi." : "Açık işlem.",
    text: fresh ? `Fiyat ${price(position.level)} seviyesine döndü, kural ${price(position.entry)} fiyatından girdi.` : "Giriş anı geçti. Şimdi girersen bu, denenen kural olmaz.",
    rows: [
      ["Giriş", price(position.entry)], ["Hedef", price(position.target)],
      ["Hedefe kalan", pct(Math.abs(position.target / last.c - 1) * 100, 2)], ["Şu anki kâr/zarar", signed(netOf(position.side, position.entry, last.c))],
      ["En kötü an", signed(position.worst)], ["Geçen mum", `${Math.min(RULE.limit, Math.max(0, passed))} / ${RULE.limit}`],
      ["Likidite, sinyalde", pools(position)], ["Değmezse kapanır", when(closeOf(lastBar(position)))],
    ],
  };
}

function waitingOrder(order, last, now, stale) {
  const fresh = !stale && now - closeOf(order.time) < FRESH_MS, long = order.side === "LONG";
  return {
    word: order.side, tone: "amb", fresh, lead: fresh ? "Yeni sinyal, daha girme." : "Sinyal var, giriş bekleniyor.",
    text: `Fiyat ${price(order.level)} seviyesine ${long ? "inince" : "çıkınca"} gir. Önce hedefe giderse bu sinyal biter.`,
    rows: [
      ["Giriş seviyesi", price(order.level)], ["Hedef", price(order.target)],
      ["Seviyeye kalan", pct(Math.abs(order.level / last.c - 1) * 100, 2)], ["Girişten hedefe", pct(Math.abs(order.target / order.level - 1) * 100, 2)],
      ["Likidite, sinyalde", pools(order)], ["Gelmezse biter", when(closeOf(lastBar(order)))],
    ],
  };
}

/** The news of the last closed bar, or an empty text. */
function newsOf({ state, trades, dropped }) {
  const t = state.bars.at(-1)?.t, trade = trades.at(-1), order = dropped.at(-1);
  if (trade && trade.exitTime === t) return `Son işlem ${trade.hit ? "hedefe değdi" : `${RULE.limit} mumda kapandı`}: ${signed(trade.net)}. `;
  if (order && order.endTime === t) return order.late ? `Son sinyal bitti: fiyat ${RULE.limit} mumda geri gelmedi. ` : "Son sinyal bitti: fiyat geri gelmeden hedefe gitti. ";
  return "";
}

/** What the big card says: { word, tone, lead, text, rows, fresh }. */
export function decision({ book, forming, now, stale, liquidity }) {
  const { up, down, pivotHigh, pivotLow } = book.state, last = forming ?? book.state.bars.at(-1), { trades, position, order, missed } = settle(book, forming);
  if (position) return openTrade(position, last, now, stale);
  if (order) return waitingOrder(order, last, now, stale);
  const next = "Yeni sinyal için bu mumun kapanması beklenir.";
  if (missed) {
    return {
      word: "BEKLE", tone: "mut", fresh: false, lead: "Sinyal bitti.", text: `Fiyat geri gelmeden hedefe gitti, işlem açılmadı. Emrin varsa iptal et. ${next}`,
      rows: [["Giriş seviyesi", price(missed.level)], ["Hedef", price(missed.target)]],
    };
  }
  if (trades.length > book.trades.length) {
    const trade = trades.at(-1);
    return {
      word: "KAPANDI", tone: "up", fresh: false, lead: "Hedefe değdi.", text: `İşlem kapandı. ${next}`,
      rows: [["Giriş", price(trade.entry)], ["Hedef", price(trade.target)], ["Net", signed(trade.net)], ["Yön", trade.side]],
    };
  }
  const setup = up ? "LONG" : down ? "SHORT" : null, note = newsOf(book);
  const rows = [
    ["Yukarı kırılım seviyesi", price(pivotHigh)], ["Aşağı kırılım seviyesi", price(pivotLow)],
    ["Likidite, şu an", liquidity ? pools(liquidity) : "–"], ["Süzgeç yönü", liquidity?.vote > 0 ? "LONG" : liquidity?.vote < 0 ? "SHORT" : "Hiçbiri"],
  ];
  if (book.wait) return { word: "BEKLE", tone: "mut", fresh: false, lead: "", text: `OKX mumlarında boşluk vardı. Kural ${book.wait} mum sonra yeniden başlar.`, rows };
  if (setup) {
    const goal = up ? up.high : down.low;
    return {
      word: "BEKLE", tone: "mut", fresh: false, lead: `1. mum geldi, yön ${setup}.`, rows,
      text: `${note}Bu mum Heikin Ashi olarak ${price(goal)} ${up ? "üstünde" : "altında"} kapanırsa 2. mum da tamam olur. Likidite yönü şu an ${liquidity && agrees(setup, liquidity) ? "uyuyor" : "uymuyor"}. Kapanmadan girme.`,
    };
  }
  return { word: "BEKLE", tone: "mut", fresh: false, lead: "", text: `${note}1. mum bekleniyor. Kapanış seviyelerden birini geçerse başlar.`, rows };
}
