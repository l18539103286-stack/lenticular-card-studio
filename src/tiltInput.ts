/**
 * Tilt input abstraction — gyroscope primary, mouse/touch fallback.
 *
 * Exposes a single normalized "tilt" signal in [-1, +1]:
 *   -1 = full left tilt  (or drag to left edge)
 *   +1 = full right tilt (or drag to right edge)
 *    0 = neutral
 *
 * Maps tilt → view index: viewIdx = round((tilt + 1) / 2 * (numViews - 1))
 */

export interface TiltSource {
  /** Current normalized tilt in [-1, +1]. */
  readonly value: () => number;
  /** Subscribe to changes; returns an unsubscribe fn. */
  readonly subscribe: (cb: (tilt: number) => void) => () => void;
  /** Stop emitting events; release native listeners. */
  readonly dispose: () => void;
  /** Which source is actually providing the signal — for UI diagnostics. */
  readonly mode: () => "gyro" | "pointer" | "idle";
  /** iOS-friendly gyroscope opt-in. Returns true if granted and listening. */
  readonly enableGyro: () => Promise<boolean>;
  /** Attach pointer fallback to a target element. */
  readonly enablePointer: (target: HTMLElement) => void;
}

interface TiltOptions {
  /** range of e.gamma (left/right tilt) that maps to full deflection */
  maxTiltDeg?: number;
}

export function createTiltSource(opts: TiltOptions = {}): TiltSource {
  const maxTilt = opts.maxTiltDeg ?? 30;
  let current = 0;
  let pointerTilt = 0;
  let gyroTilt = 0;
  let gyroActive = false;
  let pointerActive = false;
  const subs = new Set<(tilt: number) => void>();
  let mode: "gyro" | "pointer" | "idle" = "idle";

  const emit = () => {
    // Gyro wins when available; pointer is fallback.
    const v = gyroActive ? gyroTilt : pointerTilt;
    current = Math.max(-1, Math.min(1, v));
    subs.forEach((cb) => cb(current));
  };

  // --- Gyroscope ---
  const onOrientation = (e: DeviceOrientationEvent) => {
    // gamma: left-right tilt, range -90..90
    const gamma = e.gamma ?? 0;
    const next = gamma / maxTilt;
    if (Math.abs(next - gyroTilt) > 0.001) {
      gyroTilt = next;
      if (!gyroActive) {
        gyroActive = true;
        mode = "gyro";
      }
      emit();
    }
  };

  const enableGyro = async (): Promise<boolean> => {
    // iOS 13+ requires explicit user-gesture permission
    const DOE = DeviceOrientationEvent as unknown as {
      requestPermission?: () => Promise<"granted" | "denied" | "default">;
    };
    if (typeof DOE.requestPermission === "function") {
      try {
        const perm = await DOE.requestPermission();
        if (perm !== "granted") return false;
      } catch {
        return false;
      }
    }
    window.addEventListener("deviceorientation", onOrientation, { passive: true });
    gyroActive = true;
    mode = "gyro";
    emit();
    return true;
  };

  // --- Pointer fallback ---
  const onPointer = (e: PointerEvent) => {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    const next = Math.max(-1, Math.min(1, x * 2 - 1));
    if (Math.abs(next - pointerTilt) > 0.005) {
      pointerTilt = next;
      if (!pointerActive) {
        pointerActive = true;
        if (!gyroActive) mode = "pointer";
      }
      emit();
    }
  };

  const enablePointer = (target: HTMLElement) => {
    target.addEventListener("pointermove", onPointer);
    target.addEventListener("pointerdown", onPointer);
  };

  const dispose = () => {
    window.removeEventListener("deviceorientation", onOrientation);
    subs.clear();
  };

  return {
    value: () => current,
    subscribe: (cb) => {
      subs.add(cb);
      cb(current);
      return () => subs.delete(cb);
    },
    dispose,
    mode: () => mode,
    enableGyro,
    enablePointer,
  };
}

export function tiltToViewIndex(tilt: number, numViews: number): number {
  if (numViews <= 1) return 0;
  const t = Math.max(-1, Math.min(1, tilt));
  const idx = Math.round(((t + 1) / 2) * (numViews - 1));
  return Math.max(0, Math.min(numViews - 1, idx));
}
