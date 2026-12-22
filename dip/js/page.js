import { $, el, show, text, tone } from "../../js/dom.js";
import { day, hhmm, num, pct } from "../../js/format.js";
import { beep } from "../../js/sound.js";
import { candles, clockOffset } from "../../trend/js/feed.js";
import { cell, draw, pairs, table } from "../../trend/js/parts.js";
import { soundAndScreen } from "../../trend/js/switches.js";
import { price, signed, usd, when } from "../../trend/js/words.js";
import { COINS } from "./coins.js";
import { between } from "./interest.js";
import { RULE, netOf } from "./rule.js";
import { Track, monthOf, together } from "./track.js";
import { ENDED_MS, endOf, headline, isOpenTo, line, reminder, signal, source } from "./words.js";

const POLL_MS = 8000, STALE_MS = 45000, DAY_MS = 86400000, STAKE = 100, CAPITAL = 1000;
const tracks = COINS.map((coin) => new Track(coin, candles)), months = new Map(), live = { offset: 0, clockKnown: false, busy: false };
const now = () => Date.now() + live.offset, ready = (t) => t.heardAt !== null, stale = (t) => !ready(t) || now() - t.heardAt > STALE_MS;

async function pull() {
  if (live.busy) return;
  live.busy = true;
  try {
    if (!live.clockKnown) { live.offset = await clockOffset(); live.clockKnown = true; }
    // After a day asleep a new start is simpler than catching up.
    if (tracks.some((t) => t.next && now() - t.next > DAY_MS)) { location.reload(); return; }
    // A coin that fails keeps its last state; its row and the status line tell how old it is.
    await Promise.all(tracks.map((t) => t.update(now()).then(render, () => {})));
  } catch { /* The status line tells the age of the data. */ } finally {
    live.busy = false;
    render();
  }
}

/** Four tones for a signal, two when a trade has ended. */
function announce() {
  if (!$("sound").checked) return;
  for (const t of tracks.filter(ready)) {
    const end = endOf(t, now());
    if (!stale(t) && isOpenTo(t, now())) beep(`${t.coin}${t.state.position.time}`, 4);
    if (end && now() - end.at < ENDED_MS) beep(`${t.coin}${end.trade.time} end`, 2);
  }
}

/** Three coins at a time, so the requests for the present never wait behind it for long. A coin whose open interest cannot be read is shown without it, and the page says so. */
async function pullMonth() {
  const left = [...COINS], heard = tracks.some((t) => t.interest.last !== null), lane = async () => {
    for (let coin = left.shift(); coin; coin = left.shift()) {
      for (let attempt = 0; attempt < 4 && !months.has(coin); attempt++) {
        const read = heard && attempt < 3 ? between : null;
        await monthOf(coin, now(), candles, read).then((list) => { months.set(coin, { list, blind: !read }); render(); }, () => new Promise((done) => { setTimeout(done, 3000); }));
      }
    }
  };
  await Promise.all([lane(), lane(), lane()]);
}

function renderNow() {
  const fresh = tracks.filter((t) => !stale(t)), signals = fresh.filter((t) => isOpenTo(t, now())).sort((a, b) => b.state.position.time - a.state.position.time);
  if (!tracks.some(ready)) return;
  const { word, tone: colour, text: words } = headline({ fresh, signals, behind: COINS.length - fresh.length });
  show($("word"), word !== "");
  text($("word"), word);
  tone($("word"), `word ${colour}`);
  text($("why"), words);
  text($("source"), source(tracks.filter(ready).map((t) => t.interest.last), now()));
  draw($("signals"), signals.map((t) => signal(t, now())), (list) => list.map(({ coin, text: hint, rows }) => {
    const box = el("div", "signal"), facts = el("dl", "kv");
    facts.append(...pairs(rows));
    box.append(el("p", "word up", `${coin} LONG`), el("p", "", hint), facts);
    return box;
  }));
  const lines = tracks.filter((t) => ready(t) && !signals.includes(t)).map((t) => reminder(t, now(), stale(t))).filter(Boolean);
  show($("running"), lines.length > 0);
  draw($("running"), lines, (list) => list.map((x) => el("li", "", x)));
}

function renderCoins() {
  const open = (t) => Number(ready(t) && t.state.position !== null);
  const rows = [...tracks].sort((a, b) => open(b) - open(a)).map((t) => ({ coin: t.coin, price: ready(t) ? price(t.price) : "–", old: ready(t) && stale(t), ...(ready(t) ? line(t) : { fall: "Yükleniyor", tone: "mut", rsi: "", wipe: "", wipeTone: "mut", detail: [] }) }));
  draw($("coins"), rows, (list) => [table(["Coin", "Düşüş", "Açık poz."], list.map((r) => [
    cell(r.coin, "", r.price), cell(r.fall, r.tone, ...(r.rsi ? [`RSI ${r.rsi}`] : []), ...(r.old ? ["veri eski"] : [])), cell(r.wipe, r.wipeTone, ...r.detail),
  ]))]);
}

