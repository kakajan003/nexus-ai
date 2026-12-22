import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { openBrowser, openLive, preparePage, runConnectionTest } from "./browser.mjs";
import { SIGNAL } from "./moments.mjs";

const folder = fileURLToPath(new URL("../shots/", import.meta.url));
mkdirSync(folder, { recursive: true });
const site = await openBrowser();
const { close } = SIGNAL;
const size = (width) => ({ width, height: 844 });
const save = (page, name) => page.screenshot({ path: `${folder}${name}.png`, fullPage: true });

async function live(name, width, start, pattern, { dead, act } = {}) {
  const s = await openLive(site, { start, viewport: size(width), dead });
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

const waiting = /kırılma ihtimali|ötesinde/;
const jobs = [
  ...[360, 390, 768, 1280].flatMap((w) => [
    () => live("wait", w, close - 200000, waiting),
    () => live("signal", w, close - 5000, /Giriş endeksi \d/),
  ]),
  () => live("armed", 390, close - 70000, /Hazırlan/),
  () => live("late", 390, close + 120000, /Giriş süresi doldu/),
  () => live("loading", 390, close - 200000, /yükleniyor/, { dead: ["rest"] }),
  () => live("stale", 390, close - 200000, /Bağlantı koptu/, { dead: ["okxCandle"] }),
  () => live("result", 390, close - 5000, /Giriş endeksi \d/, { act: async (s) => { await s.skip(591000); await s.until(/Tahmin (doğru|yanlış)/); } }),
  () => live("panels", 390, close - 200000, waiting, { act: async ({ page }) => { await page.click("#bstat"); await page.click("#bset"); await page.click("#kt button:nth-child(2)"); } }),
  () => connection("blocked", 390),
  () => connection("working", 390),
];
try {
  await Promise.all(Array.from({ length: 4 }, async () => { while (jobs.length) await jobs.shift()(); }));
} finally {
  await site.close();
}
