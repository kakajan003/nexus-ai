import { $, el, put, show, text, tone } from "../../js/dom.js";
import { day, hhmm, num, pct } from "../../js/format.js";
import { beep } from "../../js/sound.js";
import { candles, clockOffset } from "../../trend/js/feed.js";
import { cell, draw, pairs, table } from "../../trend/js/parts.js";
import { soundAndScreen } from "../../trend/js/switches.js";
import { duration, price, signed, usd, when } from "../../trend/js/words.js";
import { at, drawLines } from "../../usdtd/js/chart.js";
import { share, supplyNote } from "../../usdtd/js/words.js";
import { LISTED_MS, Market } from "./market.js";
import { RULE, netOf, tradesOf } from "./rule.js";
import { NAME, isNew, missing, needles, rows, toneOf, verdict } from "./words.js";

const POLL_MS = 10000, STALE_MS = 60000, DAY_MS = 86400000, CHART = 180, STAKE = 100, CAPITAL = 1000;
const LINES = [["share", "share", (v) => pct(v * 100, 2)], ["btc", "btc", (v) => num(v)]];
const live = { market: null, offset: 0, clockKnown: false, busy: false, touched: null };
const now = () => Date.now() + live.offset, ready = () => live.market?.heardAt != null, stale = () => ready() && now() - live.market.heardAt > STALE_MS;
const json = async (file) => { const r = await fetch(file, { cache: "no-cache" }); if (!r.ok) throw new Error(`${file} is missing`); return r.json(); };

async function pull() {
  if (live.busy) return;
  live.busy = true;
  try {
    if (!live.market) {
      const { from, supply } = (await json("../usdtd/arz.json")).at(-1);
      live.market = new Market(supply, { candles });
      text($("supply"), supplyNote(Date.parse(from)));
    }
    if (!live.clockKnown) { live.offset = await clockOffset(); live.clockKnown = true; }
    // After a day asleep a new start is simpler than catching up.
    if (live.market.next && now() - live.market.next > DAY_MS) { location.reload(); return; }
    let more = true;
    while (more) {
      if (!ready() || now() - live.market.heardAt >= POLL_MS - 1000) { await live.market.update(now()); announce(); }
      render();
      more = await live.market.past(now());
    }
  } catch { /* The status line tells the age of the data. */ } finally {
    live.busy = false;
    render();
  }
}

function announce() {
  const last = live.market.turns.at(-1);
  if ($("sound").checked && last && isNew(last, now())) beep(`turn${last.time}`, 4);
}

function renderNow() {
  const old = stale(), { word, tone: colour, why } = old ? { word: "VERİ ESKİ", tone: "amb", why: "Bağlantı gelene kadar bu sayfaya göre işlem yapma." } : verdict(live.market, now());
  text($("word"), word);
  tone($("word"), `word ${colour}`);
  text($("why"), why);
  show($("rows"), !old);
  draw($("rows"), rows(live.market), pairs);
  show($("compass"), !old);
  draw($("needles"), needles(live.market), (list) => [table(["", "Şimdi", "Ortalaması", "ETH için"], list.map(([name, value, mean, { word: says, tone: hue }]) => [cell(name), cell(value), cell(mean), cell(says, hue)]))]);
  text($("missing"), missing(live.market));
}

/** The last 30 days in 4-hour candles and this moment. The side is the one at the end of a candle, and unknown before the first turn that was found. */
function points() {
  const { blocks, turns, live: open, means } = live.market, sideAt = (t) => turns.findLast((x) => x.time <= t)?.side ?? (turns.length ? -turns[0].side : live.market.side);
  return [...blocks.slice(-CHART), { t: blocks.at(-1).t + RULE.blockMs, price: open.price, share: open.share, btc: open.btc, means }].map((b) => ({ ...b, side: sideAt(b.t + RULE.blockMs) }));
}

function renderChart() {
  const list = points(), i = list.findIndex((p) => p.t === live.touched), p = list[i];
  for (const [id, key, label] of LINES) {
    const own = list.map((b) => ({ t: b.t, value: b[key], mean: b.means[key], side: b.side }));
    put($(id), "drawn", JSON.stringify([$(id).clientWidth, own, p?.t]), () => drawLines($(id), own, label, p ? i : null));
  }
  if (p) text($("tip"), `${when(p.t + RULE.blockMs)}: USDT.D ${share(p.share)}, ortalaması ${share(p.means.share)}. BTC ${num(p.btc)}, ortalaması ${num(p.means.btc)}. ETH ${price(p.price)}, ${NAME[p.side]} açık.`);
}

