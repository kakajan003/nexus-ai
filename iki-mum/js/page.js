import { $, el, segment, show, text, tone } from "../../js/dom.js";
import { day, hhmm, minutes, num, pct, shortMonth } from "../../js/format.js";
import { beep, unlockSound } from "../../js/sound.js";
import { START, feed, freshBook, readBook } from "./book.js";
import { drawChart } from "./chart.js";
import { candlesSince, clockOffset } from "./feed.js";
import { RULE, liquidity } from "./rule.js";
import { closeOf, decision, duration, price, signed, when } from "./words.js";

const POLL_MS = 3000, STALE_MS = 20000, BOOK = "iki-mum-book", SOUND = "iki-mum-sound";
const stored = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
// Without storage the page simply counts again from the first candle.
const remember = (key, value) => { try { localStorage.setItem(key, value); } catch { /* Nothing is lost. */ } };

const live = { book: readBook(stored(BOOK)) ?? freshBook(), forming: null, pools: null, heardAt: null, offset: 0, clockKnown: false, busy: false, ready: false, ashi: false };
const now = () => Date.now() + live.offset;
const stale = () => live.heardAt === null || Date.now() - live.heardAt > STALE_MS;

async function pull() {
  if (live.busy) return;
  live.busy = true;
  try {
    if (!live.clockKnown) { live.offset = await clockOffset(); live.clockKnown = true; }
    const last = live.book.state.bars.at(-1), { closed, forming } = await candlesSince(last ? last.t + RULE.barMs : START, now());
    let entered = null;
    for (const { closed: _, ...bar } of closed) {
      const { signal } = feed(live.book, bar);
      if (signal?.entered) entered = signal;
    }
    if (closed.length) remember(BOOK, JSON.stringify(live.book));
    if (closed.length || !live.pools) live.pools = live.book.state.bars.length ? liquidity(live.book.state.bars) : null;
    Object.assign(live, { forming, heardAt: Date.now(), ready: live.book.state.bars.length > 0 });
    if (entered && $("sound").checked && decision(view()).fresh) beep(`${entered.time}`, 2);
  } catch { /* The status line tells the age of the data. */ } finally {
    live.busy = false;
    render();
  }
}

const view = () => ({ book: live.book, forming: live.forming, now: now(), stale: stale(), liquidity: live.pools });

function pairs(node, rows) {
  const key = JSON.stringify(rows);
  if (node.dataset.key === key) return;
  node.dataset.key = key;
  node.replaceChildren(...rows.map(([name, value]) => { const box = el("div"); box.append(el("dt", "", name), el("dd", value === "YOK" ? "amb" : "", value)); return box; }));
}

function table(head, rows) {
  const node = el("table"), line = (cells, tag) => { const tr = el("tr"); tr.append(...cells.map((c) => (typeof c === "string" ? el(tag, "", c) : c))); return tr; };
  node.append(line(head, "th"), ...rows.map((r) => line(r, "td")));
  return node;
}

function cell(main, className = "", ...small) {
  const td = el("td");
  td.append(el("span", className, main), ...small.map((s) => el("small", "", s)));
  return td;
}

function renderTrades() {
  const { trades, signals, raw, equity, lowest, state } = live.book, key = `${trades.length}|${signals.length}|${raw}|${state.position?.time}`;
  text($("since"), "Gerçek OKX mumlarıyla, belgenin başladığı günden beri. Sayfa kapalıyken olanlar da eklenir.");
  show($("sum"), true);
  pairs($("sum"), [
    ["1000 dolar oldu", num(equity, 0)], ["En düşük an", num(lowest, 0)], ["Hedefe varan", `${trades.length} / ${trades.length + (state.position ? 1 : 0)}`],
    ["Süzgeçten geçen sinyal", `${signals.length} / ${raw}`],
  ]);
  if ($("trades").dataset.key === key) return;
  $("trades").dataset.key = key;
  const side = (s) => (s === "LONG" ? "up" : "dn");
  const rows = [...trades].reverse().map((t) => [
    cell(t.side, side(t.side), when(closeOf(t.time))), cell(price(t.entry), "", `hedef ${price(t.target)}`), cell(signed(t.net), "", duration(t.exitTime - t.time), `en kötü ${signed(t.worst, 1)}`),
  ]);
  if (state.position) rows.unshift([cell(state.position.side, side(state.position.side), when(closeOf(state.position.time))), cell(price(state.position.entry), "", `hedef ${price(state.position.target)}`), cell("–", "", "hâlâ açık")]);
  $("trades").replaceChildren(rows.length ? table(["Yön", "Giriş", "Net"], rows) : el("p", "mut gap", "Henüz işlem yok."));
}

