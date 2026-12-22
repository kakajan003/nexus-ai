import { stopLight, liveRecord, witnessed } from "./book.js";
import { candleText, drawCandles, sparkline } from "./chart.js";
import { exportFile, importFile } from "./backup.js";
import { CANDLE_MS, COINS, DET, ENOUGH, HORIZONS, LISTENERS, LIVE, LIVE_FEEDS, MAIN_HORIZON, OCTO, PAYOUT, RULE_VERSION, SILENT_VERSION, SITE_VERSION, SOCKETS, TRIAL } from "./config.js";
import { Core } from "./core.js";
import { $, colour, el, html, put, segment, show, text, tone } from "./dom.js";
import { breakEven } from "./engine.js";
import { NAMES, hhmm, longDay, money, num, pct } from "./format.js";
import { buildKarne, renderKarne } from "./karne.js";
import { GROUPS, detectorLine, pushSummary } from "./push-texts.js";
import { LABELS } from "./signals.js";
import { beep, unlockSound } from "./sound.js";
import { openStore } from "./store.js";
import { analysis, countdown, footline, probLabel, tendencyLine, why } from "./texts.js";
import { mayReload, reloadFresh } from "./update.js";

const screen = { chartCoin: "BTC", minutes: 5, analysisCoin: "BTC", hoverX: null };
let core, pastTest = null;

const TONES = { LONG: "up", SHORT: "dn" };
const ARROWS = { LONG: "M22 32V13M14 20l8-8 8 8", SHORT: "M22 12v19M14 24l8 8 8-8", BEKLE: "M17 15v14M27 15v14" };
const arrow = (word) => `<svg width="44" height="44" viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="21" fill="none" stroke="${colour(word)}" stroke-width="1.5"/><path d="${ARROWS[word]}" fill="none" stroke="${colour(word)}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
/** Only there can the button open an app. */
const isPhone = /iPhone|iPad/.test(navigator.userAgent) || (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1);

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
<div class="dir" data-dir><span data-arrow></span><b data-word role="status">BEKLE</b><span class="tag" data-label hidden></span></div>
<p class="tend" data-tend hidden></p><p class="why" data-why></p><div class="cd" data-cd></div>
<div class="act" data-act hidden><button type="button" class="go" data-mexc>MEXC’i aç</button><button type="button" data-took>Bu işlemi açtım</button></div>
<div class="nums"><div><b data-prob>–</b><span data-problabel>Olasılık</span></div><div><b data-past>–</b><span data-pastlabel>Geçmiş isabet</span></div><div><b data-live>–</b><span data-livelabel>Canlı isabet</span></div></div>
<div class="h3" role="group" aria-label="${NAMES[coin]} üç süre"></div><p class="sm mut" data-foot></p>`;
  const parts = { card, small: {} };
  for (const name of ["price", "dir", "arrow", "word", "label", "tend", "why", "cd", "act", "mexc", "took", "prob", "problabel", "past", "pastlabel", "live", "livelabel", "foot"]) {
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
  parts.mexc.hidden = !isPhone;
  parts.mexc.addEventListener("click", openMexc);
  parts.took.addEventListener("click", () => {
    const { record } = core.view(coin), { horizon } = core.settings;
    if (!record) return;
    if (record.trades.some((t) => t.horizon === horizon)) core.cancelTrade(record.id, horizon); else core.openTrade(record.id, horizon);
    render();
  });
  return parts;
}

const TAGLINES = { 10: "Çabuk giriş ister", 30: "Ana süre", 60: "En zayıf" };

/** Opens the app and nothing else: no direction and no amount leave this page. */
function openMexc() {
  if (core.settings.mexcReady) location.href = "shortcuts://run-shortcut?name=MEXC";
  else $("mexc").showModal();
}

