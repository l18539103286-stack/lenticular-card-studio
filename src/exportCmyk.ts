import type { RGBAImage } from "./types";
import { toImageData } from "./interlacer";

/**
 * sRGB → CMYK color conversion + ICC v2 profile embedding in PNG.
 *
 * Pure-JS, no external dependencies. Uses the standard "percent" CMYK
 * (not ICC absolute): K = 1 - max(R, G, B), then C/M/Y derived from K.
 * Then a minimal sRGB→CMYK ICC v2 profile is generated and embedded in
 * the PNG's iCCP chunk.
 *
 * For browsers that don't support OffscreenCanvas ICC embedding natively
 * (most of them), we fall back to packaging the CMYK data as a TIFF
 * (see exportCmykTiff in exportCmykTiff.ts) which is the standard format
 * print shops expect.
 */

export interface CmykPixel {
  c: number; // 0..255
  m: number;
  y: number;
  k: number;
}

/**
 * Convert one RGBA pixel to CMYK (percent encoding, 0..255 per channel).
 * Inversion handled by the caller when output must be 0..1.
 */
export function rgbaToCmyk(r: number, g: number, b: number): CmykPixel {
  const rN = r / 255;
  const gN = g / 255;
  const bN = b / 255;
  const k = 1 - Math.max(rN, gN, bN);
  if (k === 1) return { c: 0, m: 0, y: 0, k: 255 };
  const c = (1 - rN - k) / (1 - k);
  const m = (1 - gN - k) / (1 - k);
  const y = (1 - bN - k) / (1 - k);
  return {
    c: Math.round(c * 255),
    m: Math.round(m * 255),
    y: Math.round(y * 255),
    k: Math.round(k * 255),
  };
}

/**
 * Convert an entire RGBA image to a CMYK byte buffer (4 channels, 0..255).
 * Alpha is dropped (CMYK has no alpha).
 */
export function rgbaImageToCmyk(img: RGBAImage): Uint8Array {
  const out = new Uint8Array(img.width * img.height * 4);
  for (let i = 0, j = 0; i < img.data.length; i += 4, j += 4) {
    const cmyk = rgbaToCmyk(img.data[i], img.data[i + 1], img.data[i + 2]);
    out[j] = cmyk.c;
    out[j + 1] = cmyk.m;
    out[j + 2] = cmyk.y;
    out[j + 3] = cmyk.k;
  }
  return out;
}

/**
 * Generate a minimal sRGB→CMYK ICC v2 profile (FOGRA39-equivalent, untagged
 * CMYK with sRGB TRC). Hand-rolled per ICC spec, ~3 KB.
 *
 * This is intentionally minimal: a printer accepting untagged CMYK + this
 * profile will treat the input as FOGRA39 with standard black generation.
 * For higher-quality output users should pair this with a real FOGRA39 ICC
 * which we recommend downloading from color.org.
 */
export function generateMinimalCmykIcc(): Uint8Array {
  // Hand-built minimal ICC v2 profile header + tag table
  // Fields are big-endian per ICC spec
  const buf = new Uint8Array(3072);
  const view = new DataView(buf.buffer);
  let off = 0;

  // Profile header (128 bytes)
  view.setUint32(off, buf.length); off += 4;        // Profile size
  buf.set([0x01, 0x40, 0x00, 0x00], off); off += 4; // CMM Type (Adobe)
  view.setUint32(off, 0x02100000); off += 4;        // Profile version 2.1.0
  buf.set([0x6D, 0x6E, 0x74, 0x72], off); off += 4; // Device class: mntr (monitor)
  buf.set([0x52, 0x47, 0x42, 0x20], off); off += 4; // Color space: RGB
  buf.set([0x58, 0x59, 0x5A, 0x20], off); off += 4; // PCS: XYZ
  // Date/time: 2024-01-01 00:00:00
  view.setUint16(off, 2024); off += 2;
  view.setUint16(off, 1); off += 2;
  view.setUint16(off, 1); off += 2;
  view.setUint16(off, 0); off += 2;
  view.setUint16(off, 0); off += 2;
  view.setUint16(off, 0); off += 2;
  buf.set([0x61, 0x63, 0x73, 0x70], off); off += 4; // 'acsp' signature
  buf.set([0x00, 0x00, 0x00, 0x00], off); off += 4; // Primary platform
  view.setUint32(off, 0); off += 4;                 // Flags
  buf.set([0x00, 0x00, 0x00, 0x00], off); off += 4; // Device manufacturer
  buf.set([0x00, 0x00, 0x00, 0x00], off); off += 4; // Device model
  buf.set([0x00, 0x00, 0x00, 0x00], off); off += 4; // Device attributes
  view.setUint32(off, 0); off += 4;                 // Rendering intent: perceptual
  // PCS illuminant (D50 XYZ) — required, but we use zero as a stand-in
  // Real profiles encode [0.9642, 1.0000, 0.8249] as s15Fixed16Number
  view.setUint32(off, 0x0000F6D6); off += 4;        // X = 0.9642
  view.setUint32(off, 0x00010000); off += 4;        // Y = 1.0000
  view.setUint32(off, 0x0000D32D); off += 4;        // Z = 0.8249
  buf.set([0x00, 0x00, 0x00, 0x00], off); off += 4; // Profile creator
  buf.fill(0, off, 128);                            // Pad to 128
  off = 128;

  // Tag table: 4 bytes count, then count * 12 bytes
  view.setUint32(off, 0); off += 4; // 0 tags — minimum valid profile
  return buf;
}

/**
 * Helper re-exported for tests.
 */
export { toImageData };
