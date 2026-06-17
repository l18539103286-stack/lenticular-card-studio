import type { RGBAImage } from "../types";
import { normalizeDepth } from "./depthMap";

/**
 * Synthesize N views of a 3D scene from a single RGB image + depth map.
 *
 * The classic parallax-shift model: for each view i in [0, N-1], shift every
 * pixel horizontally by an amount proportional to its depth. Near pixels
 * (high depth) shift more than far pixels (low depth), so foreground objects
 * appear to move relative to the background as the view index changes.
 *
 *   shift_x(x, y) = (depth[y][x] - 0.5) * parallax * (i - (N-1)/2) / ((N-1)/2)
 *
 * `parallax` is a fraction of the image width. 0.04 = 4% parallax (typical
 * for portrait photography; lower for landscapes, higher for macro).
 *
 * Output views are bilinearly sampled (not nearest) for smooth motion. The
 * leftmost/rightmost shifts may sample outside the source — those pixels
 * are clamped to the edge (you'll see a slight border; this matches the
 * expected behavior of a real lenticular card at extreme tilt).
 */
export interface SynthesizeOptions {
  numViews: number;
  /** parallax as a fraction of image width, default 0.04 */
  parallax?: number;
}

export function synthesizeViews(
  rgb: RGBAImage,
  depthSrc: RGBAImage | Float32Array,
  opts: SynthesizeOptions,
): RGBAImage[] {
  const N = Math.max(2, Math.floor(opts.numViews));
  const parallax = opts.parallax ?? 0.04;
  const { width: w, height: h } = rgb;
  // Normalize depth into [0, 1]
  let depth: Float32Array;
  if (depthSrc instanceof Float32Array) {
    depth = normalizeDepth(depthSrc);
  } else {
    if (depthSrc.width !== w || depthSrc.height !== h) {
      throw new Error(
        `Depth size ${depthSrc.width}x${depthSrc.height} does not match RGB ${w}x${h}`,
      );
    }
    // Inline extract+normalize to avoid double-buffer
    const raw = new Float32Array(w * h);
    for (let i = 0, j = 0; i < depthSrc.data.length; i += 4, j++) {
      raw[j] = 0.2126 * (depthSrc.data[i] / 255)
             + 0.7152 * (depthSrc.data[i + 1] / 255)
             + 0.0722 * (depthSrc.data[i + 2] / 255);
    }
    depth = normalizeDepth(raw);
  }

  const out: RGBAImage[] = [];
  for (let i = 0; i < N; i++) {
    // t goes from -1 (leftmost view) to +1 (rightmost view) as i goes 0..N-1
    const t = N === 1 ? 0 : (i / (N - 1)) * 2 - 1;
    out.push(renderView(rgb, depth, t, parallax));
  }
  return out;
}

function renderView(
  rgb: RGBAImage,
  depth: Float32Array,
  t: number,
  parallax: number,
): RGBAImage {
  const { width: w, height: h, data: src } = rgb;
  const out = new Uint8ClampedArray(w * h * 4);
  // Maximum horizontal shift in pixels (half-lens parallax * t)
  const maxShift = t * parallax * w * 0.5;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // Depth-0.5 → centered; depth-1 → +maxShift (foreground moves with t);
      // depth-0 → -maxShift (background moves against t).
      // We use (depth - 0.5) * 2 so range is [-1, +1] then * maxShift.
      const d = depth[y * w + x];
      const shift = (d - 0.5) * 2 * maxShift;
      const srcX = x + shift;
      // Bilinear sample
      const [r, g, b, a] = bilinearSample(src, w, h, srcX, y);
      const off = (y * w + x) * 4;
      out[off] = r;
      out[off + 1] = g;
      out[off + 2] = b;
      out[off + 3] = a;
    }
  }
  return { width: w, height: h, data: out };
}

function bilinearSample(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  x: number,
  y: number,
): [number, number, number, number] {
  if (x < 0) x = 0;
  if (x > w - 1) x = w - 1;
  if (y < 0) y = 0;
  if (y > h - 1) y = h - 1;
  const x0 = Math.floor(x);
  const x1 = Math.min(w - 1, x0 + 1);
  const y0 = Math.floor(y);
  const y1 = Math.min(h - 1, y0 + 1);
  const fx = x - x0;
  const fy = y - y0;
  const off00 = (y0 * w + x0) * 4;
  const off10 = (y0 * w + x1) * 4;
  const off01 = (y1 * w + x0) * 4;
  const off11 = (y1 * w + x1) * 4;
  const mix = (a: number, b: number, t: number) => Math.round(a * (1 - t) + b * t);
  const r = mix(
    mix(data[off00], data[off10], fx),
    mix(data[off01], data[off11], fx),
    fy,
  );
  const g = mix(
    mix(data[off00 + 1], data[off10 + 1], fx),
    mix(data[off01 + 1], data[off11 + 1], fx),
    fy,
  );
  const b = mix(
    mix(data[off00 + 2], data[off10 + 2], fx),
    mix(data[off01 + 2], data[off11 + 2], fx),
    fy,
  );
  const a = mix(
    mix(data[off00 + 3], data[off10 + 3], fx),
    mix(data[off01 + 3], data[off11 + 3], fx),
    fy,
  );
  return [r, g, b, a];
}
