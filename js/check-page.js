import {
  CLOCK_SAMPLES, COINS, REST_TIMEOUT_MS, SITE_VERSION, SOCKETS, TEST_DURATION_MS, TIME_ZONE, mexcIndexUrl, okxCandlesUrl,
  openInterestUrl,
} from "./config.js";
import { checkAudio, checkStorage, checkWakeLock } from "./device.js";
import { parseInterest, parseMexcRows, parseOkxRows } from "./messages.js";
import { SocketProbe, probeRest } from "./probe.js";

const $ = (id) => document.getElementById(id);
const TONE = { Bağlı: "ok", Yavaş: "warn", "Veri yok": "bad", Engelli: "bad" };
const num = (x, digits = 0) => (Number.isFinite(x)
  ? x.toLocaleString("tr-TR", { minimumFractionDigits: digits, maximumFractionDigits: digits }) : "–");
const sec = (ms) => (Number.isFinite(ms) ? `${num(ms / 1000, 1)} sn` : "–");
const clock = (ms) => new Intl.DateTimeFormat("tr-TR", {
  timeZone: TIME_ZONE, dateStyle: "short", timeStyle: "medium", hour12: false,
}).format(ms);

let run = null;

function restChecks() {
  const now = Date.now();
  const okx = (coin, history) => ({
    id: "okxRest", label: `OKX ${history ? "eski" : "geçmiş"} mumlar, ${coin}`, parse: parseOkxRows, minRows: 90,
    url: okxCandlesUrl(`${coin}-USDT-SWAP`, history ? { history, limit: 100, after: now - 2 * 86400000 } : {}),
  });
  const mexc = (coin) => ({
    id: "mexcRest", label: `MEXC geçmiş endeks, ${coin}`, parse: parseMexcRows,
    url: mexcIndexUrl(`${coin}_USDT`, Math.floor(now / 1000) - 3600, Math.floor(now / 1000)),
  });
  return [
    ...COINS.map((c) => okx(c, false)), ...COINS.map((c) => okx(c, true)), ...COINS.map(mexc),
    ...COINS.map((coin) => ({
      id: "bybitRest", label: `Bybit açık pozisyon, ${coin}`, url: openInterestUrl(coin, now),
      parse: (body) => { const rows = parseInterest(body); return { count: rows.length, newest: rows[0]?.[0] ?? null, gaps: 0 }; },
    })),
    {
      id: "events", label: "Takvim dosyası", url: "data/events.json", crossOrigin: false,
      parse: (body) => ({ count: body.events.length, newest: null, gaps: 0 }),
    },
  ];
}

function onData(state, feedId, message) {
  if (message.ts !== null && ["mexcIndex", "okxPublic"].includes(feedId)) {
    state.offsets.push(message.ts - Date.now());
    if (state.offsets.length > CLOCK_SAMPLES) state.offsets.shift();
  }
  const [coin] = message.coins;
  if (message.index === null || !coin) return;
  const pair = state.index[coin];
  const at = performance.now();
  pair[feedId] = { price: message.index, at };
  const { mexcIndex, okxPublic } = pair;
  if (feedId === "mexcIndex" && okxPublic && at - okxPublic.at < 10000) {
    pair.gaps.push((mexcIndex.price / okxPublic.price - 1) * 100);
  }
}

const average = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : NaN);

function socketDetail(s) {
  if (!s.openMs && s.openMs !== 0) return s.failures ? `${s.failures} deneme başarısız` : "bağlanıyor";
  const parts = [`açılış ${sec(s.openMs)}`, `ilk veri ${sec(s.firstMs)}`, `saniyede ${num(s.perSecond, 1)} mesaj`,
    `en uzun sessizlik ${sec(s.silence)}`];
  if (s.coins.length === 1) parts.push(`yalnız ${s.coins[0]} geldi`);
  if (s.drops) parts.push(`${s.drops} kopma`);
  if (s.parseErrors) parts.push(`${s.parseErrors} okuma hatası`);
  if (s.error) parts.push(`hata: ${s.error}`);
  return parts.join(", ");
}

