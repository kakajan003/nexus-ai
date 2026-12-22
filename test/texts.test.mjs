import test from "node:test";
import assert from "node:assert/strict";
import { toQuarters } from "../js/chart.js";
import { hhmm, longDay, minutes, money, odds, pct } from "../js/format.js";
import { analysis, countdown, footline, probLabel, tendencyLine, why } from "../js/texts.js";

const CLOSE = 1797909300000, MIN = 60000;
const levels = { up: 45643.1, down: 44786.2, atr: 100 };
const ok = { ext: true, volRatio: true, net: true, run: true };
const idle = (more) => ({
  coin: "BTC", horizon: 10, now: CLOSE + 100000, state: "WAIT", record: null, near: 1, beyond: 0, others: 0,
  gated: false, zone: null, event: null, stillOpen: [], strong: null, prob: 53, tendency: { side: "SHORT", prob: 53, word: "çok zayıf" },
  odds: { up: { close: 36, valid: 16 }, down: { close: 0, valid: 0 } }, provisional: { levels, candle: { o: 45000 }, evaluation: { side: null } }, ...more,
});
const ZONES = [{ end: 60000, prob: 57 }, { end: 120000, prob: 55 }];
const record = (side = "SHORT", ten = {}) => ({
  side, lockedAt: CLOSE + 400, closeTime: CLOSE, src: "mexc", p0: 45719.3, entry: { mexc: 45719.3, okx: 45720 }, payout: 70, breakEven: 58.8235,
  gated: null, h: { 10: { zones: ZONES, exitTime: CLOSE + 10 * MIN, entry: null, exit: null, result: null, resolvedBy: null, ...ten } },
});
const open = (state, more = {}, ten, side) => idle({ state, record: record(side, ten), now: CLOSE + 20000, tendency: null, zone: { ...ZONES[0], k: 0 }, ...more });
const says = (view, text) => assert.equal(why(view).text, text);

