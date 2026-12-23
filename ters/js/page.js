import { $, el, show, text, tone } from "../../js/dom.js";
import { day, hhmm, num, pct } from "../../js/format.js";
import { beep } from "../../js/sound.js";
import { candles, clockOffset } from "../../trend/js/feed.js";
import { cell, draw, pairs, table } from "../../trend/js/parts.js";
import { soundAndScreen } from "../../trend/js/switches.js";
import { price, signed, usd, when } from "../../trend/js/words.js";
import { RULE, netOf } from "./rule.js";
import { LISTED, Track, replay, together } from "./track.js";
import { ENDED_MS, NAME, current, ending, isFresh, rows, toneOf, verdict } from "./words.js";

const POLL_MS = 5000, STALE_MS = 30000, HOUR_MS = 3600000, ASLEEP_MS = 86400000, STAKE = 100, CAPITAL = 1000;
const read = (...x) => candles("ETH", ...x), track = new Track(read), live = { offset: 0, clockKnown: false, busy: false, reading: false, year: null };
const now = () => Date.now() + live.offset, ready = () => track.heardAt !== null, stale = () => ready() && now() - track.heardAt > STALE_MS;

async function pull() {
  if (live.busy) return;
  live.busy = true;
  try {
    if (!live.clockKnown) { live.offset = await clockOffset(); live.clockKnown = true; }
    // After a day asleep a new start is simpler than catching up.
    if (track.next && now() - track.next > ASLEEP_MS) { location.reload(); return; }
    await track.update(now());
    pullYear();
  } catch { /* The status line tells the age of the data. */ } finally {
    live.busy = false;
    render();
  }
}

/** The list of the year, beside the live prices so that these never wait. Whatever fails is asked for again after the next prices. */
async function pullYear() {
  if (live.year || live.reading) return;
  live.reading = true;
  try {
    const at = now(), to = at - at % HOUR_MS, { state, next } = await replay(read, to - LISTED, to, at);
    live.year = { trades: state.trades, to: next };
  } catch { /* Asked for again. */ } finally {
    live.reading = false;
    render();
  }
}

/** Every sound is played once, so asking each second is enough. */
function announce() {
  if (!$("sound").checked) return;
  const { open, over } = current(track, now());
  if (open && isFresh(open, now())) beep(`open${open.time}`, 4);
  if (over && now() - over.exitTime < ENDED_MS) beep(`end${over.time}`, 2);
}

function renderNow() {
  const old = stale(), { word, tone: colour, why } = old ? { word: "VERİ ESKİ", tone: "amb", why: "Bağlantı gelene kadar bu sayfaya göre işlem yapma. Açık işlemin hedefi ve stopu borsada durur." } : verdict(track, now());
  text($("word"), word);
  tone($("word"), `word ${colour}`);
  text($("why"), why);
  show($("rows"), !old);
  draw($("rows"), rows(track, now()), pairs);
}

function renderListed() {
  text($("loading"), live.year ? "" : "Geçmiş yükleniyor.");
  show($("listed"), live.year !== null);
  if (!live.year) return;
  const list = together(live.year, track.state).filter((t) => t.time >= now() - LISTED).map((t) => ({ ...t, net: netOf(t, t.exit) })).reverse();
  const wins = list.filter((t) => t.net > 0), rest = list.filter((t) => t.net <= 0), part = (l) => (l.length ? usd(l.reduce((a, t) => a + t.net, 0) / l.length * STAKE) : "–");
  draw($("sum"), [["Biten işlem", num(list.length)], ["Kazanan", num(wins.length)], ["Ortalama kazanç", part(wins)], ["Ortalama zarar", part(rest)], ["1000 dolar ne oldu", `${num(list.reduce((a, t) => a * (1 + t.net), CAPITAL))} $`]], pairs);
  draw($("trades"), list, (l) => [table(["Giriş", "Fiyat", "Net"], l.map((t) => [cell(NAME[t.side], toneOf(t.side), when(t.time)), cell(`${price(t.entry)} → ${price(t.exit)}`, "", ending(t)), cell(signed(t.net), t.net < 0 ? "dn" : "up")]))]);
}

