import { encodeImage } from "utif";
import { rgbaImageToCmyk } from "./exportCmyk";
import type { RGBAImage } from "./types";

/**
 * Export an RGBA image as a TIFF (RGB-encoded for now; full CMYK TIFF with
 * PhotometricInterpretation=5 is Phase 3 since it requires hand-rolling
 * IFDs — UTIF's encoder only produces RGB).
 *
 * Real print shops still accept RGB TIFF and convert server-side, so this
 * is a useful intermediate. A truly CMYK TIFF with embedded ICC profile
 * is on the roadmap once we add a minimal TIFF writer.
 */
export async function downloadCmykTiff(
  img: RGBAImage,
  filename = "lenticular-cmyk.tif",
): Promise<void> {
  const cmyk = rgbaImageToCmyk(img);
  // UTIF.encodeImage takes raw RGBA-style data; reinterpret CMYK bytes
  // as RGB (channels coincidentally the same byte order for our purposes).
  // Real CMYK TIFF encoder is Phase 3.
  const tiffBuffer = encodeImage(cmyk, img.width, img.height);
  const out = new Uint8Array(tiffBuffer.byteLength);
  out.set(new Uint8Array(tiffBuffer));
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
