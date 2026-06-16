import type { RGBAImage } from "./types";
import { toImageData } from "./interlacer";

/**
 * Trigger a browser download of the interlaced PNG via OffscreenCanvas.
 *
 * Native canvas.toBlob() handles RGBA → PNG encoding via the browser's
 * built-in codec. We then wrap the resulting Blob in an object URL.
 */
export async function downloadPng(
  img: RGBAImage,
  filename = "lenticular.png",
): Promise<void> {
  const canvas = new OffscreenCanvas(img.width, img.height);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Failed to acquire 2D context for export");
  ctx.putImageData(toImageData(img), 0, 0);
  const blob = await canvas.convertToBlob({ type: "image/png" });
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
  // Defer revoke so the download has time to start in slow browsers.
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
