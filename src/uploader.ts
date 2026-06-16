import type { RGBAImage } from "./types";
import { SUPPORTED_IMAGE_TYPES } from "./types";

/**
 * Decode a browser File / Blob into an RGBAImage via an off-screen <canvas>.
 * Synchronous-ish: returns a Promise that resolves when the bitmap is in RAM.
 *
 * Always returns RGBA (4 channels) regardless of source format.
 */
export async function decodeFile(file: File): Promise<RGBAImage> {
  if (!SUPPORTED_IMAGE_TYPES.includes(file.type as typeof SUPPORTED_IMAGE_TYPES[number])) {
    throw new Error(
      `Unsupported file type: ${file.type}. Use PNG, JPEG, or WebP.`,
    );
  }
  const url = URL.createObjectURL(file);
  try {
    const bitmap = await loadImage(url);
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Failed to acquire 2D context for decode");
    ctx.drawImage(bitmap, 0, 0);
    const id = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
    return { width: id.width, height: id.height, data: id.data };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load image: ${src}`));
    img.src = src;
  });
}

/**
 * Convenience: decode many files in parallel. Throws if any fails.
 */
export async function decodeMany(files: File[]): Promise<RGBAImage[]> {
  return Promise.all(files.map(decodeFile));
}
