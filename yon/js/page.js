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
import { LISTED_MS as RECENT_MS, QUICK, Quick } from "./quick.js";
import * as short from "./quickwords.js";
import { RULE, netOf, tradesOf } from "./rule.js";
import { NAME, isNew, missing, needles, rows, toneOf, verdict } from "./words.js";

const POLL_MS = 10000, STALE_MS = 60000, DAY_MS = 86400000, CHART = 180, STAKE = 100, CAPITAL = 1000, ENDED_MS = 600000;
const LINES = [["share", "share", (v) => pct(v * 100, 2)], ["btc", "btc", (v) => num(v)]];
const live = { market: null, quick: null, offset: 0, clockKnown: false, busy: false, reading: false, touched: null };
const now = () => Date.now() + live.offset, ready = () => live.market?.heardAt != null, stale = () => ready() && now() - live.market.heardAt > STALE_MS;
const json = async (file) => { const r = await fetch(file, { cache: "no-cache" }); if (!r.ok) throw new Error(`${file} is missing`); return r.json(); };

async function pull() {
  if (live.busy) return;
  live.busy = true;
  try {
    if (!live.market) {
      const { from, supply } = (await json("../usdtd/arz.json")).at(-1);
      live.market = new Market(supply, { candles });
      live.quick = new Quick(live.market);
      text($("supply"), supplyNote(Date.parse(from)));
    }
    if (!live.clockKnown) { live.offset = await clockOffset(); live.clockKnown = true; }
    // After a day asleep a new start is simpler than catching up.
    if (live.market.next && now() - live.market.next > DAY_MS) { location.reload(); return; }
    await live.market.update(now());
    live.quick.advance();
    history();
  } catch { /* The status line tells the age of the data. */ } finally {
    live.busy = false;
    render();
  }
}

/** The days before, beside the live prices so that these never wait. Whatever fails is asked for again after the next prices. */
async function history() {
  if (live.reading) return;
  live.reading = true;
  try {
    for (let more = true; more;) {
      const days = live.quick.load(now());
      live.market.hurry(now());
      await days;
      more = await live.market.past(now());
    }
    await live.quick.load(now());
  } catch { /* Asked for again. */ } finally {
    live.reading = false;
    render();
  }
}

