import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { openBrowser, preparePage, runConnectionTest } from "../tools/browser.mjs";

let site;
before(async () => { site = await openBrowser(); });
after(async () => { await site?.close(); });

const PHONE = { width: 390, height: 844 };
const tags = (page, id) => page.locator(`#${id} .tag`).allTextContents();

describe("test.html", { concurrency: true }, () => {
test("every exchange blocked: no exception, each failure is shown", async () => {
  const { page, errors } = await preparePage(site.browser, "blocked", PHONE);
  await runConnectionTest(page, site.base);
  assert.deepEqual(errors, []);
  assert.deepEqual(await tags(page, "sockets"), Array(6).fill("Engelli"));
  assert.deepEqual(await tags(page, "rest"), [...Array(6).fill("Engelli"), "Bağlı"]);
  assert.equal(await page.textContent("#vtitle"), "Eksik: OKX canlı mumları, OKX geçmiş mumları, endeks fiyatı (MEXC veya OKX)");
  await page.close();
});

test("everything reachable: works, and the report can be copied", async () => {
  const { page, errors } = await preparePage(site.browser, "working", PHONE);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await runConnectionTest(page, site.base);
  assert.deepEqual(errors, []);
  assert.deepEqual(await tags(page, "sockets"), Array(6).fill("Bağlı"));
  assert.deepEqual(await tags(page, "rest"), Array(7).fill("Bağlı"));
  assert.equal(await page.textContent("#vtitle"), "Site bu bağlantıda çalışır");
  await page.click("#copy");
  await page.waitForFunction(() => document.getElementById("copied").textContent.startsWith("Kopyalandı"));
  const report = await page.evaluate(() => navigator.clipboard.readText());
  assert.match(report, /mexcIndex: Bağlı/);
  assert.match(report, /ortalama fark %0,0100/);
  await page.click("#start");
  assert.equal(await page.isVisible("#verdict"), false);
  await page.close();
});

test("no sideways scroll and no third-party request on load", async () => {
  for (const width of [360, 390, 768, 1280]) {
    const { page, errors, external } = await preparePage(site.browser, "blocked", { width, height: 800 });
    for (const name of ["", "test.html"]) {
      await page.goto(site.base + name);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} at ${width}`);
    }
    assert.deepEqual([errors, external], [[], []]);
    await page.close();
  }
});
});
