import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { IPHONE, openBrowser, openLive, preparePage, runConnectionTest } from "./browser.mjs";
import { SIGNAL } from "./moments.mjs";

const folder = fileURLToPath(new URL("../shots/", import.meta.url));
mkdirSync(folder, { recursive: true });
const site = await openBrowser();
const { close } = SIGNAL;
const size = (width) => ({ width, height: 844 });
const save = (page, name) => page.screenshot({ path: `${folder}${name}.png`, fullPage: true });

async function live(name, width, start, pattern, { dead, act, events } = {}) {
  const s = await openLive(site, { start, viewport: size(width), dead, events, device: width < 760 ? IPHONE : {} });
  await s.until(pattern);
  if (act) await act(s);
  await s.page.waitForTimeout(1200);
  await save(s.page, `${name}-${width}`);
  await s.page.context().close();
}

async function connection(mode, width) {
  const { page } = await preparePage(site.browser, mode, size(width));
  await runConnectionTest(page, site.base);
  await save(page, `test-${mode}-${width}`);
  await page.context().close();
}

const EVENT = { title: "ABD enflasyonu (TÜFE)", lines: [], impact: "Yüksek", coins: ["BTC", "ETH"] };
const waiting = /kırılma ihtimali|ötesinde/;
const jobs = [
  ...[360, 390, 768, 1280].flatMap((w) => [
    () => live("wait", w, close - 200000, waiting),
    () => live("signal", w, close - 5000, /Giriş endeksi \d/),
  ]),
  () => live("armed", 390, close - 70000, /Hazırlan/),
  () => live("late", 390, close + 310000, /Giriş süresi doldu/),
  () => live("last-minutes", 390, close + 200000, /Son dakikalar/),
  () => live("ten-late", 390, close + 150000, /Son dakikalar|Hâlâ açık/, { act: ({ page }) => page.click("#hz button:nth-child(1)") }),
  () => live("event", 390, close - 5000, /Sinyal vardı ama açılmaz/, { events: [{ ...EVENT, timeMs: close + 900000 }] }),
  () => live("mexc", 390, close - 5000, /Giriş endeksi \d/, { act: ({ page }) => page.click("[data-mexc]:visible") }),
  () => live("trades", 390, close - 5000, /Giriş endeksi \d/, {
    act: async (s) => {
      await s.page.click("[data-took]:visible");
      await s.page.click("#kt button:nth-child(2)");
      await s.page.click("#ktab button:nth-child(3)");
    },
  }),
  () => live("loading", 390, close - 200000, /yükleniyor/, { dead: ["rest"] }),
  () => live("stale", 390, close - 200000, /Bağlantı koptu/, { dead: ["okxCandle"] }),
  () => live("result", 390, close - 5000, /Giriş endeksi \d/, { act: async (s) => { await s.page.click("#hz button:nth-child(1)"); await s.skip(591000); await s.until(/Tahmin (doğru|yanlış)/); } }),
  () => live("panels", 390, close - 200000, waiting, { act: async ({ page }) => { await page.click("#bstat"); await page.click("#bset"); await page.click("#kt button:nth-child(2)"); } }),
  () => connection("blocked", 390),
  () => connection("working", 390),
];
try {
  await Promise.all(Array.from({ length: 4 }, async () => { while (jobs.length) await jobs.shift()(); }));
} finally {
  await site.close();
}
