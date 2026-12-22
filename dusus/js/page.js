import { $, el, show, text, tone } from "../../js/dom.js";
import { day, hhmm, num, pct } from "../../js/format.js";
import { beep, unlockSound } from "../../js/sound.js";
import { COINS } from "../../trend/js/coins.js";
import { candles, clockOffset } from "../../trend/js/feed.js";
import { cell, draw, pairs, table } from "../../trend/js/parts.js";
import { price, signed, usd, when } from "../../trend/js/words.js";
import { RULE, netOf } from "./rule.js";
import { Track, monthOf, together } from "./track.js";
import { ENDED_MS, headline, isFresh, line, reminder, signal } from "./words.js";

const POLL_MS = 5000, STALE_MS = 30000, ASLEEP_MS = 60000000, STAKE = 100, CAPITAL = 1000, SOUND = "dusus-sound", AWAKE = "dusus-awake";
const stored = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
const tracks = COINS.map((coin) => new Track(coin, candles)), months = new Map(), live = { offset: 0, clockKnown: false, busy: false, lock: null };
const now = () => Date.now() + live.offset, ready = (t) => t.heardAt !== null, stale = (t) => !ready(t) || now() - t.heardAt > STALE_MS;

async function pull() {
  if (live.busy) return;
  live.busy = true;
  try {
    if (!live.clockKnown) { live.offset = await clockOffset(); live.clockKnown = true; }
    // After most of a day asleep a new start is simpler than catching up.
    if (tracks.some((t) => t.next && now() - t.next > ASLEEP_MS)) { location.reload(); return; }
    // A coin that fails keeps its last state; its row and the status line tell how old it is.
    await Promise.all(tracks.map((t) => t.update(now()).then(render, () => {})));
  } catch { /* The status line tells the age of the data. */ } finally {
    live.busy = false;
    render();
  }
}

/** Four tones for a signal, two when a trade has to be closed. The second hangs on the clock, not on the line. */
function announce() {
  if (!$("sound").checked) return;
  for (const t of tracks.filter(ready)) {
    const { coin, state: { position, trades } } = t, over = now() - (position ?? trades.at(-1))?.exitTime;
    if (position && !stale(t) && isFresh(position, now())) beep(`${coin}${position.time}`, 4);
    if (over >= 0 && over < ENDED_MS) beep(`${coin}${(position ?? trades.at(-1)).exitTime}`, 2);
  }
}

/** Three coins at a time, so the requests for the present never wait behind it for long. */
async function pullMonth() {
  const left = [...COINS], lane = async () => {
    for (let coin = left.shift(); coin; coin = left.shift()) for (let attempt = 0; attempt < 3 && !months.has(coin); attempt++) await monthOf(coin, now(), candles).then((list) => { months.set(coin, list); render(); }, () => new Promise((done) => { setTimeout(done, 3000); }));
  };
  await Promise.all([lane(), lane(), lane()]);
}

function renderNow() {
  const fresh = tracks.filter((t) => !stale(t)), signals = fresh.filter((t) => t.state.position && isFresh(t.state.position, now())).sort((a, b) => b.state.position.time - a.state.position.time);
  if (!tracks.some(ready)) return;
  const { word, tone: colour, text: words } = headline({ fresh, signals, behind: COINS.length - fresh.length });
  show($("word"), word !== "");
  text($("word"), word);
  tone($("word"), `word ${colour}`);
  text($("why"), words);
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
  const rows = tracks.map((t) => ({ coin: t.coin, price: ready(t) ? price(t.price) : "–", old: ready(t) && stale(t), ...(ready(t) ? line(t, now()) : { main: "Yükleniyor", tone: "mut", small: "", side: "", sideTone: "", detail: [] }) }));
  draw($("coins"), rows, (list) => [table(["Coin", "15 dakikada", "Sinyal fiyatı"], list.map((r) => [
    cell(r.coin, "", r.price), cell(r.main, r.tone, ...[r.old ? "veri eski" : r.small].filter(Boolean)), cell(r.side, r.sideTone, ...r.detail),
  ]))]);
}

