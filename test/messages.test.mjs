import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LISTENERS, openInterestUrl, SITE_VERSION, SOCKETS, mexcIndexUrl, okxCandlesUrl } from "../js/config.js";
import { parseMessage, parseMexcRows, parseOkxRows, subscriptionError } from "../js/messages.js";
import { probeRest } from "../js/probe.js";
import { mexcRest, okxRest, samples } from "./samples.mjs";

const NOW = 1797910000000;

test("every feed's sample is recognised for both coins", () => {
  for (const { id } of SOCKETS) for (const coin of ["BTC", "ETH"]) for (const text of samples[id](coin, NOW)) {
    assert.deepEqual(parseMessage(id, text).coins, [coin], id);
  }
  assert.equal(parseMessage("mexcIndex", samples.mexcIndex("BTC", NOW)[0]).ts, NOW);
  assert.equal(parseMessage("okxPublic", samples.okxPublic("ETH", NOW)[1]).index, 2500);
});

test("control messages and bad numbers are not data", () => {
  assert.equal(parseMessage("okxCandle", "pong"), null);
  assert.equal(parseMessage("okxPublic", '{"event":"subscribe","arg":{"channel":"tickers"}}'), null);
  assert.equal(parseMessage("coinbase", '{"channel":"heartbeats","events":[{}]}'), null);
  for (const price of ['"abc"', "null", "0", '""']) {
    assert.equal(parseMessage("mexcIndex", `{"channel":"push.index.price","data":{"symbol":"BTC_USDT","price":${price}},"ts":1}`), null);
  }
  assert.throws(() => parseMessage("bybit", "not json"));
  assert.equal(subscriptionError('{"event":"error","code":"60018","msg":"bad channel"}'), "bad channel");
  assert.equal(subscriptionError('{"success":true,"op":"subscribe"}'), null);
});

test("REST bodies", () => {
  assert.deepEqual(parseOkxRows(okxRest(NOW, 300)), { count: 300, newest: NOW - NOW % 300000, gaps: 0 });
  const broken = okxRest(NOW, 10);
  broken.data.splice(4, 1);
  assert.equal(parseOkxRows(broken).gaps, 1);
  assert.throws(() => parseOkxRows({ code: "50011", data: [] }));
  assert.equal(parseMexcRows(mexcRest(NOW)).count, 60);
  assert.throws(() => parseMexcRows({ success: false, code: 510 }));
});

test("a REST failure is told apart: CORS, unreachable, HTTP error", async () => {
  const check = { url: "https://x.invalid/", parse: parseOkxRows, timeoutMs: 1000 };
  const refuse = async () => { throw new TypeError("Load failed"); };
  const cors = await probeRest(check, async (_, o) => (o.mode === "no-cors" ? {} : refuse()));
  assert.deepEqual([cors.status, cors.cors], ["Engelli", "engelli"]);
  assert.equal((await probeRest(check, refuse)).error, "ulaşılamadı");
  assert.equal((await probeRest(check, async () => new Response("", { status: 451 }))).error, "HTTP 451");
  assert.equal((await probeRest(check, async () => new Response("<html>"))).status, "Veri yok");
  assert.equal((await probeRest(check, async () => Response.json(okxRest(NOW, 300)))).works, true);
});

test("the pages allow exactly the hosts in config.js, and versions agree", () => {
  const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
  const urls = [...[...SOCKETS, ...LISTENERS].map((s) => s.url), okxCandlesUrl("x"), mexcIndexUrl("x", 0, 1), openInterestUrl("BTC", 1)];
  const hosts = [...new Set(urls.map((u) => `${new URL(u).protocol}//${new URL(u).host}`))].sort();
  for (const page of ["index.html", "test.html"]) {
    assert.deepEqual(/connect-src 'self' ([^";]+)/.exec(read(page))[1].split(" ").sort(), hosts);
    assert.doesNotMatch(read(page), /<script(?![^>]*src=)|\son\w+=|(?:src|href)="(?:https?:)?\/\//);
  }
  assert.equal(JSON.parse(read("version.json")).version, SITE_VERSION);
  // A new address per version: a phone never pairs the new page with the old styles.
  for (const page of ["index.html", "test.html"]) assert.ok(read(page).includes(`href="css/app.css?v=${SITE_VERSION}"`), page);
});
