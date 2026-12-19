import { contactScale } from "./objects.js";
import { bedWGSL } from "./shore.js";

// The last boulder's shadow reaches past -35 m along the sun axis.
export const shadowDepth = {
  sun: [0.340719, 0.087156, 0.936117],
  near: 50,
  far: -50,
};

export const sceneWGSL = /* wgsl */ `
const sun = vec3f(${shadowDepth.sun});
const shadowNear = ${shadowDepth.near}.0;
const shadowSpan = shadowNear - (${shadowDepth.far}.0);
const sunlight = vec3f(1.0, 0.48, 0.205);
const pi = 3.14159265;

// Scattering coefficients in inverse km, density scale heights in km.
const molecular = vec3f(0.0058, 0.0135, 0.031);
const aerosol = vec3f(0.012);
const scaleHeights = vec2f(8.0, 1.3);
const radius = 6371.0;

fn opticalDepth(columns: vec2f) -> vec3f {
  return molecular * columns.x + aerosol * columns.y;
}

fn atmosphere(ray: vec3f, steps: i32) -> vec3f {
  let mu = max(ray.y, 0.0);
  let cosine = min(dot(ray, sun), 1.0);
  let rayleigh = (3.0 / (16.0 * pi)) * (1.0 + cosine * cosine);
  let g = 0.81;
  let mie = (1.0 - g * g) / (4.0 * pi * pow(1.0 + g * g - 2.0 * g * cosine, 1.5));

  // Intersect the 60 km shell. Quadratic spacing resolves the dense lower air.
  let vertical = radius * mu;
  let limit = 60.0 * (2.0 * radius + 60.0);
  let lengthKm = limit / (sqrt(vertical * vertical + limit) + vertical);
  var columns = vec2f(0);
  var light = vec3f(0);
  var start = 0.0;
  for (var i = 1; i <= steps; i++) {
    let t = f32(i) / f32(steps);
    let end = lengthKm * t * t;
    let d = 0.5 * (start + end);
    let height = d * (mu + 0.5 * d * (1.0 - mu * mu) / radius);
    let density = exp(-height / scaleHeights);
    let segment = (end - start) * density;
    // The sun climbs relative to the local horizon along this curved path.
    let solarMu = max(0.0, sun.y + d * (cosine - mu * sun.y) / radius);
    let solarColumns = density * scaleHeights / sqrt(solarMu * solarMu + 1.6 * scaleHeights / radius);
    let transmittance = exp(-opticalDepth(columns + 0.5 * segment + solarColumns));
    let scattering = molecular * (rayleigh * segment.x) + aerosol * (0.39 * mie * segment.y);
    light += transmittance * scattering;
    columns += segment;
    start = end;
  }
  let diffuse = vec3f(0.13, 0.21, 0.34) * (1.0 - exp(-opticalDepth(columns)));
  // A low marine layer extinguishes the direct glow close to the horizon.
  let marine = mix(vec3f(0.09, 0.064, 0.105), vec3f(0.62, 0.255, 0.225), smoothstep(0.0, 0.09, mu));
  let haze = mix(marine, vec3f(0.57, 0.72, 0.87), smoothstep(0.09, 0.37, mu));
  return (light * vec3f(19.0, 17.5, 16.0) + diffuse) * haze;
}

fn lattice(cell: vec2i) -> f32 {
  let p = bitcast<vec2u>(cell);
  var h = p.x * 0x9e3779b1u + p.y * 0x85ebca77u;
  h = (h ^ (h >> 16u)) * 0x7feb352du;
  h = (h ^ (h >> 15u)) * 0x846ca68bu;
  return f32(h ^ (h >> 16u)) * (1.0 / 4294967296.0) - 0.5;
}

// Return value and analytic gradient, fading frequencies outside a pixel.
fn field(p: vec2f, footprint: f32) -> vec3f {
  if (footprint >= 1.0) { return vec3f(0); }
  let cell = vec2i(floor(p));
  let a = lattice(cell);
  let b = lattice(cell + vec2i(1, 0));
  let c = lattice(cell + vec2i(0, 1));
  let d = lattice(cell + vec2i(1, 1));
  let f = fract(p);
  let s = f * f * (3.0 - 2.0 * f);
  let delta = vec2f(b, c) - a;
  let crossTerm = a - b - c + d;
  let value = a + dot(s, delta) + crossTerm * s.x * s.y;
  let slope = 6.0 * f * (1.0 - f) * (delta + crossTerm * s.yx);
  return vec3f(value, slope) * (1.0 - smoothstep(0.28, 1.0, footprint));
}

fn sky(ray: vec3f, quality: f32, pixel: f32, offset: vec2f) -> vec3f {
  let air = atmosphere(ray, 10 + 3 * i32(quality));
  let angle = length(ray - sun);
  let disc = 1.0 - smoothstep(0.00465 - 0.5 * pixel, 0.00465 + 0.5 * pixel, angle);
  let halo = 3.8 / (1.0 + 3200.0 * angle * angle);
  // Thin streaks of sunlit ice high above the marine layer.
  let p = ray.xz * vec2f(1.3, 4.8) / (0.14 + ray.y) + offset;
  let w = pixel * 5.0 / ((0.14 + ray.y) * (0.14 + ray.y));
  let streak = field(p, w).x + 0.48 * field(p * 2.7, w * 2.7).x
             + 0.23 * field(p * 7.3, w * 7.3).x + 0.13 * field(p * 17.0, w * 17.0).x;
  let veil = smoothstep(0.15, 0.64, streak) * smoothstep(0.06, 0.34, ray.y);
  let amber = mix(vec3f(1.0, 0.81, 0.64), vec3f(1.0), smoothstep(0.07, 0.34, angle));
  return air * amber + vec3f(0.12, 0.085, 0.055) * veil
       + vec3f(1.0, 0.32, 0.045) * halo + sunlight * 160.0 * disc;
}

fn fresnel(cosine: f32) -> f32 {
  let c = clamp(cosine, 0.0, 1.0);
  let t = sqrt(1.333 * 1.333 - 1.0 + c * c);
  let rs = (c - t) / (c + t);
  let rp = (1.777 * c - t) / (1.777 * c + t);
  return 0.5 * (rs * rs + rp * rp);
}

@group(0) @binding(1) var shadows: texture_depth_2d;
@group(0) @binding(2) var compare: sampler_comparison;
@group(0) @binding(3) var contacts: texture_2d<f32>;
@group(0) @binding(4) var linear: sampler;

fn lightSpace(p: vec3f) -> vec3f {
  let right = normalize(vec3f(sun.z, 0, -sun.x));
  let up = cross(sun, right);
  return vec3f(dot(p, right) / 16.0, (dot(p, up) + 0.5) / 4.0, (shadowNear - dot(p, sun)) / shadowSpan);
}

@vertex fn shadowVertex(@location(0) p: vec3f) -> @builtin(position) vec4f {
  return vec4f(lightSpace(p), 1);
}

fn visibility(p: vec3f, normal: vec3f, quality: f32) -> f32 {
  let size = vec2f(textureDimensions(shadows));
  let q = lightSpace(p + normal * (9.0 / size.y));
  let uv = q.xy * vec2f(0.5, -0.5) + 0.5;
  if (any(abs(q.xy) >= vec2f(0.99)) || q.z >= 1.0 || q.z <= 0.0) { return 1.0; }

  // Estimate blocker distance across the solar disc, then filter over its projected radius.
  let scale = 1.0 / vec2f(32.0, 8.0);
  var gap = 0.0;
  var hits = 0.0;
  for (var i = 0; i < 5; i++) {
    let delta = vec2f(f32(i % 2 * 2 - 1), f32(i / 2 * 2 - 1));
    let offset = select(delta * 0.022, vec2f(0), i == 4);
    let blocker = textureLoad(shadows, vec2i((uv + offset * scale) * size), 0);
    if (blocker < q.z) {
      gap += shadowSpan * (q.z - blocker);
      hits += 1.0;
    }
  }
  if (hits == 0.0) { return 1.0; }
  let penumbra = min(0.081, 0.006 * gap / hits);
  let count = 5 + 4 * i32(quality);
  var samplePoint = vec2f(0.86, 0.51);
  var light = 0.0;
  for (var i = 0; i < count; i++) {
    let offset = samplePoint * sqrt((f32(i) + 0.25) / f32(count)) * penumbra;
    light += textureSampleCompareLevel(shadows, compare, uv + offset * scale, q.z);
    samplePoint = mat2x2f(-0.737, 0.675, -0.675, -0.737) * samplePoint;
  }
  return light / f32(count);
}

fn reflection(ray: vec3f, normal: vec3f, roughness: f32, quality: f32, light: f32) -> vec3f {
  let reflected = reflect(ray, normal);
  let viewCos = max(0.0, -dot(normal, ray));
  let visible = smoothstep(-0.04, 0.09, reflected.y);
  let skyRay = normalize(vec3f(reflected.x, max(0.09, reflected.y), reflected.z));
  let environment = atmosphere(skyRay, 5 + i32(quality));

  // Beckmann slope distribution. Broaden unresolved glints to conserve energy.
  let halfVector = normalize(sun - ray);
  let slope = cross(normal, halfVector);
  let variance = roughness * roughness;
  let alignment = exp(-dot(slope, slope) / variance);
  let specular = alignment * 0.012 / (variance * (0.18 + viewCos));
  let glitter = 22.0 * specular / (22.0 + specular);
  return visible * (environment * fresnel(viewCos + roughness) + sunlight * glitter * light);
}

${bedWGSL}

// From the walking line the visible surface offshore is the wash at y = 0.
// Refine inland against the banks, fading to the plane at the hazy horizon.
fn shoreDistance(eye: vec3f, ray: vec3f) -> f32 {
  let incidence = -ray.y - grade * min(0.0, ray.x);
  if (incidence <= 0.0) { return 1e9; }
  let plane = eye.y / max(incidence, 0.00001);
  if (ray.x >= 0.0 || plane >= 60.0) { return plane; }
  // Keep Newton steps between the extrema of the banks at grazing angles.
  let reach = bankHeight / incidence;
  var lower = plane - reach;
  var upper = plane + reach;
  var t = plane;
  for (var i = 0; i < 5; i++) {
    let hit = eye + t * ray;
    let surface = bed(hit.xz);
    let gap = hit.y - surface.x;
    if (abs(gap) < 0.0001) { break; }
    if (gap > 0.0) { lower = t; } else { upper = t; }
    let approach = dot(surface.yz, ray.xz) - ray.y;
    let step = t + gap / max(approach, 0.001);
    t = select(0.5 * (lower + upper), step, step >= lower && step <= upper);
  }
  return mix(t, plane, smoothstep(32.0, 60.0, plane));
}

fn sand(ray: vec3f, hit: vec2f, p: vec2f, wet: f32, width: f32, footprint: f32, quality: f32, light: f32) -> vec3f {
  let dry = 1.0 - wet;
  let wind = field(p * vec2f(0.66, 0.41), footprint * 0.6);
  let drift = field(p * 1.9, footprint * 1.9);
  let meander = field(p * 5.0, footprint * 5.0);
  let small = field(p * 13.0, footprint * 13.0);
  let pocket = field(p * vec2f(1.25, 0.82) + 7.1, footprint * 1.25).x;

  // Interference between neighbouring wind directions splits and ends crests.
  // Shape the lee face after blending so it disappears where the waves cancel.
  let k = vec2f(39.0, 6.2);
  let l = vec2f(30.5, 2.1);
  let bend = 4.6 * drift.x + 1.6 * meander.x + 0.38 * small.x;
  let phase = vec2f(dot(p, k), dot(p, l)) + bend + vec2f(10.0, -12.0) * wind.x;
  let blend = smoothstep(-0.42, 0.42, pocket + 0.28 * meander.x);
  let weights = vec2f(1.0 - blend, blend);
  let wave = dot(weights, sin(phase));
  let crest = dot(weights, cos(phase));
  let gradient = mix(k, l, blend) + mix(10.0, -12.0, blend) * vec2f(0.66, 0.41) * wind.yz
               + 8.74 * drift.yz + 8.0 * meander.yz + 4.94 * small.yz;
  // Integrate over the long axis of a grazing pixel even along a crest.
  let span = 30.0 * footprint;
  let ridge = (wave * exp(-0.56 * span * span)
             + 0.51 * (crest * crest - wave * wave) * exp(-2.24 * span * span))
             * (0.0023 + 0.0027 * smoothstep(-0.35, 0.25, wind.x + 0.63 * drift.x));

  let turn = mat2x2f(0.8, 0.6, -0.6, 0.8);
  let grainWidth = mix(width, footprint, 0.13);
  let clumps = field(turn * p * 46.0, grainWidth * 46.0);
  let coarse = field(p * 127.0, grainWidth * 127.0);
  let fine = field(turn * p * 317.0, grainWidth * 317.0);
  let dust = field(p * 810.0, grainWidth * 810.0);
  let grit = 0.55 * clumps.x + 0.87 * coarse.x + 1.18 * fine.x + 1.34 * dust.x;
  let grains = coarse.yz + dust.yz + transpose(turn) * (fine.yz + 0.6 * clumps.yz);
  let relief = ridge * gradient + 0.031 * drift.yz + 0.036 * meander.yz
             + 0.033 * small.yz + 0.098 * grains;
  // As the smaller wind detail disappears, retain irregular, broad variations
  // in the dry sand instead of leaving the crossing bank waves in isolation.
  let driftMap = field(hit * 0.12, footprint * 0.12);
  let dune = field(turn * hit * 0.29 + 0.36 * driftMap.yz, footprint * 0.36);
  let distant = vec2f(-grade, 0) + 0.034 * transpose(turn) * dune.yz + 0.017 * driftMap.yz;
  let banks = mix(filteredBed(hit, footprint).yz, distant, dry * smoothstep(0.035, 0.56, footprint));
  let slopes = -banks + (0.09 + 0.91 * dry) * relief;
  let n = normalize(vec3f(slopes.x, 1, slopes.y));
  let diffuse = vec3f(0.23, 0.27, 0.35) + 4.0 * light * sunlight * max(dot(n, sun), 0.0);
  let albedo = mix(vec3f(0.34, 0.236, 0.138), vec3f(0.105, 0.069, 0.046), wet);
  let texture = 1.0 + wind.x * 0.29 + drift.x * 0.24 + meander.x * 0.18 + 0.16 * small.x + 0.91 * grit;
  var color = albedo * diffuse * max(0.1, texture);
  if (wet > 0.0) {
    color += wet * wet * reflection(ray, n, 0.034 + 0.14 * dry, quality, light);
  }
  return color;
}

fn swell(p: vec2f, ray: vec3f, width: f32, k: vec2f, time: f32) -> vec2f {
  let frequency = length(k);
  let projected = dot(k, ray.xz);
  // Integrate a spread of wave directions even when a crest points at the eye.
  let phaseWidth = width * sqrt(dot(k,k) + (projected * projected + 0.24 * dot(k,k)) / max(0.000001, ray.y * ray.y));
  let phase = dot(k, p) + time * sqrt(9.81 * frequency);
  let band = 1.0 - smoothstep(0.7, 3.1, phaseWidth);
  return band * (cos(phase) + 0.16 * cos(2.0 * phase)) * k / frequency;
}

fn sea(ray: vec3f, p: vec2f, time: f32, edge: f32, width: f32, footprint: f32, pixel: f32, quality: f32, light: f32) -> vec3f {
  let current = vec2f(0.12, 0.044) * time;
  let swellGroup = field(p * vec2f(0.12, 0.19) + current, footprint * 0.17);
  let drift = field(p * vec2f(0.38, 0.68) + current, footprint * 0.56);
  let chop = field(p * 1.4 + current, footprint * 1.4);
  let q = p + vec2f(0.92, 0.64) * swellGroup.x + 0.42 * drift.x + 0.15 * chop.x;
  var slopes = 0.055 * swell(q, ray, width, vec2f(2.68, 1.75), time)
             + 0.047 * swell(q, ray, width, vec2f(1.75, 5.68), time)
             + 0.035 * swell(q, ray, width, vec2f(6.26, -3.29), time)
             + 0.026 * swell(q, ray, width, vec2f(4.15, 14.08), time);
  let turn = mat2x2f(0.8, 0.6, -0.6, 0.8);
  slopes = slopes * (0.81 + 0.58 * drift.x) + 0.047 * swellGroup.yz + 0.072 * drift.yz
          + 0.094 * chop.yz
          + 0.095 * field(q * 5.2 + current * 2.4, footprint * 5.2).yz
          + 0.082 * field(turn * q * 13.5 + current * 3.2, footprint * 13.5).yz
          + 0.067 * field(q * 33.0 + current * 4.0, footprint * 33.0).yz;
  if (quality > 0.0) {
    slopes += 0.042 * field(turn * q * 79.0 + current * 4.8, footprint * 79.0).yz;
  }
  // Below the geometric resolution limit, vary the distribution of reflecting
  // facets in angular space. Compress it radially for foreshortened wavelets.
  let scale = 1.0 / (1.0 - 2.8 * ray.y);
  let projected = ray.xz * scale;
  let driftRate = current * 1.8 + 0.22 * drift.x;
  let coarse = field(projected * 112.0 + driftRate, 285.0 * pixel * scale * scale);
  let fine = field(projected * 264.0 + driftRate * 1.6, 560.0 * pixel * scale * scale);
  let ripples = 0.084 * coarse.yz + 0.067 * fine.yz;
  slopes += ripples * smoothstep(0.006, 0.11, footprint);
  let depth = smoothstep(-0.15, 2.8, edge);
  let n = normalize(vec3f(slopes.x * depth, 1.0, slopes.y * depth));
  let roughness = 0.042 + 0.059 * smoothstep(0.01, 0.42, footprint);
  let water = vec3f(0.009, 0.026, 0.035) * (1.0 + 1.6 * n.z);
  let bottom = vec3f(0.057, 0.027, 0.012) * (1.0 + 0.72 * chop.x);
  let body = mix(bottom, water, depth);
  let reflected = reflection(ray, n, roughness, quality, light);
  let brokenLight = 1.0 + depth * (0.52 * fine.x + 0.33 * coarse.x);
  return body * mix(0.52, 1.0, light) + reflected * brokenLight * mix(0.94, 0.41, depth);
}

fn radiance(ray: vec3f, eye: vec3f, distanceM: f32, time: f32, seed: f32, quality: f32, pixel: f32) -> vec3f {
  let offset = seed * vec2f(31.7, 73.1);
  if (distanceM >= 1e9) { return sky(ray, quality, pixel, offset); }

  let incidence = eye.y / distanceM;
  let hit = eye.xz + ray.xz * min(distanceM, 2000.0);
  let p = hit + offset;
  let width = distanceM * pixel;
  let footprint = width / max(incidence, 0.001);
  let bend = field(p * vec2f(0.064, 0.18) + vec2f(0.0, time * 0.062), footprint * 0.18).x;
  let wash = field(p * vec2f(0.27, 0.63) - vec2f(time * 0.12, 0.0), footprint * 0.6).x;
  let tide = 0.54 + 0.81 * bend + 0.63 * wash + 0.115 * sin(0.49 * time);
  let coast = field(p * vec2f(1.2, 3.0), footprint * 2.6).x;
  let lace = field(p * 24.0, footprint * 24.0).x;
  let edge = hit.x - tide - 0.29 * coast - 0.081 * lace;
  let aa = max(0.002, width * (1.0 + abs(ray.x) / max(incidence, 0.001)));
  let cover = smoothstep(-aa, aa, edge);
  let light = visibility(eye + ray * distanceM, vec3f(0, 1, 0), quality);
  let uv = 0.5 + (hit - vec2f(0, 8)) * ${contactScale}.0 / vec2f(textureDimensions(contacts));
  let border = min(uv, 1.0 - uv);
  let contact = textureSampleLevel(contacts, linear, uv, 0).r * smoothstep(0.0, 0.012, min(border.x, border.y));
  var color = vec3f(0);
  if (cover < 1.0) {
    let strand = hit.x - 0.84 * bend - 0.41 * wash + 0.21 * coast + 0.035 * lace;
    let wet = smoothstep(-1.44 - aa, -0.53 + aa, strand);
    color = sand(ray, hit, p, wet, width, footprint, quality, light);
  }
  if (cover > 0.0) {
    color = mix(color, sea(ray, p, time, edge, width, footprint, pixel, quality, light), cover);
  }
  if (abs(edge) < 0.65) {
    let bubbles = field(p * 118.0, width * 118.0).x;
    let rim = (1.0 - smoothstep(0.004, 0.036 + aa, abs(edge - 0.014))) * 0.035 / (0.035 + aa);
    let rafts = smoothstep(0.14, 0.52, lace + bubbles * 0.7) * smoothstep(0.0, 0.04, edge)
              * (1.0 - smoothstep(0.04, 0.65, edge));
    let fringe = smoothstep(-0.28, 0.19, lace + coast + 0.34 * wash);
    let foam = clamp((rim * (0.22 + fringe) + rafts) * (0.69 + bubbles), 0.0, 1.0);
    color = mix(color, vec3f(0.51, 0.38, 0.26) * mix(0.48, 1.0, light), foam);
  }
  return aerial(color * (1.0 - 0.92 * contact), ray, distanceM, hit, quality);
}

fn aerial(color: vec3f, ray: vec3f, distanceM: f32, hit: vec2f, quality: f32) -> vec3f {
  let spread = 0.13 * max(0.0, distanceM - 12.0);
  let land = 1.0 - smoothstep(-1.5 - spread, spread, hit.x);
  let mist = 1.0 - exp(-distanceM * mix(0.0035, 0.021, land));
  let glow = pow(max(0.0, dot(ray, sun)), 14.0);
  var haze = vec3f(0.034, 0.037, 0.045) + vec3f(0.115, 0.044, 0.015) * glow;
  if (land > 0.0 && distanceM > 32.0) {
    let horizon = normalize(vec3f(ray.x, -grade * ray.x, ray.z));
    haze = mix(haze, atmosphere(horizon, 10 + 3 * i32(quality)), land * smoothstep(32.0, 180.0, distanceM));
  }
  return mix(color, haze, mist);
}

// A solid field keeps mineral grains round on steep and overhanging faces.
// Interpolate two hashed lattice layers with their horizontal derivatives.
fn mineral(p: vec3f, width: f32) -> vec4f {
  if (width >= 1.0) { return vec4f(0); }
  let offset = vec2f(19, 47);
  let uv = p.xy + floor(p.z) * offset;
  let a = field(uv, width);
  let b = field(uv + offset, width);
  let z = fract(p.z);
  return vec4f(mix(a, b, z * z * (3.0 - 2.0 * z)), (b.x - a.x) * 6.0 * z * (1.0 - z));
}

fn objectColor(p: vec3f, normal: vec3f, color: vec3f, kind: f32, eye: vec3f, pixel: f32, quality: f32) -> vec3f {
  let distanceM = distance(p, eye);
  let ray = (p - eye) / distanceM;
  let width = pixel * distanceM * inverseSqrt(max(0.12, abs(dot(ray, normal))));
  let seam = mineral(p * 6.3, width * 6.3);
  let cracks = mineral(p * 24.0, width * 24.0);
  let chip = mineral(p * 74.0, width * 74.0);
  let grit = mineral(p * 202.0, width * 202.0);
  let grain = mineral(p * 527.0, width * 527.0);
  let flecks = 0.74 * chip.x + 1.18 * grit.x + 1.35 * grain.x;
  let slope = 0.63 * cracks.yzw + chip.yzw + grit.yzw + grain.yzw;
  let tangent = slope - normal * dot(normal, slope);
  let n = normalize(normal + tangent * select(0.095, 0.21, kind < 0.5));
  let tide = p.y + 0.082 * seam.x + 0.04 * cracks.x + 0.023 * chip.x + 0.009 * grit.x;
  let exposure = smoothstep(-2.4, -0.2, p.x);
  var wet = exposure * (1.0 - smoothstep(0.12, 0.25, tide));
  var albedo = color * color;
  if (kind < 0.5) {
    // Long hanging weed, broken into fine filaments along the edge of each patch.
    let strand = mineral(p * vec3f(154, 22, 154) + 1.4 * cracks.x, width * 147.0);
    let growth = seam.x + 0.69 * cracks.x + 0.46 * strand.x + 0.31 * chip.x;
    let weed = exposure * smoothstep(-0.06, 0.15, growth) * (1.0 - smoothstep(0.072, 0.205, tide));
    let stone = max(vec3f(0.027), 1.68 * albedo + vec3f(0.067, 0.056, 0.049) + seam.x * 0.11);
    albedo = mix(stone, vec3f(0.058, 0.071, 0.016) * (1.0 + 1.25 * strand.x), weed);
    albedo *= 1.0 - 0.67 * wet;
    wet = max(wet, weed);
  } else if (kind < 2.5) {
    wet = 0.67 * smoothstep(-1.36, -0.3, p.x);
  }
  let texture = max(0.17, 1.0 + 0.52 * cracks.x + 1.02 * flecks);
  let light = visibility(p, normal, quality);
  let skyLight = vec3f(0.245, 0.274, 0.335) * (0.63 + 0.37 * n.y);
  let direct = 3.4 * sunlight * light * max(0.0, dot(n, sun));
  let aboveBed = p.y - max(0.0, bed(p.xz).x);
  let occlusion = mix(0.37, 1.0, smoothstep(0.0, select(0.012, 0.087, kind < 0.5), aboveBed));
  var result = albedo * texture * (skyLight + direct);
  if (wet > 0.0) {
    result += wet * reflection(ray, n, 0.092 + 0.081 * (1.0 - wet), quality, light);
  }
  return aerial(result * occlusion, ray, distanceM, p.xz, quality);
}
`;
