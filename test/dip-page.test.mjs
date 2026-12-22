import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { openBrowser } from "../tools/browser.mjs";
import { openDip } from "../tools/dip-page.mjs";

// Results as the second, separate implementation has them, with 0.055% taken off on both sides.
const expected = readFileSync(new URL("../data/dip/expected.csv", import.meta.url), "utf8").trim().split("\n").slice(1).map((line) => line.split(","));
const netOf = (coin, time) => { const x = expected.find(([c, t]) => c === coin && Number(t) === time), net = 0.99945 ** 2 * x[6] / x[2] - 1; return `${net < 0 ? "−" : "\\+"}%${Math.abs(net * 100).toFixed(2).replace(".", ",")}`; };
const at = (d, h, m, s = 5) => Date.UTC(2026, 11, d, h, m, s), M = 60000, FIRST = at(5, 2, 0, 0);

describe("dip page", { concurrency: 3 }, () => {
  let site;
  before(async () => { site = await openBrowser(); });
  after(() => site.close());
  const finish = async (s) => { assert.deepEqual(s.errors, []); await s.page.close(); };
  const read = (s, id) => s.page.textContent(`#${id}`);

  test("the warning, two signals, their ten minutes, and the selling place", async () => {
    const s = await openDip(site, { start: at(5, 1, 59, 20) });
    await s.until("stat", /^OKX bağlı$/);
    await s.until("why", /^NEAR %15,9, ALGO %9,8, HYPE %7,4 düştü\. Dip belli olursa sinyal gelir\. Daha girme\.$/);
    assert.equal(await read(s, "word"), "HAZIRLAN");
    await s.skip(45000);
    await s.until("signals", /^HYPE LONGEn dip 57,642\. Girmek için 9:\d\d kaldı\.Giriş58,144Şu an58,017Satış yeri58,932Satışta kazanç\+%1,47Stop51,878Stopta zarar−%10,7En geç kapat15:20Düşüş%8,2NEAR LONGEn dip 2,668\..*Satış yeri2,803.*Stop2,401/);
    await s.until("why", /^2 yeni sinyal var\.$/);
    assert.equal(await s.page.isVisible("#word"), false);
    assert.match(await read(s, "coins"), /NEAR2,698%[\d,]+\d+LONG −%0,11satış 2,803stop 2,401/);
    await s.skip(12 * M);
    await s.until("running", new RegExp(`HYPE satış yerine geldi, 58,932\\. Hâlâ açıksa şimdi kapat\\. Sonuç ${netOf("HYPE", FIRST)}\\.NEAR açık\\. Satış yeri 2,803, stop 2,401\\. En geç 15:20 saatinde kapat, 8 saat [78] dk kaldı\\. Şu an \\+%[\\d,]+\\.$`));
    assert.equal(await read(s, "signals"), "");
    await s.skip(80 * M);
    await s.until("running", new RegExp(`^NEAR satış yerine geldi, 2,803\\. Hâlâ açıksa şimdi kapat\\. Sonuç ${netOf("NEAR", FIRST)}\\.$`));
    await s.skip(40 * M);
    await s.page.waitForFunction(() => document.getElementById("running").hidden);
    await finish(s);
  });

  test("a stop is told at once, and the finished trade joins the last 30 days", async () => {
    const s = await openDip(site, { start: at(4, 22, 40, 10) }), stopped = netOf("ALGO", at(4, 15, 30, 0));
    await s.until("sum", /^Biten işlem2Kazanan1, %50/);
    await s.until("running", /^ALGO açık\. Satış yeri 0,1015, stop 0,08897\. En geç 04:50 saatinde kapat, 1 saat \d+ dk kaldı\. Şu an −%[\d,]+\.$/);
    await s.skip(7 * M);
    await s.until("running", new RegExp(`^ALGO stop oldu, 0,08897\\. Hâlâ açıksa şimdi kapat\\. Sonuç ${stopped}\\.$`));
    await s.skip(4 * M);
    await s.until("sum", /^Biten işlem3Kazanan1, %33Ortalama kazanç\+[\d,]+ \$Ortalama zarar−[\d,]+ \$Toplam−[\d,]+ \$Stop olan1$/);
    await s.page.click("#trades-name");
    assert.match(await read(s, "trades"), new RegExp(`^CoinGiriş, çıkışNetALGOstop0,09981 → 0,088974 Ara 20:30${stopped}ALGOsatış`));
    await finish(s);
  });

  test("without a line nothing asks for a trade, and the page says how old it is", async () => {
    const s = await openDip(site, { start: at(5, 2, 1, 0) });
    await s.until("signals", /NEAR LONG/);
    s.down = true;
    await s.skip(60000);
    await s.until("stat", /^Bağlantı yok, son veri 07:01$/);
    assert.equal(await read(s, "why"), "Veri eski. Bağlantı gelene kadar bu sayfaya göre işlem yapma.");
    assert.equal(await read(s, "signals"), "");
    assert.match(await read(s, "coins"), /veri eski/);
    // Somebody who took the trade still hears when to close it.
    assert.match(await read(s, "running"), /NEAR açık\. .* En geç 15:20 saatinde kapat, 8 saat 1\d dk kaldı\. Fiyat eski\.$/);
    await s.skip(499 * M);
    await s.until("running", /NEAR süresi doldu\. Hâlâ açıksa şimdi kapat\.$/);
    s.down = false;
    await s.skip(9000);
    await s.until("stat", /^OKX bağlı$/);
    // The candles missed meanwhile tell that it had reached its selling place hours ago.
    await s.page.waitForFunction(() => document.getElementById("running").hidden);
    await s.until("sum", /Kazanan3, /);
    s.errors.splice(0, s.errors.length, ...s.errors.filter((e) => !/ERR_CONNECTION_REFUSED/.test(e)));
    await finish(s);
  });

  test("four tones at a signal and two at the end, each once, the end also without a line", async () => {
    const s = await openDip(site, { start: Date.UTC(2026, 10, 20, 17, 44, 20) }), tones = () => s.page.evaluate(() => window.tones);
    await s.page.evaluate(() => { window.tones = 0; const { start } = OscillatorNode.prototype; OscillatorNode.prototype.start = function begin(...x) { window.tones++; return start.apply(this, x); }; });
    await s.until("stat", /^OKX bağlı$/);
    await s.page.click("#sound");
    const before = await tones();
    await s.skip(45000);
    await s.until("signals", /^ETH LONG/);
    await s.skip(3000);
    assert.equal(await tones() - before, 4);
    s.down = true;
    await s.skip(500 * M);
    await s.until("running", /^ETH süresi doldu\./);
    await s.skip(3000);
    assert.equal(await tones() - before, 6);
    s.errors.length = 0;
    await finish(s);
  });

  test("the risk stands above the signals, only OKX is asked, the switches hold, and nothing is wider than a small phone", async () => {
    const s = await openDip(site, { start: at(5, 2, 1, 0), width: 320 });
    await s.until("sum", /^Biten işlem/);
    assert.match(await read(s, "risk"), /^Geçmiş sonuç kazanç sözü değildir\. Kazançlar küçük, zararlar büyüktür: ortalama kazanç \+1,47 \$, ortalama zarar −5,95 \$ \(100 dolarda\)\. Bir stop, yaklaşık 8 kazancı siler\. En kötü gün 23 Şubat 2021: 100 dolarlık 28 işlem toplam 62 dolar kaybetti\.$/);
    assert.match(await read(s, "rare"), /^Sinyal azdır, çünkü kural yalnızca %8 ve üstü düşüşe bakar\. 2024’ten beri 23 coinde 506 sinyal geldi ve hepsi 152 güne toplandı\. En uzun bekleme 78 gün sürdü\.$/);
    assert.match(await read(s, "groups"), /İşlem2101\.668Kazanan%84%87Ort\. kazanç\+1,18 \$\+1,51 \$Ort\. zarar−3,43 \$−6,35 \$İşlem başına\+0,43 \$\+0,48 \$$/);
    assert.match(await read(s, "years"), /20251\.012 \$1\.016 \$20261\.020 \$1\.005 \$$/);
    assert.ok(s.asked.every((url) => url.startsWith("https://www.okx.com/api/v5/")));
    await s.page.click("#trades-name");
    await s.page.click("#sound");
    await s.page.click("#awake");
    assert.deepEqual(await s.page.evaluate(() => [localStorage.getItem("dip-sound"), localStorage.getItem("dip-awake")]), ["1", "1"]);
    assert.equal(await s.page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
    await finish(s);
  });
});
