import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";
import { openBrowser } from "../tools/browser.mjs";
import { openTrend } from "../tools/trend-page.mjs";
import { exchange, loadSample } from "../tools/yon-page.mjs";

const at = (month, d, h, m, s = 5) => Date.UTC(2026, month - 1, d, h, m, s), HOUR = 3600000, sample = loadSample();

describe("direction page", { concurrency: 3 }, () => {
  let site;
  before(async () => { site = await openBrowser(); });
  after(() => site.close());
  const open = (options) => openTrend(site, { path: "yon/", answer: exchange(sample), ...options });
  const finish = async (s) => { assert.deepEqual(s.errors, []); await s.page.close(); };
  const read = (s, id) => s.page.textContent(`#${id}`);

  test("a turn at the close of a 5-minute candle, its four hours, and the trade that goes on", async () => {
    const s = await open({ start: at(11, 5, 13, 59, 40) });
    await s.until("why", /^ETH için LONG sinyali var\. 3 saat 3\d dk içinde girebilirsin\. SHORT açıksa önce onu kapat\.$/);
    assert.equal(await read(s, "word"), "LONG");
    await s.skip(30000);
    await s.until("word", /^SHORT$/);
    assert.match(await read(s, "why"), /^ETH için SHORT sinyali var\. (4 saat 0|3 saat 59) dk içinde girebilirsin\. LONG açıksa önce onu kapat\.$/);
    assert.match(await read(s, "rows"), /^Sinyal fiyatı2\.387,1ETH şimdi2\.387,1Sinyalden beri−%0,11Güvenlik stopu2\.578,1Sinyal saati5 Kas 19:00$/);
    assert.match(await read(s, "needles"), /^ŞimdiOrtalamasıETH içinUSDT\.D%6,\d{3}%6,\d{3}SHORTBTC[\d.]+[\d.]+SHORT$/);
    assert.match(await read(s, "missing"), /^LONG’a dönmesi için USDT\.D %6,\d{3} altına inmeli, BTC [\d.]+ üstüne çıkmalı\. 5 dakikalık mum orada kapanmalı\.$/);
    await s.skip(5 * HOUR);
    await s.until("word", /^TUT$/);
    assert.match(await read(s, "why"), /^ETH SHORT 5 saat \d dk önce başladı ve sürüyor\. Açtıysan tut\. Açmadıysan yeni sinyali bekle\.$/);
    await finish(s);
  });

  test("an open candle beyond both averages is announced, not acted on", async () => {
    const answer = exchange(sample), s = await open({ start: at(11, 7, 9, 1), answer });
    await s.until("word", /^TUT$/);
    answer.move = 1.1;
    await s.skip(11000);
    await s.until("missing", /^5 dakikalık mum böyle kapanırsa LONG’a döner\.$/);
    assert.equal(await read(s, "word"), "TUT");
    assert.match(await read(s, "needles"), /LONGBTC.*LONG$/);
    await finish(s);
  });

  test("the history comes after the direction and lists every trade that ended in 30 days", async () => {
    const s = await open({ start: at(11, 5, 15, 0) });
    await s.until("sum", /^Biten işlem/);
    const [, count] = (await read(s, "sum")).match(/^Biten işlem(\d+)Kazanan/);
    assert.equal(await read(s, "loading"), "");
    await s.page.click("#trades-name");
    assert.equal(await s.page.locator("#trades tr").count(), Number(count) + 1);
    assert.match(await read(s, "trades"), /^GirişFiyatNetLONG5 Kas 18:302\.389,8 → 2\.387,130 dk−%0,22/);
    await finish(s);
  });

  test("without a line nothing asks for a trade, and the page says how old it is", async () => {
    const s = await open({ start: at(11, 5, 15, 0) });
    await s.until("sum", /^Biten işlem/);
    s.down = true;
    await s.skip(70000);
    await s.until("stat", /^Bağlantı yok, son veri 20:0\d$/);
    assert.deepEqual([await read(s, "word"), await read(s, "why")], ["VERİ ESKİ", "Bağlantı gelene kadar bu sayfaya göre işlem yapma."]);
    assert.deepEqual([await s.page.isVisible("#rows"), await s.page.isVisible("#compass")], [false, false]);
    s.down = false;
    await s.skip(11000);
    await s.until("word", /^SHORT$/);
    s.errors.splice(0, s.errors.length, ...s.errors.filter((e) => !/ERR_CONNECTION_REFUSED/.test(e)));
    await finish(s);
  });

  test("the charts answer a finger, the risks stand above the signal, only OKX is asked, and nothing is wider than a small phone", async () => {
    const s = await open({ start: at(11, 5, 15, 0), width: 320 });
    await s.until("sum", /^Biten işlem/);
    await s.until("years", /2026/);
    for (const id of ["share", "btc"]) assert.equal(await s.page.locator(`#${id} path[fill=none]`).count(), 2);
    await s.page.locator("#btc").click({ position: { x: 60, y: 90 } });
    assert.match(await read(s, "tip"), /^\d+ Eki \d\d:00: USDT\.D %\d,\d{3}, ortalaması %\d,\d{3}\. BTC [\d.]+, ortalaması [\d.]+\. ETH 2\.\d{3},\d, (LONG|SHORT) açık\.$/);
    assert.deepEqual(await Promise.all(["share", "btc"].map((id) => s.page.locator(`#${id} .touch`).count())), [1, 1]);
    assert.match(await read(s, "risk"), /^Geçmiş sonuç kazanç sözü değildir\. Ana yönde 2024’ten beri 100 işlemin 81 tanesi küçük zararla bitti, üst üste 20 zarar da oldu\. Para yolda %39 eridi, 2020–2023 yıllarında %73\. En iyi 3 işlem olmasa 5\.943\s\$ yerine 1\.588\s\$ kalırdı\.$/);
    assert.match(await read(s, "sides"), /LONG288%16 kazandı\+7,89 \$−0,90 \$2\.731\s\$SHORT287%22 kazandı\+4,06 \$−0,75 \$2\.176\s\$İkisi575%19 kazandı\+5,68 \$−0,83 \$5\.943\s\$$/);
    assert.match(await read(s, "honest"), /2024 sonrası da görülerek seçildi.* 678 dolara düşürdü\.$/);
    assert.match(await read(s, "goals"), /%5 hedefle 1000 dolar 3\.669, %10 hedefle 5\.703, %20 hedefle 3\.419 dolar oldu\. Hedefsiz 5\.943\.$/);
    assert.match(await read(s, "supply"), /22 Aralık 2026 tarihlidir ve sabittir/);
    assert.ok(s.asked.every((url) => url.startsWith("https://www.okx.com/api/v5/")));
    await s.page.click("#trades-name");
    assert.equal(await s.page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
    await finish(s);
  });
});