function buildSettings() {
  const say = (message) => { $("smsg").textContent = message; };
  $("listen").addEventListener("change", (e) => { core.change({ listen: e.target.checked }); render(); });
  const sound = $("sound");
  sound.checked = core.settings.sound;
  sound.addEventListener("change", () => {
    core.change({ sound: sound.checked });
    if (sound.checked) { unlockSound(); setTimeout(() => beep(`test ${Date.now()}`, 1), 150); }
    say(sound.checked ? "Ses açık. Telefonun sessiz modundaysa duyulmaz." : "Ses kapalı.");
  });
  $("export").addEventListener("click", async () => {
    try { say(await exportFile(core)); } catch { say("Kayıtlar okunamadı."); }
  });
  $("import").addEventListener("change", async ({ target }) => {
    const [file] = target.files;
    if (!file) return;
    try { say(await importFile(core, file)); } catch { say("Kayıtlar yazılamadı."); }
    target.value = "";
    render();
  });
  $("mexchelp").hidden = !isPhone;
  $("mexchelp").addEventListener("click", () => $("mexc").showModal());
  $("mexcno").addEventListener("click", () => $("mexc").close());
  $("mexcyes").addEventListener("click", () => { core.change({ mexcReady: true }); $("mexc").close(); openMexc(); });
}

const market = {}, cards = {}, horizonButtons = {};

function build() {
  $("panel").replaceChildren(...COINS.map((c) => (market[c] = buildMarket(c)).card));
  $("pcs").replaceChildren(...COINS.map((c) => (cards[c] = buildCard(c)).card));
  $("hz").replaceChildren(...HORIZONS.map((h) => {
    const b = horizonButtons[h] = el("button");
    b.type = "button";
    b.append(el("b", "", `${h} dk`), el("small", "", TAGLINES[h]));
    b.addEventListener("click", () => chooseHorizon(h));
    return b;
  }));
  const coins = COINS.map((c) => [c, c]);
  segment("ca", coins, () => screen.chartCoin, (v) => { screen.chartCoin = v; drawChart(); });
  segment("ct", [[5, "5 dk"], [15, "15 dk"]], () => screen.minutes, (v) => { screen.minutes = v; drawChart(); });
  segment("aa", coins, () => screen.analysisCoin, (v) => { screen.analysisCoin = v; render(); });
  buildKarne(core, () => pastTest);
  buildSettings();
  for (const [button, panel] of [["bstat", "psrc"], ["bset", "pset"]]) {
    $(button).addEventListener("click", () => {
      $(panel).hidden = !$(panel).hidden;
      $(button).setAttribute("aria-expanded", String(!$(panel).hidden));
    });
  }
  const pay = $("pay");
  Object.assign(pay, { min: PAYOUT.min, max: PAYOUT.max, value: core.settings.payout });
  pay.addEventListener("input", () => { core.change({ payout: Number(pay.value) }); renderPayout(); render(); });
  const chart = $("cv");
  const hover = (e) => { screen.hoverX = e.clientX - chart.getBoundingClientRect().left; drawChart(); };
  chart.addEventListener("pointermove", hover);
  chart.addEventListener("pointerdown", hover);
  chart.addEventListener("pointerleave", () => { screen.hoverX = null; drawChart(); });
  new ResizeObserver(() => drawChart()).observe(chart);
  $("reload").addEventListener("click", () => { $("reload").disabled = true; reloadFresh(); });
  $("ver").textContent = `Kural ${RULE_VERSION}, sessiz kural ${SILENT_VERSION}, site ${SITE_VERSION}.`;
  renderPayout();
}

