# Lenticular Card Studio — Phase B Implementation Plan

> **For Hermes:** Use subagent-driven-development to execute. WebGPU core (B1) executed by main agent due to quality-critical shader work. Independent mechanical modules (B2, B4) delegated.

**Goal:** Take working web app (Phase A) to "best possible" quality — WebGPU real-time barrier grid, true 3D stereoscopic mode, CMYK+TIFF print export, GitHub Pages deployment.

**Architecture additions:**

```
src/
├── render/
│   ├── webgpuDevice.ts       # device init + capability detection
│   ├── barrierRenderer.ts    # WebGPU barrier-grid renderer
│   └── shaders/
│       └── barrier.wgsl      # WGSL shader (vertex + fragment)
├── threeD/
│   ├── depthMap.ts           # depth input / normalization
│   └── viewSynthesizer.ts    # depth + RGB → N views via shift
├── exportCmyk.ts             # sRGB → CMYK conversion + ICC embed
├── exportTiff.ts             # PNG-compatible TIFF via UTIF
tests/
├── render/barrier.test.ts    # WGSL shader unit tests (via headless WebGPU)
└── threeD/synth.test.ts      # view synthesis invariants
.github/
└── workflows/
    └── deploy.yml            # GitHub Pages auto-deploy on push to main
```

**Tech Stack additions:**
- WebGPU (no library — direct WGSL)
- UTIF.js for TIFF (UMD, dynamic import)
- `icc` for CMYK ICC profile embedding (or hand-rolled minimal sRGB→CMYK)

---

## Module B1: WebGPU Barrier-Grid Renderer (2-3 days)

### B1.1 — WebGPU device init + capability detection

**Files:** `src/render/webgpuDevice.ts`

- `getGPU(): Promise<GPU | null>` — feature-detect
- `getDevice(): Promise<GPUDevice | null>` — request adapter + device with error scope
- Cache result; return same device on repeated calls
- Expose `isWebGPUAvailable(): boolean` sync helper for UI

**TDD:** unit test for isWebGPUAvailable, with jsdom stub.

### B1.2 — WGSL barrier-grid shader

**File:** `src/render/shaders/barrier.wgsl`

Inputs:
- `tSrc`: array of `texture_2d<f32>` bindings (N source frames, max 16)
- `tilt`: f32 in [-1, +1] — current tilt
- `numViews`: u32 — how many of `tSrc` are populated
- `lensPitch`: f32 — pixels per lens
- `darkness`: f32 — 0..1 lens darkening
- `uv`: vec2<f32> — fragment uv

Algorithm:
- Compute current slat position: `slat = fract(uv.x * imageWidth / slatPx)`
- For each lens, the view index is `(view_idx) → slat`, pick src[view_idx]
- Mix in next view at slat boundary for anti-aliasing
- Apply CSS-style lens darkening: `darkness * (sin(uv.x * PI * imageWidth / lensPitch))^2`

Output: `vec4<f32>` RGBA.

### B1.3 — Renderer integration

**File:** `src/render/barrierRenderer.ts`

- `createBarrierRenderer(canvas, sourceFrames: RGBAImage[]): Promise<Renderer>`
- Renderer exposes `setTilt(t: number): void`, `setLpi/Dpi/Orientation()`, `dispose()`
- Uses N textures bound to shader, one fragment-only full-screen triangle
- Animates at requestAnimationFrame, redraws on tilt change only
- Falls back to Canvas 2D if WebGPU unavailable

### B1.4 — main.ts integration

- Detect WebGPU on startup
- Show "GPU accelerated" badge in UI if available
- Wire renderer into existing tilt subscription
- Keep Canvas 2D path as fallback

### B1.5 — Performance + E2E

- Headless Chrome: verify `chrome://gpu` exposes WebGPU
- Smoke test: load page, upload, drag → check `requestAnimationFrame` fires ≥ 60 times/sec
- Benchmark: log frame time in console (must be < 8ms for 120fps)

---

## Module B2: TIFF Export (0.5 day) — *delegate to subagent*

**Files:** `src/exportTiff.ts`, integrate into main.ts

- Use UTIF.js (UMD, lazy import)
- Convert RGBAImage → TIFF (RGB, no alpha, LZW-compressed)
- Add "Download TIFF" button next to PNG
- UTIF API: `UTIF.encodeImage(rgba, w, h)` → ArrayBuffer

**Subagent brief:** Add TIFF export, single file + UI button, verify with smoke test (download triggers).

---

## Module B3: True 3D Stereoscopic (1-2 days)

### B3.1 — UI: depth map input

**Files:** `src/threeD/depthMap.ts`, main.ts

