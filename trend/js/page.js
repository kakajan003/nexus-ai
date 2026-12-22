import { $, el, show, text, tone } from "../../js/dom.js";
import { day, hhmm, num, pct } from "../../js/format.js";
import { beep, unlockSound } from "../../js/sound.js";
import { COINS } from "./coins.js";
import { barsBetween, clockOffset, hoursBetween } from "./feed.js";
import { RULE, netOf } from "./rule.js";
import { Track } from "./track.js";
import { duration, isNew, line, price, signal, signed, toneOf, usd, when } from "./words.js";

const POLL_MS = 10000, STALE_MS = 60000, MONTH_MS = 30 * RULE.dayMs, STAKE = 100, CAPITAL = 1000, SOUND = "trend-sound";
const stored = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
const tracks = COINS.map((coin) => new Track(coin, { barsBetween, hoursBetween })), live = { offset: 0, clockKnown: false, busy: false };
const now = () => Date.now() + live.offset, ready = (t) => t.heardAt !== null, stale = (t) => !ready(t) || now() - t.heardAt > STALE_MS;

async function pull() {
  if (live.busy) return;
  live.busy = true;
  try {
    if (!live.clockKnown) { live.offset = await clockOffset(); live.clockKnown = true; }
    // A coin that fails keeps its last state; its row and the status line tell how old it is.
    await Promise.all(tracks.map((t) => t.update(now()).then(render, () => {})));
    announce();
  } catch { /* The status line tells the age of the data. */ } finally {
    live.busy = false;
    render();
  }
}

/** Two tones for a new signal, one for a trend that ended. */
function announce() {
  if (!$("sound").checked) return;
  for (const { coin, state: { position, trades } } of tracks.filter((t) => !stale(t))) {
    if (position && isNew(position, now())) beep(`${coin}${position.time}`, 2);
    const last = trades.at(-1);
    if (last && now() - last.exitTime < RULE.lateMs) beep(`${coin}${last.exitTime}`, 1);
  }
}

/** Redraws a node only when what it says has changed. */
function draw(node, content, build) {
  const key = JSON.stringify(content);
  if (node.dataset.key === key) return;
  node.dataset.key = key;
  node.replaceChildren(...build(content));
}
const pairs = (rows) => rows.map(([name, value]) => { const box = el("div"); box.append(el("dt", "", name), el("dd", "", value)); return box; });
function cell(main, className = "", ...small) {
  const td = el("td");
  td.append(el("span", className, main), ...small.map((s) => el("small", "", s)));
  return td;
}
function table(head, rows) {
  const node = el("table"), row = (cells) => { const tr = el("tr"); tr.append(...cells); return tr; };
  node.append(row(head.map((h) => el("th", "", h))), ...rows.map(row));
  return node;
}

function renderNow() {
  const fresh = tracks.filter((t) => !stale(t)), signals = fresh.filter((t) => t.state.position && isNew(t.state.position, now())).sort((a, b) => b.state.position.time - a.state.position.time);
  if (!tracks.some(ready)) return;
  const open = fresh.filter((t) => t.state.position).length, wait = fresh.length - open, missing = fresh.length < COINS.length ? ` ${COINS.length - fresh.length} coin daha yükleniyor.` : "";
  show($("word"), !signals.length);
  text($("why"), !fresh.length ? "Veri eski. Bağlantı gelene kadar bu sayfaya göre işlem yapma."
    : signals.length ? `${signals.length} yeni sinyal var.${missing}`
      : `Yeni sinyal yok. ${open} coinde trend sürüyor, ${wait} coin bekliyor.${open ? " Süren trende sonradan girme, yeni sinyali bekle." : ""}${missing}`);
  draw($("signals"), signals.map((t) => signal(t, now())), (list) => list.map(({ coin, side, text: words, rows }) => {
    const box = el("div", "signal"), facts = el("dl", "kv");
    facts.append(...pairs(rows));
    box.append(el("p", `word ${toneOf(side)}`, `${coin} ${side}`), el("p", "", words), facts);
    return box;
  }));
  const ended = fresh.map((t) => ({ coin: t.coin, last: t.state.trades.at(-1) })).filter(({ last }) => last && now() - last.exitTime < RULE.lateMs);
  show($("ended"), ended.length > 0);
  draw($("ended"), ended.map(({ coin, last }) => `${coin} ${last.side} bitti, ${hhmm(last.exitTime)}, ${signed(netOf(last, last.exit))}. Hâlâ açıksa kapat.`), (list) => list.map((x) => el("li", "", x)));
}

function renderCoins() {
  const rows = tracks.map((t) => ({ coin: t.coin, price: ready(t) ? price(t.price) : "–", old: ready(t) && stale(t), ...(ready(t) ? line(t, now()) : { tone: "mut", state: "Yükleniyor", since: "", net: "", bad: false, detail: [] }) }));
  draw($("coins"), rows, (list) => [table(["Coin", "Durum", "Seviyeler"], list.map((r) => {
    const last = r.net ? cell(r.net, r.bad ? "dn" : "up", ...r.detail) : cell("", "", ...r.detail);
    return [cell(r.coin, "", r.price), cell(r.state, r.tone, ...[r.old ? "veri eski" : r.since].filter(Boolean)), last];
  }))]);
}

