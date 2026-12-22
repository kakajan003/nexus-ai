import { CANDLE_MS, LIVE, RULE as R, STRENGTH } from "./config.js";
import { hhmm, hhmmss, minutes, money, num, odds, pct } from "./format.js";
import { LABELS } from "./signals.js";

const REASONS = {
  ext: "mum seviyeyi az geçti", volRatio: "oynaklık yüksek", net: "oylar aynı yönde değil", run: "önceden itme yok",
};
const reasons = (conditions) => Object.keys(REASONS).filter((k) => !conditions[k]).map((k) => REASONS[k]).join(", ");

export const STALE = "Bağlantı koptu, tahmin durduruldu. Veri tazelenene kadar yön gösterilmez.";
const UNCONFIRMED = "Mum kapanışı doğrulanamadı";
const RESULTS = {
  won: "Tahmin doğru çıktı.", lost: "Tahmin yanlış çıktı.", tie: "Berabere, para iade.",
  unresolved: "Sonuç alınamadı, o anın verisi yok.",
};

/** `lead` is the coloured beginning of the text. */
const sentence = (text, tone = "", lead = text) => ({ text, tone, lead });

function provisionalResult({ evaluation, strength, candle, levels }) {
  if (evaluation.valid) return `${evaluation.side}, 5/5 şart, ${LABELS[strength?.strong ?? false]}`;
  if (evaluation.side) return `BEKLE, ${reasons(evaluation.conditions)}`;
  const opened = candle.o > levels.up || candle.o < levels.down;
  return opened ? "BEKLE, mum zaten seviyenin ötesinde açıldı" : "BEKLE";
}

function levelText(view, push) {
  const { coin, horizon, odds: chance, provisional: { levels } } = view;
  const upper = push > 0, a = upper ? chance.up : chance.down;
  return `5 dakikalık mum ${money(coin, upper ? levels.up : levels.down)} ${upper ? "üstünde" : "altında"} kapanırsa ve şartlar tutarsa `
    + `${upper ? "SHORT" : "LONG"}. ${horizon} dakika içinde kırılma ihtimali ${odds(a.close)}, geçerli sinyal ihtimali ${odds(a.valid)}.`;
}

/** What the current part of the entry window is called. */
function zoneText({ zone, record, horizon }) {
  const last = record.h[horizon].zones.length - 1;
  const name = zone.k === 0 ? "En iyi an." : zone.k === last ? "Son dakikalar." : "Hâlâ açık.";
  return `${name} Olasılık ${pct(zone.prob)}.`;
}

const eventText = (event) => `Haber saati: ${event.title}, ${hhmm(event.timeMs)}.`;

/** The sentence under the big word. */
export function why(view) {
  const { state, record, horizon, coin } = view;
  switch (state) {
    case "LOADING": return sentence(`Geçmiş mumlar yükleniyor, ${view.progress}/${LIVE.historyCandles}`);
    case "STALE": return sentence(view.unconfirmed ? UNCONFIRMED : STALE);
    case "ARMED": return sentence(`Hazırlan. Mum ${Math.ceil(view.toClose / 1000)} saniye sonra böyle kapanırsa ${view.side}, etiketi ${LABELS[view.strong]}. Kapanmadan girme.`, "amb");
    case "EVENT": return sentence(`${eventText(record.gated)} Sinyal vardı ama açılmaz.`, "amb");
    case "WAIT":
      if (view.closing) return sentence("Mum kapandı, doğrulanıyor.");
      if (view.event) return sentence(`${eventText(view.event)} Yarım saat öncesinde ve sonrasında sinyal açılmaz.`, "amb");
      if (view.skipped) return sentence(UNCONFIRMED);
      if (view.failedBreak) return sentence(`Kırılım oldu ama şart tutmadı: ${reasons(view.failedBreak.conditions)}.`);
      if (view.beyond) return sentence(`Fiyat seviyenin ötesinde. Mum böyle kapanırsa: ${provisionalResult(view.provisional)}.`);
      return sentence(levelText(view, view.near));
    default:
  }
  if (view.gated) {
    return sentence(`Kırılım var ama ${pct(record.payout)} kazanç oranında başabaş ${pct(record.breakEven, 1)}. Olasılık bunu geçmiyor.`);
  }
  if (state === "RESULT") {
    const { result, entry, exit, resolvedBy } = record.h[horizon], broken = view.stale ? ` ${STALE}` : "";
    if (!result) return sentence(`Süre doldu, sonuç bekleniyor.${broken}`);
    const index = resolvedBy === "mexc-live" ? "Endeks" : "OKX endeksi";
    const prices = exit === null ? "" : ` ${index} ${money(coin, entry)} iken ${money(coin, exit)} oldu.`;
    return sentence(RESULTS[result] + prices + broken, { won: "up", lost: "dn" }[result], RESULTS[result]);
  }
  if (view.stale) return sentence(STALE, "amb");
  if (state === "LATE") {
    const [other] = view.stillOpen;
    return sentence(other ? `${horizon} dakika için geç, ${other} dakika hâlâ açık.` : "Giriş süresi doldu, yeni işlem açma.", "amb");
  }
  const lead = zoneText(view);
  return sentence(`${lead} Fiyat 4 saatlik ${record.side === "SHORT" ? "tepenin üstünde" : "dibin altında"} kapandı ve şartların hepsi tuttu. Geri dönüş bekleniyor.`, "vio", lead);
}