function render() {
  const loaded = ready(), old = stale();
  text($("stat"), old ? `Bağlantı yok, son veri ${hhmm(track.heardAt)}` : loaded ? "OKX bağlı" : "Yükleniyor");
  $("dot").style.background = old ? "var(--dn)" : loaded ? "var(--up)" : "var(--amb)";
  if (!loaded) return;
  if (!old) announce();
  renderNow();
  renderListed();
}

function renderTest({ all, year, years, stops, late, wiped, hours, days, to }) {
  const dollars = (x) => `${num(x)}\u00a0$`, colour = (x) => (x < CAPITAL ? "dn" : "up"), worth = (x) => cell(dollars(x), colour(x)), [last] = years.at(-1), bad = years.filter(([, , , x]) => x < CAPITAL).map(([y]) => y), after = (m) => num(late.find(([x]) => x === m)[2]), gone = (k) => num(wiped.find(([x]) => x === k)[1]);
  $("risk").replaceChildren(el("b", "", "Geçmiş sonuç kazanç sözü değildir. "), `Bir stop yaklaşık ${num(-all.loss / all.gain)} kazancı siler. Yedi yılda ${num(all.trades)} işlemin ${num(all.trades - all.won)} tanesi stop oldu, para yolda ${pct(all.fall)} eridi. ${bad.join(" ve ")} zararlıydı. Kural bu yılların hepsi görüldükten sonra seçildi, yeni günlerde daha kötü olabilir. Sinyal az gelir: son 1 yılda ${num(year.trades)} işlem.`);
  show($("risk"), true);
  text($("until"), `${last} yılı ${day(to - 1)} gününe kadar.`);
  $("years").replaceChildren(table(["Yıl", "İşlem", "Bu kural", "ETH alıp bekleseydin"], years.map(([y, n, won, x, hold]) => [cell(String(y)), cell(num(n), "", `${num(won)} kazandı`), worth(x), worth(hold)])));
  $("sides").replaceChildren(table(["", "İşlem", "Kazanç, zarar", "1000 dolar"], [["LONG", all.long], ["SHORT", all.short], ["İkisi", all]].map(([name, g]) => [cell(name), cell(num(g.trades), "", `${num(g.won)} kazandı`), cell(usd(g.gain), "", usd(g.loss)), worth(g.worth)])));
  text($("fall"), `Kazancın çoğu LONG işlemlerden geldi. Yedi yılda 1000 dolar bu kuralla ${dollars(all.worth)}, ETH alıp bekleyince ${dollars(all.hold)} oldu.`);
  $("stops").replaceChildren(table(["Stop", "Yedi yıl", "Son 1 yıl"], stops.map(([stop, x, y]) => [cell(pct(stop * 100, stop * 1000 % 10 > 0.01 ? 1 : 0)), worth(x), worth(y)])));
  text($("held"), `İşlemlerin yarısı ${num(hours, 1)} saatten kısa sürdü, en uzunu ${num(days)} gün.`);
  text($("late"), `Sinyal 30 dakika geçerlidir. Her sinyale 30 dakika geç girince 1000 dolar ${after(30)} dolar oldu, hemen girince ${after(0)}, 1 saat geç girince ${after(60)}.`);
  text($("slip"), `Komisyon girişte ve çıkışta %0,055 sayıldı, kayma sayılmadı. Her işlemde %0,1 kayma olsaydı 1000 dolar ${num(all.slip)} dolar olurdu.`);
  text($("leverage"), `Kaldıraç tehlikelidir. 5x ile bir stop, koyduğun paranın %75’ini götürür. 7x ve üstünde borsa işlemi stoptan önce kapatır: ${num(all.trades)} işlemin 7x’te ${gone(7)}, 10x’te ${gone(10)} tanesi koyulan paranın tamamını bitirirdi.`);
}

text($("version"), RULE.version);
soundAndScreen("ters");
document.addEventListener("visibilitychange", () => { if (!document.hidden) { live.clockKnown = false; pull(); } });
fetch("deneme.json", { cache: "no-cache" }).then((r) => r.json()).then(renderTest).then(() => show($("test"), true)).catch(() => {});
setInterval(render, 1000);
setInterval(pull, POLL_MS);
pull();
