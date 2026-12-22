import { CANDLE_MS, COINS, HORIZONS, LIVE, LIVE_FEEDS, PAYOUT, PROB, RULE_VERSION, SITE_VERSION, SOCKETS } from "./config.js";
import { candleText, drawCandles, drawWeeks, sparkline, weekAt } from "./chart.js";
import { Core } from "./core.js";
import { breakEven } from "./engine.js";
import { NAMES, day, hhmm, longDay, money, num, pct } from "./format.js";
import { openStore } from "./store.js";
import { analysis, countdown, footline, why } from "./texts.js";
import { mayReload, reloadFresh } from "./update.js";

const $ = (id) => document.getElementById(id);
const screen = { chartCoin: "BTC", minutes: 5, analysisCoin: "BTC", record: "test", hoverX: null };
let core, pastTest = null, events = null;

/** Touches the page only when something changed, so a tap never lands on a replaced button. */
const cache = new WeakMap();
function put(node, key, value, apply) {
  let seen = cache.get(node);
  if (!seen) cache.set(node, seen = {});
  if (seen[key] === value) return;
  seen[key] = value;
  apply(value);
}
const text = (node, value) => put(node, "text", value, (v) => { node.textContent = v; });
const html = (node, value) => put(node, "html", value, (v) => { node.innerHTML = v; });
const tone = (node, value) => put(node, "class", value, (v) => { node.className = v; });

function el(tag, className = "", content = "") {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content) node.textContent = content;
  return node;
}

const TONES = { LONG: "up", SHORT: "dn" };
const COLOURS = { LONG: "var(--up)", SHORT: "var(--dn)" };
const colour = (word) => COLOURS[word] ?? "var(--mut)";
const ARROWS = { LONG: "M22 32V13M14 20l8-8 8 8", SHORT: "M22 12v19M14 24l8 8 8-8", BEKLE: "M17 15v14M27 15v14" };
const arrow = (word) => `<svg width="44" height="44" viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="21" fill="none" stroke="${colour(word)}" stroke-width="1.5"/><path d="${ARROWS[word]}" fill="none" stroke="${colour(word)}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

function segment(id, options, current, choose) {
  const box = $(id);
  const mark = () => { for (const b of box.children) b.setAttribute("aria-pressed", b.dataset.v === String(current())); };
  box.replaceChildren(...options.map(([value, label]) => {
    const b = el("button", "", label);
    b.type = "button";
    b.dataset.v = value;
    b.addEventListener("click", () => { choose(value); mark(); });
    return b;
  }));
  mark();
}

// ---- fixed parts of the page ----

function buildMarket(coin) {
  const card = el("div", "card mk");
  card.innerHTML = `<span class="sm mut">${NAMES[coin]}</span><b data-p>–</b><span class="sm"><span data-c>–</span> <span class="mut">24 saat</span></span><span class="sm mut" data-v>hacim –</span><svg viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true"><path fill="none" stroke="#92949e" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>`;
  const q = (s) => card.querySelector(s);
  return { card, price: q("[data-p]"), change: q("[data-c]"), volume: q("[data-v]"), line: q("path") };
}

function buildCard(coin) {
  const card = el("article", "card pc");
  card.setAttribute("aria-label", `${NAMES[coin]} tahmini`);
  card.innerHTML = `<div class="row"><h2>${NAMES[coin]} <span class="mut" style="display:block;font-size:14px;font-weight:400;margin-top:3px">${coin}USDT vadeli</span></h2><span class="px" data-price>–</span></div>
<div class="dir" data-dir><span data-arrow></span><b data-word role="status">BEKLE</b><span class="tag" data-trial>Deneme</span></div>
<p class="why" data-why></p><div class="cd" data-cd></div>
<div class="nums"><div><b data-prob>–</b><span data-problabel>Olasılık</span></div><div><b data-past>–</b><span data-pastlabel>Geçmiş isabet</span></div><div><b>–</b><span>Canlı kayıt, karne henüz kurulmadı</span></div></div>
<div class="h3" role="group" aria-label="${NAMES[coin]} üç süre"></div><p class="sm mut" data-foot></p>`;
  const parts = { card, small: {} };
  for (const name of ["price", "dir", "arrow", "word", "trial", "why", "cd", "prob", "problabel", "past", "pastlabel", "foot"]) {
    parts[name] = card.querySelector(`[data-${name}]`);
  }
  for (const h of HORIZONS) {
    const b = el("button");
    b.type = "button";
    b.innerHTML = `${h} dk<b>–</b><span>–</span>`;
    b.addEventListener("click", () => chooseHorizon(h));
    card.querySelector(".h3").append(b);
    parts.small[h] = { button: b, word: b.querySelector("b"), prob: b.querySelector("span") };
  }
  return parts;
}

