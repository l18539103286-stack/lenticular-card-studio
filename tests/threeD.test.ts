import { describe, it, expect } from "vitest";
import { synthesizeViews } from "../src/threeD/viewSynthesizer";
import { extractDepth, normalizeDepth } from "../src/threeD/depthMap";
import type { RGBAImage } from "../src/types";

/** Solid-color RGBA image. */
function solid(w: number, h: number, r: number, g: number, b: number, a = 255): RGBAImage {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    data[i * 4] = r;
    data[i * 4 + 1] = g;
    data[i * 4 + 2] = b;
    data[i * 4 + 3] = a;
  }
  return { width: w, height: h, data };
}

/** Solid-depth RGBA (R=G=B=depth*255). */
function solidDepth(w: number, h: number, d: number): RGBAImage {
  return solid(w, h, d, d, d, 255);
}

describe("depthMap", () => {
  it("extractDepth uses alpha when semi-transparent pixels exist", () => {
    const img = solid(4, 1, 0, 0, 0, 200); // alpha=200 → depth=0.78
    const d = extractDepth(img);
    expect(d[0]).toBeCloseTo(200 / 255, 5);
  });

  it("extractDepth uses luminance when image is fully opaque", () => {
    // 0.5 luminance = 128 (0.5 * 255)
    const img = solid(4, 1, 128, 128, 128, 255);
    const d = extractDepth(img);
    expect(d[0]).toBeCloseTo(0.5, 2);
  });

  it("normalizeDepth maps to [0, 1]", () => {
    const raw = new Float32Array([0.1, 0.5, 0.9, 0.2]);
    const norm = normalizeDepth(raw);
    expect(norm[2]).toBeCloseTo(1.0);
    expect(norm[0]).toBeCloseTo(0.0);
    expect(Math.min(...norm)).toBeCloseTo(0);
    expect(Math.max(...norm)).toBeCloseTo(1);
  });

  it("normalizeDepth constant input → all 0.5", () => {
    const raw = new Float32Array([0.7, 0.7, 0.7]);
    const norm = normalizeDepth(raw);
    for (const v of norm) expect(v).toBe(0.5);
  });
});

describe("synthesizeViews", () => {
  it("rejects mismatched depth dimensions", () => {
    const rgb = solid(10, 10, 255, 0, 0);
    const depth = solidDepth(20, 20, 128);
    expect(() => synthesizeViews(rgb, depth, { numViews: 4 }))
      .toThrow(/does not match/);
  });

  it("produces N views with same dimensions as input", () => {
    const rgb = solid(50, 30, 100, 150, 200);
    const depth = solidDepth(50, 30, 128);
    const views = synthesizeViews(rgb, depth, { numViews: 8 });
    expect(views.length).toBe(8);
    for (const v of views) {
      expect(v.width).toBe(50);
      expect(v.height).toBe(30);
    }
  });

  it("constant depth + constant color → all views identical to source", () => {
    // No depth variation → no parallax → output equals input for all views
    const rgb = solid(40, 20, 100, 150, 200);
    const depth = solidDepth(40, 20, 128);
    const views = synthesizeViews(rgb, depth, { numViews: 6, parallax: 0.05 });
    for (const v of views) {
      expect(v.data[0]).toBe(100);
      expect(v.data[1]).toBe(150);
      expect(v.data[2]).toBe(200);
    }
  });

  it("center view (i = N/2) ≈ source for symmetric depth distribution", () => {
    // With uniform depth=0.5, the center view should match source.
    const rgb = solid(40, 20, 200, 100, 50);
    const depth = solidDepth(40, 20, 128);
    const views = synthesizeViews(rgb, depth, { numViews: 5, parallax: 0.05 });
    const mid = views[2];
    expect(mid.data[0]).toBe(200);
    expect(mid.data[1]).toBe(100);
    expect(mid.data[2]).toBe(50);
  });
});
