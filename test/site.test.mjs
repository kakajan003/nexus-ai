import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { openBrowser, openLive } from "../tools/browser.mjs";
import { SIGNAL } from "../tools/moments.mjs";

let site;
before(async () => { site = await openBrowser(); });
after(async () => { await site?.close(); });

const PHONE = { width: 390, height: 844 };
const { close, coin, side } = SIGNAL;
const live = (options) => openLive(site, { viewport: PHONE, ...options });
const card = (page, name) => page.locator(`#pcs article`).nth(coin === "BTC" ? 0 : 1).locator(`[data-${name}]`).textContent();
const finish = async ({ page, errors }) => { assert.deepEqual(errors, []); await page.context().close(); };

describe("live site", { concurrency: 4 }, () => {
  test("waiting, then armed without looking like a signal", async () => {
    const s = await live({ start: close - 97000 });
    await s.until(/5 dakikalık mum|ötesinde/);
    await s.until(/Hazırlan\. Mum \d+ saniye sonra/);
    assert.equal(await card(s.page, "word"), "BEKLE");
    await finish(s);
  });

  test("signal survives a reload, becomes late, and ends with a result", async () => {
    const s = await live({ start: close - 6000 });
    await s.until(/Giriş için kalan/);
    assert.equal(await card(s.page, "word"), side);
    await s.until(/Giriş endeksi \d/);
    const foot = await card(s.page, "foot");
    await s.page.reload();
    await s.until(/Giriş için kalan/);
    assert.equal(await card(s.page, "foot"), foot);
    await s.skip(60000);
    await s.until(/Giriş süresi doldu, yeni işlem açma\./);
    await s.skip(close + 594000 - await s.page.evaluate(() => Date.now()));
    await s.until(/Tahmin (doğru|yanlış) çıktı\. Endeks/);
    assert.equal(await card(s.page, "foot"), foot);
    await finish(s);
  });

  test("lost candles stop the direction, the page stays", async () => {
    const s = await live({ start: close - 200000 });
    await s.until(/kırılma ihtimali|ötesinde/);
    s.down.add("okxCandle");
    await s.until(/Bağlantı koptu, tahmin durduruldu/, 25000);
    assert.equal(await card(s.page, "word"), "BEKLE");
    assert.match(await s.page.textContent("#panel"), /\d/);
    await finish(s);
  });

  test("any single source missing from the start never blanks the page", async () => {
    await Promise.all(["mexcIndex", "okxCandle", "okxPublic", "rest"].map(async (id) => {
      const s = await live({ start: close - 200000, dead: [id] });
      await s.until({ mexcIndex: /kırılma ihtimali|ötesinde/, okxPublic: /kırılma ihtimali|ötesinde/, okxCandle: /Bağlantı koptu/, rest: /yükleniyor, \d+\/1800/ }[id]);
      if (id === "mexcIndex") await s.page.waitForSelector("#notice:not([hidden])");
      assert.equal(await s.page.locator("#pcs article").count(), 2);
      assert.match(await s.page.textContent("#kl"), /%65,3/);
      await finish(s);
    }));
  });

  test("no sideways scroll at any width; every button answers", async () => {
    await Promise.all([360, 390, 768, 1280].map(async (width) => {
      const s = await live({ start: close - 200000, viewport: { width, height: 844 } });
      const { page } = s;
      await s.until(/kırılma ihtimali|ötesinde/);
      const fits = async (what) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${what} at ${width}`);
      await fits("start");
      await page.click("#bstat");
      await page.click("#bset");
      await fits("panels");
      await page.fill("#pay", "60");
      assert.match(await page.textContent("#bev"), /%62,5/);
      await page.click("#hz button:nth-child(3)");
      assert.match(await page.textContent("#pcs"), /başabaşın altında/);
      for (const id of ["#ca", "#ct", "#aa", "#kt"]) await page.click(`${id} button:nth-child(2)`);
      assert.match(await page.textContent("#kl"), /Canlı karne henüz kurulmadı/);
      await fits("end");
      await page.reload();
      await s.until(/başabaşın altında/);
      assert.equal(await page.inputValue("#pay"), "60");
      await finish(s);
    }));
  });

  test("a newer version is offered, never forced", async () => {
    const page = await (await site.browser.newContext({ viewport: PHONE })).newPage();
    await page.route("**/version.json", (route) => route.fulfill({ json: { version: "99.0.0" } }));
    await page.goto(site.base);
    await page.waitForSelector("#update:not([hidden])");
    await Promise.all([page.waitForEvent("load"), page.click("#reload")]);
    await page.context().close();
  });
});

test("a mix of old and new files after a deploy repairs itself", async () => {
  const page = await (await site.browser.newContext({ viewport: PHONE })).newPage();
  let served = 0;
  await page.route("**/js/config.js", async (route) => {
    if (served++) await route.continue();
    else await route.fulfill({ contentType: "text/javascript", body: 'export const SITE_VERSION = "0.1.0";' });
  });
  await page.goto(site.base);
  await page.waitForSelector("#pcs article");
  await page.context().close();
});

test("no sample data or simulation from the design reached the site", () => {
  const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
  for (const name of ["index.html", "js/ui.js", "js/texts.js", "js/chart.js", "js/core.js", "js/feeds.js"]) {
    assert.doesNotMatch(read(name), /örnek|temsilî|45719|44786|console\.|TODO/i, name);
  }
});