test("the sentences of SPEC.md 7.1, word for word", () => {
  says(idle({ state: "LOADING", progress: 700 }), "Geçmiş mumlar yükleniyor, 700/1800");
  says(idle({ state: "LOADING", progress: 1800 }), "Geçmiş mumlar yükleniyor, 1800/1800");
  says(idle({ state: "STALE" }), "Bağlantı koptu, tahmin durduruldu. Veri tazelenene kadar yön gösterilmez.");
  says(idle(), "5 dakikalık mum 45.643,1 üstünde kapanırsa ve şartlar tutarsa SHORT. 10 dakika içinde kırılma ihtimali %36, geçerli sinyal ihtimali %16.");
  says(idle({ near: -1 }), "5 dakikalık mum 44.786,2 altında kapanırsa ve şartlar tutarsa LONG. 10 dakika içinde kırılma ihtimali %1’den az, geçerli sinyal ihtimali %1’den az.");
  const beyond = (evaluation) => idle({ beyond: 1, provisional: { levels, candle: { o: 45600 }, evaluation } });
  says(beyond({ side: "SHORT", valid: true }), "Fiyat seviyenin ötesinde. Mum böyle kapanırsa: SHORT, 5/5 şart, Normal.");
  says(beyond({ side: "SHORT", valid: false, conditions: { ...ok, volRatio: false } }), "Fiyat seviyenin ötesinde. Mum böyle kapanırsa: BEKLE, oynaklık yüksek.");
  says(idle({ state: "ARMED", toClose: 42300, side: "SHORT", strong: true }), "Hazırlan. Mum 43 saniye sonra böyle kapanırsa SHORT, etiketi Güçlü. Kapanmadan girme.");
  says(idle({ failedBreak: { conditions: { ...ok, ext: false } } }), "Kırılım oldu ama şart tutmadı: mum seviyeyi az geçti.");
  says(idle({ failedBreak: { conditions: { ...ok, net: false, run: false } } }), "Kırılım oldu ama şart tutmadı: oylar aynı yönde değil, önceden itme yok.");
  says(open("SIGNAL"), "En iyi an. Olasılık %57. Fiyat 4 saatlik tepenin üstünde kapandı ve şartların hepsi tuttu. Geri dönüş bekleniyor.");
  says(open("SIGNAL", { zone: { ...ZONES[1], k: 1 } }, {}, "LONG"), "Son dakikalar. Olasılık %55. Fiyat 4 saatlik dibin altında kapandı ve şartların hepsi tuttu. Geri dönüş bekleniyor.");
  const three = { zones: [ZONES[0], { end: 180000, prob: 56 }, { end: 300000, prob: 54 }] };
  assert.match(why(open("SIGNAL", { zone: { prob: 56, k: 1 } }, three)).text, /^Hâlâ açık\. Olasılık %56\./);
  says(open("LATE"), "Giriş süresi doldu, yeni işlem açma.");
  says(open("LATE", { stillOpen: [30, 60] }), "10 dakika için geç, 30 dakika hâlâ açık.");
  const event = { title: "ABD enflasyonu (TÜFE)", timeMs: Date.UTC(2027, 0, 13, 13, 30) };
  says(open("EVENT", { record: { ...record(), gated: event } }), "Haber saati: ABD enflasyonu (TÜFE), 18:30. Sinyal vardı ama açılmaz.");
  says(idle({ event }), "Haber saati: ABD enflasyonu (TÜFE), 18:30. Yarım saat öncesinde ve sonrasında sinyal açılmaz.");
  assert.equal(footline(idle({ event })), "");
  says(open("SIGNAL", { gated: true }), "Kırılım var ama %70 kazanç oranında başabaş %58,8. Olasılık bunu geçmiyor.");
  says(open("RESULT", {}, { entry: 45719.3, exit: 45613.9, result: "won", resolvedBy: "mexc-live" }), "Tahmin doğru çıktı. Endeks 45.719,3 iken 45.613,9 oldu.");
  says(open("RESULT", {}, { entry: 45719.3, exit: 45800, result: "lost", resolvedBy: "mexc-live" }), "Tahmin yanlış çıktı. Endeks 45.719,3 iken 45.800,0 oldu.");
  says(open("RESULT", {}, { entry: 45719.3, exit: 45719.3, result: "tie", resolvedBy: "mexc-live" }), "Berabere, para iade. Endeks 45.719,3 iken 45.719,3 oldu.");
  const lock = `Sinyal ${hhmm(CLOSE)}:00’te kilitlendi. Giriş endeksi 45.719,3, bitiş ${hhmm(CLOSE + 10 * MIN)}`;
  assert.equal(footline(open("SIGNAL")), lock);
  assert.equal(footline(open("LATE", { others: 2 })), `${lock}\n2 açık tahmin daha`);
});

test("a result shows the difference, from the index that settled it", () => {
  const won = { entry: 45719.3, exit: 45613.9, result: "won", resolvedBy: "mexc-live" };
  assert.deepEqual(countdown(open("RESULT", {}, won)), { label: "Fark", value: "-105,4" });
  const okx = { ...won, entry: 45720, resolvedBy: "okx-live" };
  assert.equal(countdown(open("RESULT", {}, okx)).value, "-106,1");
  says(open("RESULT", {}, okx), "Tahmin doğru çıktı. OKX endeksi 45.720,0 iken 45.613,9 oldu.");
  assert.equal(countdown(open("RESULT", {}, { result: "unresolved" })), null);
  const { tone, lead, text } = why(open("RESULT", { stale: true }, won));
  assert.deepEqual([tone, lead], ["up", "Tahmin doğru çıktı."]);
  assert.match(text, /oldu\. Bağlantı koptu, tahmin durduruldu\. Veri tazelenene kadar yön gösterilmez\.$/);
});

