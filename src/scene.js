export const sceneShader = /* wgsl */ `
struct View {
  frame: vec4f,  // width, height, seconds, seed
  pose: vec4f,   // yaw, pitch, eye height, distance along the strand
}
@group(0) @binding(0) var<uniform> view: View;

@vertex
fn vertexMain(@builtin(vertex_index) index: u32) -> @builtin(position) vec4f {
  let corner = vec2f(f32(index & 1u), f32(index >> 1u));
  return vec4f(corner * 4.0 - 1.0, 0.0, 1.0);
}

const sun = vec3f(-0.257, 0.082, 0.963);
const gold = vec3f(1.0, 0.68, 0.32);

fn hash(cell: vec2i) -> f32 {
  var n = bitcast<u32>(cell.x) * 1597334677u + bitcast<u32>(cell.y) * 3812015801u;
  n = (n ^ bitcast<u32>(view.frame.w)) * 2246822519u;
  n = (n ^ (n >> 16u)) * 3266489917u;
  return f32(n ^ (n >> 13u)) * (1.0 / 4294967296.0);
}

// Fade unresolved octaves to their mean before they can flicker in motion.
fn noise(p: vec2f, footprint: f32) -> f32 {
  if (footprint >= 1.0) { return 0.0; }
  let cell = vec2i(floor(p));
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  let a = mix(hash(cell), hash(cell + vec2i(1, 0)), u.x);
  let b = mix(hash(cell + vec2i(0, 1)), hash(cell + vec2i(1, 1)), u.x);
  return (mix(a, b, u.y) - 0.5) * (1.0 - smoothstep(0.32, 1.0, footprint));
}

fn detail(p: vec2f, footprint: f32) -> f32 {
  let turn = mat2x2f(1.62, 1.23, -1.23, 1.62);
  let q = turn * p;
  return noise(p, footprint) + 0.52 * noise(q, footprint * 2.03)
       + 0.27 * noise(turn * q, footprint * 4.12)
       + 0.14 * noise(turn * turn * q, footprint * 8.37);
}

// Colours here are in display space for the unorm canvas.
fn atmosphere(ray: vec3f) -> vec3f {
  let angle = length(ray - sun);
  let height = max(ray.y, 0.0);
  let glow = exp(-2.7 * angle);
  let horizon = mix(vec3f(0.59, 0.62, 0.64), vec3f(1.21, 0.82, 0.49), glow);
  let upper = mix(vec3f(0.47, 0.61, 0.71), vec3f(0.29, 0.47, 0.62), height);
  var sky = mix(horizon, vec3f(0.80, 0.76, 0.73), smoothstep(0.0, 0.3, height));
  sky = mix(sky, upper, 1.0 - exp(-4.5 * height));
  sky += vec3f(0.30, 0.225, 0.12) * glow;
  sky += vec3f(0.08, 0.14, 0.105) * exp(-10.0 * angle);
  return sky;
}

fn skyLight(ray: vec3f, pixel: f32) -> vec3f {
  let angle = length(ray - sun);
  let h = max(ray.y, 0.0);
  var sky = atmosphere(ray);
  let cloudUV = ray.xz / (h + 0.07) * vec2f(1.6, 0.62);
  let cirrus = detail(cloudUV, pixel / ((h + 0.07) * (h + 0.07)));
  sky += vec3f(0.13, 0.10, 0.075) * smoothstep(0.03, 0.6, cirrus)
       * smoothstep(0.0, 0.13, h) * exp(-3.2 * h);
  sky += gold * 0.28 * exp(-31.0 * angle);
  sky = mix(sky, vec3f(1.0, 1.0, 0.93), 1.0 - smoothstep(0.0058 - pixel, 0.0058 + pixel, angle));
  return sky;
}

// Overlapping profiles of the coast through the marine layer.
fn headlands(ray: vec3f, pixel: f32, background: vec3f) -> vec3f {
  if (ray.y < -0.035 || ray.y > 0.30) { return background; }
  let dir = normalize(ray.xz);
  var color = background;
  for (var i = 0; i < 3; i++) {
    let k = f32(i);
    let slope = smoothstep(-0.18 + 0.095 * k, 0.52 + 0.21 * k, dir.x);
    let loc = dir * 7.0 + vec2f(k * 19.2);
    let relief = detail(loc, pixel * 7.0);
    let ridges = detail(loc * 7.7, pixel * 54.0);
    let base = -0.002 - 0.003 * k;
    let top = base + slope * (0.155 - 0.036 * k + 0.125 * relief + 0.024 * ridges);
    let mask = smoothstep(base - pixel, base + pixel, ray.y)
             * (1.0 - smoothstep(top - pixel, top + pixel, ray.y))
             * smoothstep(0.0, pixel * 2.0, top - base);
    let light = vec3f(0.95, 0.65, 0.46) * exp(-3.0 * length(ray - sun));
    var rock = vec3f(0.48, 0.43, 0.43) - vec3f(0.137, 0.123, 0.117) * k;
    rock += light * (0.56 - 0.115 * k);
    rock += (ridges * 0.10 + relief * 0.06) * vec3f(1.0, 0.77, 0.57);
    color = mix(color, rock, mask);
  }
  return color;
}

fn sand(p: vec2f, footprint: f32, dry: f32) -> vec3f {
  let drift = detail(p * vec2f(1.4, 0.81), 1.4 * footprint);
  let grain = noise(p * 187.0, 187.0 * footprint);
  let phase = p.x * 60.0 + p.y * 9.0 + 9.0 * drift;
  let ripple = (sin(phase) - 0.31 * sin(phase * 2.0)) * (1.0 - smoothstep(0.01, 0.055, footprint));
  var color = mix(vec3f(0.38, 0.286, 0.235), vec3f(0.69, 0.533, 0.37), dry);
  color += (drift * 0.12 + ripple * dry * 0.078) * vec3f(1.0, 0.83, 0.64);
  color += vec3f(grain * 0.16 + noise(p * 47.0, 47.0 * footprint) * 0.045);
  return color;
}

fn strand(ray: vec3f, p: vec2f, span: vec2f) -> vec3f {
  let t = view.frame.z;
  let footprint = max(span.x, span.y);
  let coast = detail(vec2f(0.42, p.y * 0.057), span.y * 0.057);
  let x = p.x - 1.4 * coast;
  let wash = sin(0.83 * t - 0.47 * p.y + coast * 2.0);
  let edge = -0.26 + wash * 0.47 + 0.24 * noise(vec2f(p.y * 1.52, t * 0.4), 1.52 * span.y);
  let foamUV = p - vec2f(wash * 0.24, 0.034 * t);
  let froth = detail(foamUV * 6.6, 6.6 * footprint);
  let depth = edge - x + froth * 0.10;
  let blur = span.x + span.y * 0.25;
  let water = smoothstep(-blur, blur, depth);
  let deep = smoothstep(0.0, 2.8, -x);
  let dry = smoothstep(1.0, 2.8, x + 0.34 * froth);
  let bed = sand(p, footprint, dry);
  let mirror = vec3f(ray.x, -ray.y, ray.z);
  let reflected = atmosphere(mirror);
  let glancing = pow(1.0 - abs(ray.y), 3.0);
  let wet = (1.0 - dry) * (0.13 + 0.69 * glancing);
  var color = mix(bed, reflected, wet);
  let azimuth = length(normalize(ray.xz + vec2f(0.000001)) - normalize(sun.xz));
  color += gold * wet * exp(-24.0 * azimuth - 9.0 * abs(mirror.y - sun.y));

  if (depth > -blur - 0.08) {
    // Projected ripples stretch into short horizontal lines towards the horizon.
    let chop = detail(p * vec2f(2.7, 5.8) - t * vec2f(0.91, 0.74), 4.0 * footprint);
    let facets = noise(p * vec2f(7.0, 25.0) + vec2f(chop * 1.3, -t * 1.26), 18.0 * footprint);
    let swell = detail(p * vec2f(0.46, 0.21) - vec2f(0.41 * t, 0.0), 0.46 * footprint);
    let wave = x * 1.48 + swell * 0.94 + chop * 0.20 - t * 1.28 + p.y * 0.10;
    let crest = (1.0 - smoothstep(0.07, 0.80 + blur, abs(sin(wave * 0.5))))
              * (1.0 - smoothstep(0.4, 2.8, blur));
    let slope = chop * 0.72 + facets * 0.49 + swell * 0.34 + 0.15 * sin(wave) * crest;
    let dark = vec3f(0.105, 0.184, 0.197) + vec3f(0.05, 0.115, 0.093) * crest;
    let sea = mix(dark, reflected, clamp(0.07 + 0.36 * glancing + slope * 0.54, 0.0, 0.82));
    let shallows = mix(bed * vec3f(0.82, 0.92, 0.96), reflected, clamp(0.22 + 0.6 * glancing + slope * 0.19, 0.0, 0.9));
    var surface = mix(shallows, sea, deep);

    let streak = exp(-pow(azimuth / (0.045 + abs(ray.y) * 0.39), 2.0));
    let flash = smoothstep(0.22, 0.46, slope + facets * 0.43);
    surface += streak * (gold * 0.27 + vec3f(1.0, 0.85, 0.59) * flash * 1.3)
             * exp(-3.6 * abs(ray.y + sun.y));
    color = mix(color, surface, water);

    let lace = froth + noise(foamUV * 42.0, 42.0 * footprint) * 0.42;
    let rim = 1.0 - smoothstep(0.007, 0.04 + blur, abs(depth));
    let rafts = 0.91 * exp(-3.5 * abs(depth)) + 0.52 * exp(-0.8 * abs(depth));
    let breaker = crest * smoothstep(0.6, 2.0, -x) * (1.0 - smoothstep(8.0, 25.0, -x));
    let bubbles = smoothstep(0.47, 0.85, lace + rafts * 0.60 + breaker * 0.77 + swell * 0.23);
    let foam = max(rim * 0.92, water * bubbles) * (1.0 - smoothstep(0.12, 1.2, blur));
    let white = mix(vec3f(0.69, 0.68, 0.65), vec3f(0.99, 0.86, 0.69), 0.47 + lace * 0.67);
    color = mix(color, white, foam);
  }
  let mist = 1.0 - exp(-0.004 * length(p - vec2f(0.0, view.pose.w)));
  return mix(color, atmosphere(vec3f(ray.x, 0.0, ray.z)) * 0.65, mist);
}

@fragment
fn fragmentMain(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let size = view.frame.xy;
  let pixel = max(0.96 / size.y, 0.73 / size.x);
  let uv = (pos.xy - 0.5 * size) * vec2f(pixel, -pixel);
  let yaw = view.pose.x;
  let pitch = view.pose.y;
  let forward = vec3f(sin(yaw), 0.0, cos(yaw));
  let right = vec3f(cos(yaw), 0.0, -sin(yaw));
  let up = vec3f(0.0, 1.0, 0.0);
  let ray = normalize(right * uv.x + forward * (cos(pitch) - uv.y * sin(pitch))
                    + up * (sin(pitch) + uv.y * cos(pitch)));

  // The beach rises inland at about 3 degrees. Compute derivatives before
  // branching at the horizon so every quad has valid texture footprints.
  let down = max(ray.x * 0.055, 0.0) - ray.y;
  let distanceToBed = view.pose.z / max(down, 0.0001);
  let p = ray.xz * distanceToBed + vec2f(0.0, view.pose.w);
  let span = max(fwidth(p), vec2f(0.00001));
  var color: vec3f;
  if (down > 0.0) {
    color = strand(ray, p, span);
  } else {
    color = skyLight(ray, pixel);
  }
  color = headlands(ray, pixel, color);
  let dither = (hash(vec2i(pos.xy)) - 0.5) / 255.0;
  return vec4f(color + vec3f(dither), 1.0);
}
`;
