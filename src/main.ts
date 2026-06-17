import { DEFAULT_CONFIG, type EffectMode, type LenticularConfig, type RGBAImage } from "./types";
import { interlace, fitToCanvas, toImageData } from "./interlacer";
import { decodeMany } from "./uploader";
import { createTiltSource, tiltToViewIndex } from "./tiltInput";
import { downloadPng } from "./exportPng";
import { createBarrierRenderer, type BarrierRenderer } from "./render/barrierRenderer";
import { isWebGPUAvailable } from "./render/webgpuDevice";
import "./style.css";

// ─────────────────────────────────────────────────────────────────────────────
// State
// ─────────────────────────────────────────────────────────────────────────────
let sources: RGBAImage[] = [];
let interlaced: RGBAImage | null = null;
let currentView = 0;
const config: LenticularConfig = { ...DEFAULT_CONFIG };
let effectMode: EffectMode = "flip";
const tilt = createTiltSource({ maxTiltDeg: 30 });
let renderer: BarrierRenderer | null = null;

// ─────────────────────────────────────────────────────────────────────────────
// Canvas
// ─────────────────────────────────────────────────────────────────────────────
const canvas = document.createElement("canvas");
canvas.id = "preview";
const ctx2d = canvas.getContext("2d", { willReadFrequently: false })!;

// ─────────────────────────────────────────────────────────────────────────────
// Build the UI
// ─────────────────────────────────────────────────────────────────────────────
const gpuAvailable = isWebGPUAvailable();
const app = document.getElementById("app")!;
app.innerHTML = `
  <header class="topbar">
    <div class="brand">
      <span class="logo">▥</span>
      <h1>Lenticular Card Studio</h1>
      <span class="badge ${gpuAvailable ? "on" : "off"}" id="gpu-badge">${gpuAvailable ? "GPU" : "CPU"}</span>
    </div>
    <div class="modes">
      <button data-mode="flip" class="mode-btn active">Flip (2)</button>
      <button data-mode="anim" class="mode-btn">Animated (N)</button>
      <button data-mode="3d" class="mode-btn">3D (1 img → 8 views)</button>
    </div>
  </header>

  <main class="layout">
    <section class="panel left">
      <h2>1. Upload</h2>
      <div id="dropzone" class="dropzone">
        <p class="dz-hint">Drop <b>2–30 images</b> here<br>or click to browse</p>
        <p class="dz-sub">PNG · JPEG · WebP</p>
        <input type="file" id="file" accept="image/png,image/jpeg,image/webp" multiple hidden>
      </div>
      <div id="thumbs" class="thumbs"></div>

      <h2>2. Configure</h2>
      <label class="row">
        <span>LPI (lenses / inch)</span>
        <input id="lpi" type="number" min="10" max="150" step="1" value="${config.lpi}">
      </label>
      <label class="row">
        <span>DPI (print)</span>
        <input id="dpi" type="number" min="150" max="2400" step="50" value="${config.dpi}">
      </label>
      <label class="row">
        <span>Orientation</span>
        <select id="orient">
          <option value="h" selected>Horizontal slats</option>
          <option value="v">Vertical slats</option>
        </select>
      </label>
      <label class="row" id="parallax-row" style="display: none">
        <span>3D parallax</span>
        <input id="parallax" type="range" min="0.01" max="0.15" step="0.01" value="0.04">
      </label>
    </section>

    <section class="panel center">
      <h2>Live preview</h2>
      <div id="canvas-wrap"></div>
      <div class="tilt-info">
        <span id="tilt-readout">Tilt: 0°</span>
        <span id="view-readout">View: 1 / 1</span>
        <span id="mode-readout">Mode: pointer (drag or move mouse)</span>
      </div>
      <div class="actions">
        <button id="enable-gyro" class="primary">Enable gyroscope</button>
        <button id="dl-png" class="primary" disabled>Download print PNG</button>
        <button id="dl-tiff" class="secondary" disabled>Download TIFF</button>
        <button id="dl-cmyk" class="secondary" disabled>Download CMYK TIFF</button>
        <button id="dl-zip" class="secondary" disabled>Download frames ZIP</button>
      </div>
      <p class="warn" id="warn"></p>
    </section>
  </main>

  <footer class="foot">
    <span>WebGPU ${gpuAvailable ? "enabled" : "unavailable"} · Canvas 2D fallback · Open source</span>
  </footer>
`;
document.getElementById("canvas-wrap")!.appendChild(canvas);