const market = {}, cards = {}, horizonButtons = {};

function build() {
  $("panel").replaceChildren(...COINS.map((c) => (market[c] = buildMarket(c)).card));
  $("pcs").replaceChildren(...COINS.map((c) => (cards[c] = buildCard(c)).card));
  $("hz").replaceChildren(...HORIZONS.map((h) => {
    const b = horizonButtons[h] = el("button");
    b.type = "button";
    b.append(el("b", "", `${h} dk`), el("small", "", h === HORIZONS[0] ? "Ana sinyal" : "Deneme"));
    b.addEventListener("click", () => chooseHorizon(h));
    return b;
  }));
  const coins = COINS.map((c) => [c, c]);
  segment("ca", coins, () => screen.chartCoin, (v) => { screen.chartCoin = v; drawChart(); });
  segment("ct", [[5, "5 dk"], [15, "15 dk"]], () => screen.minutes, (v) => { screen.minutes = v; drawChart(); });
  segment("aa", coins, () => screen.analysisCoin, (v) => { screen.analysisCoin = v; render(); });
  segment("kt", [["test", "Geçmiş test"], ["live", "Canlı"]], () => screen.record, (v) => { screen.record = v; renderRecord(); });
  for (const [button, panel] of [["bstat", "psrc"], ["bset", "pset"]]) {
    $(button).addEventListener("click", () => {
      $(panel).hidden = !$(panel).hidden;
      $(button).setAttribute("aria-expanded", String(!$(panel).hidden));
    });
  }
  const pay = $("pay");
  Object.assign(pay, { min: PAYOUT.min, max: PAYOUT.max, value: core.settings.payout });
  pay.addEventListener("input", () => { core.change({ payout: Number(pay.value) }); renderPayout(); render(); renderRecord(); });
  const chart = $("cv");
  const hover = (e) => { screen.hoverX = e.clientX - chart.getBoundingClientRect().left; drawChart(); };
  chart.addEventListener("pointermove", hover);
  chart.addEventListener("pointerdown", hover);
  chart.addEventListener("pointerleave", () => { screen.hoverX = null; drawChart(); });
  new ResizeObserver(() => drawChart()).observe(chart);
  $("reload").addEventListener("click", () => { $("reload").disabled = true; reloadFresh(); });
  $("ver").textContent = `Kural ${RULE_VERSION}, site ${SITE_VERSION}.`;
  renderPayout();
}

function chooseHorizon(horizon) {
  core.change({ horizon });
  render();
  renderRecord();
}

function renderPayout() {
  text($("payv"), pct(core.settings.payout));
  text($("bev"), pct(breakEven(core.settings.payout), 1));
}

// ---- live parts ----

function renderMarket(view) {
  const m = market[view.coin], { closed, price } = view;
  text(m.price, money(view.coin, price));
  const dayCandles = closed.slice(-LIVE.dayCandles);
  if (dayCandles.length < LIVE.dayCandles || price === null) return;
  const change = (price / dayCandles[0].c - 1) * 100;
  text(m.change, `${change < 0 ? "▼" : "▲"} ${pct(Math.abs(change), 2)}`);
  tone(m.change, change < 0 ? "dn" : "up");
  put(m.card, "day", closed.at(-1).t, () => {
    m.volume.textContent = `hacim ${num(dayCandles.reduce((s, k) => s + k.v * k.c, 0) / 1e9, 1)} mr $`;
    m.line.setAttribute("d", sparkline(dayCandles.filter((_, i) => i % 9 === 8).map((k) => k.c)));
  });
}