/** The likelier side while there is no signal. Never coloured, never counted. */
export function tendencyLine({ tendency }) {
  return tendency ? `Eğilim ${tendency.side}, ${pct(tendency.prob)} (${tendency.word})` : "";
}

/** What the percentage on the card means right now. */
export function probLabel(view) {
  if (view.state === "SIGNAL" && !view.gated) return "Şimdi girersen olasılık";
  if (view.gated) return "Olasılık, başabaşın altında";
  if (view.record && view.prob !== null) return "Sinyal anındaki olasılık";
  if (view.state === "ARMED") return "Sinyal gelirse olasılık";
  return view.state === "WAIT" && view.tendency ? "Eğilim, sinyal değil" : "Olasılık";
}

/** The countdown block: { label, value, fill, tone, zones } or null. */
export function countdown(view) {
  const { state, record, horizon, now, coin } = view;
  if (state === "WAIT" || state === "ARMED") return { label: "Mum kapanışına", value: minutes(CANDLE_MS - now % CANDLE_MS) };
  if (!record || state === "EVENT" || view.gated || view.stale) return null;
  const target = record.h[horizon];
  if (state === "RESULT") return target.exit === null ? null : { label: "Fark", value: money(coin, target.exit - target.entry) };
  if (state === "SIGNAL") {
    const { zones } = target, end = zones.at(-1).end, age = now - record.closeTime;
    return {
      label: "Giriş için kalan", value: minutes(end - age), tone: view.zone.k === zones.length - 1 && zones.length > 1 ? "amb" : "vio",
      zones: zones.map((z, k) => ({ share: z.end - (zones[k - 1]?.end ?? 0), prob: z.prob, on: k === view.zone.k })), at: age / end,
    };
  }
  if (state === "LATE") {
    const left = target.exitTime - now;
    return { label: "Sonuca kalan", value: minutes(left), fill: 1 - left / (horizon * 60000), tone: "mut" };
  }
  return null;
}

/** The small last line of a card. */
export function footline(view) {
  const { state, record, horizon, coin } = view;
  if (state === "EVENT") return "Haber anında fiyat iki yöne de sert vurabilir. Bu sinyal karnede ayrı sayılır.";
  if (view.gated) return "Kazanç oranını MEXC ekranından bakıp ayarlardan değiştirebilirsin.";
  if (record) {
    const others = view.others ? `\n${view.others} açık tahmin daha` : "";
    return `Sinyal ${hhmmss(record.lockedAt)}’te kilitlendi. ${record.src?.startsWith("okx") ? "Giriş OKX endeksi" : "Giriş endeksi"} ${money(coin, record.p0)}, bitiş ${hhmm(record.h[horizon].exitTime)}${others}`;
  }
  if (state === "STALE" && !view.unconfirmed) return view.heardAt ? `Son veri ${hhmmss(view.heardAt)}, yeniden bağlanılıyor` : "Yeniden bağlanılıyor";
  if (state === "WAIT" && view.near && !view.beyond && !view.failedBreak && !view.skipped && !view.event) {
    const { levels } = view.provisional, upper = view.near < 0;
    return `${money(coin, upper ? levels.up : levels.down)} ${upper ? "üstünde" : "altında"} kapanırsa ${upper ? "SHORT" : "LONG"}, ${horizon} dakika içinde kırılma ihtimali ${odds((upper ? view.odds.up : view.odds.down).close)}.`;
  }
  return "";
}