/** Every sound is played once, so asking each second is enough. */
function announce() {
  const last = live.market.turns.at(-1);
  if (!$("sound").checked) return;
  if (last && isNew(last, now())) beep(`turn${last.time}`, 4);
  if (!live.quick.state) return;
  const { open, over } = short.current(live.quick, now());
  if (open && short.isFresh(open, now())) beep(`short${open.time}`, 2);
  if (over && now() - (over.exitTime ?? now()) < ENDED_MS) beep(`end${over.time}`, 1);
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

function renderQuick() {
  const { quick, market } = live, old = stale(), loaded = quick.state !== null;
  show($("quick"), true);
  if (!loaded) return;
  const { word, tone: colour, why } = old ? { word: "VERİ ESKİ", tone: "amb", why: "Bağlantı gelene kadar bu sayfaya göre işlem yapma." } : short.verdict(quick, now()), facts = short.rows(quick, market.live.price, now());
  text($("quick-word"), word);
  tone($("quick-word"), `word ${colour}`);
  text($("quick-why"), why);
  show($("quick-rows"), !old && facts.length > 0);
  draw($("quick-rows"), facts, pairs);
  text($("quick-move"), old ? "" : short.movement(quick));
  const recent = quick.state.trades.filter((t) => t.exitTime >= now() - RECENT_MS).reverse();
  show($("quick-recent"), true);
  text($("quick-recent-name"), recent.length ? `Son 3 günde biten kısa işlemler (${recent.length})` : "Son 3 günde biten kısa işlem yok");
  draw($("quick-trades"), recent, (l) => (l.length ? [quickTable(l.map((t) => ({ ...t, net: netOf(t, t.exit) })))] : []));
}

const quickTable = (list) => table(["Giriş", "Fiyat", "Net"], list.map((t) => [cell(NAME[t.side], toneOf(t.side), when(t.time)), cell(`${price(t.entry)} → ${price(t.exit)}`, "", short.ending(t)), cell(signed(t.net), t.net < 0 ? "dn" : "up")]));

function renderQuickTest({ before, after, years, limits, last }) {
  const dollars = (x) => `${num(x)}\u00a0$`, colour = (x) => (x < CAPITAL ? "dn" : "up"), [year, , worth] = years.at(-1);
  text($("quick-weak"), `Zayıf yanı: ${year} yılında 1000 dolar yalnızca ${num(worth)} dolar oldu. 2024’ten beri 100 işlemin ${num(100 - after.wins)} tanesi zararla bitti, üst üste ${num(after.run)} zarar da oldu.`);
  show($("quick-weak"), true);
  $("quick-rules").replaceChildren(...[...short.rules,
    `Sinyal ${num(QUICK.lateMs / 60000)} dakika geçerlidir. Geç girmek kazancı azaltır: hemen girince 1000 dolar ${num(after.worth)}, 15 dakika geç girince ${num(after.late[15])}, 30 dakika geç girince ${num(after.late[30])} dolar oldu.`,
    `Fiyat kayması sayılmaz. Her işlemde %0,1 kayma olsaydı 1000 dolar ${num(after.slip)} dolar olurdu.`,
    "Kural çok sayıda deneme arasından seçildi, bu yüzden gelecek daha zayıf olabilir.",
  ].map((line) => el("li", "", line)));
  text($("quick-note"), `2024’ten beri ${num(after.trades)} işlem oldu (ayda yaklaşık ${num(after.trades / after.months)}). Her 100 dolarlık işlemde ortalama kazanç ${usd(after.gain)}, ortalama zarar ${usd(after.loss)}. 1000 dolar ${num(after.worth)} dolar oldu, para yolda en çok ${pct(after.fall)} eridi (2020–2023 yıllarında ${pct(before.fall)}). Kaldıraçsız, komisyon ve fonlama içinde. Aşağıda her yıla 1000 dolarla başlanır.`);
  $("quick-years").replaceChildren(table(["Yıl", "İşlem", "1000 dolar"], years.map(([y, n, x]) => [cell(String(y)), cell(num(n)), cell(dollars(x), colour(x))])));
  $("quick-limits").replaceChildren(table(["En fazla", "2020–2023", "2024’ten beri"], limits.map(([h, a, b]) => [cell(h < 1 ? `${num(h * 60)} dakika` : `${num(h)} saat`), cell(dollars(a), colour(a)), cell(dollars(b), colour(b))])));
  $("quick-last").replaceChildren(quickTable(last.map(([side, time, entry, exitTime, exit, net, reason]) => ({ side, time, entry, exitTime, exit, net: net / 100, reason })).reverse()));
}

/** The last 30 days in 4-hour candles and this moment. The side is the one at the end of a candle, and unknown before the first turn that was found. */
function points() {
  const { market } = live, { blocks, live: open, means } = market;
  return [...blocks.slice(-CHART), { t: blocks.at(-1).t + RULE.blockMs, price: open.price, share: open.share, btc: open.btc, means }].map((b) => ({ ...b, side: market.sideAt(b.t + RULE.blockMs) }));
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
  if (!old) announce();
  show($("chart"), true);
  show($("month"), true);
  renderNow();
  renderQuick();
  renderChart();
  renderListed();
}

function renderTest({ before, after, years, to, open }) {
  const [last] = years.at(-1), dollars = (x) => `${num(x)}\u00a0$`, colour = (x) => (x < CAPITAL ? "dn" : "up");
  $("risk").replaceChildren(el("b", "", "Geçmiş sonuç kazanç sözü değildir. "), `Ana yönde 2024’ten beri 100 işlemin ${num(100 - after.wins)} tanesi küçük zararla bitti, üst üste ${num(after.run)} zarar da oldu. Para yolda ${pct(after.fall)} eridi, 2020–2023 yıllarında ${pct(before.fall)}. En iyi 3 işlem olmasa ${dollars(after.worth)} yerine ${dollars(after.withoutBest)} kalırdı.`);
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

text($("version"), `${RULE.version} ve ${QUICK.version}`);
soundAndScreen("yon");
for (const [id] of LINES) {
  const touch = (e) => { if (!ready()) return; const list = points(); live.touched = list[at($(id), list, e.clientX - $(id).getBoundingClientRect().left)].t; renderChart(); };
  $(id).addEventListener("pointerdown", touch);
  $(id).addEventListener("pointermove", touch);
}
document.addEventListener("visibilitychange", () => { if (!document.hidden) { live.clockKnown = false; pull(); } });
json("deneme.json").then(renderTest).then(() => show($("test"), true)).catch(() => {});
json("kisa.json").then(renderQuickTest).then(() => show($("quick-test"), true)).catch(() => {});
setInterval(render, 1000);
setInterval(pull, POLL_MS);
pull();
