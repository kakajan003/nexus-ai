import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";
import { openBrowser } from "../tools/browser.mjs";
import { openTrend } from "../tools/trend-page.mjs";
import { exchange } from "../tools/usdtd-page.mjs";

const at = (month, d, h, m, s = 5) => Date.UTC(2026, month - 1, d, h, m, s), HOUR = 3600000;

describe("USDT.D page", { concurrency: 3 }, () => {
  let site;
  before(async () => { site = await openBrowser(); });
  after(() => site.close());
  const open = (options) => openTrend(site, { path: "usdtd/", answer: exchange(), ...options });
  const finish = async (s) => { assert.deepEqual(s.errors, []); await s.page.close(); };
  const read = (s, id) => s.page.textContent(`#${id}`);

  test("a LONG at the close of a 4-hour candle, its day, and its end", async () => {
    const answer = exchange(), s = await open({ start: at(11, 4, 15, 59, 40), answer });
    await s.until("stat", /^OKX bağlı$/);
    assert.equal(await read(s, "word"), "BEKLE");
    assert.match(await read(s, "preview"), /^Sonraki karar saati 21:00, 0 dk kaldı\. Fiyatlar böyle kalırsa sinyal gelmez\.$/);
    await s.skip(30000);
    await s.until("word", /^LONG$/);
    assert.match(await read(s, "why"), /^ETH için LONG sinyali var\. (1 gün 0 saat|23 saat 5\d dk) içinde girebilirsin\.$/);
    assert.match(await read(s, "rows"), /^USDT\.D şimdi%6,\d{3}Ortalaması%6,\d{3}ETH şimdi2\.425,7Yaklaşık çıkış yeri2\.\d{3} altıSinyal fiyatı2\.425,7Sinyalden beri−%0,11Güvenlik stopu2\.304,4Sinyal saati4 Kas 21:00$/);
    // A fall of everything by 6% in the open candle is announced, not acted on.
    answer.move = 0.94;
    await s.skip(HOUR);
    await s.until("preview", /^Sonraki karar saati 01:00, (2 saat 59|3 saat 0) dk kaldı\. Fiyatlar böyle kalırsa LONG biter\.$/);
    assert.equal(await read(s, "word"), "LONG");
    answer.move = 1;
    await s.skip(23 * HOUR);
    await s.until("word", /^KAPAT$/);
    assert.equal(await read(s, "why"), "ETH LONG 5 Kas 21:00 mumunda bitti: −%7,28. Hâlâ açıksa kapat. Açık değilse bekle.");
    assert.match(await read(s, "trades"), /^GirişFiyatNet4 Kas 21:002\.425,7 → 2\.251,51 gün 0 saat−%7,28/);
    await s.skip(24 * HOUR);
    await s.until("word", /^BEKLE$/);
    await finish(s);
  });

  test("a LONG that is older than a day is held, not entered", async () => {
    const s = await open({ start: at(8, 20, 9, 0) });
    await s.until("word", /^TUT$/);
    assert.equal(await read(s, "why"), "ETH LONG 2 gün 17 saat önce başladı ve sürüyor. Açtıysan tut. Açmadıysan yeni sinyali bekle.");
    assert.match(await read(s, "preview"), /LONG sürer\.$/);
    await finish(s);
  });

  test("the preview tells of a signal before the candle has closed", async () => {
    const answer = exchange(), s = await open({ start: at(12, 21, 20, 30), answer });
    await s.until("preview", /sinyal gelmez\.$/);
    const place = Number((await read(s, "rows")).match(/Yaklaşık LONG yeri([\d.]+) üstü$/)[1].replace(".", "")), price = 1477.8;
    answer.move = (place + 2) / price;
    await s.skip(11000);
    await s.until("preview", /LONG sinyali gelir\.$/);
    assert.equal(await read(s, "word"), "BEKLE");
    answer.move = (place - 2) / price;
    await s.skip(11000);
    await s.until("preview", /sinyal gelmez\.$/);
    await finish(s);
  });

  test("without a line nothing asks for a trade, and the page says how old it is", async () => {
    const s = await open({ start: at(11, 4, 17, 0) });
    await s.until("word", /^LONG$/);
    s.down = true;
    await s.skip(70000);
    await s.until("stat", /^Bağlantı yok, son veri 22:0\d$/);
    assert.deepEqual([await read(s, "word"), await read(s, "why")], ["VERİ ESKİ", "Bağlantı gelene kadar bu sayfaya göre işlem yapma."]);
    assert.deepEqual([await s.page.isVisible("#rows"), await s.page.isVisible("#preview")], [false, false]);
    s.down = false;
    await s.skip(11000);
    await s.until("word", /^LONG$/);
    s.errors.splice(0, s.errors.length, ...s.errors.filter((e) => !/ERR_CONNECTION_REFUSED/.test(e)));
    await finish(s);
  });

  test("the chart answers a finger, the risks stand above the signal, only OKX is asked, and nothing is wider than a small phone", async () => {
    const s = await open({ start: at(11, 4, 18, 0), width: 320 });
    await s.until("stat", /^OKX bağlı$/);
    await s.until("years", /2026/);
    assert.equal(await s.page.locator("#cv path[fill=none]").count(), 2);
    assert.ok(await s.page.locator("#cv .on").count() > 0);
    await s.page.locator("#cv").click({ position: { x: 60, y: 90 } });
    assert.match(await read(s, "tip"), /^\d+ Eki \d\d:00: USDT\.D %\d,\d{3}, ortalaması %\d,\d{3}, ETH 2\.\d{3},\d(, LONG açık)?\.$/);
    assert.equal(await s.page.locator("#cv .touch").count(), 1);
    assert.equal(await read(s, "hours"), "Sayfaya şu saatlerden sonra bakman yeterli: 01:00, 05:00, 09:00, 13:00, 17:00, 21:00. Sinyal yalnızca bu saatlerde değişir.");
    assert.match(await read(s, "risk"), /^Geçmiş sonuç kazanç sözü değildir\. 2024’ten beri 100 işlemin 76 tanesi küçük zararla bitti, üst üste 12 zarar da oldu\..* 695 dolara düşerdi\.$/);
    assert.match(await read(s, "years"), /2022961 \$325 \$.*20261\.065 \$500 \$$/);
    assert.match(await read(s, "supply"), /22 Aralık 2026 tarihlidir ve sabittir/);
    assert.ok(s.asked.every((url) => url.startsWith("https://www.okx.com/api/v5/")));
    await s.page.click("#trades-name");
    assert.equal(await s.page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
    await finish(s);
  });
});
