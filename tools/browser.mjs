import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { extname } from "node:path";
import { SOCKETS } from "../js/config.js";
import { mexcRest, okxRest, samples } from "../test/samples.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const ROOT = new URL("../", import.meta.url);
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".woff2": "font/woff2" };
const TEST_SECONDS = 9;

/** Serves the site under /nexus-ai/, like GitHub Pages. */
export async function openBrowser() {
  const server = createServer(async (req, res) => {
    const path = new URL(req.url, "http://x").pathname.replace(/^\/nexus-ai\//, "").replace(/^$/, "index.html");
    try {
      const body = await readFile(new URL(path, ROOT));
      res.writeHead(200, { "content-type": TYPES[extname(path)] ?? "text/plain" }).end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((resolve) => { server.listen(0, "127.0.0.1", resolve); });
  const browser = await chromium.launch({
    executablePath: "/usr/bin/google-chrome",
    // Nothing leaves this machine, so "blocked" means the same everywhere.
    args: ["--no-proxy-server", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"],
  });
  return {
    browser, base: `http://127.0.0.1:${server.address().port}/nexus-ai/`,
    close: async () => { await browser.close(); server.close(); },
  };
}

/** `mode` is "blocked" (every exchange refused) or "working" (sample messages). Shortens the 60 s test. */
export async function preparePage(browser, mode, viewport) {
  const page = await (await browser.newContext({ viewport })).newPage();
  const errors = [], external = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (!/Failed to load resource|WebSocket connection to|blocked by CORS/.test(m.text())) errors.push(m.text()); });
  await page.route("**/js/config.js", async (route) => {
    const body = await readFile(new URL("js/config.js", ROOT), "utf8");
    await route.fulfill({ contentType: "text/javascript", body: body.replace("TEST_DURATION_MS = 60000", `TEST_DURATION_MS = ${TEST_SECONDS * 1000}`) });
  });
  await page.route((url) => url.hostname !== "127.0.0.1", async (route) => {
    external.push(route.request().url());
    if (mode === "blocked") { await route.abort("connectionrefused"); return; }
    const url = new URL(route.request().url());
    const json = url.host.includes("okx")
      ? okxRest(Date.now(), Number(url.searchParams.get("limit")), Number(url.searchParams.get("after")) || undefined)
      : mexcRest(Date.now());
    await route.fulfill({ json, headers: { "access-control-allow-origin": "*" } });
  });
  if (mode === "working") {
    await page.routeWebSocket(/^wss:/, (ws) => {
      const { id } = SOCKETS.find((s) => new URL(s.url).href === new URL(ws.url()).href);
      const timer = setInterval(() => {
        for (const coin of ["BTC", "ETH"]) for (const text of samples[id](coin, Date.now())) ws.send(text);
      }, 250);
      const stop = () => clearInterval(timer);
      ws.onClose(stop);
      page.on("close", stop);
      browser.on("disconnected", stop);
    });
  }
  return { page, errors, external };
}

export async function runConnectionTest(page, base) {
  await page.goto(`${base}test.html`);
  await page.click("#start");
  await page.waitForSelector("#verdict:not([hidden])", { timeout: 30000 });
}
