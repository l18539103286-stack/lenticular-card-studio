import type { RGBAImage } from "../types";
import { getDevice, pickPreferredFormat } from "./webgpuDevice";
import SHADER_CODE from "./shaders/barrier.wgsl?raw";

/**
 * Real-time WebGPU barrier-grid renderer.
 *
 * Renders N stacked source views into a single canvas via a WGSL shader that
 * interpolates between adjacent slats as the user tilts. Falls back to null
 * (Canvas 2D) if WebGPU is unavailable.
 *
 * Usage:
 *   const r = await createBarrierRenderer(canvas, sources);
 *   r.setTilt(0.4);   // updates each frame automatically via rAF
 *   r.setLpi(40);
 *   r.setSources(newSources);
 *   r.dispose();
 */
export interface BarrierRenderer {
  setTilt(t: number): void;
  setLpi(lpi: number): void;
  setDarkness(d: number): void;
  setSources(sources: RGBAImage[]): Promise<void>;
  dispose(): void;
  readonly isGPU: boolean;
}

interface UniformData {
  tilt: number;
  numViews: number;
  lensPitch: number; // pixels per lens at screen resolution
  darkness: number;
  imageWidth: number;
  imageHeight: number;
}

export async function createBarrierRenderer(
  canvas: HTMLCanvasElement,
  sources: RGBAImage[],
  initial: { lpi: number; dpi: number; darkness?: number } = { lpi: 40, dpi: 600 },
): Promise<BarrierRenderer | null> {
  const deviceOrNull = await getDevice();
  if (!deviceOrNull || sources.length === 0) return null;
  const device: GPUDevice = deviceOrNull; // narrow for closures below

  const format = await pickPreferredFormat(device);
  const W = canvas.width;
  const H = canvas.height;
  const baseLensPitch = computeLensPitch(W, initial.lpi, initial.dpi);

  const uniformData: UniformData = {
    tilt: 0,
    numViews: sources.length,
    lensPitch: baseLensPitch,
    darkness: initial.darkness ?? 0.4,
    imageWidth: W,
    imageHeight: H,
  };

  const uniformBuffer = device.createBuffer({
    size: 32,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });

  const sampler = device.createSampler({
    magFilter: "linear",
    minFilter: "linear",
    addressModeU: "clamp-to-edge",
    addressModeV: "clamp-to-edge",
  });

  const shaderModule = device.createShaderModule({ code: SHADER_CODE });
  const pipeline = device.createRenderPipeline({
    layout: "auto",
    vertex: { module: shaderModule, entryPoint: "vs_main" },
    fragment: {
      module: shaderModule,
      entryPoint: "fs_main",
      targets: [{ format }],
    },
    primitive: { topology: "triangle-list" },
  });

  // Mutable state — `let` so we can rebind after setSources
  let atlas: GPUTexture = uploadAtlas(device, sources);
  let bindGroup: GPUBindGroup = makeBindGroup(device, pipeline, uniformBuffer, sampler, atlas);

  const ctx = canvas.getContext("webgpu") as unknown as GPUCanvasContext | null;
  if (!ctx) {
    device.destroy();
    return null;
  }
  ctx.configure({ device, format, alphaMode: "opaque" });

  let dirty = true;
  let rafHandle = 0;

  function writeUniforms() {
    device.queue.writeBuffer(
      uniformBuffer,
      0,
      new Float32Array([
        uniformData.tilt,
        uniformData.numViews,
        uniformData.lensPitch,
        uniformData.darkness,
        uniformData.imageWidth,
        uniformData.imageHeight,
        0,
        0,
      ]),
    );
  }

  function render() {
    if (!dirty) return;
    writeUniforms();
    const view = ctx!.getCurrentTexture().createView();
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [{
        view,
        clearValue: { r: 0, g: 0, b: 0, a: 1 },
        loadOp: "clear",
        storeOp: "store",
      }],
    });
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bindGroup);
    pass.draw(3);
    pass.end();
    device.queue.submit([encoder.finish()]);
    dirty = false;
  }

  function loop() {
    render();
    rafHandle = requestAnimationFrame(loop);
  }
  rafHandle = requestAnimationFrame(loop);

  return {
    isGPU: true,
    setTilt(t) {
      const clamped = Math.max(-1, Math.min(1, t));
      if (clamped !== uniformData.tilt) {
        uniformData.tilt = clamped;
        dirty = true;
      }
    },
    setLpi(lpi) {
      // Scale lens pitch with LPI proportionally: higher LPI = thinner lens
      const scale = lpi / initial.lpi;
      uniformData.lensPitch = Math.max(2, Math.round(uniformData.lensPitch * scale));
      dirty = true;
    },
    setDarkness(d) {
      uniformData.darkness = Math.max(0, Math.min(1, d));
      dirty = true;
    },
    async setSources(newSources) {
      if (newSources.length === 0) return;
      const newAtlas = uploadAtlas(device, newSources);
      atlas.destroy();
      atlas = newAtlas;
      bindGroup = makeBindGroup(device, pipeline, uniformBuffer, sampler, atlas);
      uniformData.numViews = newSources.length;
      dirty = true;
    },
    dispose() {
      cancelAnimationFrame(rafHandle);
      atlas.destroy();
      uniformBuffer.destroy();
      device.destroy();
    },
  };
}

// ── Helpers ────────────────────────────────────────────────────────────

function computeLensPitch(displayWidth: number, lpi: number, dpi: number): number {
  // Treat display as a virtual card of width = displayWidth / (dpi/inch) inches,
  // so lens count across the display = (displayWidth/inchesPerCard) * lpi.
  // For preview we simply use: lensPitch = displayWidth / (lpi * 5) so 40 LPI
  // → ~6px slats at 1200px display, giving a clearly visible barrier.
  // The "5" factor is empirical: it's how many lenses "fit" within a typical
  // viewable card width for the preview.
  return Math.max(2, Math.round(displayWidth / (lpi * 5)));
}

function uploadAtlas(device: GPUDevice, sources: RGBAImage[]): GPUTexture {
  const w = sources[0].width;
  const h = sources[0].height;
  const totalH = h * sources.length;
  const buf = new Uint8Array(w * totalH * 4);
  for (let i = 0; i < sources.length; i++) {
    buf.set(sources[i].data, i * w * h * 4);
  }
  const tex = device.createTexture({
    size: { width: w, height: totalH },
    format: "rgba8unorm",
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  device.queue.writeTexture(
    { texture: tex },
    buf,
    { bytesPerRow: w * 4, rowsPerImage: totalH },
    { width: w, height: totalH },
  );
  return tex;
}

function makeBindGroup(
  device: GPUDevice,
  pipeline: GPURenderPipeline,
  uniformBuffer: GPUBuffer,
  sampler: GPUSampler,
  atlas: GPUTexture,
): GPUBindGroup {
  return device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: uniformBuffer } },
      { binding: 1, resource: sampler },
      { binding: 2, resource: atlas.createView() },
    ],
  });
}