function renderMonth() {
  const done = tracks.filter((t) => ready(t) && months.has(t.coin)), blind = done.filter((t) => months.get(t.coin).blind).length;
  text($("loading"), done.length < COINS.length ? `${done.length} / ${COINS.length} coin okundu.` : "");
  if (done.length < COINS.length) return;
  const from = now() - 30 * DAY_MS, list = done.flatMap((t) => together(months.get(t.coin).list, t.state).map((x) => ({ ...x, coin: t.coin, net: netOf(x, x.exit) }))).filter((x) => x.time >= from).sort((a, b) => b.time - a.time);
  const wins = list.filter((x) => x.net > 0), rest = list.filter((x) => x.net <= 0), sum = (l) => l.reduce((a, x) => a + x.net, 0) * STAKE, part = (l) => (l.length ? usd(sum(l) / l.length) : "–");
  show($("month"), true);
  text($("blind"), blind ? `${blind} coinde likidasyon verisi okunamadı. Onlarda yalnızca %8 ve üstü düşüşler var.` : "");
  draw($("sum"), [["Biten işlem", num(list.length)], ["Kazanan", list.length ? `${wins.length}, ${pct(wins.length / list.length * 100)}` : "–"], ["Ortalama kazanç", part(wins)], ["Ortalama zarar", part(rest)], ["Toplam", usd(sum(list))], ["Stop olan", num(list.filter((x) => x.how === "stop").length)]], pairs);
  text($("trades-name"), `İşlemler (${list.length})`);
  draw($("trades"), list.map((x) => [x.coin, x.time, x.how, x.entry, x.exit, x.net, x.wiped]), (rows) => [table(["Coin", "Giriş, çıkış", "Net"], rows.map(([coin, time, how, entry, exit, net, wiped]) => [
    cell(coin, "", { goal: "satış", stop: "stop", time: "süre" }[how], ...(wiped ? ["likidasyon"] : [])), cell(`${price(entry)} → ${price(exit)}`, "", when(time)), cell(signed(net), net < 0 ? "dn" : "up"),
  ]))]);
}

function render() {
  const loaded = tracks.filter(ready), old = loaded.length > 0 && loaded.every(stale);
  text($("stat"), old ? `Bağlantı yok, son veri ${hhmm(Math.max(...loaded.map((t) => t.heardAt)))}` : loaded.length < COINS.length ? `Yükleniyor ${loaded.length}/${COINS.length}` : "OKX bağlı");
  $("dot").style.background = old ? "var(--dn)" : loaded.length < COINS.length ? "var(--amb)" : "var(--up)";
  renderNow();
  renderCoins();
  renderMonth();
  announce();
}

function renderTest({ unseen, main, other, kinds, rare, coins, to }) {
  const [worstDay, lost, count] = unseen.worstDay, gone = (x) => pct(unseen.wiped.find(([z]) => z === x)[1], 1), [last] = main.years.at(-1), [minute, possible] = unseen.late[1];
  $("risk").replaceChildren(el("b", "", "Geçmiş sonuç kazanç sözü değildir. "), `Kazançlar küçük, zararlar büyüktür: ortalama kazanç ${usd(unseen.gain)}, ortalama zarar ${usd(unseen.loss)} (100 dolarda). Bir stop, yaklaşık 7 kazancı siler. En kötü gün ${day(worstDay)} ${new Date(worstDay).getUTCFullYear()}: 100 dolarlık ${count} işlem toplam ${num(-lost)} dolar kaybetti.`);
  show($("risk"), true);
  text($("rare"), `Sinyal her gün gelmez. 2024’ten beri ${COINS.length} coinde ${num(rare.trades)} sinyal geldi ve hepsi ${num(rare.days)} güne toplandı. En uzun bekleme ${rare.longest} gün sürdü.`);
  const compare = (heads, groups) => table(["", ...heads], [["İşlem", (g) => num(g.trades)], ["Kazanan", (g) => pct(g.wins)], ["Ort. kazanç", (g) => usd(g.gain)], ["Ort. zarar", (g) => usd(g.loss)], ["İşlem başına", (g) => usd(g.net)]].map(([name, of]) => [cell(name), ...groups.map((g) => cell(of(g)))]));
  $("groups").replaceChildren(compare(["12 coin, 2024’ten beri", "16 coin, Aralık 2021’den beri"], [main, other]));
  $("kinds").replaceChildren(compare(["Likidasyon bölgesi", "Yalnızca %8 düşüş"], [kinds.wiped, kinds.hard]));
  $("years").replaceChildren(table(["Yıl", "12 coin", "Başka 16 coin"], main.years.map(([y, worth], i) => [cell(String(y)), ...[worth, other.years[i][1]].map((x) => cell(`${num(x)} $`, x < CAPITAL ? "dn" : "up"))])));
  text($("until"), `${last} yılı ${day(to - 1)} gününe kadar.`);
  text($("held"), `“En dip” kesin değildir. İşlemlerin ${pct(unseen.held)} kadarında fiyat, işlem bitene kadar o dibin altına inmedi. Kalanında daha da düştü.`);
  text($("late"), `Sinyalden sonra ${minute} dakika içinde gir. Denemede ${minute} dakika sonra işlemlerin ${pct(100 - possible)} kadarı çoktan bitmişti. Fiyat satış yerine çok yakınsa girme.`);
  text($("often"), `2024’ten beri en çok ${coins.slice(0, 5).map(([c, n]) => `${c} ${n}`).join(", ")} sinyal verdi. ETH ${coins.find(([c]) => c === "ETH")[1]}, BTC ${coins.find(([c]) => c === "BTC")[1]} sinyalde kaldı.`);
  text($("leverage"), `Kaldıraç kullanma. Koyulan paranın tamamını bitiren işlemler: 3x’te ${gone(3)}, 5x’te ${gone(5)}, 10x’te ${gone(10)}.`);
}

text($("version"), RULE.version);
soundAndScreen("dip");
document.addEventListener("visibilitychange", () => { if (!document.hidden) { live.clockKnown = false; pull(); } });
fetch("deneme.json", { cache: "no-cache" }).then((r) => r.json()).then(renderTest).then(() => show($("test"), true)).catch(() => {});
setInterval(render, 1000);
setInterval(pull, POLL_MS);
pull().then(pullMonth);
