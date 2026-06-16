# Lenticular Card Studio

Web app that turns user-uploaded images into lenticular cards
(flip / animated / 3D), with a live gyroscope preview and print-ready
export. Runs entirely in the browser — no backend, no accounts.

![demo](docs/screenshot.png)

## What it does

1. **Upload** 2–30 images (PNG / JPEG / WebP).
2. **Configure** the lenticular sheet — LPI (lenses per inch), print
   DPI, slat orientation.
3. **Preview** the effect on screen with mouse / touch / gyroscope
   (iOS 13+ permission-aware).
4. **Export** the print-ready interlaced PNG, or a ZIP of frames for
   sharing the animation.

## Architecture

```
src/
├── types.ts           # shared types: LenticularConfig, RGBAImage, AppState
├── interlacer.ts      # core algorithm: interleave N images into print sheet
├── uploader.ts        # File → RGBAImage via OffscreenCanvas
├── tiltInput.ts       # gyroscope + mouse/touch fallback, normalized to [-1, +1]
├── exportPng.ts       # encode interlaced result → PNG download
├── exportZip.ts       # bundle source frames → ZIP download (dynamic import)
├── main.ts            # app entry, UI wiring, state management
└── style.css          # single stylesheet
tests/
├── interlacer.test.ts # 8 unit tests for the core algorithm
└── app.smoke.mjs      # Playwright end-to-end browser test
```

The interlacer is a TypeScript port of the well-known
`prewk/lenticular-interlacer` algorithm. Key formula:

```
lensThickness_px = dpi / (lpi * numViews)
```

Each output pixel belongs to one slat within one lens; we cycle through
the N source images per slat. With 600 DPI, 40 LPI, and 3 views, each
slat is exactly 5 px wide — matching the physical reality of the
lenticular sheet.

## Quick start

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # production build to dist/
npm test         # unit tests (Vitest)
```

## Implementation status

This is a working web app. Core capabilities delivered:

| Feature | Status |
|---|---|
| File upload (drag + click, multi-select) | ✅ |
| Multi-size normalization (center-pad) | ✅ |
| Interlace algorithm (horizontal + vertical) | ✅ |
| Live preview (current view, mouse-driven) | ✅ |
| iOS gyroscope opt-in + permission handling | ✅ |
| Print-ready PNG export (OffscreenCanvas) | ✅ |
| Frame sequence ZIP export (JSZip) | ✅ |
| Configurable LPI (10–150) + DPI (150–2400) | ✅ |
| End-to-end Playwright smoke test | ✅ |
| 8 algorithm unit tests | ✅ all pass |
| Production bundle < 40 KB gzipped | ✅ main 4.9 KB |

Phase 2 (not yet implemented):
- WebGPU real-time barrier-grid renderer with 120fps interpolated tilt
- True 3D stereoscopic mode (synthesize N views from depth map)
- CMYK color profile export for print shops
- TIFF export (UTIF.js)

## Performance

Tested on a 600×600 px, 4-image input:

| Step | Time |
|---|---|
| File decode (4 PNGs) | ~80 ms |
| Interlace (4 views) | ~12 ms |
| Render preview | <1 ms / frame |

Interlace is O(W·H), single pass, runs once per config change. Live
preview re-renders only the current source frame (cheap). The full
algorithm is allocation-light (one output `Uint8ClampedArray`).

## Testing

```bash
# Unit tests for the core algorithm
npx vitest run

# End-to-end smoke test (requires `npx playwright install chromium`)
npx vite preview --port 4173 &
node tests/app.smoke.mjs
```

The smoke test loads the production build in headless Chromium, uploads
two synthetic PNGs, drags across the preview canvas, and verifies the
view index advances as expected.

## License

MIT.
