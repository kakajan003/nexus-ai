import { $, el, segment, show, text, tone } from "../../js/dom.js";
import { hhmm, minutes, num, pct, shortMonth } from "../../js/format.js";
import { beep, unlockSound } from "../../js/sound.js";
import { START, feed, freshBook, readBook } from "./book.js";
import { drawChart } from "./chart.js";
import { candlesSince, clockOffset } from "./feed.js";
import { LiveFunding, paidRates } from "./funding.js";
import { fundingOf } from "./money.js";
import { cell, pairs, table } from "./page-parts.js";
import { RULE, liquidity } from "./rule.js";
import { Wallet } from "./wallet.js";
import { closeOf, decision, duration, price, settle, signed, usd, when } from "./words.js";

const POLL_MS = 3000, STALE_MS = 20000, FUNDING_MS = 600000, BOOK = "iki-mum-book", SOUND = "iki-mum-sound";
const stored = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
// Without storage the page simply counts again from the first candle.
const remember = (key, value) => { try { localStorage.setItem(key, value); } catch { /* Nothing is lost. */ } };

const live = { book: readBook(stored(BOOK)) ?? freshBook(), forming: null, pools: null, heardAt: null, offset: 0, clockKnown: false, busy: false, ready: false, ashi: false, rates: null };
const funding = new LiveFunding(), wallet = new Wallet({ stored, remember, changed: () => render() });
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

/** Without them the list still stands, and says that funding is not in it. */
async function pullRates() {
  try { live.rates = await paidRates(START, now()); } catch { /* Asked again later. */ }
}

const view = () => ({ book: live.book, forming: live.forming, now: now(), stale: stale(), liquidity: live.pools });

function renderTrades({ trades, position }) {
  const { signals, raw } = live.book, { rates } = live, { x, amount } = wallet, key = `${trades.length}|${signals.length}|${raw}|${position?.time}|${rates?.length}|${x}|${amount}`;
  if ($("trades").dataset.key === key) return;
  $("trades").dataset.key = key;
  const net = (t) => t.net + fundingOf(t, rates ?? []), curve = [RULE.capital];
  for (const t of trades) curve.push(curve.at(-1) * (1 + net(t)));
  text($("since"), `Gerçek OKX mumlarıyla, belgenin başladığı günden beri, 300 mum stop ile. Sayfa kapalıyken olanlar da eklenir. ${rates ? "Bybit fonlaması kazançların içinde." : "Bybit’in geçmiş fonlaması okunamadı, kazançlara katılmadı."}`);
  show($("sum"), true);
  pairs($("sum"), [
    ["1000 $, kaldıraçsız", num(curve.at(-1), 0)], [`${num(amount, amount % 1 ? 2 : 0)} $, ${x}x, toplam`, usd(trades.reduce((sum, t) => sum + wallet.of(t, rates).money, 0))],
    ["Hedefe değen", `${trades.filter((t) => t.hit).length} / ${trades.length}`], ["Süzgeçten geçen sinyal", `${signals.length} / ${raw}`],
  ]);
  const side = (s) => (s === "LONG" ? "up" : "dn");
  const rows = [...trades].reverse().map((t) => {
    const { money, wiped } = wallet.of(t, rates);
    return [
      cell(t.side, side(t.side), when(closeOf(t.time)), duration(t.exitTime - t.time)), cell(price(t.entry), "", `hedef ${price(t.target)}`, t.hit ? "hedefe değdi" : "300 mum, stop"),
      cell(signed(net(t)), net(t) < 0 ? "dn" : "", wiped ? `${usd(money)}, bitti` : usd(money), `en kötü ${signed(t.worst, 1)}`),
    ];
  });
  if (position) rows.unshift([cell(position.side, side(position.side), when(closeOf(position.time))), cell(price(position.entry), "", `hedef ${price(position.target)}`), cell("–", "", "hâlâ açık")]);
  $("trades").replaceChildren(rows.length ? table(["Yön", "Giriş", "Net"], rows) : el("p", "mut gap", "Henüz işlem yok."));
}

