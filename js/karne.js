import { liveRecord } from "./book.js";
import { drawBars, barAt } from "./chart.js";
import { COINS, ENOUGH, HORIZONS } from "./config.js";
import { $, colour, html, segment } from "./dom.js";
import { breakEven } from "./engine.js";
import { NAMES, day, hhmm, monthYear, num, pct, shortDay } from "./format.js";
import { LABELS } from "./signals.js";

const screen = { record: "test", tab: "research" };
const rate = ({ won, lost }, digits = 1) => pct(won / (won + lost) * 100, digits);
const all = ({ won, lost, tied }) => won + lost + tied;

// ---- past: days that no rule had seen ----

function drawPast(core, past) {
  const h = core.settings.horizon, left = $("kl"), right = $("kr");
  if (!past) { left.textContent = right.textContent = "Geçmiş test yükleniyor."; return; }
  const p = past.horizons[h], { total, coins, monthly } = p, be = breakEven(core.settings.payout);
  const cell = (value, name) => `<div><b>${value}</b><span>${name}</span></div>`;
  left.innerHTML = `<p class="mut">Geçmiş test isabeti, ${h} dk</p><p class="big">${rate(total)}</p><p class="sm mut">${day(past.fromMs)} ${new Date(past.fromMs).getUTCFullYear()} ile ${day(past.toMs)} ${new Date(past.toMs).getUTCFullYear()} arası, ${num(past.days)} gün. Kural kurulurken bu günlere hiç bakılmadı.</p>`
    + `<div class="kv">${cell(num(all(total)), "Toplam sinyal")}${cell(`${num(total.won)} / ${num(total.lost)}`, "Doğru / yanlış")}`
    + `${cell(rate(p.strong), `Güçlü, ${num(all(p.strong))} sinyal`)}${cell(rate(p.normal), `Normal, ${num(all(p.normal))} sinyal`)}`
    + `${cell(rate(p.minuteLate), "1 dakika geç girince")}${cell(rate(p.silent), "Ahtapot kuralı, sessiz")}`
    + `${COINS.map((c) => cell(rate(coins[c]), NAMES[c])).join("")}</div>`
    + `<p class="sm mut gap">Kuralın kurulduğu 94 günde ${rate(p.firstPackage)} görünmüştü. O sayı fazla iyimserdi. Güçlü ve Normal ayrımı da bu günlere bakılarak seçildi, bu yüzden ekranda Güçlü için bir puan eksik gösterilir.</p>`;
  right.innerHTML = `<h3>Aylık isabet, ${h} dk</h3><svg id="wk" role="img" aria-label="Aylık isabet grafiği"></svg><p class="tip" id="wt" style="margin-top:4px">Bir aya dokun, ayrıntısını gör.</p><details><summary>Tablo olarak göster</summary><table><tr><th>Ay</th><th>İsabet</th><th>Doğru / toplam</th></tr>${monthly.map((m) => `<tr><td>${monthYear(m.startMs)}</td><td>${rate(m)}</td><td>${num(m.won)} / ${num(m.won + m.lost)}</td></tr>`).join("")}</table></details>`;
  const svg = $("wk");
  const choose = (e) => {
    const i = barAt(svg, monthly, e.clientX - svg.getBoundingClientRect().left), m = monthly[i];
    $("wt").textContent = `${monthYear(m.startMs)}: ${rate(m)}, ${num(m.won + m.lost)} sinyalin ${num(m.won)} tanesi doğru`;
    drawBars(svg, monthly, be, i);
  };
  svg.addEventListener("pointerdown", choose);
  svg.addEventListener("pointermove", choose);
  new ResizeObserver(() => drawBars(svg, monthly, be)).observe(svg);
}

// ---- live: what this phone has written down ----

const MARK = { won: '<b class="up">✓</b>', lost: '<b class="dn">✗</b>', tie: "=", unresolved: "–" };
const mark = (result) => MARK[result] ?? '<span class="mut">…</span>';
const side = (word) => `<span style="color:${colour(word)}">${word}</span>`;
const when = (ms) => `${shortDay(ms)} ${hhmm(ms)}`;
const share = (c) => (c.settled >= ENOUGH ? pct(c.rate, 1) : `${c.settled}/${ENOUGH}`);

const TABS = {
  research: ["Araştırma", (r) => r.research, () => "Mum kapandığı anda girilseydi. Kuralın kendi isabeti."],
  executable: ["1 dk sonra", (r) => r.executable, () => "Sinyali ekranda görüp bir dakika sonra girilseydi. Sayfa kapalıyken gelenler sayılmaz."],
  own: ["İşlemlerim", (r) => r.own, () => "“Bu işlemi açtım” dediğin işlemler."],
};

