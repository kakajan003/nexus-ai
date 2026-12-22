import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";
import { openBrowser } from "../tools/browser.mjs";
import { openTrend } from "../tools/trend-page.mjs";
import { exchange, loadSample } from "../tools/yon-page.mjs";

const at = (d, h, m, s = 5) => Date.UTC(2026, 10, d, h, m, s), M = 60000, sample = loadSample();

describe("short trades of the direction page", { concurrency: 3 }, () => {
  let site;
  before(async () => { site = await openBrowser(); });
  after(() => site.close());
  const open = (options) => openTrend(site, { path: "yon/", answer: exchange(sample), ...options });
  const finish = async (s) => { assert.deepEqual(s.errors, []); await s.page.close(); };
  const read = (s, id) => s.page.textContent(`#${id}`);

  test("waiting, the signal at the close of a candle, its half hour, and the trade that goes on", async () => {
    const s = await open({ start: at(5, 15, 4, 0) });
    await s.until("quick-move", /^USDT\.D son 1 saatte normalin 4,0 katı yükseldi\. Ana yön SHORT olduğu için 4,5 katından çok yükselmesi gerekir\.$/);
    assert.deepEqual([await read(s, "quick-word"), await read(s, "quick-rows"), await s.page.isVisible("#quick-rows")], ["BEKLE", "", false]);
    await s.skip(65000);
    await s.until("quick-word", /^SHORT$/);
    assert.match(await read(s, "quick-why"), /^Kısa SHORT sinyali var\. (30|29) dk içinde girebilirsin\. Hedefi ve stopu hemen borsaya yaz\.$/);
    assert.equal(await read(s, "quick-rows"), "Sinyal fiyatı2.327,7ETH şimdi2.327,7Hedef2.211,3Stop2.374,2Sinyalden beri−%0,11En geç kapatma6 Kas 08:05");
    assert.match(await read(s, "quick-move"), /^USDT\.D son 1 saatte normalin 5,1 katı yükseldi\. Bu işlem bitmeden yenisi başlamaz\.$/);
    await s.skip(40 * M);
    await s.until("quick-word", /^TUT$/);
    assert.match(await read(s, "quick-why"), /^Kısa SHORT 4\d dk önce başladı ve sürüyor\. Hedef veya stop gelmezse saat 08:05 olunca kapat\. Açmadıysan bekle\.$/);
    await finish(s);
  });

  test("the goal ends the trade in the open candle already, and it is told for four hours", async () => {
    const answer = exchange(sample), s = await open({ start: at(5, 15, 41), answer });
    await s.until("quick-word", /^TUT$/);
    answer.move = 0.9;
    await s.skip(11000);
    await s.until("quick-why", /^Kısa SHORT hedefe ulaştı: \+%4,88\. Hâlâ açıksa kapat\. Açık değilse bekle\.$/);
    assert.deepEqual([await read(s, "quick-word"), await s.page.isVisible("#quick-rows")], ["KAPAT", false]);
    await s.page.close();
    const later = await open({ start: at(6, 1, 0) });
    await later.until("quick-why", /^Kısa SHORT saat 04:10 mumunda hedefe ulaştı: \+%4,88\./);
    assert.match(await read(later, "quick-trades"), /^GirişFiyatNetSHORT5 Kas 20:052\.327,7 → 2\.211,3hedef, 8 saat 5 dk\+%4,88LONG4 Kas 20:052\.439,5 → 2\.426,7süre, 12 saat 0 dk−%0,63$/);
    assert.equal(await read(later, "quick-recent-name"), "Son 3 günde biten kısa işlemler (2)");
    await finish(later);
  });

  test("an open candle beyond the size is announced, not acted on, and the other direction gives nothing", async () => {
    const answer = exchange(sample), s = await open({ start: at(5, 14, 57), answer });
    await s.until("quick-word", /^BEKLE$/);
    await s.until("quick-move", /katı/);
    answer.move = 0.97;
    await s.skip(11000);
    await s.until("quick-why", /^5 dakikalık mum böyle kapanırsa kısa SHORT sinyali gelir\. Daha girme\.$/);
    assert.equal(await read(s, "quick-word"), "HAZIRLAN");
    answer.move = 1.04;
    await s.skip(11000);
    await s.until("quick-word", /^BEKLE$/);
    await finish(s);
  });

  test("without a line nothing asks for a trade", async () => {
    const s = await open({ start: at(5, 15, 8) });
    await s.until("quick-word", /^SHORT$/);
    s.down = true;
    await s.skip(70000);
    await s.until("quick-word", /^VERİ ESKİ$/);
    assert.deepEqual([await s.page.isVisible("#quick-rows"), await read(s, "quick-move")], [false, ""]);
    s.down = false;
    await s.skip(11000);
    await s.until("quick-word", /^SHORT$/);
    s.errors.splice(0, s.errors.length, ...s.errors.filter((e) => !/ERR_CONNECTION_REFUSED/.test(e)));
    await finish(s);
  });

  test("the weak side stands above the signal, the test is told, and nothing is wider than a small phone", async () => {
    const s = await open({ start: at(5, 15, 8), width: 320 });
    await s.until("quick-word", /^SHORT$/);
    await s.until("quick-years", /2026/);
    assert.equal(await read(s, "quick-weak"), "Zayıf yanı: 2026 yılında 1000 dolar yalnızca 1.102 dolar oldu. 2024’ten beri 100 işlemin 48 tanesi zararla bitti, üst üste 6 zarar da oldu.");
    assert.ok(await s.page.evaluate(() => document.getElementById("quick-weak").getBoundingClientRect().bottom <= document.getElementById("quick-word").getBoundingClientRect().top + 8));
    await s.page.click("#quick-test summary");
    await s.page.click("#quick-recent summary");
    assert.match(await read(s, "quick-rules"), /4,5 katından çok hareket etmeli.*Hedef girişten %5, stop %2 uzaktadır.*12 saat sonra kapanır.*Sinyal 30 dakika geçerlidir.*2\.633, 15 dakika geç girince 2\.159, 30 dakika geç girince 2\.021/);
    assert.match(await read(s, "quick-note"), /^2024’ten beri 186 işlem oldu \(ayda yaklaşık 5\)\. .* \+2,57 \$, ortalama zarar −1,64 \$\. 1000 dolar 2\.633 dolar oldu, para yolda en çok %14 eridi \(2020–2023 yıllarında %18\)/);
    assert.match(await read(s, "quick-limits"), /15 dakika667\s\$985\s\$1 saat883\s\$1\.212\s\$.*12 saat2\.571\s\$2\.633\s\$$/);
    assert.equal(await s.page.locator("#quick-last tr").count(), 11);
    assert.match(await read(s, "version"), /^yon-1\.0 ve kisa-1\.0$/);
    assert.ok(s.asked.every((url) => url.startsWith("https://www.okx.com/api/v5/")));
    assert.equal(await s.page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
    await finish(s);
  });
});