function rail(view) {
  const levels = view.provisional?.levels;
  if (!levels || view.price === null) return "";
  const at = Math.max(2, Math.min(98, 7 + (view.price - levels.down) / (levels.up - levels.down) * 86));
  return `<div class="rail"><span class="up" style="left:0">LONG bölgesi</span><span class="dn" style="right:0">SHORT bölgesi</span><div class="t"></div><i style="left:${at.toFixed(1)}%"></i><em style="left:0">${money(view.coin, levels.down)}</em><em style="right:0">${money(view.coin, levels.up)}</em></div>`;
}

function renderCard(view) {
  const c = cards[view.coin], { word, horizon } = view;
  text(c.price, money(view.coin, view.price));
  tone(c.dir, `dir ${TONES[word] ?? "mut"}${view.dimmed ? " off" : ""}`);
  html(c.arrow, arrow(word));
  text(c.word, word);
  c.trial.hidden = horizon === HORIZONS[0];
  const reason = why(view);
  put(c.why, "why", `${reason.tone}|${reason.lead}|${reason.text}`, () => {
    c.why.replaceChildren(...(reason.tone ? [el("b", reason.tone, reason.lead), reason.text.slice(reason.lead.length)] : [reason.text]));
  });
  const clock = countdown(view);
  const bar = clock?.fill === undefined ? "" : `<div class="bar"><i style="width:${(Math.max(0, Math.min(1, clock.fill)) * 100).toFixed(1)}%;background:var(--${clock.tone})"></i></div>`;
  const count = clock ? `<div class="row"><span class="mut">${clock.label}</span><b${clock.tone === "amb" ? ' class="amb"' : ""}>${clock.value}</b></div>${bar}` : "";
  html(c.cd, (view.record && !view.gated ? "" : rail(view)) + count);
  const quiet = ["LOADING", "STALE"].includes(view.state);
  text(c.prob, quiet ? "–" : pct(PROB[horizon]));
  text(c.problabel, view.gated || PROB[horizon] <= breakEven(core.settings.payout) ? "Olasılık, başabaşın altında" : "Olasılık");
  const total = pastTest?.horizons[horizon].total;
  text(c.past, total ? pct(total.won / (total.won + total.lost) * 100, 1) : "–");
  text(c.pastlabel, total ? `Geçmiş isabet, ${num(total.won + total.lost + total.tied)} sinyal` : "Geçmiş isabet");
  text(c.foot, footline(view));
  for (const h of HORIZONS) {
    const small = c.small[h], other = h === horizon ? view : core.view(view.coin, h);
    text(small.word, other.word);
    small.word.style.color = colour(other.word);
    small.word.className = other.dimmed ? "off" : "";
    text(small.prob, quiet ? "–" : pct(PROB[h]));
    small.button.setAttribute("aria-pressed", String(h === horizon));
  }
}

const SILENT = [
  ["Likidite", "Likidasyon patlaması ve tek borsa kırılımı."], ["Emir defteri", "İşlem görmeden çekilen büyük duvarlar."],
  ["Türevler", "Açık pozisyon, yorgunluk ve spot farkı."], ["Haber", "Takvim ve başlıklar, yalnızca uyarı."],
];
const silentRows = SILENT.map(([name, about]) => `<div class="det"><h3>${name} <span class="tag">Sessiz</span></h3><span class="o mut">–</span><p class="sm mut">${about} Sınav kaydı 0/300.</p></div>`).join("");
const tick = (ok) => `<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="${ok ? "#22c985" : "#92949e"}" stroke-width="2.2" stroke-linecap="round" role="img" aria-label="${ok ? "tuttu" : "tutmadı"}"><path d="${ok ? "m4 11 4 4 8-9" : "M5 10h10"}"/></svg>`;