const VOTERS = { vRsi: "RSI", vBoll: "Bollinger", vVwap: "VWAP", vRange: "24 saat aralığı", vVol: "yüksek hacim" };

function strengthRow(strength, broke) {
  const score = strength?.score ?? null, strong = strength?.strong ?? false;
  return {
    name: "Güç etiketi", out: score === null ? "–" : broke ? LABELS[strong].toLocaleUpperCase("tr-TR") : "NÖTR",
    fill: Math.max(0, score ?? 0) / 8 * 100, mark: STRENGTH.strongFrom / 8 * 100,
    text: score === null ? "Bu sinyal etiketten önce kaydedildi."
      : `Bot_bot’un 8 oyu itme yönünde ${num(score)} puan veriyor. ${STRENGTH.strongFrom} ve üstü Güçlü: hareket iyice gerilmiş, geri dönüş daha sık. Sinyali açmaz, olasılığı seçer.`,
  };
}

/** The numbers behind the decision: the locked record's, otherwise those of the nearer level right now. */
export function analysis(view) {
  const { record, provisional } = view;
  if (!record && (!provisional || view.state === "STALE" || view.state === "LOADING")) return null;
  const m = record
    ? { ...record.inputs, broke: true, push: record.side === "SHORT" ? 1 : -1, conditions: { ext: true, volRatio: true, net: true, run: true } }
    : { ...provisional.toward, volRatio: provisional.toward.values.volRatio, strength: provisional.strength };
  const side = m.push > 0 ? "SHORT" : "LONG", level = m.push > 0 ? "tepe" : "dip";
  const extOk = m.broke && m.conditions.ext;
  const agree = Object.keys(VOTERS).filter((k) => m.votes[k] === -m.push);
  const moved = m.push > 0 ? "yukarı" : "aşağı";
  return {
    rows: [
      {
        name: "Piyasa yapısı", out: extOk ? side : "NÖTR", fill: m.broke ? m.ext * 100 : 0, mark: R.minExt * 100,
        text: m.broke ? `4 saatlik ${level} kırıldı, normal mum boyunun ${num(m.ext, 2)} katı ötesinde ${record ? "kapandı" : "duruyor"}.`
          : `4 saatlik ${level} henüz kapanışla kırılmadı.`,
      },
      {
        name: "Teknik analiz", out: m.conditions.net ? side : "NÖTR", fill: agree.length * 20, mark: 20,
        text: `5 oylamacıdan ${agree.length} tanesi ${side}${agree.length ? `: ${agree.map((k) => VOTERS[k]).join(", ")}` : ""}.`,
      },
      {
        name: "Hacim ve itme", out: m.conditions.run ? side : "NÖTR", fill: m.run / R.runWindow * 100, mark: R.minRun / R.runWindow * 100,
        text: `${record ? "Kırılımdan önceki" : "Son"} 3 mumun ${m.run} tanesi ${moved} itti.`,
      },
      {
        name: "İstatistik", out: m.conditions.volRatio ? "UYGUN" : "YÜKSEK", fill: m.volRatio / 2.4 * 100, mark: R.maxVolRatio / 2.4 * 100,
        text: `Oynaklık normalin ${num(m.volRatio, 2)} katı, sınır ${num(R.maxVolRatio, 1)}.`,
      },
      strengthRow(m.strength, m.broke),
    ],
    checks: [
      ["Mum 4 saatlik seviyenin belirgin ötesinde kapandı", extOk && Boolean(record)],
      ["Oylamacıların neti aynı yönde", m.conditions.net],
      ["Kırılımdan önce itme yığıldı", m.conditions.run],
      ["Oynaklık sınırın altında", m.conditions.volRatio],
      ["Veri taze, kaynaklar bağlı", !view.stale],
    ],
  };
}