function renderListed() {
  const { turns, pending } = live.market, done = !pending.length;
  text($("loading"), done ? "" : "Geçmiş yükleniyor.");
  show($("listed"), done);
  if (!done) return;
  const list = tradesOf(turns).filter((t) => t.exitTime && t.exitTime >= now() - LISTED_MS).map((t) => ({ ...t, net: netOf(t, t.exit) })).reverse();
  const wins = list.filter((t) => t.net > 0), rest = list.filter((t) => t.net <= 0), sum = (l) => l.reduce((a, t) => a + t.net, 0) * STAKE, part = (l) => (l.length ? usd(sum(l) / l.length) : "–");
  draw($("sum"), [["Biten işlem", num(list.length)], ["Kazanan", num(wins.length)], ["Ortalama kazanç", part(wins)], ["Ortalama zarar", part(rest)], ["Toplam", usd(sum(list))], ["1000 dolar", `${num(list.reduce((a, t) => a * (1 + t.net), CAPITAL))} $`]], pairs);
  text($("trades-name"), `İşlemler (${list.length})`);
  draw($("trades"), list, (l) => [table(["Giriş", "Fiyat", "Net"], l.map((t) => [cell(NAME[t.side], toneOf(t.side), when(t.time)), cell(`${price(t.entry)} → ${price(t.exit)}`, "", duration(t.exitTime - t.time)), cell(signed(t.net), t.net < 0 ? "dn" : "up")]))]);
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

function renderTest({ before, after, years, to, open }) {
  const [last] = years.at(-1), dollars = (x) => `${num(x)}\u00a0$`, colour = (x) => (x < CAPITAL ? "dn" : "up");
  $("risk").replaceChildren(el("b", "", "Geçmiş sonuç kazanç sözü değildir. "), `2024’ten beri 100 işlemin ${num(100 - after.wins)} tanesi küçük zararla bitti, üst üste ${num(after.run)} zarar da oldu. Para yolda ${pct(after.fall)} eridi, 2020–2023 yıllarında ${pct(before.fall)}. En iyi 3 işlem olmasa ${dollars(after.worth)} yerine ${dollars(after.withoutBest)} kalırdı.`);
  show($("risk"), true);
  text($("until"), `${last} yılı ${day(to - 1)} gününe kadar, 2020 yılı Nisan’dan başlar.${open ? ` O gün ${NAME[open.side]} açıktı.` : ""}`);
  $("years").replaceChildren(table(["Yıl", "Bu kural", "ETH alıp bekleseydin"], years.map(([y, worth, hold]) => [cell(String(y)), cell(dollars(worth), colour(worth)), cell(dollars(hold), colour(hold))])));
  $("sides").replaceChildren(table(["", "İşlem", "Kazanç, zarar", "1000 dolar"], [["LONG", after.long], ["SHORT", after.short], ["İkisi", after]].map(([name, g]) => [cell(name), cell(num(g.trades), "", `${pct(g.wins)} kazandı`), cell(usd(g.gain), "", usd(g.loss)), cell(dollars(g.worth), colour(g.worth))])));
  $("facts").replaceChildren(...pairs([["ETH alıp bekleseydin", dollars(after.hold)], ["Paranın en derin düşüşü", pct(after.fall)]]));
  text($("honest"), `Ortalama 2020–2023 yıllarına bakılarak seçildi. LONG ile SHORT’un birlikte kullanılması ise 2024 sonrası da görülerek seçildi, bu yüzden gelecek daha zayıf olabilir. Yalnızca SHORT, 2020–2023 yıllarında 1000 doları ${num(before.short.worth)} dolara düşürdü.`);
  const [, twice, twiceFall] = after.leverage.find(([x]) => x === 2), [, , twiceBefore] = before.leverage.find(([x]) => x === 2), [, five] = before.leverage.find(([x]) => x === 5);
  text($("goals"), `Kâr al hedefi yoktur, işlem yön dönünce kapanır. Sabit hedef denendi: %5 hedefle 1000 dolar ${num(after.goals[5])}, %10 hedefle ${num(after.goals[10])}, %20 hedefle ${num(after.goals[20])} dolar oldu. Hedefsiz ${num(after.worth)}.`);
  text($("late"), `Sinyal 4 saat geçerlidir. Her sinyale 4 saat geç girince 1000 dolar ${num(after.late[240])} dolar oldu, hemen girince ${num(after.worth)}. 1 gün geç kalınca ${num(after.late[1440])} dolara indi.`);
  text($("stop"), `Güvenlik stopu, girişin ${pct(RULE.stop * 100)} uzağıdır: LONG’da altı, SHORT’ta üstü. Borsaya bunu koyabilirsin, denemede sonucu bozmadı: ${num(after.stops[8])} dolar. %5 uzağı biraz bozdu: ${num(after.stops[5])} dolar. Stop olursan yeni sinyali bekle.`);
  text($("held"), `İşlemlerin yarısı ${num(after.hours, 1)} saatten kısa sürer, çünkü yön dönerken fiyat gidip gelir. Büyük hareketler haftalarca sürebilir, en uzunu ${num(Math.max(before.days, after.days))} gündü.`);
  text($("leverage"), `Kaldıraç tehlikelidir. Bütün parayla 2x açılsaydı 1000 dolar ${num(twice)} dolar olurdu ama para yolda ${pct(twiceFall)}, 2020–2023 yıllarında ${pct(twiceBefore)} erirdi. 5x o yıllarda geriye ${num(five)} dolar bırakırdı.`);
}

text($("version"), RULE.version);
soundAndScreen("yon");
for (const [id] of LINES) {
  const touch = (e) => { if (!ready()) return; const list = points(); live.touched = list[at($(id), list, e.clientX - $(id).getBoundingClientRect().left)].t; renderChart(); };
  $(id).addEventListener("pointerdown", touch);
  $(id).addEventListener("pointermove", touch);
}
document.addEventListener("visibilitychange", () => { if (!document.hidden) { live.clockKnown = false; pull(); } });
json("deneme.json").then(renderTest).then(() => show($("test"), true)).catch(() => {});
setInterval(render, 1000);
setInterval(pull, POLL_MS);
pull();