test("a dead feed hides the entry countdown", () => {
  assert.equal(countdown(open("SIGNAL")).value, "1:40");
  assert.equal(countdown(open("SIGNAL", { stale: true })), null);
  assert.match(why(open("SIGNAL", { stale: true })).text, /^Bağlantı koptu/);
  assert.equal(footline(idle({ state: "STALE", heardAt: CLOSE })), `Son veri ${hhmm(CLOSE)}:00, yeniden bağlanılıyor`);
  assert.equal(footline(idle({ state: "STALE", heardAt: null })), "Yeniden bağlanılıyor");
  assert.equal(footline(idle({ state: "STALE", unconfirmed: true, heardAt: CLOSE })), "");
});

test("the entry bar shows what every part of the window is worth", () => {
  const first = countdown(open("SIGNAL")), second = countdown(open("SIGNAL", { now: CLOSE + 90000, zone: { ...ZONES[1], k: 1 } }));
  assert.deepEqual(first.zones, [{ share: 60000, prob: 57, on: true }, { share: 60000, prob: 55, on: false }]);
  assert.deepEqual([first.tone, first.at.toFixed(3), second.tone, second.at, second.value], ["vio", "0.167", "amb", 0.75, "0:30"]);
  assert.equal(countdown(open("EVENT")), null);
});

test("the percentage and the tendency are never passed off as a signal", () => {
  assert.equal(tendencyLine(idle()), "Eğilim SHORT, %53 (çok zayıf)");
  assert.equal(tendencyLine(idle({ tendency: null })), "");
  assert.deepEqual([idle(), idle({ state: "ARMED" }), open("SIGNAL"), open("SIGNAL", { gated: true }), open("LATE"), open("EVENT", { prob: null }), idle({ state: "STALE", tendency: null })].map(probLabel), [
    "Eğilim, sinyal değil", "Sinyal gelirse olasılık", "Şimdi girersen olasılık", "Olasılık, başabaşın altında", "Sinyal anındaki olasılık", "Olasılık", "Olasılık"]);
});

test("the label row explains itself, also for a record without a label", () => {
  const inputs = { ext: 0.5, volRatio: 1, votes: { vRsi: -1 }, net: 1, run: 2, strength: { score: 7, strong: true, votes: {} } };
  const row = (strength) => analysis(open("SIGNAL", { record: { ...record(), inputs: { ...inputs, strength } } })).rows.at(-1);
  assert.deepEqual([row(inputs.strength).out, row(inputs.strength).fill, row({ score: 2, strong: false }).out, row(undefined).out], ["GÜÇLÜ", 87.5, "NORMAL", "–"]);
  assert.match(row(inputs.strength).text, /^Bot_bot’un 8 oyu itme yönünde 7 puan veriyor\./);
});

test("Turkish numbers and Ashgabat time", () => {
  assert.deepEqual([money("BTC", 45643.1), money("ETH", 1509.9), money("BTC", null), pct(64), pct(undefined), odds(0)],
    ["45.643,1", "1.509,90", "–", "%64", "–", "%1’den az"]);
  assert.equal(hhmm(Date.UTC(2026, 11, 22, 19, 5)), "00:05");
  assert.equal(longDay(1798032600000), "23 Aralık Çarşamba");
  assert.deepEqual([minutes(61000), minutes(-5)], ["1:01", "0:00"]);
});

test("15-minute candles are aligned to UTC quarters", () => {
  const T = 1797909300000, c = (k, o, h, l, close) => ({ t: T + k * 300000, o, h, l, c: close, v: 1 });
  assert.equal(T % 900000, 0);
  assert.deepEqual(toQuarters([c(-1, 1, 2, 0, 1), c(0, 5, 9, 4, 6), c(1, 6, 7, 3, 7), c(2, 7, 8, 6, 8), c(3, 8, 8, 8, 8)]), [
    { t: T - 900000, o: 1, h: 2, l: 0, c: 1, v: 1 }, { t: T, o: 5, h: 9, l: 3, c: 8, v: 3 }, { t: T + 900000, o: 8, h: 8, l: 8, c: 8, v: 1 },
  ]);
});
