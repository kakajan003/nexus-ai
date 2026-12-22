// The words of the "Kim itiyor?" card. Everything here is ours: numbers, and wallet addresses that were checked on arrival.
import { num, pct } from "./format.js";

const signed = (x, digits = 2) => `${x < 0 ? "−" : "+"}${pct(Math.abs(x) * 100, digits)}`;
const dollars = (x) => (x >= 1e6 ? `${num(x / 1e6, 1)} milyon $` : x >= 1e3 ? `${num(x / 1e3)} bin $` : `${num(x)} $`);
const short = (address) => `${address.slice(0, 6)}…${address.slice(-4)}`;
const FIVE = "5 dakika kesintisiz dinlemek gerekir.";

export const OUTCOME = { TRAP: ["Tuzak izi", "amb"], REAL: ["Gerçek itme", "vio"], NONE: ["Belirsiz", "mut"] };

const DETECTOR = {
  liquidation: ["Likidasyon", "65 dakika kesintisiz dinlemek gerekir.", (n) => `Bu itmenin zorla kapattığı işlemler: son 5 dakikada ${dollars(n.now)}, ortalama 5 dakikada ${dollars(n.mean)}.`],
  lonely: ["Tek borsa", FIVE, (n) => `İtme yönünde 5 dakikada OKX ${signed(n.okx)}, diğer borsalar ${signed(n.others)}.`],
  book: ["Büyük emirler", FIVE, (n, out) => (out === "NONE" ? "Fiyatın önünde kaybolan büyük emir yok."
    : `${num(n.price, 1)} seviyesindeki büyük emir ${out === "TRAP" ? "işlem görmeden geri çekildi." : "işlem görerek bitti."}`)],
  fatigue: ["Yorgunluk", FIVE, (n) => `Son dakikada bu yöne ${dollars(n.last)} girdi${n.ratio === null ? "" : `, fiyatı önceki 4 dakikanın ${num(n.ratio, 1)} katı kadar oynattı`}.`],
  position: ["Açık pozisyon", "Bybit’in açık pozisyon geçmişi okunamadı.", (n, out) => `Son 1 saatte ${signed(n.move)}. ${{ TRAP: "Pozisyonlar kapanıyor.", REAL: "Yeni para giriyor.", NONE: "Belirgin değişim yok." }[out]} İki yıllık denemede bu izin faydası görülmedi.`],
  spot: ["Spot piyasa", FIVE, (n) => `Bu yöndeki net alım satım: vadelide ${signed(n.swap, 0)}, spotta ${signed(n.spot, 0)}.`],
  wallet: ["Büyük cüzdan", FIVE, (n, out) => `Hyperliquid’de bu yöndeki paranın ${pct(n.largest * 100)} kadarı tek cüzdandan, ilk beşten ${pct(n.five * 100)}. ${out === "TRAP" ? `Tek elden itme: ${short(n.who)}.` : out === "REAL" ? "Kalabalık." : ""}`],
};
export const GROUPS = [["Likidite", ["liquidation", "lonely"]], ["Emir defteri", ["book"]], ["Türevler", ["fatigue", "position", "spot"]], ["Cüzdan", ["wallet"]]];

/** One line of the card: { name, word, tone, text }. */
export function detectorLine(id, { out, numbers }) {
  const [name, waiting, words] = DETECTOR[id], [word, tone] = numbers ? OUTCOME[out] : ["Bekliyor", "mut"];
  return { name, word, tone, text: numbers ? words(numbers, out).trim() : waiting };
}

export function pushSummary(det, push) {
  const known = Object.values(det).filter((d) => d.numbers), count = (out) => known.filter((d) => d.out === out).length;
  return known.length ? `Son itme ${push > 0 ? "yukarı" : "aşağı"}. ${count("TRAP")} tuzak izi, ${count("REAL")} gerçek itme izi.` : "Dinleniyor. İlk izler 5 dakika sonra gelir.";
}