function chooseHorizon(horizon) {
  core.change({ horizon });
  render();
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

function clockBlock(view) {
  const clock = countdown(view);
  if (!clock) return "";
  const { label, value, fill, zones, at } = clock, width = (x) => (Math.max(0, Math.min(1, x)) * 100).toFixed(1);
  const bar = zones ? `<div class="zones">${zones.map((z) => `<span style="flex:${z.share}"${z.on ? ' class="on"' : ""}>${pct(z.prob)}</span>`).join("")}<i style="left:${width(at)}%"></i></div>`
    : fill === undefined ? "" : `<div class="bar"><i style="width:${width(fill)}%;background:var(--${clock.tone})"></i></div>`;
  return `<div class="row"><span class="mut">${label}</span><b${clock.tone === "amb" ? ' class="amb"' : ""}>${value}</b></div>${bar}`;
}

function renderNumbers(c, view) {
  const { horizon, strong } = view, past = pastTest?.horizons[horizon];
  text(c.prob, pct(view.prob));
  text(c.problabel, probLabel(view));
  const total = past && (strong === null ? past.total : past[strong ? "strong" : "normal"]);
  text(c.past, total ? pct(total.won / (total.won + total.lost) * 100, 1) : "–");
  text(c.pastlabel, total ? `Geçmiş isabet, ${strong === null ? "" : `${LABELS[strong]}, `}${num(total.won + total.lost + total.tied)} sinyal` : "Geçmiş isabet");
  const live = liveNumbers(horizon).research;
  text(c.live, live.settled >= ENOUGH ? pct(live.rate, 1) : "–");
  text(c.livelabel, live.settled >= ENOUGH ? `Canlı isabet, ${num(live.settled)} sinyal` : `Canlı isabet, ${live.settled}/${ENOUGH} kayıt`);
}

let counted = { key: "" };
/** The live numbers of one horizon; counted again only after the book changed. */
function liveNumbers(horizon) {
  const key = `${core.bookVersion}|${horizon}`;
  if (counted.key !== key) counted = { key, value: liveRecord([...core.book.values()], horizon) };
  return counted.value;
}

function renderCard(view) {
  const c = cards[view.coin], { word, horizon, record, state } = view;
  text(c.price, money(view.coin, view.price));
  tone(c.dir, `dir ${TONES[word] ?? "mut"}${view.dimmed ? " off" : ""}`);
  html(c.arrow, arrow(word));
  text(c.word, word);
  show(c.label, view.strong !== null && state !== "ARMED");
  text(c.label, LABELS[view.strong] ?? "");
  tone(c.label, `tag${view.strong ? " strong" : ""}`);
  const lean = ["WAIT", "ARMED"].includes(state) ? tendencyLine(view) : "";
  show(c.tend, lean !== "");
  text(c.tend, lean);
  const reason = why(view);
  put(c.why, "why", `${reason.tone}|${reason.lead}|${reason.text}`, () => {
    c.why.replaceChildren(...(reason.tone ? [el("b", reason.tone, reason.lead), reason.text.slice(reason.lead.length)] : [reason.text]));
  });
  html(c.cd, (record && !view.gated && state !== "EVENT" ? "" : rail(view)) + clockBlock(view));
  const trade = record?.trades.find((t) => t.horizon === horizon), canEnter = state === "SIGNAL" && !view.gated && !view.stale;
  const canTell = record && !view.gated && ["SIGNAL", "LATE"].includes(state) && !trade?.result;
  show(c.act, Boolean((canEnter && isPhone) || canTell));
  show(c.mexc, canEnter && isPhone);
  show(c.took, Boolean(canTell));
  text(c.took, trade ? "Kaydedildi, geri al" : "Bu işlemi açtım");
  renderNumbers(c, view);
  text(c.foot, footline(view));
  for (const h of HORIZONS) {
    const small = c.small[h], other = h === horizon ? view : core.view(view.coin, h);
    text(small.word, other.word);
    small.word.style.color = colour(other.word);
    small.word.className = other.dimmed ? "off" : "";
    text(small.prob, pct(other.prob));
    small.button.setAttribute("aria-pressed", String(h === horizon));
  }
}

const tick = (ok) => `<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="${ok ? "#22c985" : "#92949e"}" stroke-width="2.2" stroke-linecap="round" role="img" aria-label="${ok ? "tuttu" : "tutmadı"}"><path d="${ok ? "m4 11 4 4 8-9" : "M5 10h10"}"/></svg>`;
const percent = (x) => Math.max(0, Math.min(100, x || 0)).toFixed(0);

function silentRow(view) {
  const note = view.provisional?.note, score = note?.score ?? null;
  const words = score === null ? "Şu an ölçülemiyor." : `Mum şimdi kapansa skoru ${num(score, 2)} olurdu, sınırı ${num(OCTO.threshold, 2)}. ${note.pass ? `Sinyal verirdi: ${note.side}.` : "Sinyal vermezdi."}`;
  const { silent } = liveNumbers(view.horizon);
  return `<div class="det"><h3>Ahtapot <span class="tag">Sessiz</span></h3><span class="o mut">${note?.pass ? note.side : "–"}</span><p class="sm mut">${words} Canlı kaydı: ${num(silent.settled)} biten sinyal.</p><div class="bar"><i style="width:${percent(score / OCTO.threshold * 50)}%"></i><u style="left:50%"></u></div></div>`;
}

function renderAnalysis(view) {
  const a = analysis(view), quiet = ["LOADING", "STALE"].includes(view.state);
  const rows = a ? a.rows.map((r) => `<div class="det"><h3>${r.name}</h3><span class="o" style="color:${r.out === "GÜÇLÜ" ? "var(--vio)" : colour(r.out)}">${r.out}</span><p class="sm mut">${r.text}</p><div class="bar"><i style="width:${percent(r.fill)}%"></i><u style="left:${r.mark.toFixed(1)}%"></u></div></div>`).join("")
    : `<p>${view.state === "LOADING" ? "Geçmiş mumlar yükleniyor." : "Veri eski, analiz durdu."}</p>`;
  html($("dets"), `<p class="grp">Karar verenler, geçmişte ölçüldü. Beyaz çizgi gereken eşik.</p>${rows}<p class="grp gap">Dinleyenler, sinyali etkilemez.</p>${quiet ? "" : silentRow(view)}`);
  const checks = a?.checks ?? [], met = checks.filter(([, ok]) => ok).length;
  const streak = pastTest?.horizons[view.horizon].longestLosingStreak;
  html($("cons"), `<h3>${NAMES[view.coin]} kararı</h3><p class="big${view.dimmed ? " off" : ""}" style="color:${colour(view.word)}">${view.word}</p><p class="mut sm">${a ? `${met}/5 şart tuttu. Hepsi gerekir, çoğunluk yetmez.` : "Şartlar şu an ölçülemiyor."}</p>`
    + `<ul class="chk">${checks.map(([name, ok]) => `<li>${tick(ok)}<span>${name}</span></li>`).join("")}</ul>`
    + (view.record && streak ? `<p class="sm mut" style="border-top:1px solid var(--line);padding-top:12px">Aleyhte: kural geçmişte ${view.horizon} dakikada en uzun ${num(streak)} kez üst üste yanıldı.</p>` : ""));
}

function renderLight() {
  const light = stopLight([...core.book.values()], core.settings.payout), node = $("light");
  show(node, light.state !== "go");
  tone(node, `card note ${light.state}`);
  text(node, light.state === "stop" ? `Son ${TRIAL} canlı sinyalde isabet ${pct(light.rate)}, başabaşın altında. İşlem açma.`
    : `Deneme dönemi ${light.n}/${TRIAL}. Dolana kadar parasız izle.`);
}

/** "Kim itiyor?": what the listeners say about the five minutes that end now. */
function renderPush(view) {
  const { listener } = core, S = view.provisional?.push ?? null, push = S === null ? 0 : S < 0 ? -1 : 1;
  $("listen").checked = core.settings.listen;
  text($("kimst"), listener.on ? `${listener.alive}/${LISTENERS.length} kaynak, ${num(listener.bytes / 1e6, 1)} MB` : "Kapalı");
  text($("kimrec"), `Kayıt: ${num(witnessed([...core.book.values()]))} biten aday, bir şey söylemek için ${num(DET.enough)} gerekli. Bu izler karara karışmaz.`);
  const det = listener.on && push ? listener.witness(view.coin, push, Math.floor(view.now / 1000) * 1000) : null;
  text($("kimsum"), det ? pushSummary(det, push) : listener.on ? "Fiyat verisi bekleniyor." : "");
  html($("kimrows"), det ? GROUPS.map(([group, ids]) => `<p class="grp gap">${group}</p>${ids.map((id) => {
    const line = detectorLine(id, det[id]);
    return `<div class="det"><h3>${line.name}</h3><span class="o ${line.tone}">${line.word}</span><p class="sm mut">${line.text}</p></div>`;
  }).join("")}`).join("") : "");
}

/** One tone for "get ready", two for a signal that can be entered. */
function ring(view) {
  if (!core.settings.sound || view.gated || view.stale) return;
  if (view.state === "ARMED") beep(`ready ${view.coin} ${Math.floor(view.now / CANDLE_MS)}`, 1);
  if (view.state === "SIGNAL") beep(view.record.id, 2);
}

const TAGS = { Bağlı: "ok", Yavaş: "warn", Yedek: "warn", Bağlanıyor: "", Kapalı: "" };
const ROLES = { mexcIndex: "sonucu belirler", okxCandle: "kararı besler", okxPublic: "fiyat ve yedek endeks" };

function renderSources() {
  const { sockets } = core.feeds;
  const backup = COINS.some((c) => core.feeds.indexSource(c) === "okx");
  const state = (id) => (id === "okxPublic" && backup && sockets[id].status === "Bağlı" ? "Yedek" : sockets[id].status);
  const extra = core.listener.sockets, listed = [...SOCKETS.filter((s) => LIVE_FEEDS.includes(s.id)), ...LISTENERS];
  const rows = listed.map(({ id, label }) => {
    const live = LIVE_FEEDS.includes(id), status = live ? state(id) : extra[id]?.status ?? "Kapalı";
    const age = (live ? sockets[id] : extra[id])?.age() ?? Infinity;
    return [label, ROLES[id] ?? "yalnızca “Kim itiyor?” için", Number.isFinite(age) ? `${num(age / 1000, 1)} sn` : "", status];
  });
  rows.push(["Ekonomik takvim", "haber saatinde sinyali kapatır", "", core.events ? "Bağlı" : "Bağlanıyor"]);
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
    ring(view);
    if (coin === screen.analysisCoin) { renderAnalysis(view); renderPush(view); }
  }
  renderSources();
  put($("light"), "book", `${core.bookVersion}|${core.settings.payout}`, renderLight);
  renderKarne(core, pastTest);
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

// ---- events ----

function renderEvents() {
  const now = core.feeds.now(), known = core.events ?? [];
  const next = known.filter((e) => e.timeMs > now - LIVE.eventMs).sort((a, b) => a.timeMs - b.timeMs).slice(0, 6);
  const cardsList = next.map((e) => {
    const card = el("div", "card"), list = el("ul"), row = el("div", "row"), shut = e.timeMs - now <= LIVE.eventMs;
    list.append(...e.lines.map((line) => el("li", "", line)));
    row.append(el("span", `tag${shut ? " warn" : ""}`, shut ? "Şu an sinyal kapalı" : `Etki ${e.impact.toLocaleLowerCase("tr-TR")}`), el("span", "sm mut", e.coins.join(" ve ")));
    card.append(el("h3", "", e.title), el("p", "mut sm", `${longDay(e.timeMs)}, ${hhmm(e.timeMs)}`), ...(e.lines.length ? [list] : []), row);
    return card;
  });
  if (core.events && !next.length) {
    const card = el("div", "card");
    card.append(el("h3", "", "Takvim bitti"), el("p", "sm mut", "Listede ileri tarihli olay kalmadı. Yenilenene kadar haber saatleri sinyali kapatmaz."));
    cardsList.push(card);
  }
  const news = el("div", "card"), row = el("div", "row");
  row.append(el("span", "tag", "Kaynak bekliyor"));
  news.append(el("h3", "", "ETF ve kripto haberleri"), el("p", "sm mut", "Ücretsiz ve güvenilir bir haber kaynağı bağlanınca burada saat, kaynak ve etki etiketiyle listelenecek."), row);
  $("ev").replaceChildren(...cardsList, news);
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
  loadFile("data/events.json", (e) => { core.events = e.events; renderEvents(); });
  await core.start();
  build();
  render();
  renderEvents();
  loadFile("data/performance.json", (p) => { pastTest = p; render(); });
  setInterval(render, 250);
  setInterval(drawChart, 500);
  setInterval(renderEvents, 60000);
  checkVersion();
  setInterval(checkVersion, LIVE.versionCheckMs);
  let touched = false;
  document.addEventListener("click", () => {
    if (core.settings.sound) unlockSound();
    if (touched) return;
    touched = true;
    keepAwake();
    // Asks the browser not to throw the records away when space runs low.
    navigator.storage?.persist?.().catch(() => {});
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) return;
    core.resume();
    if (touched) keepAwake();
  });
  addEventListener("pageshow", (e) => { if (e.persisted) core.resume(); });
}