function renderAnalysis(view) {
  const a = analysis(view);
  const rows = a ? a.rows.map((r) => `<div class="det"><h3>${r.name}</h3><span class="o" style="color:${colour(r.out)}">${r.out}</span><p class="sm mut">${r.text}</p><div class="bar"><i style="width:${Math.max(0, Math.min(100, r.fill || 0)).toFixed(0)}%"></i><u style="left:${r.mark.toFixed(1)}%"></u></div></div>`).join("")
    : `<p>${view.state === "LOADING" ? "Geçmiş mumlar yükleniyor." : "Veri eski, analiz durdu."}</p>`;
  html($("dets"), `<p class="grp">Karar verenler, geçmişte ölçüldü. Beyaz çizgi gereken eşik.</p>${rows}<p class="grp gap">Dinleyenler, sinyali etkilemez. Henüz kurulmadı.</p>${silentRows}`);
  const checks = a?.checks ?? [], met = checks.filter(([, ok]) => ok).length;
  const streak = pastTest?.horizons[view.horizon].longestLosingStreak;
  html($("cons"), `<h3>${NAMES[view.coin]} kararı</h3><p class="big${view.dimmed ? " off" : ""}" style="color:${colour(view.word)}">${view.word}</p><p class="mut sm">${a ? `${met}/5 şart tuttu. Hepsi gerekir, çoğunluk yetmez.` : "Şartlar şu an ölçülemiyor."}</p>`
    + `<ul class="chk">${checks.map(([name, ok]) => `<li>${tick(ok)}<span>${name}</span></li>`).join("")}</ul>`
    + (view.record && streak ? `<p class="sm mut" style="border-top:1px solid var(--line);padding-top:12px">Aleyhte: kural geçmişte ${view.horizon} dakikada en uzun ${num(streak)} kez üst üste yanıldı.</p>` : ""));
}

const TAGS = { Bağlı: "ok", Yavaş: "warn", Yedek: "warn", Bağlanıyor: "", Kapalı: "" };
const ROLES = { mexcIndex: "sonucu belirler", okxCandle: "kararı besler", okxPublic: "fiyat ve yedek endeks" };

function renderSources() {
  const { sockets } = core.feeds;
  const backup = COINS.some((c) => core.feeds.indexSource(c) === "okx");
  const state = (id) => (id === "okxPublic" && backup && sockets[id].status === "Bağlı" ? "Yedek" : sockets[id].status);
  const rows = SOCKETS.map(({ id, label }) => {
    const live = LIVE_FEEDS.includes(id), status = live ? state(id) : "Kapalı";
    const age = live ? sockets[id].age() : Infinity;
    return [label, ROLES[id] ?? "dedektifler kurulunca açılacak", Number.isFinite(age) ? `${num(age / 1000, 1)} sn` : "", status];
  });
  rows.push(["Ekonomik takvim", "uyarı", "", events ? "Bağlı" : "Bağlanıyor"]);
  if (!$("psrc").hidden) {
    html($("src"), rows.map(([name, role, age, status]) => `<span>${name} <span class="mut sm">${role}</span></span><span class="mut sm">${age}</span><span class="tag ${TAGS[status] ?? "bad"}">${status}</span>`).join(""));
  }
  const alive = LIVE_FEEDS.filter((id) => ["Bağlı", "Yavaş"].includes(sockets[id].status)).length;
  const okx = sockets.okxCandle, broken = okx.lastAt !== null && okx.stale();
  text($("stxt"), broken ? "Bağlantı koptu" : alive ? `${alive} kaynak bağlı` : "Bağlanıyor");
  $("sdot").style.background = broken ? "var(--dn)" : alive === LIVE_FEEDS.length ? "var(--up)" : "var(--amb)";
  text($("age"), Number.isFinite(okx.age()) ? `veri ${num(okx.age() / 1000, 1)} sn` : "");
  const notes = [];
  if (backup && sockets.mexcIndex.status !== "Bağlanıyor") notes.push("MEXC endeksi yok, OKX endeksi kullanılıyor");
  if (core.storageFailed) notes.push("Telefon kayda izin vermiyor. Sayfa yenilenirse açık sinyal ekrandan silinebilir.");
  $("notice").hidden = !notes.length;
  text($("notice"), notes.join(". "));
}

