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

  test("a signal at the close, the wait, the entry at the broken level, the touch of the target, and the record", async () => {
    const s = await openIkiMum(site, { start: at(19, 21, 14, 50) });
    await s.until("lead", /^1\. mum geldi, yön LONG\.$/);
    assert.equal(await read(s, "word"), "BEKLE");
    await s.skip(12000);
    await s.until("lead", /^Yeni sinyal, daha girme\.$/);
    assert.equal(await read(s, "word"), "LONG");
    assert.match(await read(s, "why"), /^Fiyat 1\.548,61 seviyesine inince gir\. Önce hedefe giderse bu sinyal biter\.$/);
    assert.match(await read(s, "rows"), /^Giriş seviyesi1\.548,61Hedef1\.572,41.*üstte 5, altta 2Gelmezse biter21 Ara 03:15$/);
    const lines = () => s.page.locator("#cv rect + text").allTextContents().then((x) => x.filter((t) => /[A-ZİŞ]{5}/.test(t)));
    assert.deepEqual(await lines(), ["HEDEF 1.572,41", "GİRİŞ 1.548,61"]);
    assert.match(await read(s, "trades"), /^YönGirişNetLONG20 Ara 02:151\.548,61hedef 1\.572,41–giriş bekleniyor/);
    await s.skip(120000);
    await s.until("lead", /^Sinyal var, giriş bekleniyor\.$/);
    // Five hours later the price touches the level inside the open candle.
    await s.skip(at(20, 2, 40) - at(19, 21, 17));
    await s.until("rows", /Seviyeye kalan/);
    s.whole = true;
    await s.skip(4000);
    await s.until("lead", /^Giriş geldi\.$/);
    assert.match(await read(s, "rows"), /^Giriş1\.548,61Hedef1\.572,41.*Geçen mum0 \/ 100.*Değmezse kapanır21 Ara 08:45$/);
    s.whole = false;
    await s.skip(at(20, 13, 5) - at(20, 2, 40));
    await s.until("lead", /^Açık işlem\.$/);
    await s.until("rows", /Geçen mum41 \/ 100/);
    // The target is touched inside the open candle: closed at once, and the same after the candle.
    s.whole = true;
    await s.skip(4000);
    await s.until("word", /^KAPANDI$/);
    const row = /^YönGirişNetLONG20 Ara 07:3010 saat 30 dk1\.548,61hedef 1\.572,41hedefe değdi\+%1,42\+1,42 \$en kötü −%0,9/;
    assert.match(await read(s, "trades"), row);
    s.whole = false;
    await s.skip(900000);
    await s.until("word", /^BEKLE$/);
    assert.match(await read(s, "why"), /^Son işlem hedefe değdi: \+%1,43\. /);
    assert.match(await read(s, "trades"), row);
    await finish(s);
  });

  test("a signal whose target comes first opens nothing and says so", async () => {
    const s = await openIkiMum(site, { start: at(22, 3, 4) });
    await s.until("lead", /^Sinyal var, giriş bekleniyor\.$/);
    await s.until("sum", /Geri gelmeyen sinyal4Şu anGiriş bekleniyor$/);
    s.whole = true;
    await s.skip(4000);
    await s.until("lead", /^Sinyal bitti\.$/);
    assert.match(await read(s, "why"), /^Fiyat geri gelmeden hedefe gitti, işlem açılmadı\. Emrin varsa iptal et\./);
    assert.match(await read(s, "sum"), /Geri gelmeyen sinyal5Şu anBoşta$/);
    s.whole = false;
    await s.skip(900000);
    await s.until("why", /^Son sinyal bitti: fiyat geri gelmeden hedefe gitti\. /);
    await s.until("sum", /Geri gelmeyen sinyal5Şu anBoşta$/);
    await finish(s);
  });

  test("a reload asks only for the new candles and shows the same record; a broken memory starts again", async () => {
    const s = await openIkiMum(site, { start: at(22, 5, 40) }), { page } = s;
    await s.until("since", /Bybit fonlaması kazançların içinde/);
    const sum = await read(s, "sum");
    assert.match(sum, /^1000 \$, kaldıraçsız98\d100 \$, 1x, toplam−1,\d\d \$Hedefe değen işlem3 \/ 6Süzgeçten geçen sinyal12 \/ 42Geri gelmeyen sinyal5Şu anBoşta$/);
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
    const s = await openIkiMum(site, { start: at(20, 9, 7) });
    await s.until("word", /LONG/);
    s.down = true;
    await s.skip(25000);
    await s.until("stat", /^Bağlantı yok, son veri 14:0\d$/);
    assert.match(await read(s, "lead"), /Veri eski/);
    assert.match(await s.page.getAttribute("#word", "class"), /mut/);
    s.down = false;
    await s.until("stat", /OKX bağlı/);
    assert.match(await read(s, "lead"), /Açık işlem/);
    await finish(s);
  });

  test("amount and leverage change every sum, are remembered, and a wrong amount is refused", async () => {
    const s = await openIkiMum(site, { start: at(20, 9, 7) }), { page } = s;
    await s.until("lead", /Açık işlem/);
    await s.until("ladder", /100x/);
    assert.match(await read(s, "size"), /^100 \$ ile 1x, yani 100 dolarlık işlem\.$/);
    // 1548.61 -> 1551.68, less 0.11 of fees and one payment: 0.08.
    assert.match(await read(s, "money"), /^Şu an\+0,08 \$Hedefe değerse\+1,42 \$/);
    await page.fill("#amount", "1.000");
    await page.click("#leverage button[data-v='20']");
    assert.match(await read(s, "size"), /^1\.000 \$ ile 20x, yani 20\.000 dolarlık işlem\.$/);
    // 1548.61, 4.47% lower: 20x is gone there.
    assert.match(await read(s, "money"), /Hedefe değerse\+28\d \$Değmeyen, ortalama−\d{3} \$Paran sıfırlanır1\.479,\d\d olursa$/);
    assert.equal(await page.locator("#ladder tr").count(), 9);
    assert.match(await page.textContent("#ladder tr.on"), /^20x\+\d+ \$−[\d.]+ \$25$/);
    assert.match(await read(s, "trades"), /100 mum doldu−%3,95−1\.000 \$, bitti/, "that trade went 7% the wrong way");
    // 0.01% of 20,000 dollars.
    await s.until("funding", /Oran, şu an\+%0,0100Ödemeye kalan6 saat 5\d dkLONG açıksa−2,00 \$SHORT açıksa\+2,00 \$/);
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
      const s = await openIkiMum(site, { start: at(20, 2, 46), width }), { page } = s;
      await s.until("risk", /^Bu kural iki yılda para kazandırmadı\. 185 işlemin 118 tanesi hedefe değdi, 67 tanesi 100 mumda kapandı\. Kaldıraçsız 1000 dolar 988 dolar oldu\. Tek işlemde en büyük zarar −%9,4\.$/);
      await s.until("word", /LONG/);
      assert.ok(await page.evaluate(() => document.querySelector("#risk").getBoundingClientRect().bottom <= document.querySelector("#word").getBoundingClientRect().top));
      assert.match(await read(s, "numbers"), /Fiyat girişe döndü%66,5%64,7Girilen hedefe değdi%63,1%61,4/);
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
