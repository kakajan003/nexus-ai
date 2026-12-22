import { $, el, put, show, text, tone } from "../../js/dom.js";
import { day, hhmm, num, pct } from "../../js/format.js";
import { beep } from "../../js/sound.js";
import { candles, clockOffset } from "../../trend/js/feed.js";
import { cell, draw, pairs, table } from "../../trend/js/parts.js";
import { soundAndScreen } from "../../trend/js/switches.js";
import { duration, price, signed, usd, when } from "../../trend/js/words.js";
import { at, drawLines } from "./chart.js";
import { Market } from "./market.js";
import { RULE, netOf } from "./rule.js";
import { ended, isNew, preview, rows, share, supplyNote, verdict } from "./words.js";

const POLL_MS = 10000, STALE_MS = 60000, DAY_MS = 86400000, LISTED_MS = 90 * DAY_MS, CHART = 180, STAKE = 100, CAPITAL = 1000;
const live = { market: null, offset: 0, clockKnown: false, busy: false, touched: null };
const now = () => Date.now() + live.offset, ready = () => live.market?.heardAt != null, stale = () => ready() && now() - live.market.heardAt > STALE_MS;
const json = async (file) => { const r = await fetch(file, { cache: "no-cache" }); if (!r.ok) throw new Error(`${file} is missing`); return r.json(); };

async function pull() {
  if (live.busy) return;
  live.busy = true;
  try {
    if (!live.market) {
      const { from, supply } = (await json("arz.json")).at(-1);
      live.market = new Market(supply, { candles });
      text($("supply"), supplyNote(Date.parse(from)));
    }
    if (!live.clockKnown) { live.offset = await clockOffset(); live.clockKnown = true; }
    await live.market.update(now());
    announce();
  } catch { /* The status line tells the age of the data. */ } finally {
    live.busy = false;
    render();
  }
}

/** Four tones for a new LONG, two when it has ended. */
function announce() {
  if (!$("sound").checked) return;
  const { position } = live.market.state, over = ended(live.market, now());
  if (position && isNew(position, now())) beep(`long${position.time}`, 4);
  if (over) beep(`end${over.exitTime}`, 2);
}

function renderNow() {
  const old = stale(), { word, tone: colour, why } = old ? { word: "VERİ ESKİ", tone: "amb", why: "Bağlantı gelene kadar bu sayfaya göre işlem yapma." } : verdict(live.market, now());
  text($("word"), word);
  tone($("word"), `word ${colour}`);
  text($("why"), why);
  show($("preview"), !old);
  text($("preview"), preview(live.market, now()));
  show($("rows"), !old);
  draw($("rows"), rows(live.market), pairs);
}

/** The last 30 days and the open candle. A candle counts as LONG when a trade was open while it formed. */
function points() {
  const { bars, state: { position, trades }, live: open, mean } = live.market, list = [...trades, ...(position ? [position] : [])];
  return [...bars.slice(-CHART), { t: open.t, price: open.price, share: open.share, mean }].map((b) => ({ ...b, value: b.share, side: list.some((x) => b.t >= x.time && !(b.t >= x.exitTime)) ? 1 : 0 }));
}

function renderChart() {
  const list = points(), i = live.touched === null ? null : list.findIndex((p) => p.t === live.touched), p = i === null || i < 0 ? null : list[i];
  put($("cv"), "drawn", JSON.stringify([$("cv").clientWidth, list, p?.t]), () => drawLines($("cv"), list, (v) => pct(v * 100, 2), p ? i : null));
  if (p) text($("tip"), `${when(p.t + RULE.barMs)}: USDT.D ${share(p.share)}, ortalaması ${share(p.mean)}, ETH ${price(p.price)}${p.side ? ", LONG açık" : ""}.`);
}

function renderListed() {
  const list = live.market.state.trades.filter((t) => t.exitTime >= now() - LISTED_MS).map((t) => ({ ...t, net: netOf(t, t.exit) })).reverse();
  const wins = list.filter((t) => t.net > 0), rest = list.filter((t) => t.net <= 0), sum = (l) => l.reduce((a, t) => a + t.net, 0) * STAKE, part = (l) => (l.length ? usd(sum(l) / l.length) : "–");
  draw($("sum"), [["Biten işlem", num(list.length)], ["Kazanan", num(wins.length)], ["Ortalama kazanç", part(wins)], ["Ortalama zarar", part(rest)], ["Toplam", usd(sum(list))], ["1000 dolar", `${num(list.reduce((a, t) => a * (1 + t.net), CAPITAL))} $`]], pairs);
  text($("trades-name"), `İşlemler (${list.length})`);
  draw($("trades"), list, (l) => [table(["Giriş", "Fiyat", "Net"], l.map((t) => [cell(when(t.time)), cell(`${price(t.entry)} → ${price(t.exit)}`, "", duration(t.exitTime - t.time)), cell(signed(t.net), t.net < 0 ? "dn" : "up")]))]);
}

