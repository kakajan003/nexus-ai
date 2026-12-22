import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { openBrowser } from "../tools/browser.mjs";
import { openDusus } from "../tools/dusus-page.mjs";

// The first trade of ETH as the second, separate implementation has it, with 0.055% taken off on both sides.
const [, , entry, , exit] = readFileSync(new URL("../data/dusus/expected.csv", import.meta.url), "utf8").split("\n")[1].split(",").map(Number);
const first = `−%${((1 - 0.99945 ** 2 * exit / entry) * 100).toFixed(2).replace(".", ",")}`;
const at = (d, h, m, s = 5) => Date.UTC(2026, 11, d, h, m, s), M = 60000;

describe("dusus page", { concurrency: 3 }, () => {
  let site;
  before(async () => { site = await openBrowser(); });
  after(() => site.close());
  const finish = async (s) => { assert.deepEqual(s.errors, []); await s.page.close(); };
  const read = (s, id) => s.page.textContent(`#${id}`);

  test("the warning, the signal, its five minutes, the countdown and the end", async () => {
    const s = await openDusus(site, { start: at(4, 22, 45, 20) });
    await s.until("stat", /^OKX bağlı$/);
    await s.until("why", /^ETH %3,4 düştü\. Bu dakika böyle kapanırsa sinyal gelir\. Daha girme\.$/);
    assert.equal(await read(s, "word"), "HAZIRLAN");
    await s.skip(45000);
    await s.until("signals", /^ETH LONGFiyat 15 dakikada %3,4 düştü\. Girmek için 4:\d\d kaldı\.Sinyal fiyatı1\.447,5Şu an[\d.,]+Kapatma saati04:46Kapatmaya kalan59:\d\d$/);
    await s.until("why", /^1 yeni sinyal var\.$/);
    assert.equal(await s.page.isVisible("#word"), false);
    await s.skip(6 * M);
    await s.until("running", /ETH açık, 04:46 saatinde kapat\. Kalan 5[23]:\d\d, şu an −%[\d,]+\./);
    assert.equal(await read(s, "signals"), "");
    assert.match(await read(s, "coins"), /ETH[\d.,]+LONG5[234] dk kaldı−%[\d,]+giriş 1\.447,5kapanış 04:46/);
    await s.skip(54 * M);
    await s.until("running", new RegExp(`ETH süresi doldu, 04:46\\. Hâlâ açıksa şimdi kapat\\. Sonuç ${first}\\.`));
    await s.skip(17 * M);
    await s.page.waitForFunction(() => document.getElementById("running").hidden);
    await finish(s);
  });

  test("the last 30 days, with the trades that ended while the page was open", async () => {
    const s = await openDusus(site, { start: at(5, 13, 32, 40) });
    await s.until("sum", /^Biten işlem6Kazanan5, %83/);
    await s.skip(30 * M);
    await s.until("sum", /^Biten işlem8Kazanan6, %75Ortalama kazanç\+[\d,]+ \$Ortalama zarar−[\d,]+ \$Toplam\+[\d,]+ \$Sinyal gelen gün3$/);
    await s.page.click("#trades-name");
    assert.match(await read(s, "trades"), /^CoinGiriş, çıkışNetHYPE−%3,\d55,020 → 57,5045 Ara 17:57\+%4,40/);
    await finish(s);
  });

  test("without a line nothing asks for a trade, and the page says how old it is", async () => {
    const s = await openDusus(site, { start: at(4, 22, 47, 10) });
    await s.until("signals", /^(HYPE|ETH) LONG/);
    s.down = true;
    await s.skip(40000);
    await s.until("stat", /^Bağlantı yok, son veri 03:47$/);
    assert.equal(await read(s, "why"), "Veri eski. Bağlantı gelene kadar bu sayfaya göre işlem yapma.");
    assert.equal(await read(s, "signals"), "");
    assert.match(await read(s, "coins"), /LONGveri eski/);
    // Somebody who took the trade still hears when to close it.
    assert.match(await read(s, "running"), /ETH açık, 04:46 saatinde kapat\. Kalan 5[78]:\d\d, fiyat eski\./);
    await s.skip(59 * M);
    await s.until("running", /ETH süresi doldu, 04:46\. Hâlâ açıksa şimdi kapat\.(HYPE|$)/);
    s.down = false;
    await s.skip(6000);
    await s.until("stat", /^OKX bağlı$/);
    await s.until("running", new RegExp(`ETH süresi doldu, 04:46\\. Hâlâ açıksa şimdi kapat\\. Sonuç ${first}\\.`));
    s.errors.splice(0, s.errors.length, ...s.errors.filter((e) => !/ERR_CONNECTION_REFUSED/.test(e)));
    await finish(s);
  });

  test("four tones at a signal and two at the end, each once, the end also without a line", async () => {
    const s = await openDusus(site, { start: at(4, 22, 45, 20) }), tones = () => s.page.evaluate(() => window.tones);
    await s.page.evaluate(() => { window.tones = 0; const { start } = OscillatorNode.prototype; OscillatorNode.prototype.start = function begin(...x) { window.tones++; return start.apply(this, x); }; });
    await s.until("stat", /^OKX bağlı$/);
    await s.page.click("#sound");
    const before = await tones();
    await s.skip(45000);
    await s.until("signals", /^ETH LONG/);
    await s.skip(3000);
    assert.equal(await tones() - before, 4);
    s.down = true;
    await s.skip(60 * M);
    await s.until("running", /ETH süresi doldu/);
    await s.skip(3000);
    assert.equal(await tones() - before, 6);
    s.errors.length = 0;
    await finish(s);
  });

  test("the risk stands above the signals, only OKX is asked, the switches hold, and nothing is wider than a small phone", async () => {
    const s = await openDusus(site, { start: at(4, 22, 48, 10), width: 320 });
    await s.until("sum", /^Biten işlem/);
    assert.match(await read(s, "risk"), /^Geçmiş sonuç kazanç sözü değildir\. Kural düşen fiyata girer ve stop yoktur\. 100 işlemin yaklaşık 38 tanesi zararla bitti\. En kötü gün 10 Ekim 2025: 100 dolarlık 36 işlem toplam 79 dolar kaybetti\.$/);
    assert.match(await read(s, "years"), /20251\.142 \$1\.071 \$20261\.206 \$1\.092 \$$/);
    assert.match(await read(s, "facts"), /Hemen girince\+0,60 \$1 dakika geç\+0,47 \$5 dakika geç\+0,32 \$/);
    assert.match(await read(s, "slip"), /\+0,60 \$ olan sonucu \+0,40 \$ yapar\.$/);
    assert.ok(s.asked.every((url) => url.startsWith("https://www.okx.com/api/v5/")));
    await s.page.click("#trades-name");
    await s.page.click("#sound");
    await s.page.click("#awake");
    assert.deepEqual(await s.page.evaluate(() => [localStorage.getItem("dusus-sound"), localStorage.getItem("dusus-awake")]), ["1", "1"]);
    assert.equal(await s.page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
    await finish(s);
  });
});
