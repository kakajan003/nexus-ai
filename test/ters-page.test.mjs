import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";
import { openBrowser } from "../tools/browser.mjs";
import { openTers } from "../tools/ters-page.mjs";

const M = 60000, H = 60 * M, at = (month, d, h, m, s = 5) => Date.UTC(2026, month - 1, d, h, m, s);

describe("ters page", { concurrency: 3 }, () => {
  let site;
  before(async () => { site = await openBrowser(); });
  after(() => site.close());
  const finish = async (s) => { assert.deepEqual(s.errors, []); await s.page.close(); };
  const read = (s, id) => s.page.textContent(`#${id}`);

  test("the warning, the signal with its three prices, the wait and the end at the goal", async () => {
    const s = await openTers(site, { start: at(2, 3, 20, 30, 20) });
    await s.until("stat", /^OKX bağlı$/);
    await s.until("why", /^Bu dakika böyle kapanırsa SHORT sinyali gelir\. Daha girme\.$/);
    assert.equal(await read(s, "word"), "HAZIRLAN");
    assert.match(await read(s, "rows"), /^ETH şimdi2\.269,02 saatte hareket\+%7,\dSHORT sinyali2\.\d{3},\d üstüLONG sinyali2\.\d{3},\d altı$/);
    await s.skip(45000);
    await s.until("word", /^SHORT$/);
    assert.match(await read(s, "why"), /^ETH 2 saatte %7,3 yükseldi, işlem ters yönde\. Girmek için 29:\d\d kaldı\. Girince hedefi ve stopu hemen borsaya yaz\.$/);
    assert.match(await read(s, "rows"), /^Giriş2\.269,0ETH şimdi2\.315,7Hedef2\.173,7Stop2\.609,4Şimdi girersen hedefte\+%6,02Şimdi girersen stopta−%12,78Sinyal saati4 Şub 01:31$/);
    await s.skip(31 * M);
    await s.until("word", /^TUT$/);
    assert.match(await read(s, "why"), /^SHORT 3[12] dk önce başladı ve sürüyor\./);
    assert.match(await read(s, "rows"), /Sinyalden beri[+−]%/);
    await s.skip(18 * H);
    await s.until("word", /^KAPAT$/);
    assert.equal(await read(s, "why"), "SHORT saat 19:59 olunca hedefe ulaştı: +\u2060%4,09. Hâlâ açıksa kapat. Açık değilse bekle.");
    await finish(s);
  });

  test("the list of the year holds the stop too", async () => {
    const s = await openTers(site, { start: at(8, 21, 9, 10) });
    await s.until("why", /^SHORT saat 13:52 olunca stop oldu: −\u2060%15,09\./);
    await s.until("sum", /^Biten işlem5Kazanan4Ortalama kazanç\+4,09 \$Ortalama zarar−15,09 \$1000 dolar ne oldu99\d \$$/);
    assert.equal(await read(s, "loading"), "");
    assert.match(await read(s, "trades"), /^GirişFiyatNetSHORT19 Ağu 20:282\.118,8 → 2\.436,6stop, 1 gün 17 saat−%15,09LONG5 Şub 20:29/);
    await finish(s);
  });

  test("without a line nothing asks for a trade, and the page says how old it is", async () => {
    const s = await openTers(site, { start: at(2, 3, 20, 32, 10) });
    await s.until("word", /^SHORT$/);
    s.down = true;
    await s.skip(40000);
    await s.until("stat", /^Bağlantı yok, son veri 01:32$/);
    assert.equal(await read(s, "word"), "VERİ ESKİ");
    assert.equal(await s.page.isVisible("#rows"), false);
    s.down = false;
    await s.skip(6000);
    await s.until("word", /^SHORT$/);
    s.errors.splice(0, s.errors.length, ...s.errors.filter((e) => !/ERR_CONNECTION_REFUSED/.test(e)));
    await finish(s);
  });

  test("four tones at a signal and two at the end, each once", async () => {
    const s = await openTers(site, { start: at(2, 3, 20, 30, 20) }), tones = () => s.page.evaluate(() => window.tones);
    await s.page.evaluate(() => { window.tones = 0; const { start } = OscillatorNode.prototype; OscillatorNode.prototype.start = function begin(...x) { window.tones++; return start.apply(this, x); }; });
    await s.until("stat", /^OKX bağlı$/);
    await s.page.click("#sound");
    await s.skip(45000);
    await s.until("word", /^SHORT$/);
    await s.skip(3000);
    assert.equal(await tones(), 4);
    await s.skip(18.5 * H);
    await s.until("word", /^KAPAT$/);
    await s.skip(3000);
    assert.equal(await tones(), 6);
    await finish(s);
  });

  test("the risk stands above the signal, only OKX is asked, the switches hold, and nothing is wider than a small phone", async () => {
    const s = await openTers(site, { start: at(8, 21, 9, 10), width: 320 });
    await s.until("sum", /^Biten işlem/);
    assert.equal(await read(s, "risk"), "Geçmiş sonuç kazanç sözü değildir. Bir stop yaklaşık 4 kazancı siler. Yedi yılda 231 işlemin 39 tanesi stop oldu, para yolda %56 eridi. 2020 ve 2022 zararlıydı. Kural bu yılların hepsi görüldükten sonra seçildi, yeni günlerde daha kötü olabilir. Sinyal az gelir: son 1 yılda 11 işlem.");
    assert.ok(await s.page.evaluate(() => document.getElementById("risk").compareDocumentPosition(document.getElementById("word")) & Node.DOCUMENT_POSITION_FOLLOWING));
    assert.match(await read(s, "years"), /20251613 kazandı1\.032\u00a0\$890\u00a0\$20261110 kazandı1\.269\u00a0\$500\u00a0\$$/);
    assert.match(await read(s, "stops"), /%4,2202\u00a0\$888\u00a0\$%7,3692\u00a0\$1\.143\u00a0\$.*%154\.098\u00a0\$1\.269\u00a0\$/);
    assert.ok(s.asked.every((url) => url.startsWith("https://www.okx.com/api/v5/")));
    await s.page.click("#sound");
    await s.page.click("#awake");
    assert.deepEqual(await s.page.evaluate(() => [localStorage.getItem("ters-sound"), localStorage.getItem("ters-awake")]), ["1", "1"]);
    assert.equal(await s.page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
    await finish(s);
  });
});