function render() {
  const old = stale();
  text($("stat"), live.heardAt === null ? "Bağlanıyor" : old ? `Bağlantı yok, son veri ${hhmm(live.heardAt + live.offset)}` : "OKX bağlı");
  $("dot").style.background = live.heardAt === null ? "var(--amb)" : old ? "var(--dn)" : "var(--up)";
  if (!live.ready) return;
  const { bars } = live.book.state, current = live.forming ?? bars.at(-1), d = decision(view());
  text($("px"), price(current.c));
  text($("word"), d.word);
  tone($("word"), `word ${old ? "mut" : d.tone}`);
  text($("lead"), old ? "Veri eski." : d.lead);
  tone($("lead"), d.fresh ? d.tone : "amb");
  text($("why"), old ? "Bağlantı gelene kadar bu karta göre işlem yapma." : d.text);
  show($("rows"), true);
  pairs($("rows"), d.rows);
  text($("clock"), old || !live.forming ? "" : `Mum kapanışına ${minutes(closeOf(live.forming.t) - now())}`);
  const settled = settle(live.book, live.forming);
  drawChart($("cv"), { bars, forming: live.forming, ashi: live.ashi, trade: settled.position ?? settled.trades.at(-1), open: Boolean(settled.position) });
  wallet.render({ position: settled.position, current, ticker: funding.value, now: now(), rates: live.rates });
  renderTrades(settled);
}

function renderTest(t) {
  const lost = t.starts.filter((s) => s.worth < RULE.capital), closed = t.targets + t.stops;
  $("risk").replaceChildren(el("b", "", "Bu kural iki yılda zarar etti. "), `${closed} işlemin ${t.targets} tanesi hedefe değdi, ${t.stops} tanesi 300 mumda stop oldu. Buna rağmen kaldıraçsız 1000 dolar ${num(t.worth)} dolara indi. En kötü stop `, el("span", "nb", `${signed(t.worst.net / 100, 1)}.`));
  show($("risk"), true);
  text($("period"), `22 Aralık 2024 ile 22 Aralık 2026 arası, gerçek OKX mumları. ${num(t.signals)} sinyalin ${num(t.passed)} tanesi süzgeçten geçti.`);
  pairs($("facts"), [
    ["Hedefe değen", `${pct(t.targets / closed * 100, 1)}`], ["Başa baş için gereken", pct(t.needed, 1)], ["Doğru işlem, ortalama", signed(t.gain / 100)], ["Stop, ortalama", signed(-t.loss / 100)],
  ]);
  const line = (name, key) => [name, pct(t.alone[key], 1), pct(t.toss[key], 1)];
  $("numbers").replaceChildren(
    table(["Sinyaller tek tek", "Bu kural", "Yazı tura"], [line("1 günde hedefe değdi", "day"), line("300 mumda değdi", "limit"), line("Önce %5’ten çok ters gitti", "over5")]),
    el("p", "mut sm gap", "Yazı tura: rastgele anda, rastgele yöne, aynı uzaklıktaki hedefle girilen işlemler. İki sütun birbirine yakın, yani hedefe değmenin çoğu hedefin yakın olmasından gelir."),
    table(["Yönü bildi", "İsabet", "Sinyal"], Object.entries(t.direction).map(([m, x]) => [`${m} dakika sonra`, pct(x.hit, 1), num(x.n)])),
    el("p", "mut sm gap", "MEXC’in 10, 30 ve 60 dakikalık tahminleri için uygun değil: yön isabeti yarıdan az."),
  );
  $("starts").replaceChildren(...t.starts.map((s) => { const li = el("li", s.worth < RULE.capital ? "bad" : "", `${shortMonth(s.from)} ${new Date(s.from).getUTCFullYear() % 100}`); li.append(el("b", "", num(s.worth))); return li; }));
  text($("verdict"), `${t.starts.length} başlangıcın ${lost.length} tanesi zararda bitti.`);
}

segment("kind", [["0", "Normal"], ["1", "Heikin Ashi"]], () => Number(live.ashi), (v) => { live.ashi = v === "1"; render(); });
text($("version"), RULE.version);
$("sound").checked = stored(SOUND) === "1";
$("sound").addEventListener("change", () => remember(SOUND, $("sound").checked ? "1" : "0"));
document.addEventListener("click", () => { if ($("sound").checked) unlockSound(); });
document.addEventListener("visibilitychange", () => { if (!document.hidden) { live.clockKnown = false; pull(); } });
addEventListener("resize", render);
fetch("deneme.json", { cache: "no-cache" }).then((r) => r.json()).then((t) => { renderTest(t); show($("test"), true); wallet.learn(t); render(); }).catch(() => {});
setInterval(render, 1000);
setInterval(pull, POLL_MS);
setInterval(pullRates, FUNDING_MS);
pull();
pullRates();
