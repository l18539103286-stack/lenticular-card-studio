// Production-site E2E: load the deployed GitHub Pages site and verify
// it works in a real browser. Critical: validates that the build under
// `/lenticular-card-studio/` subpath actually works (vite base correctness).
import { chromium } from "playwright";

const URL = "https://l18539103286-stack.github.io/lenticular-card-studio/";
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await ctx.newPage();

const errors = [];
const consoleErrors = [];
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
page.on("console", (msg) => {
  if (msg.type() === "error") consoleErrors.push(`console.error: ${msg.text()}`);
});
page.on("requestfailed", (r) => errors.push(`reqfailed: ${r.url()}`));

await page.goto(URL, { waitUntil: "networkidle" });

const checks = {
  url: page.url(),
  title: await page.title(),
  hasUpload: await page.locator("#dropzone").count(),
  hasCanvas: await page.locator("#preview").count(),
  hasLpi: await page.locator("#lpi").count(),
  hasDpi: await page.locator("#dpi").count(),
  hasDlPng: await page.locator("#dl-png").count(),
  hasDlTiff: await page.locator("#dl-tiff").count(),
  hasDlCmyk: await page.locator("#dl-cmyk").count(),
  hasDlZip: await page.locator("#dl-zip").count(),
  hasGyroBtn: await page.locator("#enable-gyro").count(),
  hasGpuBadge: await page.locator("#gpu-badge").count(),
  gpuBadgeText: await page.locator("#gpu-badge").textContent(),
};

await page.screenshot({ path: "tests/screenshot-prod.png", fullPage: false });

await browser.close();

const pass =
  errors.length === 0 &&
  consoleErrors.length === 0 &&
  checks.title === "Lenticular Card Studio" &&
  checks.hasUpload === 1 &&
  checks.hasCanvas === 1 &&
  checks.hasDlPng === 1 &&
  checks.hasDlTiff === 1 &&
  checks.hasGpuBadge === 1;

console.log(JSON.stringify({ checks, errors, consoleErrors, pass }, null, 2));
process.exit(pass ? 0 : 1);
