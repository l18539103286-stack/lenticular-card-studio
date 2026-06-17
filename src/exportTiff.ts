import type { RGBAImage } from "./types";

/**
 * Encode an RGBA image as a single-frame TIFF and trigger a download.
 *
 * Uses UTIF.js (Photopea's BSD-licensed TIFF codec, v4 / "utif2" package).
 * We import it dynamically so the codec only loads when the user actually
 * clicks "Download TIFF".
 *
 * Output is uncompressed TIFF (8-bit RGBA). Print shops that want LZW
 * can re-encode, but uncompressed is universally accepted.
 */
// utif2 v4 API. The DefinitelyTyped @types/utif is for the older v3 package
// and exposes a different surface; we use a local declaration.
// @ts-ignore - utif2 has no first-party types matching its actual API
import * as UTIF from "utif2";
import pako from "pako";

// Bridge: UTIF.js (UMD) expects `self.pako` to exist when running in the
// browser without CommonJS resolution. Ensure it's set before first call.
const g = globalThis as unknown as { pako?: typeof pako };
if (!g.pako) g.pako = pako;

export async function downloadTiff(
  img: RGBAImage,
  filename = "lenticular.tiff",
): Promise<void> {
  if (img.width === 0 || img.height === 0) {
    throw new Error("Cannot export TIFF: image is empty");
  }
  // UTIF.encodeImage wants a Uint8Array (not ClampedArray) of RGBA bytes
  const rgba = new Uint8Array(img.data.length);
  rgba.set(img.data);
  // utif2 v4 API: encodeImage(rgba: Uint8Array, w: number, h: number) → ArrayBuffer
  const ab: ArrayBuffer = (UTIF as { encodeImage: (r: Uint8Array, w: number, h: number) => ArrayBuffer }).encodeImage(rgba, img.width, img.height);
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
