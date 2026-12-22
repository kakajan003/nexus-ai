import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hhmm } from "../js/format.js";
import { IPHONE, openBrowser, openLive } from "../tools/browser.mjs";
import { SIGNAL } from "../tools/moments.mjs";

let site;
before(async () => { site = await openBrowser(); });
after(async () => { await site?.close(); });

const PHONE = { width: 390, height: 844 };
const { close, coin, side } = SIGNAL;
const live = (options) => openLive(site, { viewport: PHONE, ...options });
const card = (page, name) => page.locator(`#pcs article`).nth(coin === "BTC" ? 0 : 1).locator(`[data-${name}]`).textContent();
const horizon = (page, k) => page.click(`#hz button:nth-child(${k})`);
const enter = async (page) => page.locator("#pcs article").nth(coin === "BTC" ? 0 : 1).locator("[data-took]").click();
const finish = async ({ page, errors }) => { assert.deepEqual(errors, []); await page.context().close(); };

describe("live site", { concurrency: 4 }, () => {
  test("waiting, then armed without looking like a signal", async () => {
    const s = await live({ start: close - 97000 });
    await s.until(/5 dakikalık mum|ötesinde/);
    await s.until(/Hazırlan\. Mum \d+ saniye sonra/);
    assert.equal(await card(s.page, "word"), "BEKLE");
    await finish(s);
  });

  test("signal survives a reload, loses worth with time, becomes late, and ends with a result", async () => {
    const s = await live({ start: close - 6000 });
    await s.until(/En iyi an\. Olasılık %5\d\./);
    assert.equal(await card(s.page, "word"), side);
    assert.match(await card(s.page, "label"), /^(Güçlü|Normal)$/);
    await s.until(/Giriş endeksi \d/);
    const foot = await card(s.page, "foot");
    await s.page.reload();
    await s.until(/En iyi an\./);
    assert.equal(await card(s.page, "foot"), foot);
    await s.skip(60000);
    await s.until(/Hâlâ açık\. Olasılık %5\d\./);
    await horizon(s.page, 1);
    await s.until(/Son dakikalar\./);
    await s.skip(60000);
    await s.until(/10 dakika için geç, 30 dakika hâlâ açık\./);
    await horizon(s.page, 2);
    await s.skip(180000);
    await s.until(/Giriş süresi doldu, yeni işlem açma\./);
    await horizon(s.page, 1);
    await s.skip(close + 594000 - await s.page.evaluate(() => Date.now()));
    await s.until(/Tahmin (doğru|yanlış) çıktı\. (Endeks|OKX endeksi)/);
    const words = await s.page.locator("#pcs article").nth(coin === "BTC" ? 0 : 1).locator(".h3 b").evaluateAll((list) => list.map((b) => b.className));
    assert.deepEqual(words.slice(0, 2), ["", "off"], "10 minutes are over, 30 are still running");
    assert.match(await card(s.page, "cd"), /^Fark-?\d/);
    await finish(s);
  });

  test("a payout that no probability beats turns the signal into BEKLE with the reason", async () => {
    const s = await live({ start: close - 12000 });
    await s.until(/Mum kapanışına/);
    await s.page.click("#bset");
    await s.page.fill("#pay", "60");
    await s.until(/Kırılım var ama %60 kazanç oranında başabaş %62,5\. Olasılık bunu geçmiyor\./, 25000);
    assert.equal(await card(s.page, "word"), "BEKLE");
    assert.match(await card(s.page, "problabel"), /başabaşın altında/);
    assert.equal(await s.page.locator("[data-took]:visible").count(), 0);
    await finish(s);
  });

  test("a calendar event shuts the signal on the card", async () => {
    const event = { title: "Deneme olayı", timeMs: close + 1200000, lines: [], impact: "Yüksek", coins: ["BTC", "ETH"] };
    const s = await live({ start: close - 5000, events: [event] });
    await s.until(/Haber saati: Deneme olayı, \d\d:\d\d\. Sinyal vardı ama açılmaz\./);
    assert.equal(await card(s.page, "word"), "BEKLE");
    assert.match(await s.page.textContent("#ev"), /Şu an sinyal kapalı/);
    await finish(s);
    const empty = await live({ start: close - 200000, events: [] });
    await empty.page.waitForFunction(() => document.querySelector("#ev").textContent.includes("Takvim bitti"));
    await finish(empty);
  });

  test("iPhone: MEXC button explains itself once, the entered trade is kept and settled", async () => {
    const s = await live({ start: close - 5000, device: IPHONE }), { page } = s;
    await s.until(/Giriş endeksi \d/);
    await page.locator("[data-mexc]:visible").first().click();
    assert.match(await page.textContent("#mexc[open]"), /Kestirmeler/);
    await page.click("#mexcno");
    assert.equal(await page.locator("#mexc[open]").count(), 0);
    await enter(page);
    await s.until(/Kaydedildi, geri al/);
    await enter(page);
    await s.until(/Bu işlemi açtım/);
    await enter(page);
    await page.click("#kt button:nth-child(2)");
    await page.click("#ktab button:nth-child(3)");
    await page.waitForFunction(() => /(LONG|SHORT) 30 dk…/.test(document.querySelector("#kl").textContent));
    await s.skip(1810000);
    await page.waitForFunction(() => /(LONG|SHORT) 30 dk[✓✗]/.test(document.querySelector("#kl").textContent), null, { timeout: 25000 });
    assert.match(await page.textContent("#kr"), /Ahtapot, sessiz/);
    await finish(s);
  });

  test("records leave as a file and come back on another phone; a foreign file changes nothing", async () => {
    const [one, two] = await Promise.all([live({ start: close - 5000 }), live({ start: close - 5000, dead: ["okxCandle", "okxPublic", "mexcIndex", "rest"] })]);
    await one.until(/Giriş endeksi \d/);
    await one.page.click("#bset");
    const [download] = await Promise.all([one.page.waitForEvent("download"), one.page.click("#export")]);
    assert.match(download.suggestedFilename(), /^nexus-kayit-\d{4}-\d\d-\d\d\.txt$/);
    const file = JSON.parse(readFileSync(await download.path(), "utf8"));
    assert.ok(file.records.length > 5);
    const { page } = two, give = async (name, body, answer) => {
      await page.setInputFiles("#import", { name, mimeType: "text/plain", buffer: Buffer.from(body) });
      await page.waitForFunction((x) => document.querySelector("#smsg").textContent.includes(x), answer);
    };
    await page.click("#bset");
    await give("a.txt", "{}", "Hiçbir şey değişmedi");
    await give("b.txt", JSON.stringify({ records: [{ ...file.records[0], side: "<img src=x onerror=alert(1)>" }] }), "Hiçbir şey değişmedi");
    await give("c.txt", JSON.stringify(file), `${file.records.length} kayıt eklendi`);
    await give("c.txt", JSON.stringify(file), `0 kayıt eklendi, ${file.records.length} tanesi zaten vardı`);
    await page.click("#kt button:nth-child(2)");
    assert.match(await page.textContent("#kr"), /NEXUS, hepsi[1-9]/);
    await Promise.all([finish(one), finish(two)]);
  });

  test("Kim itiyor? listens only when switched on, answers in words, stays on after a reload, and can be switched off", async () => {
    const s = await live({ start: close - 3000000, device: IPHONE }), { page } = s;
    await s.until(/LONG|SHORT|BEKLE/);
    assert.equal(await page.textContent("#kimst"), "Kapalı");
    assert.equal(await page.locator("#kimrows .det").count(), 0);
    await page.check("#listen");
    await page.waitForFunction(() => /^5\/5 kaynak, \d+,\d MB$/.test(document.querySelector("#kimst").textContent));
    assert.match(await page.textContent("#kimsum"), /^Dinleniyor\.|^Son itme/);
    assert.equal(await page.locator("#kimrows .det").count(), 7);
    await page.reload();
    await page.waitForFunction(() => /^5\/5 kaynak/.test(document.querySelector("#kimst").textContent));
    assert.ok(await page.isChecked("#listen"));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.uncheck("#listen");
    await page.waitForFunction(() => document.querySelector("#kimst").textContent === "Kapalı");
    assert.match(await page.textContent("#kimrec"), /^Kayıt: 0 biten aday, bir şey söylemek için 600 gerekli\. Bu izler karara karışmaz\.$/);
    await finish(s);
  });

  test("sound is off until it is asked for, and stays on after a reload", async () => {
    const s = await live({ start: close - 80000 }), { page } = s;
    await s.until(/Hazırlan/);
    await page.click("#bset");
    assert.equal(await page.isChecked("#sound"), false);
    await page.check("#sound");
    assert.match(await page.textContent("#smsg"), /^Ses açık/);
    await page.reload();
    await s.until(/Hazırlan/);
    assert.equal(await page.isChecked("#sound"), true);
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
      if (id === "okxCandle") await s.page.waitForFunction(() => !["", "Mumlar yükleniyor."].includes(document.querySelector("#ctip").textContent));
      if (id === "okxCandle") assert.match(await s.page.textContent("#ctip"), new RegExp(`^${hhmm(close - 600000)}  açılış \\d.* hacim (?!0,0 )\\d`));
      assert.equal(await s.page.locator("#pcs article").count(), 2);
      await s.page.waitForFunction(() => document.querySelector("#kl").textContent.includes("%57,7"), null, { timeout: 5000 });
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
      await horizon(page, 3);
      await page.waitForFunction(() => document.querySelector("#kl").textContent.includes("%55,4"));
      for (const id of ["#ca", "#ct", "#aa", "#kt"]) await page.click(`${id} button:nth-child(2)`);
      assert.match(await page.textContent("#kl"), /Henüz az kayıt, \d+\/30/);
      for (const tab of [2, 3, 1]) { await page.click(`#ktab button:nth-child(${tab})`); await fits(`live tab ${tab}`); }
      await page.reload();
      await s.until(/kırılma ihtimali|ötesinde/);
      assert.equal(await page.inputValue("#pay"), "60");
      assert.equal(await page.getAttribute("#hz button:nth-child(3)", "aria-pressed"), "true");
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
    return [store.persistent, second.n, (await store.all()).map((r) => r.n)];
  });
  assert.deepEqual(result, [true, 1, [11]]);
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
  for (const name of ["index.html", "js/ui.js", "js/texts.js", "js/chart.js", "js/core.js", "js/feeds.js", "js/karne.js", "js/book.js", "js/signals.js", "js/octo.js", "js/strength.js", "js/sound.js", "js/backup.js"]) {
    assert.doesNotMatch(read(name), /örnek|temsilî|45719|44786|console\.|TODO/i, name);
  }
});
