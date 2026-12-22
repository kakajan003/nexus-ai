import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";
import { openBrowser } from "../tools/browser.mjs";
import { openIkiMum } from "../tools/iki-mum-page.mjs";

const at = (d, h, m, s = 5) => Date.UTC(2026, 11, d, h, m, s);

describe("iki-mum page", { concurrency: 3 }, () => {
  let site;
  before(async () => { site = await openBrowser(); });
  after(() => site.close());
  const finish = async (s) => { assert.deepEqual(s.errors, []); await s.page.close(); };
  const read = (s, id) => s.page.textContent(`#${id}`);

  test("a signal at the close, its lines, the end of the entry moment, the target, and the record", async () => {
    const s = await openIkiMum(site, { start: at(22, 2, 29, 50) });
    await s.until("lead", /^1\. mum geldi, yön LONG\.$/);
    assert.equal(await read(s, "word"), "BEKLE");
    await s.skip(12000);
    await s.until("lead", /^Yeni sinyal\.$/);
    assert.equal(await read(s, "word"), "LONG");
    assert.match(await read(s, "rows"), /^Giriş1\.495,00Hedef1\.512,88.*üstte 4, altta 2Zarar durdurmaYOK$/);
    assert.deepEqual(await s.page.locator("#cv rect + text").allTextContents().then((x) => x.filter((t) => /[A-ZİŞ]{5}/.test(t))), ["HEDEF 1.512,88", "GİRİŞ 1.495,00", "KIRILIM 1.486,87"]);
    await s.skip(120000);
    await s.until("lead", /^Açık işlem\.$/);
    await s.skip(3600000);
    await s.until("word", /BEKLE/);
    assert.match(await read(s, "trades"), /^YönGirişNetLONG22 Ara 07:301\.495,00hedef 1\.512,88\+%1,0845 dken kötü −%0,1/);
    await finish(s);
  });

  test("a reload asks only for the new candles and shows the same record; a broken memory starts again", async () => {
    const s = await openIkiMum(site, { start: at(22, 5, 40) }), { page } = s;
    await s.until("sum", /1000 dolar oldu1\.066/);
    const record = await read(s, "trades"), first = s.asked.filter((u) => u.includes("candles")).length;
    assert.ok(first >= 7);
    s.asked.length = 0;
    await page.reload();
    await s.until("sum", /1\.066/);
    assert.equal(await read(s, "trades"), record);
    assert.ok(s.asked.every((u) => !u.includes("history")), s.asked.join());
    await page.evaluate(() => localStorage.setItem("iki-mum-book", "{\"version\":1}"));
    await page.reload();
    await s.until("sum", /1\.066/);
    assert.equal(await read(s, "trades"), record);
    await finish(s);
  });

  test("without OKX no direction looks usable, and it comes back by itself", async () => {
    const s = await openIkiMum(site, { start: at(20, 2, 7) });
    await s.until("word", /LONG/);
    s.down = true;
    await s.skip(25000);
    await s.until("stat", /^Bağlantı yok, son veri 07:0\d$/);
    assert.match(await read(s, "lead"), /Veri eski/);
    assert.match(await s.page.getAttribute("#word", "class"), /mut/);
    s.down = false;
    await s.until("stat", /OKX bağlı/);
    assert.match(await read(s, "lead"), /Açık işlem/);
    await finish(s);
  });

  test("the risk stands above the card, the two-year numbers are the file's, nothing overflows", async () => {
    await Promise.all([360, 390, 768, 1280].map(async (width) => {
      const s = await openIkiMum(site, { start: at(22, 2, 31), width }), { page } = s;
      await s.until("risk", /^Zarar durdurma yok\. .*24 ayrı başlangıcın 11 tanesinde.*419 gündür açık ve %64,6 zararda\.$/);
      await s.until("word", /LONG/);
      assert.ok(await page.evaluate(() => document.querySelector("#risk").getBoundingClientRect().bottom <= document.querySelector("#word").getBoundingClientRect().top));
      assert.match(await read(s, "numbers"), /1 günde hedefe vardı%73,0%69,5/);
      assert.equal(await page.locator("#starts .bad").count(), 11);
      await page.click("#kind button:nth-child(2)");
      await page.click("summary");
      assert.equal(await page.getAttribute("#kind button:nth-child(2)", "aria-pressed"), "true");
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `overflow at ${width}`);
      const wide = await page.evaluate(() => [...document.querySelectorAll("table,dl,#cv")].filter((n) => n.scrollWidth > n.parentElement.clientWidth).length);
      assert.equal(wide, 0, `a wide block at ${width}`);
      await finish(s);
    }));
  });
});
