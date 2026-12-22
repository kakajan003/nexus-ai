import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { openBrowser, preparePage, runConnectionTest } from "./browser.mjs";

const folder = fileURLToPath(new URL("../shots/", import.meta.url));
mkdirSync(folder, { recursive: true });
const { browser, base, close } = await openBrowser();
async function shoot(width, mode) {
  const { page } = await preparePage(browser, mode, { width, height: 844 });
  if (mode === "blocked") {
    await page.goto(base);
    await page.screenshot({ path: `${folder}index-${width}.png`, fullPage: true });
  }
  await runConnectionTest(page, base);
  await page.screenshot({ path: `${folder}test-${mode}-${width}.png`, fullPage: true });
}
try {
  for (const mode of ["blocked", "working"]) {
    await Promise.all([360, 390, 768, 1280].map((width) => shoot(width, mode)));
  }
} finally {
  await close();
}
