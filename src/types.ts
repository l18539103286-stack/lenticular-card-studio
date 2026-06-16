/**
 * Lenticular Card Studio — shared types
 *
 * Coordinate convention:
 *   ImageData is RGBA, top-left origin, 4 bytes per pixel.
 *   "horizontal" mode: lens slats run vertically, slice index varies with X.
 *   "vertical" mode:   lens slats run horizontally, slice index varies with Y.
 */

export interface RGBAImage {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray; // length = width * height * 4
}

/**
 * Physical parameters of the lenticular sheet we are simulating.
 *
 * lpi      = Lenses Per Inch on the printed sheet (e.g. 40)
 * dpi      = resolution we will print at (e.g. 600)
 * numViews = number of distinct frames interlaced into the sheet (2 = flip,
 *            3..30 = animation, 28+ = 3D stereoscopic)
 * horizontal = orientation of lens slats (true = vertical slats, varies with X)
 */
export interface LenticularConfig {
  lpi: number;
  dpi: number;
  numViews: number;
  horizontal: boolean;
}

export const DEFAULT_CONFIG: LenticularConfig = {
  lpi: 40,
  dpi: 600,
  numViews: 2,
  horizontal: true,
};

/**
 * Effect mode for UI / rendering hints. The interlacer is identical for all
 * three — the difference is what the user uploads and how we map it to views.
 *
 * - "flip"     : 2 source images (A | B), view index toggles left-right tilt
 * - "anim"     : N source images forming an animation loop
 * - "3d"       : synthesized N-views from a single depth-mapped image
 */
export type EffectMode = "flip" | "anim" | "3d";

export interface AppState {
  config: LenticularConfig;
  effectMode: EffectMode;
  sources: RGBAImage[];
  /** current view index, 0..numViews-1, driven by tilt / drag */
  viewIndex: number;
}

export const SUPPORTED_IMAGE_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
] as const;