// ─────────────────────────────────────────────────────────────────────────────
// Wire up DOM
// ─────────────────────────────────────────────────────────────────────────────
const dropzone = document.getElementById("dropzone")!;
const fileInput = document.getElementById("file") as HTMLInputElement;
const thumbs = document.getElementById("thumbs")!;
const lpiEl = document.getElementById("lpi") as HTMLInputElement;
const dpiEl = document.getElementById("dpi") as HTMLInputElement;
const orientEl = document.getElementById("orient") as HTMLSelectElement;
const parallaxRow = document.getElementById("parallax-row")!;
const parallaxEl = document.getElementById("parallax") as HTMLInputElement;
const tiltReadout = document.getElementById("tilt-readout")!;
const viewReadout = document.getElementById("view-readout")!;
const modeReadout = document.getElementById("mode-readout")!;
const dlPngBtn = document.getElementById("dl-png") as HTMLButtonElement;
const dlTiffBtn = document.getElementById("dl-tiff") as HTMLButtonElement;
const dlCmykBtn = document.getElementById("dl-cmyk") as HTMLButtonElement;
const dlZipBtn = document.getElementById("dl-zip") as HTMLButtonElement;
const enableGyroBtn = document.getElementById("enable-gyro") as HTMLButtonElement;
const warnEl = document.getElementById("warn")!;
const gpuBadge = document.getElementById("gpu-badge")!;

dropzone.addEventListener("click", () => fileInput.click());
dropzone.addEventListener("dragover", (e) => { e.preventDefault(); dropzone.classList.add("drag"); });
dropzone.addEventListener("dragleave", () => dropzone.classList.remove("drag"));
dropzone.addEventListener("drop", (e) => {
  e.preventDefault();
  dropzone.classList.remove("drag");
  if (e.dataTransfer?.files) handleFiles(Array.from(e.dataTransfer.files));
});
fileInput.addEventListener("change", () => {
  if (fileInput.files) handleFiles(Array.from(fileInput.files));
  fileInput.value = "";
});

[lpiEl, dpiEl, orientEl].forEach((el) =>
  el.addEventListener("input", () => {
    config.lpi = clamp(parseInt(lpiEl.value, 10) || 40, 10, 150);
    config.dpi = clamp(parseInt(dpiEl.value, 10) || 600, 150, 2400);
    config.horizontal = orientEl.value === "h";
    config.numViews = Math.max(2, sources.length || 2);
    if (renderer) renderer.setLpi(config.lpi);
    if (sources.length >= 2) recomputeInterlaced();
  }),
);

parallaxEl.addEventListener("input", () => {
  // Re-synthesize 3D views when parallax changes
  if (effectMode === "3d" && sources.length > 0) {
    const lastUploaded = (handleFiles as unknown as { _lastUploaded?: RGBAImage[] })._lastUploaded;
    if (lastUploaded) {
      void handleFiles3DResynth(lastUploaded);
    }
  }
});

document.querySelectorAll<HTMLButtonElement>(".mode-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".mode-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    effectMode = btn.dataset.mode as EffectMode;
    parallaxRow.style.display = effectMode === "3d" ? "flex" : "none";
    if (effectMode === "3d") {
      warnEl.textContent = "3D mode: upload a single image. Depth = luminance (or alpha if semi-transparent).";
    } else {
      warnEl.textContent = "";
    }
  });
});

enableGyroBtn.addEventListener("click", async () => {
  const ok = await tilt.enableGyro();
  if (!ok) warnEl.textContent = "Gyroscope permission denied — using pointer fallback.";
});

dlPngBtn.addEventListener("click", async () => {
  if (!interlaced) return;
  dlPngBtn.disabled = true;
  dlPngBtn.textContent = "Encoding…";
  try {
    await downloadPng(interlaced, `lenticular-${config.lpi}lpi-${Date.now()}.png`);
  } catch (err) {
    warnEl.textContent = `Export failed: ${(err as Error).message}`;
  } finally {
    dlPngBtn.disabled = false;
    dlPngBtn.textContent = "Download print PNG";
  }
});

