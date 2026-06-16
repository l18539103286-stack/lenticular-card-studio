import type { LenticularConfig, RGBAImage } from "./types";

/**
 * Core algorithm: interleave N source images into a single print-ready sheet.
 *
 * The physics: a lenticular sheet has cylindrical lenses, each `1/LPI` inches
 * wide. Underneath each lens sit vertical slats of the source images. When
 * the user tilts the sheet, different slats come into view through the same
 * lens — producing the animation/flip/3D effect.
 *
 * For each pixel of the output we must compute which "slice" it belongs to,
 * then pull that slice's color from the corresponding source image.
 *
 * Key formula:
 *   lensThickness_px = dpi / (lpi * numViews)
 *
 * Each lens contains exactly `numViews` slats. We cycle through source images
 * within each lens: slat 0 → image 0, slat 1 → image 1, ..., slat (n-1) → image (n-1).
 *
 * For 600 DPI, 40 LPI, 3 views → lens is 15 px wide, each slat is 5 px.
 *
 * Reference: prewk/lenticular-interlacer algorithm, MIT licensed.
 */
export function interlace(
  sources: RGBAImage[],
  config: LenticularConfig,
): RGBAImage {
  if (sources.length === 0) {
    throw new Error("interlace: at least one source image is required");
  }
  if (sources.length !== config.numViews) {
    throw new Error(
      `interlace: got ${sources.length} source(s) but config.numViews=${config.numViews}`,
    );
  }
  const { width, height } = sources[0];
  for (const src of sources) {
    if (src.width !== width || src.height !== height) {
      throw new Error(
        `interlace: all sources must share dimensions; got ${width}x${height} vs ${src.width}x${src.height}`,
      );
    }
  }

  const numViews = sources.length;
  // pixels per lens — how wide one physical lens is at print resolution
  const lensPx = config.dpi / config.lpi;
  // pixels per slat — how wide one slice from one source image is
  const slatPx = lensPx / numViews;

  const out = new Uint8ClampedArray(width * height * 4);

  if (config.horizontal) {
    // lens slats run vertically; slice index varies with X
    for (let y = 0; y < height; y++) {
      const rowBase = y * width * 4;
      for (let x = 0; x < width; x++) {
        const lensIdx = Math.floor(x / lensPx);
        const slatInLens = Math.floor((x - lensIdx * lensPx) / slatPx);
        const viewIdx = slatInLens % numViews;
        const srcRowBase = rowBase;
        const srcOffset = x * 4;
        const dstOffset = srcRowBase + srcOffset;
        const src = sources[viewIdx].data;
        out[dstOffset] = src[srcRowBase + srcOffset];
        out[dstOffset + 1] = src[srcRowBase + srcOffset + 1];
        out[dstOffset + 2] = src[srcRowBase + srcOffset + 2];
        out[dstOffset + 3] = src[srcRowBase + srcOffset + 3];
      }
    }
  } else {
    // lens slats run horizontally; slice index varies with Y
    for (let y = 0; y < height; y++) {
      const lensIdx = Math.floor(y / lensPx);
      const slatInLens = Math.floor((y - lensIdx * lensPx) / slatPx);
      const viewIdx = slatInLens % numViews;
      const src = sources[viewIdx].data;
      const srcRowBase = y * width * 4;
      const dstRowBase = srcRowBase;
      for (let x = 0; x < width; x++) {
        const off = x * 4;
        out[dstRowBase + off] = src[srcRowBase + off];
        out[dstRowBase + off + 1] = src[srcRowBase + off + 1];
        out[dstRowBase + off + 2] = src[srcRowBase + off + 2];
        out[dstRowBase + off + 3] = src[srcRowBase + off + 3];
      }
    }
  }

  return { width, height, data: out };
}

/**
 * Pad / crop an image to a target size, center-anchored, transparent fill.
 * Used to normalize uploads of different sizes before interlacing.
 */
export function fitToCanvas(src: RGBAImage, w: number, h: number): RGBAImage {
  if (src.width === w && src.height === h) return src;
  const out = new Uint8ClampedArray(w * h * 4); // all zeros = transparent
  const scale = Math.min(w / src.width, h / src.height);
  const sw = Math.max(1, Math.round(src.width * scale));
  const sh = Math.max(1, Math.round(src.height * scale));
  const dx = Math.floor((w - sw) / 2);
  const dy = Math.floor((h - sh) / 2);
  for (let y = 0; y < sh; y++) {
    // nearest-neighbor scale: pick the source row whose fractional position
    // is closest to the destination row's fractional position within the fit box
    const sy = Math.min(src.height - 1, Math.floor((y / sh) * src.height));
    for (let x = 0; x < sw; x++) {
      const sx = Math.min(src.width - 1, Math.floor((x / sw) * src.width));
      const sOff = (sy * src.width + sx) * 4;
      const dOff = ((y + dy) * w + (x + dx)) * 4;
      out[dOff] = src.data[sOff];
      out[dOff + 1] = src.data[sOff + 1];
      out[dOff + 2] = src.data[sOff + 2];
      out[dOff + 3] = src.data[sOff + 3];
    }
  }
  return { width: w, height: h, data: out };
}

/**
 * Synchronous ImageData → RGBAImage (just a typed alias, kept for API clarity).
 */
export function fromImageData(id: ImageData): RGBAImage {
  return { width: id.width, height: id.height, data: id.data };
}

export function toImageData(img: RGBAImage): ImageData {
  // Copy into a fresh ArrayBuffer (not SharedArrayBuffer) so ImageData's
  // type signature accepts it under TS 5.7+ stricter lib.dom.d.ts.
  const copy = new Uint8ClampedArray(img.data.length);
  copy.set(img.data);
  return new ImageData(copy, img.width, img.height);
}
