// Real-browser smoke test: load the built app, check no JS errors,
// verify DOM renders the expected controls and canvas.
import { chromium } from "playwright";
import { writeFileSync } from "node:fs";

const BASE = "http://127.0.0.1:4173";

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 } });
const page = await ctx.newPage();

const errors = [];
const consoleErrors = [];
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
page.on("console", (msg) => {
  if (msg.type() === "error") consoleErrors.push(`console.error: ${msg.text()}`);
});
page.on("requestfailed", (r) => errors.push(`requestfailed: ${r.url()} (${r.failure()?.errorText})`));

await page.goto(BASE, { waitUntil: "networkidle" });

// Verify key DOM elements
const checks = {
  title: await page.title(),
  hasUpload: await page.locator("#dropzone").count(),
  hasCanvas: await page.locator("#preview").count(),
  hasLpi: await page.locator("#lpi").count(),
  hasDpi: await page.locator("#dpi").count(),
  hasGyroBtn: await page.locator("#enable-gyro").count(),
  hasDownloadBtn: await page.locator("#dl-png").count(),
  downloadDisabled: await page.locator("#dl-png").isDisabled(),
  canvasWidth: await page.locator("#preview").evaluate((el) => el.width),
  canvasHeight: await page.locator("#preview").evaluate((el) => el.height),
};

// Synthesize two test images and feed them to the file input
async function makePngFile(label, color) {
  // 100×100 solid PNG via a tiny pure-JS encoder
  const w = 100, h = 100;
  const buf = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    buf[i * 4] = color[0];
    buf[i * 4 + 1] = color[1];
    buf[i * 4 + 2] = color[2];
    buf[i * 4 + 3] = 255;
  }
  // Use a minimal PNG encoder via node's zlib + manual chunks
  // Easier: spawn a hidden browser to make PNGs via canvas
  const page2 = await ctx.newPage();
  await page2.setContent("<canvas id=c></canvas>");
  const dataUrl = await page2.evaluate(
    ({ w, h, color, label }) => {
      const c = document.getElementById("c");
      c.width = w; c.height = h;
      const ctx = c.getContext("2d");
      ctx.fillStyle = `rgb(${color[0]},${color[1]},${color[2]})`;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "white";
      ctx.font = "bold 30px sans-serif";
      ctx.fillText(label, 20, 60);
      return c.toDataURL("image/png");
    },
    { w, h, color, label },
  );
  await page2.close();
  const b64 = dataUrl.split(",")[1];
  return Buffer.from(b64, "base64");
}

const pngA = await makePngFile("A", [220, 50, 50]);
const pngB = await makePngFile("B", [50, 80, 220]);

await page.setInputFiles("#file", [
  { name: "a.png", mimeType: "image/png", buffer: pngA },
  { name: "b.png", mimeType: "image/png", buffer: pngB },
]);

// Wait for thumbs to appear
await page.waitForSelector(".thumb", { timeout: 5000 });
const thumbCount = await page.locator(".thumb").count();

await page.waitForTimeout(500);

const afterChecks = {
  thumbCount,
  downloadEnabled: !(await page.locator("#dl-png").isDisabled()),
  tiltReadout: await page.locator("#tilt-readout").textContent(),
  viewReadout: await page.locator("#view-readout").textContent(),
};

// Simulate dragging the mouse across the canvas to drive the view change
const canvasBox = await page.locator("#preview").boundingBox();
if (canvasBox) {
  await page.mouse.move(canvasBox.x + canvasBox.width * 0.1, canvasBox.y + canvasBox.height / 2);
  await page.waitForTimeout(200);
  await page.mouse.move(canvasBox.x + canvasBox.width * 0.9, canvasBox.y + canvasBox.height / 2);
  await page.waitForTimeout(200);
}

const afterDrag = {
  tiltReadout: await page.locator("#tilt-readout").textContent(),
  viewReadout: await page.locator("#view-readout").textContent(),
  modeReadout: await page.locator("#mode-readout").textContent(),
};

// Verify TIFF download button exists and is enabled
const tiffBtn = page.locator("#dl-tiff");
const tiffEnabled = !(await tiffBtn.isDisabled());
const tiffText = await tiffBtn.textContent();

// Actually trigger the TIFF download and verify a file comes back
let tiffDownload = { received: false, size: 0 };
if (tiffEnabled) {
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 10000 }).catch(() => null),
    tiffBtn.click(),
  ]);
  if (download) {
    const path = await download.path();
    if (path) {
      const fs = await import("node:fs");
      tiffDownload = { received: true, size: fs.statSync(path).size };
    }
  }
}

// Take a screenshot for visual verification
await page.screenshot({ path: "tests/screenshot-loaded.png", fullPage: true });

await browser.close();

const report = {
  url: BASE,
  errors,
  consoleErrors,
  checks,
  afterUpload: afterChecks,
  afterDrag,
  tiffBtn: { enabled: tiffEnabled, text: tiffText },
  tiffDownload,
  pass:
    errors.length === 0 &&
    consoleErrors.length === 0 &&
    checks.hasUpload === 1 &&
    checks.hasCanvas === 1 &&
    afterChecks.thumbCount === 2 &&
    afterChecks.downloadEnabled === true &&
    // after upload, view should be 1 of N (we just uploaded, no tilt yet)
    /^View: 1 \/ \d+$/.test(afterChecks.viewReadout) &&
    // after dragging across the canvas, view should advance to a higher index
    afterDrag.viewReadout !== afterChecks.viewReadout &&
    afterDrag.viewReadout.includes("/") &&
    // TIFF download button must be enabled after upload
    tiffEnabled === true &&
    /tiff/i.test(tiffText) &&
    // TIFF download must actually deliver a file > 0 bytes
    tiffDownload.received === true &&
    tiffDownload.size > 0,
};
writeFileSync("tests/smoke-report.json", JSON.stringify(report, null, 2));

console.log(JSON.stringify(report, null, 2));
process.exit(report.pass ? 0 : 1);
