// Every sentence of the page that depends on the state of the rule.
import { hhmm, num, pct, shortDay } from "../../js/format.js";
import { RULE, closed, fillOf, netOf, stopBar } from "./rule.js";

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

/** The book as it stands this second: a target that the open candle has touched counts at once. */
export function settle(book, forming) {
  const { position } = book.state, filled = position && forming ? fillOf(position, forming) : null;
  if (filled === null) return { trades: book.trades, position };
  const worst = Math.min(position.worst, position.side === "LONG" ? forming.l / position.entry - 1 : 1 - forming.h / position.entry);
  return { trades: [...book.trades, closed({ ...position, worst }, forming, filled)], position: null };
}

const pools = ({ above, below }) => `üstte ${above}, altta ${below}`;
const agrees = (side, { above, below }) => (side === "LONG" ? above > below : below > above);

/** What the big card says: { word, tone, lead, text, rows, fresh }. */
export function decision({ book, forming, now, stale, liquidity }) {
  const { position, up, down, pivotHigh, pivotLow } = book.state;
  if (position) {
    const last = forming ?? book.state.bars.at(-1), age = now - closeOf(position.time), fresh = !stale && age < FRESH_MS;
    const done = settle(book, forming), left = Math.abs(position.target / last.c - 1);
    if (!done.position) {
      const trade = done.trades.at(-1);
      return {
        word: "KAPANDI", tone: "up", fresh: false, lead: "Hedefe değdi.", text: "İşlem kapandı. Yeni sinyal için bu mumun kapanması beklenir.",
        rows: [["Giriş", price(trade.entry)], ["Hedef", price(trade.target)], ["Net", signed(trade.net)], ["Yön", trade.side]],
      };
    }
    const text = fresh ? "İki mum tamam, likidite yönü de uydu. Kural bu fiyattan girdi." : "Giriş anı geçti. Şimdi girersen bu, denenen kural olmaz.";
    return {
      word: position.side, tone: position.side === "LONG" ? "up" : "dn", fresh, lead: fresh ? "Yeni sinyal." : "Açık işlem.", text,
      rows: [
        ["Giriş", price(position.entry)], ["Hedef", price(position.target)],
        ["Hedefe kalan", pct(left * 100, 2)], ["Şu anki kâr/zarar", signed(netOf(position.side, position.entry, last.c))],
        ["En kötü an", signed(position.worst)], ["Geçen mum", `${Math.min(RULE.limit, Math.max(0, Math.floor(age / RULE.barMs)))} / ${RULE.limit}`],
        ["Likidite, girişte", pools(position)], ["Değmezse stop", when(closeOf(stopBar(position)))],
      ],
    };
  }
  const setup = up ? "LONG" : down ? "SHORT" : null;
  const rows = [
    ["Yukarı kırılım seviyesi", price(pivotHigh)], ["Aşağı kırılım seviyesi", price(pivotLow)],
    ["Likidite, şu an", liquidity ? pools(liquidity) : "–"], ["Süzgeç yönü", liquidity?.vote > 0 ? "LONG" : liquidity?.vote < 0 ? "SHORT" : "Hiçbiri"],
  ];
  const ended = book.trades.at(-1), news = ended && ended.exitTime === book.state.bars.at(-1)?.t;
  const note = news ? `Son işlem ${ended.hit ? "hedefe değdi" : `${RULE.limit} mumda stop oldu`}: ${signed(ended.net)}. ` : "";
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