function renderMonth() {
  const done = tracks.filter((t) => ready(t) && months.has(t.coin));
  text($("loading"), done.length < COINS.length ? `${done.length} / ${COINS.length} coin okundu.` : "");
  if (done.length < COINS.length) return;
  const from = now() - 30 * 86400000, list = done.flatMap((t) => together(months.get(t.coin), t.state).map((x) => ({ ...x, coin: t.coin, net: netOf(x, x.exit) }))).filter((x) => x.time >= from).sort((a, b) => b.time - a.time);
  const wins = list.filter((x) => x.net > 0), rest = list.filter((x) => x.net <= 0), sum = (l) => l.reduce((a, x) => a + x.net, 0) * STAKE, part = (l) => (l.length ? usd(sum(l) / l.length) : "–");
  show($("month"), true);
  draw($("sum"), [["Biten işlem", num(list.length)], ["Kazanan", list.length ? `${wins.length}, ${pct(wins.length / list.length * 100)}` : "–"], ["Ortalama kazanç", part(wins)], ["Ortalama zarar", part(rest)], ["Toplam", usd(sum(list))], ["Sinyal gelen gün", num(new Set(list.map((x) => day(x.time))).size)]], pairs);
  text($("trades-name"), `İşlemler (${list.length})`);
  draw($("trades"), list.map((x) => [x.coin, x.time, x.move, x.entry, x.exit, x.net]), (rows) => [table(["Coin", "Giriş, çıkış", "Net"], rows.map(([coin, time, move, entry, exit, net]) => [
    cell(coin, "", signed(move, 1)), cell(`${price(entry)} → ${price(exit)}`, "", when(time)), cell(signed(net), net < 0 ? "dn" : "up"),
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

function renderTest({ minute, main, other, to }) {
  const [worstDay, lost, count] = minute.worstDay, late = (m) => usd(minute.late.find(([x]) => x === m)[1]), gone = (g, x) => pct(g.wiped.find(([z]) => z === x)[1], 1), [last] = main.years.at(-1);
  $("risk").replaceChildren(el("b", "", "Geçmiş sonuç kazanç sözü değildir. "), `Kural düşen fiyata girer ve stop yoktur. 100 işlemin yaklaşık ${num(100 - minute.wins)} tanesi zararla bitti. En kötü gün ${day(worstDay)} ${new Date(worstDay).getUTCFullYear()}: 100 dolarlık ${count} işlem toplam ${num(-lost)} dolar kaybetti.`);
  show($("risk"), true);
  $("years").replaceChildren(table(["Yıl", "Sayfadaki 12 coin", "Başka 16 coin"], main.years.map(([y, worth], i) => [cell(String(y)), ...[worth, other.years[i][1]].map((x) => cell(`${num(x)} $`, x < CAPITAL ? "dn" : "up"))])));
  text($("until"), `${last} yılı ${day(to - 1)} gününe kadar.`);
  $("facts").replaceChildren(...pairs([
    ["İşlem", num(minute.trades)], ["Kazanan", pct(minute.wins)], ["Ortalama kazanç", usd(minute.gain)], ["Ortalama zarar", usd(minute.loss)],
    ["Hemen girince", late(0)], ["1 dakika geç", late(1)], ["5 dakika geç", late(5)], ["10 dakika geç", late(10)],
  ]));
  text($("slip"), `Komisyon girişte ve çıkışta %0,055 sayıldı, kayma sayılmadı. Sert düşüşte gerçek fiyat daha kötü olabilir. Toplam %0,2 kayma, işlem başına ${late(0)} olan sonucu ${usd(minute.late[0][1] - 0.2)} yapar.`);
  text($("leverage"), `Kaldıraç tehlikelidir, çünkü stop yoktur. 2020’den beri koyulan paranın tamamını bitiren işlemler: 3x’te ${gone(main, 3)}, 5x’te ${gone(main, 5)}, 10x’te ${gone(main, 10)}, 20x’te ${gone(main, 20)}.`);
}

/** Keeps the screen on while the page is in front. The browser lets go of it whenever the page is hidden. */
async function stayAwake() {
  if (!$("awake").checked) { live.lock?.release(); live.lock = null; return; }
  if (document.hidden || (live.lock && !live.lock.released)) return;
  try { live.lock = await navigator.wakeLock.request("screen"); } catch { /* Low battery or no tap yet; the next tap asks again. */ }
}

function option(id, key, changed) {
  $(id).checked = stored(key) === "1";
  $(id).addEventListener("change", () => { try { localStorage.setItem(key, $(id).checked ? "1" : "0"); } catch { /* Asked again next time. */ } changed(); });
}

text($("version"), RULE.version);
option("sound", SOUND, () => {});
option("awake", AWAKE, stayAwake);
show($("awake-row"), "wakeLock" in navigator);
document.addEventListener("click", () => { if ($("sound").checked) unlockSound(); stayAwake(); });
document.addEventListener("visibilitychange", () => { if (!document.hidden) { live.clockKnown = false; pull(); stayAwake(); } });
fetch("deneme.json", { cache: "no-cache" }).then((r) => r.json()).then(renderTest).then(() => show($("test"), true)).catch(() => {});
setInterval(render, 1000);
setInterval(pull, POLL_MS);
pull().then(pullMonth);
