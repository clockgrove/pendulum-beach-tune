export function sunDirection(elevationDegrees, azimuthDegrees = 20) {
  const elevation = elevationDegrees * Math.PI / 180;
  const azimuth = azimuthDegrees * Math.PI / 180;
  const radius = Math.cos(elevation);
  return [radius * Math.sin(azimuth), Math.sin(elevation), radius * Math.cos(azimuth)];
}

// The sampler interpolates a periodic lattice. Each octave repeats at a
// different distance, with the broadest spanning several kilometres.
export function cloudNoise(device) {
  const side = 64;
  const size = [side, side, side];
  const cells = new Uint8Array(side ** 3);
  let state = 137;
  for (let i = 0; i < cells.length; i++) {
    state = Math.imul(state, 1664525) + 1013904223;
    cells[i] = state >>> 24;
  }
  const volume = device.createTexture({
    size,
    dimension: "3d",
    format: "r8unorm",
    usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING,
  });
  device.queue.writeTexture({ texture: volume }, cells, { bytesPerRow: side, rowsPerImage: side }, size);
  const sampler = device.createSampler({
    minFilter: "linear", magFilter: "linear",
    addressModeU: "repeat", addressModeV: "repeat", addressModeW: "repeat",
  });
  return [volume.createView(), sampler];
}

export const weatherWGSL = /* wgsl */ `
@group(0) @binding(8) var noise: texture_3d<f32>;
@group(0) @binding(9) var periodic: sampler;

fn overcast() -> bool {
  return frame.solar.w == 2.0;
}

fn daylight() -> f32 {
  return smoothstep(-0.0524, 0.087, frame.solar.y);
}

fn directSun() -> f32 {
  return select(smoothstep(-0.004, 0.076, frame.solar.y), 0.0, overcast());
}

fn muted(color: vec3f, amount: f32) -> vec3f {
  return mix(color, vec3f(dot(color, vec3f(0.2126, 0.7152, 0.0722))), amount);
}

fn ambient(color: vec3f) -> vec3f {
  let light = mix(vec3f(0.12, 0.17, 0.24), vec3f(1), daylight());
  return light * select(color, vec3f(0.29, 0.33, 0.36), overcast());
}

fn cloudOrigin(p: vec3f) -> vec3f {
  let drift = frame.settings.y * vec2f(1431, 2798) - frame.cloudTravel;
  return p + vec3f(drift.x, 0, drift.y);
}

const base = 65.0;
const thickness = 18.0;

fn cloudDensity(p: vec3f) -> f32 {
  let h = (p.y - base) / thickness;
  let q = p * vec3f(1.0 / 76.0, 1.0 / 26.0, 1.0 / 61.0) / 64.0;
  // Shear the small billows with height. The last octaves erode the cloud
  // boundary at metre and sub-metre scales without changing the slab depth.
  let billow = q * 14.1 + h * vec3f(0.026, 0, -0.017);
  let turbulence = textureSampleLevel(noise, periodic, billow, 0).r - 0.5;
  let wisps = textureSampleLevel(noise, periodic, billow.zxy * 3.41 + turbulence * 0.014, 0).r - 0.5;
  let detail = textureSampleLevel(noise, periodic, billow.yzx * 8.73 + wisps * 0.02, 0).r - 0.5;
  let mass = textureSampleLevel(noise, periodic, q, 0).r
           + 0.52 * textureSampleLevel(noise, periodic, q * 2.37, 0).r
           + 0.23 * textureSampleLevel(noise, periodic, q * 5.82, 0).r
           + 0.05 + 0.21 * turbulence + 0.15 * wisps + 0.094 * detail;
  let profile = 0.3 * (1.0 - smoothstep(0.0, 0.23, h)) + 0.37 * smoothstep(0.32, 1.0, h);
  return smoothstep(select(0.957, 0.44, overcast()), 1.25, mass - profile);
}

fn cloudShadow(p: vec3f, quality: f32) -> f32 {
  let beam = directSun();
  if (frame.solar.w == 0.0 || beam == 0.0) { return beam; }
  let slope = frame.solar.xyz / max(frame.solar.y, 0.01);
  let start = cloudOrigin(p) + (base - p.y) * slope;
  let count = 10 + 4 * i32(quality);
  let step = thickness * slope / f32(count);
  var density = 0.0;
  for (var i = 0; i < count; i++) {
    density += cloudDensity(start + (f32(i) + 0.5) * step);
  }
  return beam * exp(-0.091 * length(step) * density);
}

// Integrate through the same slab along view and reflection rays. Light
// entering each sample is attenuated on the path toward the low sun.
fn cloudLayer(background: vec3f, origin: vec3f, ray: vec3f, limit: f32, count: i32) -> vec3f {
  if (frame.solar.w == 0.0 || abs(ray.y) <= 0.018) { return background; }
  let bottom = (base - origin.y) / ray.y;
  let top = (base + thickness - origin.y) / ray.y;
  let entry = max(0.0, min(bottom, top));
  let exit = min(limit, max(bottom, top));
  if (entry >= exit) { return background; }
  let sun = frame.solar.xyz;
  let start = cloudOrigin(origin) + ray * entry;
  let step = ray * ((exit - entry) / f32(count));
  let jitter = 0.5 + frame.viewport.z;
  let phase = 1.0 / (1.1 - min(1.0, dot(sun, ray)));
  let sunshine = vec3f(1.0, 0.49, 0.17) * (0.32 + 0.135 * phase) * directSun();
  var transmission = 1.0;
  var light = vec3f(0);
  for (var i = 0; i < count; i++) {
    let p = start + step * (f32(i) + jitter);
    let density = cloudDensity(p);
    if (density > 0.0) {
      let h = (p.y - base) / thickness;
      var source = select(vec3f(0.065, 0.081, 0.12), vec3f(0.21, 0.247, 0.26), overcast())
                 * (0.17 + 0.83 * daylight()) * (0.85 + 1.45 * h);
      if (!overcast()) {
        let near = cloudDensity(p + 6.0 * sun);
        let far = cloudDensity(p + 29.0 * sun);
        let sunward = smoothstep(-0.27, 0.56, density - near);
        let extinction = 0.51 * density + 1.3 * near + 2.7 * far;
        source += sunshine * (0.34 + 0.96 * sunward) * exp(-1.15 * extinction);
      }
      let absorbed = 1.0 - exp(-0.091 * length(step) * density);
      light += transmission * absorbed * source;
      transmission *= 1.0 - absorbed;
      if (transmission < 0.015) { break; }
    }
  }
  return mix(background, light + transmission * background, smoothstep(0.018, 0.071, abs(ray.y)));
}

fn cloudSky(air: vec3f, origin: vec3f, ray: vec3f, count: i32) -> vec3f {
  if (ray.y <= 0.0) { return air; }
  return cloudLayer(air, origin, ray, 1e9, count);
}
`;