function renderMonth() {
  if (!tracks.every(ready)) return;
  const list = tracks.flatMap((t) => t.state.trades.map((x) => ({ ...x, coin: t.coin, net: netOf(x, x.exit) }))).filter((x) => x.exitTime >= now() - MONTH_MS).sort((a, b) => b.exitTime - a.exitTime);
  const wins = list.filter((x) => x.net > 0), rest = list.filter((x) => x.net <= 0), sum = (l) => l.reduce((a, x) => a + x.net, 0) * STAKE, part = (l) => (l.length ? usd(sum(l) / l.length) : "–");
  show($("month"), true);
  draw($("sum"), [["Biten işlem", num(list.length)], ["Kazanan", list.length ? `${wins.length}, ${pct(wins.length / list.length * 100)}` : "–"], ["Ortalama kazanç", part(wins)], ["Ortalama zarar", part(rest)], ["Toplam", usd(sum(list))], ["Açık trend", num(tracks.filter((t) => t.state.position).length)]], pairs);
  text($("trades-name"), `İşlemler (${list.length})`);
  draw($("trades"), list.map((x) => [x.coin, x.side, x.time, x.exitTime, x.entry, x.exit, x.net]), (rows) => [table(["Coin", "Giriş, çıkış", "Net"], rows.map(([coin, side, time, end, entry, exit, net]) => [
    cell(coin, "", side), cell(`${price(entry)} → ${price(exit)}`, "", when(time), duration(end - time)), cell(signed(net), net < 0 ? "dn" : "up"),
  ]))]);
}

function render() {
  const loaded = tracks.filter(ready), old = loaded.length > 0 && loaded.every(stale);
  text($("stat"), old ? `Bağlantı yok, son veri ${hhmm(Math.max(...loaded.map((t) => t.heardAt)))}` : loaded.length < COINS.length ? `Yükleniyor ${loaded.length}/${COINS.length}` : "OKX bağlı");
  $("dot").style.background = old ? "var(--dn)" : loaded.length < COINS.length ? "var(--amb)" : "var(--up)";
  renderNow();
  renderCoins();
  renderMonth();
}

function renderTest({ main, other, to }) {
  const [last] = main.years.at(-1), of = (g, y) => num(g.years.find(([z]) => z === y)[1]);
  $("risk").replaceChildren(el("b", "", "Geçmiş sonuç kazanç sözü değildir. "), `100 işlemin yaklaşık ${num(100 - other.wins)} tanesi zararla biter, kazancı az sayıda büyük trend getirir. Son iki yıl zayıftı: 1000 dolar ${last - 1} içinde ${of(main, last - 1)}, ${last} içinde ${of(main, last)} dolar oldu.`);
  show($("risk"), true);
  text($("until"), `${last} yılı ${day(to - 1)} gününe kadar.`);
  $("years").replaceChildren(table(["Yıl", "Sayfadaki 12 coin", "Başka 16 coin"], main.years.map(([y, worth], i) => [cell(String(y)), ...[worth, other.years[i][1]].map((x) => cell(`${num(x)} $`, x < CAPITAL ? "dn" : "up"))])));
  $("facts").replaceChildren(...pairs([
    ["Denenen işlem", num(main.trades + other.trades)], ["Kazanan, 16 coin", pct(other.wins, 0)], ["Ortalama kazanç, 16 coin", usd(other.gain)], ["Ortalama zarar, 16 coin", usd(other.loss)],
    ["En büyük düşüş, 12 coin", pct(main.fall)], ["En büyük düşüş, 16 coin", pct(other.fall)], ["LONG, işlem başına", usd(other.long)], ["SHORT, işlem başına", usd(other.short)],
  ]));
  text($("long-hold"), `İşlemler uzun sürer: yarısı ${num(other.hours / 24, 1)} günden uzun açık kaldı. 5 dakikalık mum yalnızca giriş ve çıkış anını seçer. 2 ile 12 saat arası kısa trendler de denendi, hepsi zarar etti.`);
  const gone = (g, x) => pct(g.wiped.find(([z]) => z === x)[1], 1);
  text($("leverage"), `Kaldıraç tehlikelidir, çünkü stop uzaktır. Koyulan paranın tamamını bitiren işlemler: 3x’te ${gone(other, 3)}, 5x’te ${gone(other, 5)}, 10x’te ${gone(other, 10)}, 20x’te ${gone(other, 20)}.`);
}

text($("version"), RULE.version);
$("sound").checked = stored(SOUND) === "1";
$("sound").addEventListener("change", () => { try { localStorage.setItem(SOUND, $("sound").checked ? "1" : "0"); } catch { /* Asked again next time. */ } });
document.addEventListener("click", () => { if ($("sound").checked) unlockSound(); });
document.addEventListener("visibilitychange", () => { if (!document.hidden) { live.clockKnown = false; pull(); } });
fetch("deneme.json", { cache: "no-cache" }).then((r) => r.json()).then(renderTest).then(() => show($("test"), true)).catch(() => {});
setInterval(render, 1000);
setInterval(pull, POLL_MS);
pull();
