import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hhmm } from "../js/format.js";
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
    const dimmed = () => s.page.locator("#pcs article").nth(coin === "BTC" ? 0 : 1).locator(".off").count();
    assert.equal(await dimmed(), 4, "the big word and the three small ones");
    await s.skip(close + 594000 - await s.page.evaluate(() => Date.now()));
    await s.until(/Tahmin (doğru|yanlış) çıktı\. Endeks/);
    assert.equal(await dimmed(), 2, "only 30 and 60 minutes are still running");
    assert.match(await card(s.page, "cd"), /^Fark-?\d/);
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
      // Without the live candle the chart names the last closed one, not an invented one.
      if (id === "okxCandle") assert.match(await s.page.textContent("#ctip"), new RegExp(`^${hhmm(close - 600000)}  açılış \\d.* hacim (?!0,0 )\\d`));
      assert.equal(await s.page.locator("#pcs article").count(), 2);
      await s.page.waitForFunction(() => document.querySelector("#kl").textContent.includes("%65,3"), null, { timeout: 5000 });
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

  test("a socket stuck after a return reloads the page once, never while our own site is out of reach", async () => {
    const reloads = async (s) => {
      await s.page.evaluate(() => {
        window.before = true;
        window.WebSocket = class { close() {} send() {} };
      });
      await s.skip(20000);
      return s.page.waitForFunction(() => !window.before, null, { timeout: 9000 }).then(() => true, () => false);
    };
    const [online, offline] = await Promise.all([live({ start: close - 200000 }), live({ start: close - 200000 })]);
    await Promise.all([online, offline].map((s) => s.until(/kırılma ihtimali|ötesinde/)));
    await offline.page.route("**/version.json", (route) => route.abort());
    assert.deepEqual(await Promise.all([reloads(online), reloads(offline)]), [true, false]);
    await online.until(/kırılma ihtimali|ötesinde/);
    assert.equal(await reloads(online), false, "a second time within a minute");
    await Promise.all([finish(online), finish(offline)]);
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

test("storage recovers after the browser drops its connection", async () => {
  const page = await (await site.browser.newContext()).newPage();
  await page.goto(`${site.base}test.html`);
  const result = await page.evaluate(async () => {
    const { openStore } = await import("./js/store.js");
    const store = await openStore();
    const record = { id: "x", closeTime: 5, n: 1 };
    await store.add(record);
    store.db.close();
    const second = await store.add({ ...record, n: 2 });
    store.db.close();
    await store.update("x", (r) => { r.n += 10; });
    store.db.close();
    return [store.persistent, second.n, (await store.recent(5)).map((r) => r.n), await store.recent(6)];
  });
  assert.deepEqual(result, [true, 1, [11], []]);
  await page.context().close();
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