function ownTrades(trades) {
  if (!trades.length) return '<p class="sm mut gap">Henüz işlem yok. Sinyal çıkınca kartta “Bu işlemi açtım” düğmesi belirir.</p>';
  const row = (t) => {
    const unsure = t.result && t.resolvedBy !== "mexc-live", choice = (own, word) => `<button type="button" data-own="${own}" data-id="${t.id}" data-at="${t.at}" aria-pressed="${t.final === own}">${word}</button>`;
    return `<li><span>${when(t.at)} ${t.coin} ${side(t.side)} ${t.horizon} dk</span><span>${mark(t.final)}</span>${unsure ? `<span class="ask">${t.own ? "Senin yazdığın sonuç:" : t.result === "unresolved" ? "Sonucu bulamadım. MEXC ne dedi?" : "Yaklaşık sonuç. MEXC başka dediyse düzelt:"} ${choice("won", "Kazandı")}${choice("lost", "Kaybetti")}</span>` : ""}</li>`;
  };
  return `<ul class="own">${trades.slice(0, 20).map(row).join("")}</ul>`;
}

function drawLive(core) {
  const h = core.settings.horizon, r = liveRecord([...core.book.values()], h);
  const [, of, about] = TABS[screen.tab], c = of(r), enough = c.settled >= ENOUGH;
  html($("kbody"), `<p class="mut">Canlı isabet, ${h} dk</p><p class="big">${enough ? pct(c.rate, 1) : "–"}</p><p class="sm mut">${enough ? "" : `Henüz az kayıt, ${c.settled}/${ENOUGH}. `}${about()}</p>`
    + `<div class="kv"><div><b>${num(c.won)} / ${num(c.lost)}</b><span>Doğru / yanlış</span></div><div><b>${num(c.tied)}</b><span>Berabere</span></div></div>`
    + (screen.tab === "own" ? ownTrades(r.trades) : "")
    + (screen.tab === "research" && r.away ? `<p class="sm mut gap">${num(r.away)} sinyal sayfa kapalıyken oluştu ve sonradan eklendi. Sayfayı günde bir kez açman yeter.</p>` : ""));
  const lines = [["NEXUS, hepsi", r.research], ["Güçlü", r.strong], ["Normal", r.normal], ["Ahtapot, sessiz", r.silent], ["Haber saatinde kapatılan", r.event]];
  html($("kr"), `<h3>Hangisi daha iyi, ${h} dk</h3><p class="sm mut">İsabet, ${ENOUGH} biten kayıttan sonra yazılır.</p><table><tr><th>Kural</th><th>Biten</th><th>İsabet</th></tr>${lines.map(([name, x]) => `<tr><td>${name}</td><td>${num(x.settled)}</td><td>${share(x)}</td></tr>`).join("")}</table>`
    + `<p class="sm mut gap">Güvenilir sayı için ilerleme: ${num(r.slots)} / 370 bağımsız kayıt</p><div class="bar"><i style="width:${Math.min(100, r.slots / 3.7).toFixed(1)}%"></i></div>`
    + `<h3 class="gap">Son sinyaller</h3>${r.latest.length ? `<table class="last"><tr><th>Saat</th><th>Sinyal</th>${HORIZONS.map((x) => `<th>${x}</th>`).join("")}</tr>${r.latest.map((s) => `<tr><td>${when(s.closeTime)}</td><td>${s.coin} ${side(s.side)}<small>${s.strong === null ? "" : LABELS[s.strong]}</small></td>${HORIZONS.map((x) => `<td>${mark(s.results[x])}</td>`).join("")}</tr>`).join("")}</table>` : '<p class="sm mut">Henüz sinyal yok.</p>'}`);
}

let drawn = "";
/** Draws only when the numbers, the horizon or the payout changed. */
export function renderKarne(core, past, force = false) {
  const { horizon, payout } = core.settings, live = screen.record === "live";
  const key = live ? `live|${screen.tab}|${horizon}|${core.bookVersion}` : `test|${horizon}|${payout}|${Boolean(past)}`;
  if (key === drawn && !force) return;
  if (live !== drawn.startsWith("live") || !drawn) {
    $("kl").innerHTML = live ? '<div class="seg tight" id="ktab" role="group" aria-label="Canlı kayıt türü"></div><div id="kbody"></div>' : "";
    // The other view wrote here without the cache, so it gets a fresh node.
    $("kr").replaceWith(Object.assign(document.createElement("div"), { id: "kr", className: "card" }));
    if (live) segment("ktab", Object.entries(TABS).map(([k, [name]]) => [k, name]), () => screen.tab, (v) => { screen.tab = v; renderKarne(core, past); });
  }
  drawn = key;
  if (live) drawLive(core); else drawPast(core, past);
}

export function buildKarne(core, past) {
  segment("kt", [["test", "Geçmiş test"], ["live", "Canlı"]], () => screen.record, (v) => { screen.record = v; renderKarne(core, past()); });
  $("kl").addEventListener("click", ({ target }) => {
    const b = target.closest("[data-own]");
    if (b) core.correctTrade(b.dataset.id, Number(b.dataset.at), b.dataset.own);
  });
}
