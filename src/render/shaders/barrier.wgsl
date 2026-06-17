// Lenticular barrier-grid WGSL shader.
//
// Strategy: source frames are stacked vertically into a single atlas texture
// (image at row `view_idx` of an N-row atlas). For each fragment we compute
// which slat we're in, derive the two view indices straddling the slat
// boundary, sample both, and linearly interpolate for anti-aliased motion
// as the user tilts. A sin² lens envelope is applied as a "darkness" mask
// matching how real lenticular lenses attenuate at their edges.
//
// Why an atlas instead of texture_array<texture_2d>: WGSL 1.0 makes
// binding_array a non-core extension that requires browser flags. Atlas
// works everywhere and keeps the binding surface minimal (1 texture, 1
// sampler, 1 uniform block).

struct Uniforms {
  tilt: f32,        // [-1, +1]
  numViews: u32,    // [1, 16]
  lensPitch: f32,   // pixels per lens at screen resolution
  darkness: f32,    // [0, 1]
  imageWidth: f32,
  imageHeight: f32,
  _pad0: f32,
  _pad1: f32,
};

@group(0) @binding(0) var<uniform> u: Uniforms;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var atlas: texture_2d<f32>;

// Full-screen triangle — three vertices cover the entire clip space.
@vertex
fn vs_main(@builtin(vertex_index) idx: u32) -> @builtin(position) vec4<f32> {
  // idx: 0 → (-1, -1), 1 → (3, -1), 2 → (-1, 3)
  let x = f32((idx & 1u) << 2u) - 1.0; // 0→-1, 1→3, 2→-1
  let y = f32((idx & 2u) << 1u) - 1.0; // 0→-1, 1→-1, 2→3
  return vec4<f32>(x, y, 0.0, 1.0);
}

@fragment
fn fs_main(@builtin(position) fragCoord: vec4<f32>) -> @location(0) vec4<f32> {
  let localX = fragCoord.x / u.imageWidth;
  let localY = fragCoord.y / u.imageHeight;

  // Slat width in screen pixels
  let slatWidth = u.lensPitch / f32(u.numViews);

  // Tilt shifts which slat is "current". Tilt of +1 moves us by half a lens.
  let tiltOffset = u.tilt * (f32(u.numViews) * slatWidth * 0.5);

  // Position within the (shifted) slat grid
  let slatF = (fragCoord.x + tiltOffset) / slatWidth;
  let slatFloor = floor(slatF);
  let mixT = fract(slatF);

  // Two view indices straddling the slat boundary
  let viewA = u32(slatFloor) % u.numViews;
  let viewB = u32(slatFloor + 1.0) % u.numViews;

  // Atlas UV: row index = view_idx, rows are stacked vertically
  let uvA = vec2<f32>(localX, (f32(viewA) + localY) / f32(u.numViews));
  let uvB = vec2<f32>(localX, (f32(viewB) + localY) / f32(u.numViews));

  let colorA = textureSample(atlas, samp, uvA);
  let colorB = textureSample(atlas, samp, uvB);
  var color = mix(colorA, colorB, mixT);

  // Lens darkening: sin² envelope across each lens (peaks at lens center)
  let lensF = (fragCoord.x + tiltOffset) / u.lensPitch;
  let inLens = fract(lensF);
  let envelope = sin(inLens * 3.14159265);
  let lensMask = envelope * envelope;
  color = mix(color, vec4<f32>(0.0, 0.0, 0.0, 1.0), u.darkness * (1.0 - lensMask));

  return color;
}