function render() {
  const { horizon } = core.settings;
  for (const h of HORIZONS) horizonButtons[h].setAttribute("aria-pressed", String(h === horizon));
  for (const coin of COINS) {
    const view = core.view(coin);
    renderMarket(view);
    renderCard(view);
    if (coin === screen.analysisCoin) renderAnalysis(view);
  }
  renderSources();
}

function drawChart() {
  const view = core.view(screen.chartCoin), { coin, closed, provisional, price, now } = view;
  if (!provisional || price === null) { text($("ctip"), "Mumlar yükleniyor."); return; }
  const candles = closed.slice(-400), { candle, known } = provisional;
  if (known) {
    const running = now < candle.t + CANDLE_MS;
    candles.push(running ? { ...candle, c: price, h: Math.max(candle.h, price), l: Math.min(candle.l, price) } : candle);
  }
  const chosen = drawCandles($("cv"), {
    coin, candles, minutes: screen.minutes, price, levels: provisional.levels, marks: view.marks, hoverX: screen.hoverX,
  });
  if (chosen) text($("ctip"), candleText(coin, chosen));
}

// ---- events and past record ----

function renderEvents() {
  const cardsList = (events?.events ?? []).filter((e) => e.timeMs > core.feeds.now()).sort((a, b) => a.timeMs - b.timeMs).slice(0, 6).map((e) => {
    const card = el("div", "card"), list = el("ul"), row = el("div", "row");
    list.append(...e.lines.map((line) => el("li", "", line)));
    row.append(el("span", "tag", `Etki ${e.impact.toLocaleLowerCase("tr-TR")}`), el("span", "sm mut", e.coins.join(" ve ")));
    card.append(el("h3", "", e.title), el("p", "mut sm", `${longDay(e.timeMs)}, ${hhmm(e.timeMs)}`), ...(e.lines.length ? [list] : []), row);
    return card;
  });
  const news = el("div", "card"), row = el("div", "row");
  row.append(el("span", "tag", "Kaynak bekliyor"));
  news.append(el("h3", "", "ETF ve kripto haberleri"), el("p", "sm mut", "Ücretsiz ve güvenilir bir haber kaynağı bağlanınca burada saat, kaynak ve etki etiketiyle listelenecek."), row);
  $("ev").replaceChildren(...cardsList, news);
}

const rate = ({ won, lost }, digits = 1) => pct(won / (won + lost) * 100, digits);

