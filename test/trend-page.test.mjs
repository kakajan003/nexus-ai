import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";
import { openBrowser } from "../tools/browser.mjs";
import { openTrend } from "../tools/trend-page.mjs";

const at = (d, h, m, s = 5) => Date.UTC(2026, 11, d, h, m, s), HOUR = 3600000;

describe("trend page", { concurrency: 3 }, () => {
  let site;
  before(async () => { site = await openBrowser(); });
  after(() => site.close());
  const finish = async (s) => { assert.deepEqual(s.errors, []); await s.page.close(); };
  const read = (s, id) => s.page.textContent(`#${id}`);

  test("a signal at the close of a 5-minute candle, its four hours, and the trend that goes on", async () => {
    const s = await openTrend(site, { start: at(18, 21, 54, 40) });
    await s.until("stat", /^OKX bağlı$/);
    assert.match(await read(s, "why"), /^Yeni sinyal yok\. 0 coinde trend sürüyor, 12 coin bekliyor\.$/);
    assert.equal(await s.page.isVisible("#word"), true);
    await s.skip(30000);
    await s.until("signals", /^ETH LONGYükseliş trendi başladı\. 3 saat 5\d dk içinde girebilirsin\.Sinyal fiyatı1\.524,2Şu an1\.524,2Stop1\.303,7Stop olursa−%14,6Sinyal saati19 Ara 02:55HedefYok, trend bitene kadar$/);
    assert.equal(await read(s, "why"), "1 yeni sinyal var.");
    assert.equal(await s.page.isVisible("#word"), false);
    assert.match(await read(s, "coins"), /ETH1\.524,2LONGyeni−%0,11stop 1\.303,7giriş 1\.524,2/);
    await s.skip(4 * HOUR);
    await s.until("why", /^Yeni sinyal yok\. 1 coinde trend sürüyor, 11 coin bekliyor\. Süren trende sonradan girme, yeni sinyali bekle\.$/);
    assert.equal(await read(s, "signals"), "");
    assert.match(await read(s, "coins"), /ETH[\d.,]+LONG4 saat \d dk önce/);
    await finish(s);
  });

  test("the end of a trend is announced for four hours and enters the last 30 days", async () => {
    const s = await openTrend(site, { start: at(21, 13, 29, 40) });
    await s.until("stat", /^OKX bağlı$/);
    const count = Number((await read(s, "sum")).match(/^Biten işlem(\d+)/)[1]);
    await s.skip(30000);
    await s.until("ended", /^ETH LONG bitti, 18:30, −%2,82\. Hâlâ açıksa kapat\.$/);
    await s.until("sum", new RegExp(`^Biten işlem${count + 1}Kazanan`));
    await s.page.click("#trades-name");
    assert.match(await read(s, "trades"), /^CoinGiriş, çıkışNetETHLONG1\.524,2 → 1\.482,819 Ara 02:552 gün 15 saat−%2,82/);
    await s.skip(4 * HOUR);
    await s.page.waitForFunction(() => document.getElementById("ended").hidden);
    await finish(s);
  });

  test("without a line nothing asks for a trade, and the page says how old it is", async () => {
    const s = await openTrend(site, { start: at(18, 22, 10) });
    await s.until("signals", /^ETH LONG/);
    s.down = true;
    await s.skip(70000);
    await s.until("stat", /^Bağlantı yok, son veri 03:1\d$/);
    assert.equal(await read(s, "why"), "Veri eski. Bağlantı gelene kadar bu sayfaya göre işlem yapma.");
    assert.equal(await read(s, "signals"), "");
    assert.match(await read(s, "coins"), /LONGveri eski/);
    s.down = false;
    await s.skip(11000);
    await s.until("stat", /^OKX bağlı$/);
    await s.until("signals", /^ETH LONG/);
    s.errors.splice(0, s.errors.length, ...s.errors.filter((e) => !/ERR_CONNECTION_REFUSED/.test(e)));
    await finish(s);
  });

  test("the weak years stand above the signals, only OKX is asked, and nothing is wider than a small phone", async () => {
    const s = await openTrend(site, { start: at(18, 22, 10), width: 320 });
    await s.until("stat", /^OKX bağlı$/);
    assert.match(await read(s, "risk"), /^Geçmiş sonuç kazanç sözü değildir\. 100 işlemin yaklaşık 63 tanesi zararla biter.* 1000 dolar 2025 içinde 799, 2026 içinde 1\.029 dolar oldu\.$/);
    assert.match(await read(s, "years"), /2025799 \$665 \$20261\.029 \$991 \$$/);
    assert.ok(s.asked.every((url) => url.startsWith("https://www.okx.com/api/v5/")));
    for (const node of await s.page.$$("summary")) await node.click();
    assert.match(await read(s, "leverage"), /5x’te %1,6, 10x’te %13,1, 20x’te %46,8\.$/);
    assert.equal(await s.page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
    await finish(s);
  });
});
