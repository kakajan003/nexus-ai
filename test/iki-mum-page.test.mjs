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

  test("a signal at the close, its lines, the end of the entry moment, the touch, and the record", async () => {
    const s = await openIkiMum(site, { start: at(22, 2, 29, 50) });
    await s.until("lead", /^1\. mum geldi, yön LONG\.$/);
    assert.equal(await read(s, "word"), "BEKLE");
    await s.skip(12000);
    await s.until("lead", /^Yeni sinyal\.$/);
    assert.equal(await read(s, "word"), "LONG");
    assert.match(await read(s, "rows"), /^Giriş1\.495,00Hedef1\.512,88.*üstte 4, altta 2Değmezse stop25 Ara 10:30$/);
    assert.deepEqual(await s.page.locator("#cv rect + text").allTextContents().then((x) => x.filter((t) => /[A-ZİŞ]{5}/.test(t))), ["HEDEF 1.512,88", "GİRİŞ 1.495,00", "KIRILIM 1.486,87"]);
    await s.skip(120000);
    await s.until("lead", /^Açık işlem\.$/);
    await s.skip(at(22, 3, 5) - at(22, 2, 32));
    await s.until("rows", /Geçen mum2 \/ 300/);
    // The price touches the target inside the open candle: closed at once, and the same after the candle.
    s.whole = true;
    await s.skip(4000);
    await s.until("word", /^KAPANDI$/);
    const row = /^YönGirişNetLONG22 Ara 07:3045 dk1\.495,00hedef 1\.512,88hedefe değdi\+%1,0\d\+1,0\d \$en kötü −%0,1/;
    assert.match(await read(s, "trades"), row);
    s.whole = false;
    await s.skip(900000);
    await s.until("word", /^BEKLE$/);
    assert.match(await read(s, "why"), /^Son işlem hedefe değdi: \+%1,08\. /);
    assert.match(await read(s, "trades"), row);
    await finish(s);
  });

  test("a reload asks only for the new candles and shows the same record; a broken memory starts again", async () => {
    const s = await openIkiMum(site, { start: at(22, 5, 40) }), { page } = s;
    await s.until("since", /Bybit fonlaması kazançların içinde/);
    const sum = await read(s, "sum");
    assert.match(sum, /^1000 \$, kaldıraçsız1\.0\d\d100 \$, 1x, toplam\+\d,\d\d \$Hedefe değen7 \/ 8Süzgeçten geçen sinyal12 \/ 42$/);
    const record = await read(s, "trades"), first = s.asked.filter((u) => u.includes("candles")).length;
    assert.ok(first >= 7);
    s.asked.length = 0;
    await page.reload();
    await s.until("since", /kazançların içinde/);
    assert.deepEqual([await read(s, "trades"), await read(s, "sum")], [record, sum]);
    assert.ok(s.asked.every((u) => !u.includes("history")), s.asked.join());
    await page.evaluate(() => localStorage.setItem("iki-mum-book", "{\"version\":1}"));
    await page.reload();
    await s.until("since", /kazançların içinde/);
    assert.deepEqual([await read(s, "trades"), await read(s, "sum")], [record, sum]);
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

  test("amount and leverage change every sum, are remembered, and a wrong amount is refused", async () => {
    const s = await openIkiMum(site, { start: at(20, 2, 7) }), { page } = s;
    await s.until("lead", /Açık işlem/);
    await s.until("ladder", /100x/);
    assert.match(await read(s, "size"), /^100 \$ ile 1x, yani 100 dolarlık işlem\.$/);
    // 1557.14 -> 1562.53, less 0.11 of fees and one payment of 0.0029%: 0.233.
    assert.match(await read(s, "money"), /^Şu an\+0,23 \$Hedefe değerse\+0,87 \$/);
    await page.fill("#amount", "1.000");
    await page.click("#leverage button[data-v='20']");
    assert.match(await read(s, "size"), /^1\.000 \$ ile 20x, yani 20\.000 dolarlık işlem\.$/);
    // 1557.14, 4.47% lower: 20x is gone there.
    assert.match(await read(s, "money"), /Hedefe değerse\+17\d \$Stop olan, ortalama−\d{3} \$Paran sıfırlanır1\.487,\d\d olursa$/);
    assert.equal(await page.locator("#ladder tr").count(), 9);
    assert.match(await page.textContent("#ladder tr.on"), /^20x\+\d+ \$−[\d.]+ \$44$/);
    assert.match(await read(s, "trades"), /300 mum, stop−%3,\d\d−1\.000 \$, bitti/, "the stopped trade went 6% the wrong way first");
    // 0.01% of 20,000 dollars.
    await s.until("funding", /Oran, şu an\+%0,0100Ödemeye kalan5 saat 5\d dkLONG açıksa−2,00 \$SHORT açıksa\+2,00 \$/);
    await page.fill("#amount", "abc");
    assert.ok(await page.isVisible("#amount-help"));
    assert.match(await read(s, "size"), /^1\.000 \$/);
    await page.reload();
    await s.until("size", /^1\.000 \$ ile 20x/);
    assert.equal(await page.inputValue("#amount"), "1.000");
    await finish(s);
  });

  test("without Bybit no funding is invented, and the list says so", async () => {
    const s = await openIkiMum(site, { start: at(22, 5, 40), bybit: false });
    await s.until("since", /geçmiş fonlaması okunamadı, kazançlara katılmadı/);
    assert.equal(await read(s, "bybit"), "Bybit bekleniyor");
    assert.equal(await read(s, "funding"), "Oran, şu an–Ödemeye kalan–LONG açıksa–SHORT açıksa–");
    await finish(s);
  });

  test("the risk stands above the card, the two-year numbers are the file's, nothing overflows", async () => {
    await Promise.all([360, 390, 768, 1280].map(async (width) => {
      const s = await openIkiMum(site, { start: at(22, 2, 31), width }), { page } = s;
      await s.until("risk", /^Bu kural iki yılda zarar etti\. 245 işlemin 209 tanesi hedefe değdi, 36 tanesi 300 mumda stop oldu\. .* 1000 dolar \d{3} dolara indi\. En kötü stop −%27,\d\.$/);
      await s.until("word", /LONG/);
      assert.ok(await page.evaluate(() => document.querySelector("#risk").getBoundingClientRect().bottom <= document.querySelector("#word").getBoundingClientRect().top));
      assert.match(await read(s, "numbers"), /1 günde hedefe değdi%73,0%69,5300 mumda değdi%84,5%82,5/);
      assert.equal(await page.locator("#starts .bad").count(), 20);
      await page.click("#kind button:nth-child(2)");
      await page.click("summary");
      assert.equal(await page.getAttribute("#kind button:nth-child(2)", "aria-pressed"), "true");
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `overflow at ${width}`);
      const wide = await page.evaluate(() => [...document.querySelectorAll("table,dl,#cv,#leverage,#amount")].filter((n) => n.scrollWidth > n.parentElement.clientWidth).length);
      assert.equal(wide, 0, `a wide block at ${width}`);
      await finish(s);
    }));
  });
});
