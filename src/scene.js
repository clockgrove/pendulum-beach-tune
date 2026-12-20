import { debrisShader } from "./debris.js";
import { rockShader } from "./rocks.js";
import { terrainShader } from "./terrain.js";

export const sceneShader = /* wgsl */ `
struct View {
  frame: vec4f,  // width, height, seconds, seed
  pose: vec4f,   // yaw, pitch, eye height, distance along the strand
  lens: vec4f,   // eye x, vertical span at unit distance, first swash cell xz
  sea: vec4f,    // wind speed, heading, preset (-1 crouched, 0 standing, 1/2 open sea), quality tier
}
@group(0) @binding(0) var<uniform> view: View;
@group(0) @binding(2) var swash: texture_2d<f32>;
@group(0) @binding(3) var swashSampler: sampler;
@group(0) @binding(4) var swashBed: texture_2d<f32>;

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
  let glow = exp(-2.9 * angle);
  let horizon = vec3f(0.33, 0.35, 0.37) + vec3f(0.52, 0.22, 0.11) * glow;
  let haze = mix(vec3f(0.65, 0.66, 0.64), vec3f(1.04, 0.72, 0.52), glow);
  let high = mix(vec3f(0.42, 0.58, 0.625), vec3f(0.23, 0.43, 0.62), height);
  let mid = vec3f(0.70, 0.72, 0.72) + vec3f(0.17, 0.083, 0.02) * glow;
  var sky = mix(horizon, haze, 1.0 - exp(-29.0 * height));
  sky = mix(sky, mid, smoothstep(0.04, 0.24, height));
  sky = mix(sky, high, smoothstep(0.065, 0.292 + 0.15 * glow, height));
  sky += vec3f(0.21, 0.285, 0.064) * exp(-8.0 * angle);
  return sky;
}

fn skyLight(ray: vec3f, pixel: f32) -> vec3f {
  let angle = length(ray - sun);
  let h = max(ray.y, 0.0);
  var sky = atmosphere(ray);
  let cloudUV = ray.xz / (h + 0.07) * vec2f(1.6, 0.62);
  let cirrus = detail(cloudUV, pixel / ((h + 0.07) * (h + 0.07)));
  sky += vec3f(0.09, 0.07, 0.05) * smoothstep(0.03, 0.6, cirrus)
       * smoothstep(0.0, 0.13, h) * exp(-3.2 * h);
  let sunset = exp(-2.4 * angle);
  sky += sunset * vec3f(0.21, -0.07, -0.14) * (1.0 + cirrus * 0.67);
  sky += gold * 0.25 * exp(-68.0 * angle);
  sky = mix(sky, vec3f(1.0, 1.0, 0.93), 1.0 - smoothstep(0.008 - pixel, 0.008 + pixel, angle));
  return sky;
}

// Overlapping profiles of the coast through the marine layer.
fn headlands(ray: vec3f, pixel: f32, background: vec3f) -> vec3f {
  if (ray.y < -0.11 || ray.y > 0.30) { return background; }
  let dir = normalize(ray.xz);
  let bearing = atan2(dir.y, dir.x);
  var color = background;
  for (var i = 0; i < 3; i++) {
    let k = f32(i);
    let slope = smoothstep(-0.21 + 0.118 * k, 0.47 + 0.17 * k, dir.x);
    let loc = dir * 6.0 + vec2f(k * 19.2);
    let relief = detail(loc, pixel * 6.0);
    let ridges = detail(loc * 8.3, pixel * 50.0);
    let base = -0.002 - slope * (0.006 + k * k * 0.019) * (0.67 + relief * 0.57 + ridges * 0.24);
    let top = slope * (0.095 - 0.016 * k + 0.086 * relief + 0.012 * ridges);
    let mask = smoothstep(base - pixel, base + pixel * (2.0 + 2.0 * k), ray.y)
             * (1.0 - smoothstep(top - pixel, top + pixel, ray.y))
             * smoothstep(0.0, pixel * 2.0, slope * 0.15);
    let light = exp(-2.8 * length(ray - sun));
    // Use the angular face of the slope so the ridges do not stretch along a tangent.
    let face = vec2f(bearing + 5.2 * k, ray.y);
    let gully = face + vec2f(ray.y * 0.38 + ridges * 0.007, relief * 0.025);
    let folds = detail(gully * vec2f(47.0, 31.0), pixel * 56.0);
    let brush = detail(face * 172.0, pixel * 172.0);
    let sunlit = smoothstep(0.02, 0.53, folds + 0.35 * brush);
    var rock = vec3f(0.33, 0.305, 0.314) - vec3f(0.084, 0.077, 0.082) * k;
    rock += (sunlit * 0.095 + brush * 0.148 + folds * 0.057) * vec3f(1.0, 0.76, 0.52);
    let haze = vec3f(0.64, 0.53, 0.50) + vec3f(0.48, 0.24, 0.09) * light;
    rock = mix(rock, haze, (0.48 - k * 0.19) * (1.0 - smoothstep(0.0, 0.25, ray.y)));
    color = mix(color, rock, mask);
  }
  return color;
}

${terrainShader}
${rockShader}
${debrisShader}

fn lightDirection() -> vec3f {
  if (view.sea.z == 1.0) { return normalize(vec3f(-1.0, 0.086, -0.25)); }
  if (view.sea.z == 2.0) { return normalize(vec3f(-1.0, 0.147, 0.007)); }
  return sun;
}

fn offshoreSky(ray: vec3f, pixel: f32) -> vec3f {
  let sunset = view.sea.z == 2.0;
  let light = lightDirection();
  let angle = length(ray - light);
  let h = max(ray.y, 0.0);
  let glow = exp(-4.3 * angle);
  let horizon = select(vec3f(0.78, 0.72, 0.61), vec3f(0.84, 0.41, 0.16), sunset);
  let zenith = select(vec3f(0.17, 0.59, 0.94), vec3f(0.28, 0.16, 0.13), sunset);
  var sky = mix(horizon, zenith, smoothstep(0.0, 0.34, h));
  sky += glow * vec3f(0.70, 0.40, 0.08);

  let q = ray.xz / (h + 0.04);
  let span = pixel / ((h + 0.04) * (h + 0.04));
  let curl = detail(q * 0.42, span * 0.42);
  let density = curl + 0.41 * detail(q * 2.1 + curl, span * 2.1)
                     + 0.15 * detail(q * 8.3, span * 8.3);
  let shadow = select(vec3f(0.29, 0.35, 0.46), vec3f(0.15, 0.08, 0.06), sunset);
  let rim = vec3f(1.0, 0.80, 0.51) * (0.35 + 1.1 * glow);
  let clouds = mix(rim, shadow, smoothstep(-0.15, 0.23, density)) + glow * vec3f(0.28, 0.18, 0.11);
  sky = mix(sky, clouds, smoothstep(-0.13, 0.12, density) * smoothstep(0.0, 0.12, h));
  sky += vec3f(1.0, 0.69, 0.30) * exp(-16.0 * angle) * select(0.42, 1.7, sunset);
  let radius = select(0.009, 0.022, sunset);
  return mix(sky, vec3f(1.0), 1.0 - smoothstep(radius - pixel, radius + pixel, angle));
}

// Four travelling components per band, in metres in the wind's frame.
struct Waves {
  kx: vec4f,
  kz: vec4f,
  phase: vec4f,
  amplitude: vec4f,
}

fn waves(kx: vec4f, kz: vec4f, phase: vec4f, amplitude: vec4f, footprint: f32) -> Waves {
  let k = sqrt(kx * kx + kz * kz);
  let weight = 1.0 - smoothstep(vec4f(0.6), vec4f(3.0), k * footprint);
  return Waves(kx, kz, phase - sqrt(9.81 * k) * view.frame.z, amplitude * weight);
}

fn slope(w: Waves, phase: vec4f) -> vec2f {
  let gradient = -sin(phase) * w.amplitude;
  return vec2f(dot(gradient, w.kx), dot(gradient, w.kz));
}

fn randomPhase(band: i32) -> vec4f {
  return 6.283185 * vec4f(hash(vec2i(0, band)), hash(vec2i(1, band)),
                         hash(vec2i(2, band)), hash(vec2i(3, band)));
}

// Tilt from short, wind-stretched groups of capillaries. At low angles
// their extent along the crest can stay resolved across many pixels even
// when the projected length down the face is smaller than a pixel.
fn capillaries(p: vec2f, width: f32) -> vec2f {
  var tilt = vec2f(0.0);
  for (var i = 0; i < 5; i++) {
    let frequency = 3.7 * pow(2.24, f32(i));
    let footprint = frequency * width;
    if (footprint >= 1.0) { break; }
    let q = p * frequency - vec2f(0.86, 0.08) * sqrt(frequency) * view.frame.z;
    let across = noise(q * vec2f(0.32, 1.0), footprint);
    let along = noise(q * vec2f(0.68, 0.88) + vec2f(35.5, across), footprint);
    tilt += vec2f(across + 0.35 * along, along - 0.23 * across);
  }
  return tilt;
}

fn seaSurface(ray: vec3f, distance: f32, pixel: f32) -> vec3f {
  let heading = vec2f(cos(view.sea.y), sin(view.sea.y));
  let basis = mat2x2f(heading, vec2f(-heading.y, heading.x));
  let origin = vec2f(view.lens.x, view.pose.w) * basis;
  let dir = ray.xz * basis;
  let speed = view.sea.x;
  let energy = 0.08 + 1.84 * speed / (speed + 7.0);
  let stretch = 1.0 / (0.65 + 0.35 * energy);
  let grazing = max(-ray.y, 0.0001);
  let width = pixel * distance;
  let footprint = width / grazing;

  let swell = waves(vec4f(0.3721, 0.5248, 0.8869, 1.2668) * stretch,
                    vec4f(-0.095, -0.247, -0.0133, -0.2436) * stretch,
                    randomPhase(0) + vec4f(2.563, 0.408, 1.438, 4.794),
                    energy * vec4f(0.20, 0.168, 0.113, 0.066), footprint);
  let chop = waves(vec4f(1.62, 2.49, 3.47, 4.12), vec4f(0.68, -1.01, 1.74, -3.21),
                   randomPhase(1), energy * vec4f(0.028, 0.017, 0.011, 0.008), footprint);

  // Trace the nearest face between the maximum crest and trough. At a grazing
  // angle bound the search length and let only the resolved normals survive.
  let ka = swell.kx * dir.x + swell.kz * dir.y;
  let kb = chop.kx * dir.x + chop.kz * dir.y;
  let a = swell.phase + swell.kx * origin.x + swell.kz * origin.y;
  let b = chop.phase + chop.kx * origin.x + chop.kz * origin.y;
  let bound = dot(swell.amplitude + chop.amplitude, vec4f(1.0));
  let extent = min(min(bound, view.pose.z * 0.75) / grazing, 8.0);
  let displacement = extent / max(bound, 0.0001);
  var near = distance - extent;
  var far = near;
  let steps = 10.0 + view.sea.w * 3.0;
  for (var i = 1.0; i <= steps; i += 1.0) {
    far = distance + extent * (2.0 * i / steps - 1.0);
    let h = dot(swell.amplitude, cos(a + ka * far)) + dot(chop.amplitude, cos(b + kb * far));
    if (far + h * displacement >= distance) { break; }
    near = far;
  }
  for (var i = 0; i < 7; i++) {
    let mid = 0.5 * (near + far);
    let h = dot(swell.amplitude, cos(a + ka * mid)) + dot(chop.amplitude, cos(b + kb * mid));
    if (mid + h * displacement >= distance) { far = mid; } else { near = mid; }
  }
  let hit = 0.5 * (near + far);
  let elevation = dot(swell.amplitude, cos(a + ka * hit));
  let face = slope(swell, a + ka * hit);
  var gradient = face + slope(chop, b + kb * hit);

  // Advect the small waves with the orbital motion of the long waves. Their
  // projected footprint contracts on a steep face and expands on its back.
  var p = origin + dir * hit + 0.62 * gradient;
  let span = width / max(grazing + dot(gradient, dir), 0.035);
  for (var i = 0; i < 6; i++) {
    let scale = pow(2.11, f32(i));
    if (scale * span > 0.55) { break; }
    let band = waves(vec4f(5.08, 7.14, 7.56, 9.35) * scale,
                     vec4f(-4.34, 2.58, 5.66, -5.29) * scale,
                     randomPhase(2 + i), vec4f(0.009, 0.0065, 0.0054, 0.0044) / scale, span);
    let ripple = slope(band, band.phase + p.x * band.kx + p.y * band.kz) * energy;
    gradient += ripple;
    p += ripple * (0.4 / scale);
  }

  let facets = capillaries(p, width) * energy;
  gradient += vec2f(0.245, 0.195) * facets;
  let light = lightDirection();
  let normal = basis * gradient;
  let n = normalize(vec3f(-normal.x, 1.0, -normal.y));
  let reflected = reflect(ray, n);
  let glancing = clamp(1.0 + dot(ray, n), 0.0, 1.0);
  let facing = dot(face, dir);
  // Average the reflected sky over many unresolved facets at grazing angles.
  let resolved = 1.0 - smoothstep(0.45, 3.0, footprint);
  let thickness = smoothstep(0.08, 0.46, elevation) * resolved;
  // Backlighting follows the elevated face, even when the tiny facets on it tip away.
  let through = thickness * smoothstep(-0.12, 0.13, facing + 0.28 * length(face))
              * smoothstep(0.0, 0.92, dot(ray.xz, light.xz));
  let tilt = dot(gradient, dir);
  let bright = 1.0 - smoothstep(0.015, 0.17, 0.45 * facing + 0.55 * tilt);
  let sunset = view.sea.z == 2.0;
  let deep = mix(vec3f(0.017, 0.236, 0.426), vec3f(0.113, 0.333, 0.291), through);
  let sky = mix(vec3f(0.38, 0.61, 0.82), vec3f(0.17, 0.39, 0.71),
                smoothstep(0.0, 0.5, reflected.y) * resolved);
  let fresnel = mix(0.58, bright * (0.39 + 0.55 * pow(glancing, 4.0))
                         * (1.0 - 0.94 * thickness), resolved);
  var color = mix(deep, sky, fresnel);
  if (sunset) {
    color = mix(vec3f(0.137, 0.109, 0.104), vec3f(0.31, 0.29, 0.30), fresnel);
  }

  let azimuth = length(normalize(ray.xz + vec2f(0.000001)) - normalize(light.xz));
  let haze = 1.0 - exp(-distance * 0.003 - smoothstep(27.0, 135.0, distance));
  let horizon = select(vec3f(0.35, 0.50, 0.62), vec3f(0.21, 0.17, 0.16), sunset);
  color = mix(color, horizon, haze);

  // The sky around the sun is a broad source. The disc itself is reflected
  // only by facets whose normals approach the half vector.
  let halfVector = normalize(light - ray);
  let mismatch = length(n.xz - halfVector.xz);
  let roughness = 0.035 + 0.16 * energy;
  let spread = (grazing + light.y) * roughness;
  let road = exp(-pow(azimuth / (2.0 * spread), 2.0));
  let sharp = exp(-pow(mismatch / (0.052 + 0.023 * energy), 2.0));
  let unresolved = max(smoothstep(0.028, 0.115, width), 1.0 - resolved);
  let spark = mix(sharp, 0.085 * road, unresolved);
  if (view.sea.z == 1.0) {
    let visibleSky = 1.0 - 0.84 * smoothstep(0.05, 0.16, facing) * (1.0 - thickness) * resolved;
    let warmth = exp(-pow(azimuth / 0.70, 2.0)) * fresnel * (1.0 - haze) * visibleSky;
    color = mix(color, vec3f(1.01, 0.80, 0.49), min(0.85, 1.48 * warmth));
    color += vec3f(1.0, 0.72, 0.35) * spark * 0.48;
  } else {
    color += vec3f(0.40, 0.176, 0.018) * road * (0.44 + 0.82 * fresnel);
    color += vec3f(1.0, 0.74, 0.35) * spark * 1.86;
  }
  return color;
}

const cellSize = 0.2;

struct Sheet {
  flow: vec4f, // depth, velocity xz, breaking
  elevation: f32,
}

fn sheetAt(p: vec2f) -> Sheet {
  let size = vec2f(textureDimensions(swash));
  let cell = (p - view.lens.zw) / cellSize;
  let uv = (cell + 0.5) / size;
  let margin = min(cell, size - 1.0 - cell);
  let local = smoothstep(0.0, 10.0, min(margin.x, margin.y));
  let bed = bedHeight(p);
  let still = vec4f(max(0.0, -bed), 0, 0, 0);
  let flow = mix(still, textureSampleLevel(swash, swashSampler, uv, 0), local);
  let base = mix(bed, textureSampleLevel(swashBed, swashSampler, uv, 0).r, local);
  return Sheet(flow, base + flow.x);
}

// The nearest crest can hide both a trough and a rock. Trace the local
// patch even for rays whose still-water intersection lies beyond it.
fn traceSheet(eye: vec3f, ray: vec3f, limit: f32) -> f32 {
  if (eye.y > 1.3 && ray.y >= 0.0) { return -1.0; }
  var near = max(0.0, (eye.y - 1.3) / max(0.00001, -ray.y));
  let end = min(limit, 22.0);
  if (near >= end) { return -1.0; }
  let stepSize = max(0.2, (end - near) / (40.0 + 16.0 * view.sea.w));
  for (var i = 0; i < 80; i++) {
    var far = min(near + stepSize, end);
    let point = eye + ray * far;
    let sheet = sheetAt(point.xz);
    if (sheet.flow.x > 0.001 && point.y <= sheet.elevation) {
      for (var j = 0; j < 8; j++) {
        let mid = (near + far) * 0.5;
        let q = eye + ray * mid;
        let sample = sheetAt(q.xz);
        if (q.y <= sample.elevation && sample.flow.x > 0.001) {
          far = mid;
        } else {
          near = mid;
        }
      }
      return far;
    }
    if (far >= end) { return -1.0; }
    near = far;
  }
  return -1.0;
}

// Reset each short stretch of advection while its weight is zero. Long
// backtraces with a single local velocity would pull the lace into stripes.
fn frothAt(p: vec2f, flow: vec2f, footprint: f32) -> f32 {
  let phase = fract(view.frame.z * 1.6);
  let q = p - flow * ((phase - 0.5) / 1.6);
  let r = p - flow * ((fract(phase + 0.5) - 0.5) / 1.6);
  return mix(detail(q * 10.0, footprint * 10.0),
             detail(r * 10.0 + 31.0, footprint * 10.0),
             smoothstep(0.0, 0.5, abs(phase - 0.5)));
}

// Blend the material before the traced geometry flattens to still water.
// Keep the continuation out of the solver and the ray search.
fn coastBlend(z: f32) -> f32 {
  let along = z - view.lens.w;
  let extent = (f32(textureDimensions(swash).y) - 1.0) * cellSize;
  let band = min(4.6, 0.25 * extent);
  return 1.0 - smoothstep(0.4 * band, band, min(along, extent - along));
}

fn strand(ray: vec3f, point: vec3f, span: vec2f, rock: vec4f) -> vec3f {
  let p = point.xz;
  let footprint = max(span.x, span.y);
  let coast = detail(vec2f(0.42, p.y * 0.057), span.y * 0.057);
  let grain = detail(p * 6.6, 6.6 * footprint);
  let dry = smoothstep(1.0, 3.7, p.x + 0.34 * grain - 1.04 * coast);
  let dunes = detail(p * vec2f(0.72, 0.27), span.x * 0.72 + span.y * 0.27);
  let ground = sand(p, footprint, dry) + vec3f(0.124, 0.10, 0.082) * dunes * dry;
  let bed = select(debris(p, ray, footprint, ground), rock.rgb, rock.w >= 0.0);
  let mirror = vec3f(ray.x, -ray.y, ray.z);
  let reflected = atmosphere(mirror);
  let glancing = pow(1.0 - abs(ray.y), 3.0);
  let wet = (1.0 - dry) * (0.13 + 0.69 * glancing);
  var color = mix(bed, reflected, wet);
  let azimuth = length(normalize(ray.xz + vec2f(0.000001)) - normalize(sun.xz));
  color += gold * wet * exp(-24.0 * azimuth - 9.0 * abs(mirror.y - sun.y));

  let sheet = sheetAt(p);
  let continuation = coastBlend(p.y);
  var depth = sheet.flow.x;
  var breaker = sheet.flow.w;
  var swell = vec2f(0);
  var shore = 0.0;
  if (continuation > 0.0) {
    let t = view.frame.z;
    let along = abs(p.y - view.pose.w);
    let bend = 0.00044 * along * along / (1.0 + 0.0016 * along);
    let wind = view.sea.x / (view.sea.x + 7.0);
    let tide = sin(0.83 * t - 0.47 * p.y + coast * 2.0);
    shore = wind * (3.8 + tide * 1.45) + 1.8 * coast - bend - p.x
          + 0.37 * noise(vec2f(p.y * 1.52, t * 0.4), 1.52 * span.y);
    depth = mix(depth, max(0.0, shore * 0.055), continuation);

    let chop = detail(p * vec2f(1.12, 2.1) - t * vec2f(0.91, 0.74), 1.4 * footprint);
    let broad = detail(p * vec2f(0.46, 0.21) - vec2f(0.41 * t, 0.0), 0.46 * footprint);
    let wave = p.x * 1.48 + broad * 1.48 + chop * 0.32 - t * 1.28 + p.y * 0.10;
    let resolved = 1.0 - smoothstep(0.4, 2.8, footprint);
    let crest = (1.0 - smoothstep(0.07, 0.67, abs(sin(wave * 0.5)))) * resolved;
    swell = vec2f(0.11 * sin(wave) * resolved + 0.29 * chop, 0.22 * broad + 0.32 * chop);
    breaker = mix(breaker, wind * crest * smoothstep(0.5, 2.0, shore), continuation);
  }
  if (depth > 0.001 || (continuation > 0.0 && shore > -0.1)) {
    let velocity = sheet.flow.yz;
    let dx = vec2f(cellSize * 0.5, 0);
    let east = sheetAt(p + dx);
    let west = sheetAt(p - dx);
    let north = sheetAt(p + dx.yx);
    let south = sheetAt(p - dx.yx);
    let slope = vec2f(east.elevation - west.elevation, north.elevation - south.elevation) / cellSize;
    let gradient = vec2f(east.flow.x - west.flow.x, north.flow.x - south.flow.x) / cellSize;
    let froth = frothAt(p, velocity, footprint);
    let ripple = capillaries(p - velocity * 0.09, footprint);
    let rough = 0.084 + min(0.11, 0.041 * length(velocity)) + 0.15 * breaker;
    let tilt = mix(slope, swell, continuation) + rough * ripple;
    let normal = normalize(vec3f(-tilt.x, 1, -tilt.y));
    let bounce = reflect(ray, normal);
    let fresnel = pow(clamp(1.0 + dot(ray, normal), 0.0, 1.0), 4.0);
    let shallows = bed * vec3f(0.82, 0.92, 0.96);
    let deep = vec3f(0.105, 0.184, 0.197) + vec3f(0.05, 0.115, 0.093) * breaker;
    let under = mix(shallows, deep, smoothstep(0.04, 0.38, depth));
    var surface = mix(under, atmosphere(bounce), 0.34 + 0.51 * fresnel);
    surface += vec3f(1.0, 0.85, 0.59) * exp(-125.0 * length(bounce - sun));

    // Approximate distance to the advancing or receding wet/dry contour.
    let contour = (sheet.flow.x - 0.004) / max(0.045, length(gradient));
    let edge = mix(contour, shore, continuation) + 0.057 * froth;
    let blur = min(0.05, footprint);
    let water = smoothstep(-0.006 - blur, 0.006 + blur, edge);
    let rim = 1.0 - smoothstep(0.011, 0.036 + blur, edge);
    let runoff = smoothstep(0.27, 0.85, length(slope)) * smoothstep(0.25, 1.1, length(velocity));
    let lace = froth + 0.32 * ripple.y + noise(p * 95.0, footprint * 95.0) * 0.24;
    let rafts = exp(-3.5 * max(0.0, edge));
    let bubbles = smoothstep(0.32, 0.59, lace + rafts * 0.69 + breaker * 0.86 + runoff * 0.54);
    let foam = max(rim, bubbles) * (1.0 - smoothstep(0.3, 1.5, footprint));
    let white = vec3f(0.84, 0.86, 0.92) + 0.16 * lace + 0.11 * dot(normal, sun);
    surface = mix(surface, white, foam);
    color = mix(color, surface, water);

    // A broad reflection of the sunset surrounds the narrow specular streak.
    // At grazing angles the longer path through haze scatters more blue away.
    let glow = exp(-1.65 * azimuth * azimuth);
    let tint = vec3f(1.0, 0.95, 0.88) - vec3f(0.0, 0.18, 0.22) * glancing;
    color = mix(color, color * tint + vec3f(0.2, 0.014, 0.01), glow * water);
  }
  color *= rockLight(point, footprint);
  let mist = 1.0 - exp(-0.0022 * length(p - vec2f(view.lens.x, view.pose.w)));
  return mix(color, atmosphere(vec3f(ray.x, 0.0, ray.z)) * 0.49, mist);
}

fn cameraEye() -> vec3f {
  var eye = vec3f(view.lens.x, view.pose.zw);
  // Keep the crouched lens above an overtopping crest.
  if (view.sea.z == -1.0) {
    eye.y = max(eye.y, sheetAt(eye.xz).elevation + 0.035);
  }
  return eye;
}

@fragment
fn fragmentMain(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let size = view.frame.xy;
  let pixel = max(view.lens.y / size.y, 0.73 / size.x);
  let uv = (pos.xy - 0.5 * size) * vec2f(pixel, -pixel);
  let yaw = view.pose.x;
  let pitch = view.pose.y;
  let forward = vec3f(sin(yaw), 0.0, cos(yaw));
  let right = vec3f(cos(yaw), 0.0, -sin(yaw));
  let up = vec3f(0.0, 1.0, 0.0);
  let ray = normalize(right * uv.x + forward * (cos(pitch) - uv.y * sin(pitch))
                    + up * (sin(pitch) + uv.y * cos(pitch)));

  // Compute footprints before branching so derivatives see the entire quad.
  let eye = cameraEye();
  let down = bedHeight(ray.xz) - ray.y;
  let toBed = (eye.y - bedHeight(eye.xz)) / max(0.000001, down);
  let toSea = eye.y / max(0.000001, -ray.y);
  let limit = min(toBed, toSea);
  let p = eye.xz + ray.xz * limit;
  let span = max(fwidth(p), vec2f(0.00001));
  var color: vec3f;
  if (view.sea.z > 0.0) {
    if (ray.y < 0.0) {
      color = seaSurface(ray, toSea, pixel);
    } else {
      color = offshoreSky(ray, pixel);
    }
  } else {
    let water = traceSheet(eye, ray, toBed);
    let hit = rockHit(eye, ray, toBed, pixel);
    // A trough may expose sand seaward of the still-water line.
    let fallback = select(limit, toBed, limit < 22.0);
    let distance = select(fallback, water, water >= 0.0);
    let point = eye + distance * ray;
    if (hit.w >= 0.0 && hit.w < distance) {
      color = hit.rgb;
    } else {
      if (water >= 0.0 || down > 0.0 || ray.y < 0.0) {
        let continuation = coastBlend(point.z);
        let zone = mix(vec2f(8.0, 16.0), vec2f(0.6, 7.0), continuation);
        let offshore = smoothstep(zone.x, zone.y, -point.x) * smoothstep(0.0, 0.03, -ray.y);
        if (offshore < 1.0) {
          let width = pixel * distance / max(0.08, abs(ray.y));
          let area = select(span, mix(vec2f(width), span, continuation), water >= 0.0);
          color = strand(ray, point, area, hit);
        }
        if (offshore > 0.0) {
          color = mix(color, seaSurface(ray, toSea, pixel), offshore);
        }
      } else {
        color = skyLight(ray, pixel);
      }
      let distant = smoothstep(21.0, 42.0, distance);
      if (distant > 0.0) {
        color = mix(color, headlands(ray, pixel, color), distant);
      }
    }
  }
  let dither = (hash(vec2i(pos.xy)) - 0.5) / 255.0;
  return vec4f(color + vec3f(dither), 1.0);
}
`;