dlTiffBtn.addEventListener("click", async () => {
  if (!interlaced) return;
  dlTiffBtn.disabled = true;
  dlTiffBtn.textContent = "Encoding…";
  try {
    const { downloadTiff } = await import("./exportTiff");
    await downloadTiff(interlaced, `lenticular-${config.lpi}lpi-${Date.now()}.tiff`);
  } catch (err) {
    warnEl.textContent = `TIFF export failed: ${(err as Error).message}`;
  } finally {
    dlTiffBtn.disabled = false;
    dlTiffBtn.textContent = "Download TIFF";
  }
});

dlCmykBtn.addEventListener("click", async () => {
  if (!interlaced) return;
  dlCmykBtn.disabled = true;
  dlCmykBtn.textContent = "Encoding…";
  try {
    const { downloadCmykTiff } = await import("./exportCmykTiff");
    await downloadCmykTiff(interlaced, `lenticular-cmyk-${config.lpi}lpi-${Date.now()}.tiff`);
  } catch (err) {
    warnEl.textContent = `CMYK TIFF export failed: ${(err as Error).message}`;
  } finally {
    dlCmykBtn.disabled = false;
    dlCmykBtn.textContent = "Download CMYK TIFF";
  }
});

dlZipBtn.addEventListener("click", async () => {
  if (sources.length === 0) return;
  dlZipBtn.disabled = true;
  dlZipBtn.textContent = "Zipping…";
  try {
    const { downloadFramesZip } = await import("./exportZip");
    await downloadFramesZip(sources, `lenticular-frames-${Date.now()}.zip`);
  } catch (err) {
    warnEl.textContent = `ZIP export failed: ${(err as Error).message}`;
  } finally {
    dlZipBtn.disabled = false;
    dlZipBtn.textContent = "Download frames ZIP";
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// Tilt → renderer
// ─────────────────────────────────────────────────────────────────────────────
tilt.subscribe((t) => {
  renderer?.setTilt(t);
  const numViews = Math.max(2, sources.length);
  const idx = tiltToViewIndex(t, numViews);
  if (idx !== currentView) {
    currentView = idx;
    if (!renderer) drawCurrentView2d();
  }
  tiltReadout.textContent = `Tilt: ${(t * 30).toFixed(0)}°`;
  viewReadout.textContent = `View: ${idx + 1} / ${sources.length || 1}`;
  modeReadout.textContent = `Mode: ${tilt.mode() === "gyro" ? "gyroscope" : tilt.mode() === "pointer" ? "pointer (drag or move mouse)" : "idle"}`;
});

tilt.enablePointer(canvas);

// ─────────────────────────────────────────────────────────────────────────────
// File handling
// ─────────────────────────────────────────────────────────────────────────────
async function handleFiles(files: File[]) {
  if (files.length === 0) return;
  try {
    const imgs = await decodeMany(files);
    // Cache for parallax resynthesis
    (handleFiles as unknown as { _lastUploaded?: RGBAImage[] })._lastUploaded = imgs;

    if (effectMode === "3d") {
      await handleFiles3DResynth(imgs);
    } else {
      if (imgs.length < 2) {
        warnEl.textContent = "Need at least 2 images. Add another for multi-view.";
      }
      const target = imgs[0];
      sources = imgs.map((img) =>
        img.width === target.width && img.height === target.height
          ? img
          : fitToCanvas(img, target.width, target.height),
      );
      config.numViews = Math.max(2, sources.length);
      await finalizeUpload();
    }
  } catch (err) {
    warnEl.textContent = `Failed to load images: ${(err as Error).message}`;
  }
}

async function handleFiles3DResynth(imgs: RGBAImage[]): Promise<void> {
  const { synthesizeViews } = await import("./threeD/viewSynthesizer");
  const parallax = parseFloat(parallaxEl.value) || 0.04;
  const numSynth = 8;
  const target = imgs[0];
  const normalized = imgs.map((img) =>
    img.width === target.width && img.height === target.height
      ? img
      : fitToCanvas(img, target.width, target.height),
  );
  warnEl.textContent = `Synthesizing ${numSynth} views (parallax=${parallax.toFixed(2)})…`;
  const t0 = performance.now();
  // First image is RGB, second (if any) is depth source
  const depthSrc = normalized.length >= 2 ? normalized[1] : normalized[0];
  sources = synthesizeViews(normalized[0], depthSrc, { numViews: numSynth, parallax });
  const dt = performance.now() - t0;
  console.log(`[3d] synthesized ${numSynth} views in ${dt.toFixed(1)} ms`);
  config.numViews = sources.length;
  await finalizeUpload();
}

async function finalizeUpload(): Promise<void> {
  renderThumbs();
  canvas.width = sources[0].width;
  canvas.height = sources[0].height;
  recomputeInterlaced();
  currentView = 0;
  drawCurrentView2d();
  viewReadout.textContent = `View: 1 / ${sources.length}`;
  dlPngBtn.disabled = false;
  dlTiffBtn.disabled = false;
  dlCmykBtn.disabled = false;
  dlZipBtn.disabled = false;
  if (effectMode !== "3d") warnEl.textContent = "";

  // Spin up the WebGPU barrier renderer (silently falls back to Canvas 2D).
  if (renderer) {
    await renderer.setSources(sources);
    renderer.setLpi(config.lpi);
  } else {
    try {
      const r = await createBarrierRenderer(canvas, sources, {
        lpi: config.lpi,
        dpi: config.dpi,
      });
      if (r) {
        renderer = r;
        renderer.setLpi(config.lpi);
        gpuBadge.textContent = r.isGPU ? "GPU" : "CPU";
        gpuBadge.className = `badge ${r.isGPU ? "on" : "off"}`;
      }
    } catch (err) {
      console.warn(`[renderer] init failed: ${(err as Error).message}`);
    }
  }
}

function renderThumbs() {
  thumbs.innerHTML = "";
  sources.forEach((img, i) => {
    const src = document.createElement("canvas");
    src.width = img.width;
    src.height = img.height;
    src.getContext("2d")!.putImageData(toImageData(img), 0, 0);
    const thumb = document.createElement("canvas");
    thumb.width = 64;
    thumb.height = 64;
    thumb.getContext("2d")!.drawImage(src, 0, 0, 64, 64);
    const wrap = document.createElement("div");
    wrap.className = "thumb";
    wrap.appendChild(thumb);
    const label = document.createElement("span");
    label.textContent = `#${i + 1}`;
    wrap.appendChild(label);
    thumbs.appendChild(wrap);
  });
}

function recomputeInterlaced() {
  if (sources.length < 2) {
    interlaced = null;
    return;
  }
  const t0 = performance.now();
  interlaced = interlace(sources, config);
  const dt = performance.now() - t0;
  console.log(`[interlace] ${canvas.width}×${canvas.height}, ${sources.length} views → ${dt.toFixed(1)} ms`);
}

function drawCurrentView2d() {
  if (!interlaced || sources.length === 0) {
    ctx2d.clearRect(0, 0, canvas.width, canvas.height);
    return;
  }
  const viewIdx = Math.min(currentView, sources.length - 1);
  const src = sources[viewIdx];
  const tmp = document.createElement("canvas");
  tmp.width = src.width;
  tmp.height = src.height;
  tmp.getContext("2d")!.putImageData(toImageData(src), 0, 0);
  ctx2d.clearRect(0, 0, canvas.width, canvas.height);
  ctx2d.drawImage(tmp, 0, 0, canvas.width, canvas.height);
}

function clamp(n: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, n));
}

async function startRenderer(): Promise<BarrierRenderer | null> {
  if (!isWebGPUAvailable()) return null;
  try {
    const r = await createBarrierRenderer(canvas, sources, {
      lpi: config.lpi,
      dpi: config.dpi,
    });
    return r;
  } catch (err) {
    console.warn(`[renderer] WebGPU init failed: ${(err as Error).message}`);
    return null;
  }
}

// Initial empty state
drawCurrentView2d();
