import { describe, it, expect } from "vitest";
import { interlace, fitToCanvas } from "../src/interlacer";
import type { RGBAImage } from "../src/types";

/** Build a solid-color RGBA image of the given size. */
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

describe("interlacer", () => {
  it("rejects mismatched number of sources vs config.numViews", () => {
    const a = solid(10, 10, 255, 0, 0);
    const b = solid(10, 10, 0, 255, 0);
    const c = solid(10, 10, 0, 0, 255);
    expect(() => interlace([a, b], { lpi: 40, dpi: 600, numViews: 3, horizontal: true }))
      .toThrow(/numViews/);
  });

  it("rejects mismatched source dimensions", () => {
    const a = solid(10, 10, 255, 0, 0);
    const b = solid(20, 20, 0, 255, 0);
    expect(() => interlace([a, b], { lpi: 40, dpi: 600, numViews: 2, horizontal: true }))
      .toThrow(/share dimensions/);
  });

  it("horizontal mode cycles sources across X within each lens", () => {
    // 600 DPI / 40 LPI = 15 px/lens, 2 views → 7.5 px slat (rounded to floor)
    // Use dpi=80, lpi=10 → 8 px/lens, 2 views → 4 px slat.
    // lens 0: cols 0-3 (red), 4-7 (blue)
    // lens 1: cols 8-11 (red), 12-15 (blue)
    const red = solid(80, 10, 255, 0, 0);
    const blue = solid(80, 10, 0, 0, 255);
    const out = interlace([red, blue], { lpi: 10, dpi: 80, numViews: 2, horizontal: true });

    expect(out.width).toBe(80);
    expect(out.height).toBe(10);
    expect(out.data[0]).toBe(255); // col 0, red
    expect(out.data[(4 * 4) + 2]).toBe(255); // col 4, blue
    expect(out.data[(8 * 4) + 0]).toBe(255); // col 8 = lens 1 slat 0 → red
    expect(out.data[(14 * 4) + 2]).toBe(255); // col 14 = lens 1 slat 3 → blue
  });

  it("vertical mode cycles sources across Y within each lens", () => {
    // 120 DPI / 10 LPI = 12 px/lens, 2 views → 6 px slat.
    // lens 0: rows 0-5 (red), 6-11 (blue)
    // lens 1: rows 12-17 (red), 18-23 (blue)
    const red = solid(10, 80, 255, 0, 0);
    const blue = solid(10, 80, 0, 0, 255);
    const out = interlace([red, blue], { lpi: 10, dpi: 120, numViews: 2, horizontal: false });

    expect(out.data[0]).toBe(255); // row 0, col 0, red
    expect(out.data[(6 * 10) * 4 + 2]).toBe(255); // row 6, col 0, blue
    expect(out.data[(15 * 10) * 4 + 0]).toBe(255); // row 15, col 0, red (lens 1 slat 0)
    expect(out.data[(20 * 10) * 4 + 2]).toBe(255); // row 20, col 0, blue (lens 1 slat 1)
  });

  it("preserves alpha channel", () => {
    const a = solid(8, 8, 255, 0, 0, 100);
    const b = solid(8, 8, 0, 0, 255, 200);
    const out = interlace([a, b], { lpi: 10, dpi: 80, numViews: 2, horizontal: true });
    // slat 0 → a, slat 1 → b
    expect(out.data[3]).toBe(100);
    expect(out.data[4 * 4 + 3]).toBe(200);
  });
});

describe("fitToCanvas", () => {
  it("returns same image if already matching size", () => {
    const a = solid(50, 50, 128, 128, 128);
    const out = fitToCanvas(a, 50, 50);
    expect(out).toBe(a);
  });

  it("center-crops and pads to target size", () => {
    const small = solid(10, 10, 255, 255, 255);
    const big = fitToCanvas(small, 100, 100);
    expect(big.width).toBe(100);
    expect(big.height).toBe(100);
    // 100/10 = 10x scale, no padding needed
    expect(big.data[0]).toBe(255);
    expect(big.data[(99 * 100 + 99) * 4]).toBe(255);
  });

  it("pads with transparent when source aspect differs", () => {
    const wide = solid(100, 10, 255, 0, 0);
    const square = fitToCanvas(wide, 50, 50);
    // scale = min(50/100, 50/10) = 0.5 → 50×5 letterboxed vertically
    expect(square.width).toBe(50);
    expect(square.height).toBe(50);
    // corner should be transparent
    expect(square.data[3]).toBe(0);
    // center should be red
    const cy = Math.floor((50 - 5) / 2);
    const cx = 25;
    expect(square.data[(cy * 50 + cx) * 4]).toBe(255);
  });
});