- "3D" mode: user uploads 1 RGB image + 1 depth image (grayscale PNG)
- Depth normalization: min/max auto-scale to [0, 1]
- Reject if dimensions don't match RGB

### B3.2 — View synthesis algorithm

**File:** `src/threeD/viewSynthesizer.ts`

```
synthesize(rgb, depth, numViews, baseline=0.04):
  for view in 0..numViews-1:
    t = view / (numViews - 1)  // 0..1 across the swing
    parallax = (t - 0.5) * baseline
    for each pixel (x, y):
      shift_x = (depth[y][x] - 0.5) * parallax * imageWidth
      src_x = x + shift_x
      view[y][x] = sample_bilinear(rgb, src_x, y)
    return view
```

Bilinear sample. Multi-view output goes through normal interlace.

### B3.3 — E2E test

- Upload RGB + depth images in 3D mode
- Verify multiple "view" frames are synthesized (thumb count = numViews)
- Verify interlace output dimensions match

---

## Module B4: CMYK Color Export (1-2 days) — *delegate to subagent*

**Files:** `src/exportCmyk.ts`, integrate into main.ts

- sRGB → CMYK conversion (ICC profile or hand-rolled matrix)
- Embed sRGB ICC profile in PNG (PNG `iCCP` chunk) or in TIFF (TIFF `ICC Profile` tag)
- Hand-rolled approach: use standard sRGB→CMYK matrix, write minimal ICC profile
- Add "Download CMYK TIFF" / "Download CMYK PNG" buttons

**Subagent brief:** Add CMYK export following ISO 12647-2 standard (FOGRA39 or GRACoL), use sRGB→CMYK matrix with proper black generation, embed ICC profile in output file. UI: 2 buttons (CMYK PNG, CMYK TIFF).

---

## Module B5: GitHub Pages Deployment (0.5 day)

### B5.1 — Vite base path

**File:** `vite.config.ts`

- Use `process.env.GITHUB_REPOSITORY` or hardcode repo name
- `base: '/lenticular-card-studio/'` for production

### B5.2 — GitHub Actions workflow

**File:** `.github/workflows/deploy.yml`

```yaml
name: Deploy to GitHub Pages
on:
  push: { branches: [main] }
jobs:
  build-deploy:
    runs-on: ubuntu-latest
    permissions: { pages: write, id-token: write }
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: '22' }
      - run: npm ci
      - run: npm test
      - run: npm run build
      - uses: actions/configure-pages@v5
      - uses: actions/upload-pages-artifact@v3
        with: { path: dist }
      - id: deploy
        uses: actions/deploy-pages@v4
```

### B5.3 — Repo creation + push + verify

- Create public repo via `gh repo create`
- Push main branch
- Verify Actions run green, Pages site live at `https://<user>.github.io/lenticular-card-studio/`
- Test WebGPU via real browser visit (may not work in headless, but at least site loads)

---

## Module B6: Final regression + integration (0.5 day)

- All unit tests pass
- All E2E tests pass
- Lint clean
- Build clean
- Final commit
- Update README with all new features
- Verify deployed site

---

## Commit cadence

One commit per task. Module boundaries are natural commit points:
- B1 done → "feat: WebGPU barrier-grid renderer (120fps real-time preview)"
- B2 done → "feat: TIFF export"
- B3 done → "feat: true 3D stereoscopic mode"
- B4 done → "feat: CMYK color export with ICC profile"
- B5 done → "ci: GitHub Pages auto-deploy"

---

## Risk register

| Risk | Mitigation |
|---|---|
| WebGPU not enabled in user's browser | Canvas 2D fallback; badge shows "GPU off" |
| UTIF.js doesn't support CMYK | Stick to RGB TIFF + ICC profile; CMYK conversion client-side only |
| Depth-map quality varies | Document expected depth source (MiDaS, ZoeDepth, manual) in README |
| 3D synthesis artifacts at depth edges | Bilinear + clamp shift_x to image bounds |
| GitHub Pages needs repo to exist first | Create repo before pushing; or use surge.sh fallback |
| Actions minutes for free plan | Public repo = unlimited Actions minutes |

---

## Acceptance criteria for "best possible"

- [ ] WebGPU renderer active on supporting browsers, verified via DevTools
- [ ] 3D mode accepts depth image, synthesizes ≥ 8 views, interlaces correctly
- [ ] CMYK PNG/TIFF both downloadable, ICC profile embedded
- [ ] TIFF output is byte-identical to reference (UTIF decode round-trip)
- [ ] Site deployed at <user>.github.io, public access confirmed
- [ ] All existing tests still pass
- [ ] README updated with screenshots of all 3 effect modes