function render() {
  const loaded = ready(), old = stale();
  text($("stat"), old ? `Bağlantı yok, son veri ${hhmm(live.market.heardAt)}` : loaded ? "OKX bağlı" : "Yükleniyor");
  $("dot").style.background = old ? "var(--dn)" : loaded ? "var(--up)" : "var(--amb)";
  if (!loaded) return;
  show($("chart"), true);
  show($("month"), true);
  renderNow();
  renderChart();
  renderListed();
}

function renderTest({ before, after, years, to }) {
  const [last] = years.at(-1), dollars = (x) => `${num(x)} $`;
  $("risk").replaceChildren(el("b", "", "Geçmiş sonuç kazanç sözü değildir. "), `2024’ten beri 100 işlemin ${num(100 - after.wins)} tanesi küçük zararla bitti, üst üste ${num(after.run)} zarar da oldu. Kazancı birkaç büyük yükseliş getirdi: en iyi 3 işlem olmasa 1000 dolar ${num(after.withoutBest)} dolara düşerdi.`);
  show($("risk"), true);
  text($("until"), `${last} yılı ${day(to - 1)} gününe kadar, 2020 yılı Nisan’dan başlar.`);
  $("years").replaceChildren(table(["Yıl", "Bu kural", "ETH alıp bekleseydin"], years.map(([y, worth, hold]) => [cell(String(y)), ...[worth, hold].map((x) => cell(dollars(x), x < CAPITAL ? "dn" : "up"))])));
  $("facts").replaceChildren(...pairs([
    ["1000 dolar", dollars(after.worth)], ["ETH alıp bekleseydin", dollars(after.hold)], ["İşlem", num(after.trades)], ["Kazanan", pct(after.wins)],
    ["Ortalama kazanç", usd(after.gain)], ["Ortalama zarar", usd(after.loss)], ["Paranın en derin düşüşü", pct(after.fall)], ["Üst üste zarar", num(after.run)],
  ]));
  const [, twice, twiceFall] = after.leverage.find(([x]) => x === 2), [, five] = after.leverage.find(([x]) => x === 5), [, ten] = after.leverage.find(([x]) => x === 10);
  text($("late"), `Sinyal 1 gün geçerlidir. 4 saat geç girince 1000 dolar ${num(after.late[4])}, 1 gün geç girince ${num(after.late[24])} dolar oldu. Hemen girince ${num(after.worth)} dolardı.`);
  text($("stop"), `Güvenlik stopu, girişin ${pct(RULE.stop * 100)} altıdır. Borsaya bunu koyabilirsin, denemede sonucu bozmadı: ${num(after.stops[5])} dolar. Girişin %3 altı bozdu: ${num(after.stops[3])} dolar. Stop olursan yeni sinyali bekle.`);
  text($("held"), `İşlemlerin yarısı ${num(after.hours)} saatten kısa sürer. Büyük yükselişler haftalarca sürebilir, en uzunu ${num(Math.max(before.days, after.days))} gündü.`);
  text($("leverage"), `Kaldıraç tehlikelidir. Bütün parayla 2x açılsaydı 1000 dolar ${num(twice)} dolar olurdu ama para yolda ${pct(twiceFall)} erirdi. 5x’te geriye ${num(five)}, 10x’te ${num(ten)} dolar kalırdı.`);
}

text($("version"), RULE.version);
text($("hours"), `Sayfaya şu saatlerden sonra bakman yeterli: ${Array.from({ length: 6 }, (_, i) => hhmm((i + 1) * RULE.barMs)).sort().join(", ")}. Sinyal yalnızca bu saatlerde değişir.`);
soundAndScreen("usdtd");
const touch = (e) => { if (!ready()) return; const list = points(); live.touched = list[at($("cv"), list, e.clientX - $("cv").getBoundingClientRect().left)].t; renderChart(); };
$("cv").addEventListener("pointerdown", touch);
$("cv").addEventListener("pointermove", touch);
document.addEventListener("visibilitychange", () => { if (!document.hidden) { live.clockKnown = false; pull(); } });
json("deneme.json").then(renderTest).then(() => show($("test"), true)).catch(() => {});
setInterval(render, 1000);
setInterval(pull, POLL_MS);
pull();