function restDetail(r) {
  if (!r) return "bekleniyor";
  const parts = [];
  if (r.http) parts.push(`HTTP ${r.http}`);
  if (r.error) parts.push(r.error === "CORS" ? "adres açık ama tarayıcı okumaya izin vermiyor (CORS)" : r.error);
  if (r.rows !== null) parts.push(`${num(r.rows)} satır`);
  if (r.newest) parts.push(`en yeni ${num((r.at - r.newest) / 60000)} dk önce`);
  if (r.gaps) parts.push(`${r.gaps} boşluk`);
  parts.push(sec(r.ms));
  return parts.join(", ");
}

function collect(state) {
  const sockets = state.probes.map((p) => ({ id: p.feed.id, label: p.feed.label, ...p.snapshot() }));
  const rest = state.rest.map((r) => ({
    id: r.check.id, label: r.check.label, status: r.result?.status ?? "Deneniyor", works: r.result?.works ?? false, result: r.result,
  }));
  return { sockets, rest };
}

function verdict(state, { sockets, rest }) {
  const socket = (id) => sockets.find((s) => s.id === id).works;
  const okxIndex = COINS.every((c) => state.index[c].okxPublic);
  const okxRest = rest.filter((r) => r.id === "okxRest").every((r) => r.works);
  const missing = [];
  if (!socket("okxCandle")) missing.push("OKX canlı mumları");
  if (!okxRest) missing.push("OKX geçmiş mumları");
  if (!socket("mexcIndex") && !okxIndex) missing.push("endeks fiyatı (MEXC veya OKX)");
  const notes = [];
  if (state.interrupted) notes.push("Sayfa test sırasında arka plana geçti. Sonuç güvenilir değil, testi tekrar başlat.");
  if (!missing.length && !socket("mexcIndex")) notes.push("MEXC endeksi gelmedi, yerine OKX endeksi kullanılır.");
  return { title: missing.length ? `Eksik: ${missing.join(", ")}` : "Site bu bağlantıda çalışır", notes, works: !missing.length };
}

function row(label, status, detail) {
  const el = document.createElement("div");
  el.className = "trow";
  const name = document.createElement("span"), tag = document.createElement("span"), text = document.createElement("p");
  name.textContent = label;
  tag.className = `tag ${TONE[status] ?? ""}`;
  tag.textContent = status;
  text.textContent = detail;
  el.append(name, tag, text);
  return el;
}

function render(state) {
  const data = collect(state);
  $("sockets").replaceChildren(...data.sockets.map((s) => row(s.label, s.status, socketDetail(s))));
  $("rest").replaceChildren(...data.rest.map((r) => row(r.label, r.status, restDetail(r.result))));
  $("device").replaceChildren(...state.device.map((d) => row(d.label, d.result?.status ?? "Deneniyor", d.result?.detail ?? "bekleniyor")));
  $("index").replaceChildren(...COINS.map((coin) => {
    const { mexcIndex, okxPublic, gaps } = state.index[coin];
    const digits = coin === "BTC" ? 1 : 2;
    const both = mexcIndex && okxPublic;
    return row(`${coin} endeksi`, both ? `ortalama fark %${num(average(gaps), 4)}` : "–",
      `MEXC ${num(mexcIndex?.price, digits)}, OKX ${num(okxPublic?.price, digits)}`);
  }), row("Saat farkı", state.offsets.length ? sec(Math.max(...state.offsets)) : "–", "Borsa saati ile telefonun saati arasındaki fark"));
  return data;
}

function buildReport(state, data, v) {
  const lines = [
    `NEXUS AI bağlantı raporu, site ${SITE_VERSION}`,
    `Zaman: ${clock(state.startedAt)} (Aşkabat), süre ${num(TEST_DURATION_MS / 1000)} sn`,
    `Tarayıcı: ${navigator.userAgent}`,
    `Sonuç: ${v.title}`, ...v.notes.map((n) => `Not: ${n}`), "", "CANLI",
  ];
  for (const s of data.sockets) {
    lines.push(`${s.id}: ${s.status}; ${socketDetail(s)}`);
    const silence = Object.entries(s.coinSilence).map(([c, ms]) => `${c} ${sec(ms)}`);
    if (silence.length) lines.push(`  coin sessizliği: ${silence.join(", ")}`);
    const channels = Object.entries(s.channels).map(([c, n]) => `${c} ${n}`);
    if (channels.length) lines.push(`  kanallar: ${channels.join(", ")}`);
  }
  lines.push("", "GEÇMİŞ");
  for (const r of data.rest) lines.push(`${r.label}: ${r.status}; CORS ${r.result?.cors ?? "–"}; ${restDetail(r.result)}`);
  lines.push("", "ENDEKS");
  for (const coin of COINS) {
    const { mexcIndex, okxPublic, gaps } = state.index[coin];
    const worst = gaps.length ? Math.max(...gaps.map(Math.abs)) : NaN;
    lines.push(`${coin}: MEXC ${num(mexcIndex?.price, 2)}, OKX ${num(okxPublic?.price, 2)}, ortalama fark %${num(average(gaps), 4)}, en büyük %${num(worst, 4)}`);
  }
  lines.push(`Saat farkı: ${state.offsets.length ? sec(Math.max(...state.offsets)) : "–"}`, "", "TELEFON");
  for (const d of state.device) lines.push(`${d.label}: ${d.result?.status ?? "–"}; ${d.result?.detail ?? "–"}`);
  return lines.join("\n");
}

