import type { RGBAImage } from "../types";

/**
 * Depth map utilities.
 *
 * A depth map is a single-channel image (we store it as RGBA where R=G=B=depth
 * and A=255). It assigns each pixel a "distance from the camera" — values
 * near 0 are far, values near 1 are near (this matches the convention used by
 * MiDaS, ZoeDepth, and most monocular depth estimators).
 */

/**
 * Extract a depth channel from an RGBA image.
 * Convention: use luminance (Rec. 709) for grayscale sources; preserve alpha
 * as the depth when alpha is meaningful (≤ 254 in any pixel).
 */
export function extractDepth(img: RGBAImage): Float32Array {
  const { width, height, data } = img;
  const depth = new Float32Array(width * height);
  // Heuristic: if the image has any semi-transparent pixel, treat alpha as
  // the depth source (typical for masked cutouts with depth baked into alpha).
  let alphaMeaningful = false;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 254) { alphaMeaningful = true; break; }
  }
  if (alphaMeaningful) {
    for (let i = 0, j = 0; i < data.length; i += 4, j++) {
      depth[j] = data[i + 3] / 255;
    }
  } else {
    // Rec. 709 luminance
    for (let i = 0, j = 0; i < data.length; i += 4, j++) {
      const r = data[i] / 255;
      const g = data[i + 1] / 255;
      const b = data[i + 2] / 255;
      depth[j] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }
  }
  return depth;
}

/**
 * Auto-normalize a depth map to [0, 1] based on its min/max (so the user can
 * upload any depth source without worrying about absolute scale).
 */
export function normalizeDepth(depth: Float32Array): Float32Array {
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < depth.length; i++) {
    if (depth[i] < min) min = depth[i];
    if (depth[i] > max) max = depth[i];
  }
  if (max === min) {
    // constant depth → fill with 0.5 (no parallax variation)
    return new Float32Array(depth.length).fill(0.5);
  }
  const out = new Float32Array(depth.length);
  const inv = 1 / (max - min);
  for (let i = 0; i < depth.length; i++) {
    out[i] = (depth[i] - min) * inv;
  }
  return out;
}
