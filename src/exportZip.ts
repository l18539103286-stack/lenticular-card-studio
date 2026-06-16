import JSZip from "jszip";
import type { RGBAImage } from "./types";
import { toImageData } from "./interlacer";

/**
 * Encode each source image as a PNG and bundle them into a single ZIP.
 * Useful for sharing animation frames with collaborators who don't have
 * lenticular software.
 */
export async function downloadFramesZip(
  sources: RGBAImage[],
  filename = "frames.zip",
): Promise<void> {
  if (sources.length === 0) throw new Error("No source frames to export");
  const zip = new JSZip();
  const folder = zip.folder("frames")!;
  for (let i = 0; i < sources.length; i++) {
    const png = await encodePngBlob(sources[i]);
    folder.file(`frame-${String(i + 1).padStart(3, "0")}.png`, png);
  }
  const blob = await zip.generateAsync({ type: "blob" });
  triggerDownload(blob, filename);
}

async function encodePngBlob(img: RGBAImage): Promise<Blob> {
  const canvas = new OffscreenCanvas(img.width, img.height);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Failed to acquire 2D context");
  ctx.putImageData(toImageData(img), 0, 0);
  return canvas.convertToBlob({ type: "image/png" });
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