function finish(state) {
  clearInterval(state.timer);
  for (const p of state.probes) p.stop();
  state.wakeLock?.release().catch(() => {});
  const data = render(state), v = verdict(state, data);
  $("progress").hidden = true;
  $("verdict").hidden = false;
  $("vtitle").textContent = v.title;
  $("vtitle").className = v.works ? "" : "mut";
  $("vnote").textContent = [...v.notes, "Şimdi “Raporu kopyala” düğmesine dokun ve sohbete yapıştır."].join(" ");
  $("report").value = buildReport(state, data, v);
  $("copy").hidden = false;
  $("start").disabled = false;
  $("start").textContent = "Testi tekrar başlat";
  run = null;
}

function tick(state) {
  const passed = performance.now() - state.begun;
  $("fill").style.width = `${Math.min(100, passed / TEST_DURATION_MS * 100)}%`;
  $("left").textContent = `${num(Math.max(0, Math.ceil((TEST_DURATION_MS - passed) / 1000)))} saniye kaldı. Bu sayfada kal, telefonu kilitleme.`;
  if (passed >= TEST_DURATION_MS) finish(state); else render(state);
}

function start() {
  if (run) return;
  const state = run = {
    startedAt: Date.now(), begun: performance.now(), interrupted: document.hidden, offsets: [], wakeLock: null,
    index: Object.fromEntries(COINS.map((c) => [c, { mexcIndex: null, okxPublic: null, gaps: [] }])),
    rest: restChecks().map((check) => ({ check, result: null })),
  };
  // Wake lock and audio come first: iPhone allows them only directly inside the tap.
  state.device = [
    ["Ses", checkAudio()],
    ["Ekranı açık tutma", checkWakeLock((lock) => {
      if (run === state) state.wakeLock = lock; else lock.release().catch(() => {});
    })],
    ["Telefonda kayıt", checkStorage()],
  ].map(([label, promise]) => {
    const item = { label, result: null };
    promise.then((result) => { item.result = result; });
    return item;
  });
  state.probes = SOCKETS.map((feed) => new SocketProbe(feed, (message) => onData(state, feed.id, message)));
  for (const p of state.probes) p.start();
  for (const item of state.rest) {
    probeRest({ timeoutMs: REST_TIMEOUT_MS, ...item.check }).then((result) => { item.result = { ...result, at: Date.now() }; });
  }
  $("start").disabled = true;
  $("start").textContent = "Test sürüyor";
  $("copy").hidden = $("verdict").hidden = $("report").hidden = true;
  $("copied").textContent = "";
  $("progress").hidden = $("results").hidden = false;
  state.timer = setInterval(() => tick(state), 500);
  tick(state);
}

async function copyReport() {
  try {
    await navigator.clipboard.writeText($("report").value);
    $("copied").textContent = "Kopyalandı. Şimdi sohbete yapıştır.";
  } catch {
    $("report").hidden = false;
    $("report").focus();
    $("report").select();
    $("copied").textContent = "Otomatik kopyalanamadı. Aşağıdaki yazıya basılı tut, “Tümünü Seç” ve “Kopyala”ya dokun.";
  }
}

document.addEventListener("visibilitychange", () => { if (run && document.hidden) run.interrupted = true; });
$("start").addEventListener("click", start);
$("copy").addEventListener("click", copyReport);
$("ver").textContent = `Site sürümü ${SITE_VERSION}`;
