// Quick page load check
import { chromium } from "playwright";

const browser = await chromium.launch();
const page = await browser.newPage();

const consoleMsgs = [];
const errors = [];
page.on("pageerror", e => errors.push(`pageerror: ${e.message}`));
page.on("console", m => {
  if (m.type() === "error" || m.type() === "warning") {
    consoleMsgs.push(`${m.type()}: ${m.text()}`);
  }
});
page.on("requestfailed", r => errors.push(`reqfailed: ${r.url()}`));

await page.goto("http://127.0.0.1:4173/", { waitUntil: "networkidle" });
await page.waitForTimeout(2000);

const html = await page.content();
const hasApp = html.includes('id="app"');
const appChildren = await page.locator("#app").count();
const buttonCount = await page.locator("button").count();
const hasDropzone = await page.locator("#dropzone").count();

console.log("hasApp:", hasApp);
console.log("appChildren:", appChildren);
console.log("buttonCount:", buttonCount);
console.log("hasDropzone:", hasDropzone);
console.log("errors:", errors);
console.log("console:", consoleMsgs.slice(0, 10));

await browser.close();
