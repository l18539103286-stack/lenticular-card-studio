/**
 * WebGPU device singleton + capability detection.
 *
 * Gracefully handles missing / disabled WebGPU. The barrier renderer uses
 * `getDevice()` and falls back to Canvas 2D if the promise resolves to null.
 */

let cachedDevice: GPUDevice | null = null;
let cachedAvailability: boolean | null = null;

/** Synchronous feature check — true if the browser has WebGPU at all. */
export function isWebGPUAvailable(): boolean {
  if (cachedAvailability !== null) return cachedAvailability;
  cachedAvailability =
    typeof navigator !== "undefined" && "gpu" in navigator && navigator.gpu !== undefined;
  return cachedAvailability;
}

/**
 * Acquire a WebGPU adapter + device. Returns null when WebGPU is unavailable
 * OR the user denied permission OR adapter request fails.
 *
 * The caller is responsible for handling the null case (Canvas 2D fallback).
 */
export async function getDevice(): Promise<GPUDevice | null> {
  if (cachedDevice) return cachedDevice;
  if (!isWebGPUAvailable()) return null;

  try {
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) return null;

    const device = await adapter.requestDevice();
    device.lost.then((info) => {
      console.warn(`[webgpu] device lost: ${info.reason} (${info.message})`);
      cachedDevice = null;
    });
    device.onuncapturederror = (e) => {
      console.error("[webgpu] uncaptured error:", e.error);
    };
    cachedDevice = device;
    return device;
  } catch (err) {
    console.warn(`[webgpu] init failed: ${(err as Error).message}`);
    return null;
  }
}

/**
 * Format we render to. Prefers BGRA8 (native for canvas) but accepts RGBA8.
 */
export async function pickPreferredFormat(
  device: GPUDevice,
): Promise<GPUTextureFormat> {
  // navigator.gpu.getPreferredCanvasFormat is the right call but in some
  // browsers the function is undefined; fall back to "bgra8unorm" which is
  // the universal default for sRGB displays.
  const gpu = navigator.gpu as unknown as {
    getPreferredCanvasFormat?: () => GPUTextureFormat;
  };
  if (typeof gpu.getPreferredCanvasFormat === "function") {
    return gpu.getPreferredCanvasFormat();
  }
  return "bgra8unorm";
}

/** Release the cached device (e.g. on page unload). */
export function disposeDevice(): void {
  if (cachedDevice) {
    cachedDevice.destroy();
    cachedDevice = null;
  }
  cachedAvailability = null;
}