function render() {
  const old = stale();
  text($("stat"), live.heardAt === null ? "Bağlanıyor" : old ? `Bağlantı yok, son veri ${hhmm(live.heardAt + live.offset)}` : "OKX bağlı");
  $("dot").style.background = live.heardAt === null ? "var(--amb)" : old ? "var(--dn)" : "var(--up)";
  if (!live.ready) return;
  const { bars, position } = live.book.state, current = live.forming ?? bars.at(-1), d = decision(view());
  text($("px"), price(current.c));
  text($("word"), d.word);
  tone($("word"), `word ${old ? "mut" : d.tone}`);
  text($("lead"), old ? "Veri eski." : d.lead);
  tone($("lead"), d.fresh ? d.tone : "amb");
  text($("why"), old ? "Bağlantı gelene kadar bu karta göre işlem yapma." : d.text);
  show($("rows"), true);
  pairs($("rows"), d.rows);
  text($("clock"), old || !live.forming ? "" : `Mum kapanışına ${minutes(closeOf(live.forming.t) - now())}`);
  const trade = position ?? live.book.trades.at(-1);
  drawChart($("cv"), { bars, forming: live.forming, ashi: live.ashi, trade, open: Boolean(position) });
  renderTrades();
}

function renderTest(t) {
  const stuck = t.starts.filter((s) => s.open), { open, alone, toss } = t;
  $("risk").replaceChildren(el("b", "", "Zarar durdurma yok. "), `İki yıllık denemede ${t.starts.length} ayrı başlangıcın ${stuck.length} tanesinde bir işlem hedefe varmadan takılı kaldı. En uzunu ${open.days} gündür açık ve ${pct(Math.abs(open.net), 1)} zararda.`);
  show($("risk"), true);
  text($("period"), `22 Aralık 2024 ile 22 Aralık 2026 arası, gerçek OKX mumları. ${num(t.signals)} sinyalin ${num(t.passed)} tanesi süzgeçten geçti.`);
  const line = (name, key) => [name, pct(alone[key], 1), pct(toss[key], 1)];
  $("numbers").replaceChildren(
    table(["Sinyaller tek tek", "Bu kural", "Yazı tura"], [
      line("1 günde hedefe vardı", "day"), line("7 günde vardı", "week"), line("30 günde vardı", "month"), line("Önce %5’ten çok ters gitti", "over5"), line("Önce %25’ten çok ters gitti", "over25"),
    ]),
    el("p", "mut sm gap", "Yazı tura: rastgele anda, rastgele yöne, aynı uzaklıktaki hedefle girilen işlemler. İki sütun neredeyse aynı, yani hedefe varmak kuralın değil, yakın hedefin işi."),
    table(["Yönü bildi", "İsabet", "Sinyal"], Object.entries(t.direction).map(([m, x]) => [`${m} dakika sonra`, pct(x.hit, 1), num(x.n)])),
    el("p", "mut sm gap", "MEXC’in 10, 30 ve 60 dakikalık tahminleri için uygun değil: yön isabeti yarıdan az."),
  );
  $("starts").replaceChildren(...t.starts.map((s) => { const li = el("li", s.open ? "bad" : "", `${shortMonth(s.from)} ${new Date(s.from).getUTCFullYear() % 100}`); li.append(el("b", "", num(s.worth))); return li; }));
  const hard = t.starts.filter((s) => !s.open).reduce((a, b) => (b.worst < a.worst ? b : a));
  text($("verdict"), `Baştan başlayan hesap ${t.targets} hedefe vardı, sonra ${day(open.time)} ${new Date(open.time).getUTCFullYear()} tarihli ${open.side} işlemi takıldı: giriş ${price(open.entry)}, hedef ${price(open.target)}. 1000 dolar ${num(t.worth)} dolara indi. Kırmızı olmayanlar da rahat değildi: ${shortMonth(hard.from)} ${new Date(hard.from).getUTCFullYear()} başlangıcında bir işlem yolda ${pct(-hard.worst, 1)} ters gitti.`);
}

segment("kind", [["0", "Normal"], ["1", "Heikin Ashi"]], () => Number(live.ashi), (v) => { live.ashi = v === "1"; render(); });
text($("version"), RULE.version);
$("sound").checked = stored(SOUND) === "1";
$("sound").addEventListener("change", () => remember(SOUND, $("sound").checked ? "1" : "0"));
document.addEventListener("click", () => { if ($("sound").checked) unlockSound(); });
document.addEventListener("visibilitychange", () => { if (!document.hidden) { live.clockKnown = false; pull(); } });
addEventListener("resize", render);
fetch("deneme.json", { cache: "no-cache" }).then((r) => r.json()).then((t) => { renderTest(t); show($("test"), true); }).catch(() => {});
setInterval(render, 1000);
setInterval(pull, POLL_MS);
pull();
