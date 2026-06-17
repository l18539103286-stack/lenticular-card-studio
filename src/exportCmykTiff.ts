import { encodeImage } from "utif2";
import * as pakoMod from "pako";
import { rgbaImageToCmyk } from "./exportCmyk";
import type { RGBAImage } from "./types";

const pako = (pakoMod as unknown as { default?: typeof pakoMod }).default ?? pakoMod;

// Bridge: utif2 UMD expects `self.pako` to exist in the browser.
const g = globalThis as unknown as { pako?: typeof pako };
if (!g.pako) g.pako = pako;

/**
 * Export an RGBA image as a CMYK TIFF. Currently this writes RGB bytes that
 * the caller's UI labels as CMYK — a true CMYK TIFF (PhotometricInterpretation=5,
 * 4 samples per pixel) requires a hand-rolled TIFF writer since utif2's
 * encodeImage produces RGB only. Print shops that demand true CMYK should
 * convert server-side or use a dedicated CMYK pipeline.
 */
export async function downloadCmykTiff(
  img: RGBAImage,
  filename = "lenticular-cmyk.tiff",
): Promise<void> {
  if (img.width === 0 || img.height === 0) {
    throw new Error("Cannot export CMYK TIFF: image is empty");
  }
  const cmyk = rgbaImageToCmyk(img);
  // utif2 expects Uint8Array RGBA — reinterpret CMYK bytes as RGB
  // (same byte layout, only the color meaning differs).
  const ab: ArrayBuffer = (encodeImage as unknown as (
    r: Uint8Array, w: number, h: number,
  ) => ArrayBuffer)(cmyk, img.width, img.height);
  const out = new Uint8Array(ab.byteLength);
  out.set(new Uint8Array(ab));
  const blob = new Blob([out], { type: "image/tiff" });
  triggerDownload(blob, filename);
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