function renderRecord() {
  const h = core.settings.horizon, left = $("kl"), right = $("kr");
  if (screen.record === "live") {
    left.innerHTML = `<p class="mut">Canlı isabet, ${h} dk</p><p class="big">–</p><p class="sm mut">Canlı karne henüz kurulmadı. Sinyaller şimdiden sonucu belli olmadan bu telefona kaydediliyor.</p>`;
    right.innerHTML = '<h3>Güvenilir sayı için ilerleme</h3><p class="sm mut" style="margin:6px 0 14px">Gerçek isabeti %60 olan bir kuralı başabaştan ayırmak için yaklaşık 370 bağımsız tahmin gerekir.</p><p class="sm mut">– / 370</p>';
    return;
  }
  if (!pastTest) { left.textContent = right.textContent = "Geçmiş test yükleniyor."; return; }
  const p = pastTest.horizons[h], { total, coins, weekly } = p, be = breakEven(core.settings.payout);
  const days = Math.floor((pastTest.toMs - pastTest.fromMs) / 86400000);
  left.innerHTML = `<p class="mut">Geçmiş test isabeti, ${h} dk</p><p class="big">${rate(total)}</p><p class="sm mut">${num(days)} gün, ${day(pastTest.fromMs)} ile ${day(pastTest.toMs)} arası.</p>`
    + `<div class="kv"><div><b>${num(total.won + total.lost + total.tied)}</b><span>Toplam tahmin${total.tied ? `, ${num(total.tied)} berabere` : ""}</span></div><div><b>${num(total.won)} / ${num(total.lost)}</b><span>Doğru / yanlış</span></div>`
    + COINS.map((c) => `<div><b>${rate(coins[c])}</b><span>${NAMES[c]}</span></div>`).join("")
    + `</div><div class="nums gap">${HORIZONS.map((x) => `<div><b>${rate(pastTest.horizons[x].total)}</b><span>${x} dk</span></div>`).join("")}</div>`;
  right.innerHTML = `<h3>Haftalık isabet, ${h} dk</h3><svg id="wk" role="img" aria-label="Haftalık isabet grafiği"></svg><p class="tip" id="wt" style="margin-top:4px">Bir haftaya dokun, ayrıntısını gör.</p><details><summary>Tablo olarak göster</summary><table><tr><th>Hafta başı</th><th>İsabet</th><th>Doğru / toplam</th></tr>${weekly.map((w) => `<tr><td>${day(w.startMs)}</td><td>${rate(w)}</td><td>${num(w.won)} / ${num(w.won + w.lost)}</td></tr>`).join("")}</table></details>`;
  const svg = $("wk");
  const choose = (e) => {
    const i = weekAt(svg, weekly, e.clientX - svg.getBoundingClientRect().left), w = weekly[i];
    $("wt").textContent = `${day(w.startMs)} haftası ${rate(w)}, ${num(w.won + w.lost)} tahminin ${num(w.won)} tanesi doğru`;
    drawWeeks(svg, weekly, be, i);
  };
  svg.addEventListener("pointerdown", choose);
  svg.addEventListener("pointermove", choose);
  new ResizeObserver(() => drawWeeks(svg, weekly, be)).observe(svg);
}

// ---- page life ----

async function sameOrigin(path) {
  const response = await fetch(path, { cache: "no-store" });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

async function loadFile(path, use, failures = 0) {
  try { use(await sameOrigin(path)); } catch {
    setTimeout(() => loadFile(path, use, failures + 1), LIVE.retryMs[Math.min(failures, LIVE.retryMs.length - 1)]);
  }
}

async function checkVersion() {
  try { $("update").hidden = (await sameOrigin("version.json")).version === SITE_VERSION; } catch { /* Offline: asked again later. */ }
}

/** WebKit sometimes leaves new sockets connecting forever after a return; only a reload helps. */
async function reloadStuck() {
  // Without a connection a reload would replace the page with the browser's error.
  try { await sameOrigin("version.json"); } catch { return; }
  if (mayReload()) location.reload();
}

async function keepAwake() {
  try { await navigator.wakeLock?.request("screen"); } catch { /* The phone may refuse, for example on low battery. */ }
}

export async function main() {
  core = new Core({ store: await openStore(), onStuck: reloadStuck });
  await core.start();
  build();
  render();
  renderRecord();
  renderEvents();
  loadFile("data/performance.json", (p) => { pastTest = p; render(); renderRecord(); });
  loadFile("data/events.json", (e) => { events = e; renderEvents(); });
  setInterval(render, 250);
  setInterval(drawChart, 500);
  setInterval(renderEvents, 60000);
  checkVersion();
  setInterval(checkVersion, LIVE.versionCheckMs);
  let touched = false;
  document.addEventListener("click", () => { if (!touched) { touched = true; keepAwake(); } });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) return;
    core.resume();
    if (touched) keepAwake();
  });
  addEventListener("pageshow", (e) => { if (e.persisted) core.resume(); });
}
