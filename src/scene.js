export const sceneWGSL = /* wgsl */ `
const sun = vec3f(0.340719, 0.087156, 0.936117);
const sunlight = vec3f(1.0, 0.53, 0.21);
const up = vec3f(0, 1, 0);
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
    let scattering = molecular * (rayleigh * segment.x) + aerosol * (0.82 * mie * segment.y);
    light += transmittance * scattering;
    columns += segment;
    start = end;
  }
  let diffuse = vec3f(0.13, 0.21, 0.34) * (1.0 - exp(-opticalDepth(columns)));
  let haze = mix(0.45, 1.0, smoothstep(0.0, 0.15, mu));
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
  let halo = 0.85 / (1.0 + 1800.0 * angle * angle);
  // Thin streaks of sunlit ice high above the marine layer.
  let p = ray.xz * vec2f(1.3, 4.8) / (0.14 + ray.y) + offset;
  let w = pixel * 5.0 / ((0.14 + ray.y) * (0.14 + ray.y));
  let streak = field(p, w).x + 0.48 * field(p * 2.7, w * 2.7).x
             + 0.23 * field(p * 7.3, w * 7.3).x + 0.13 * field(p * 17.0, w * 17.0).x;
  let veil = smoothstep(0.15, 0.64, streak) * smoothstep(0.06, 0.34, ray.y);
  return air + vec3f(0.12, 0.085, 0.055) * veil + sunlight * (halo + 160.0 * disc);
}

fn fresnel(cosine: f32) -> f32 {
  let c = clamp(cosine, 0.0, 1.0);
  let t = sqrt(1.333 * 1.333 - 1.0 + c * c);
  let rs = (c - t) / (c + t);
  let rp = (1.777 * c - t) / (1.777 * c + t);
  return 0.5 * (rs * rs + rp * rp);
}

fn reflection(ray: vec3f, normal: vec3f, roughness: f32, quality: f32) -> vec3f {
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
  return visible * (environment * fresnel(viewCos + roughness) + sunlight * glitter);
}

fn sand(ray: vec3f, p: vec2f, wet: f32, width: f32, footprint: f32, quality: f32) -> vec3f {
  let drift = field(p * 1.9, footprint * 1.9);
  let meander = field(p * 5.0, footprint * 5.0);
  let ripple = 2.0 * pi * (p.x * 7.8 + p.y * 0.85 + drift.x * 1.5 + meander.x * 0.4);
  let ridges = (sin(ripple) - 0.34 * sin(2.0 * ripple)) * (1.0 - smoothstep(0.018, 0.067, footprint));
  let grains = field(p * 220.0, 150.0 * width);
  let flecks = field(p * 64.0, footprint * 52.0);
  let dry = 1.0 - wet;
  let slopes = vec2f(0.046 * dry, 0.0) + (drift.yz * 0.064 + meander.yz * 0.038
             + vec2f(0.13, 0.02) * ridges + grains.yz * 0.12) * (0.10 + dry);
  let n = normalize(vec3f(slopes.x, 1, slopes.y));
  let diffuse = vec3f(0.24, 0.28, 0.37) + 4.0 * sunlight * max(dot(n, sun), 0.0);
  let albedo = mix(vec3f(0.35, 0.24, 0.15), vec3f(0.105, 0.069, 0.046), wet);
  let texture = 1.0 + drift.x * 0.23 + meander.x * 0.18 + flecks.x * 0.44 + grains.x * 0.86;
  var color = albedo * diffuse * texture;
  if (wet > 0.0) {
    color += wet * wet * reflection(ray, n, 0.034 + 0.14 * dry, quality);
  }
  return color;
}

fn swell(p: vec2f, ray: vec3f, width: f32, k: vec2f, time: f32) -> vec2f {
  let frequency = length(k);
  let projected = dot(k, ray.xz) / min(ray.y, -0.001);
  let phaseWidth = width * sqrt(dot(k,k) + projected * projected);
  let phase = dot(k, p) + time * sqrt(9.81 * frequency);
  let band = 1.0 - smoothstep(0.7, 3.1, phaseWidth);
  return band * (cos(phase) + 0.16 * cos(2.0 * phase)) * k / frequency;
}

fn sea(ray: vec3f, p: vec2f, time: f32, edge: f32, width: f32, footprint: f32, quality: f32) -> vec3f {
  let current = vec2f(0.12, 0.044) * time;
  let chop = field(p * 1.4 + current, footprint * 1.4);
  let q = p + 0.14 * chop.x;
  var slopes = 0.055 * swell(q, ray, width, vec2f(2.68, 1.75), time)
             + 0.047 * swell(q, ray, width, vec2f(1.75, 5.68), time)
             + 0.035 * swell(q, ray, width, vec2f(6.26, -3.29), time)
             + 0.026 * swell(q, ray, width, vec2f(4.15, 14.08), time);
  let turn = mat2x2f(0.8, 0.6, -0.6, 0.8);
  slopes += 0.082 * chop.yz
          + 0.095 * field(q * 5.2 + current * 2.4, footprint * 5.2).yz
          + 0.082 * field(turn * q * 13.5 + current * 3.2, footprint * 13.5).yz
          + 0.067 * field(q * 33.0 + current * 4.0, footprint * 33.0).yz;
  if (quality > 0.0) {
    slopes += 0.042 * field(turn * q * 79.0 + current * 4.8, footprint * 79.0).yz;
  }
  let depth = smoothstep(-0.15, 2.8, edge);
  let n = normalize(vec3f(slopes.x * depth, 1.0, slopes.y * depth));
  let roughness = 0.042 + 0.085 * smoothstep(0.01, 0.42, footprint);
  let water = vec3f(0.009, 0.026, 0.035) * (1.0 + 1.6 * n.z);
  let bottom = vec3f(0.057, 0.027, 0.012) * (1.0 + 0.72 * chop.x);
  let body = mix(bottom, water, depth);
  return body + reflection(ray, n, roughness, quality) * mix(0.9, 0.56, depth);
}

fn radiance(ray: vec3f, eye: vec3f, time: f32, seed: f32, quality: f32, pixel: f32) -> vec3f {
  let offset = seed * vec2f(31.7, 73.1);
  // The strand rises inland from the flat, water-covered part of the beach.
  let incidence = max(-ray.y, -ray.y - 0.046 * ray.x);
  if (incidence <= 0.0) { return sky(ray, quality, pixel, offset); }

  let distanceM = eye.y / max(incidence, 0.00001);
  let hit = eye.xz + ray.xz * min(distanceM, 2000.0);
  let p = hit + offset;
  let width = distanceM * pixel;
  let footprint = width / max(incidence, 0.001);
  let tide = 0.58 + 0.21 * sin(p.y * 0.83 + time * 0.49) + 0.094 * sin(p.y * 2.5 - time * 0.28);
  let coast = field(p * vec2f(1.2, 3.0), footprint * 2.6).x;
  let lace = field(p * 24.0, footprint * 24.0).x;
  let edge = hit.x - tide - 0.24 * coast - 0.068 * lace;
  let aa = max(0.002, width * (1.0 + abs(ray.x) / max(incidence, 0.001)));
  let cover = smoothstep(-aa, aa, edge);
  var color = vec3f(0);
  if (cover < 1.0) {
    let strand = hit.x + 0.19 * sin(0.72 * p.y) + 0.21 * coast + 0.035 * lace;
    let wet = smoothstep(-1.44, -0.53, strand);
    color = sand(ray, p, wet, width, footprint, quality);
  }
  if (cover > 0.0) {
    color = mix(color, sea(ray, p, time, edge, width, footprint, quality), cover);
  }
  if (abs(edge) < 0.65) {
    let bubbles = field(p * 118.0, width * 118.0).x;
    let rim = (1.0 - smoothstep(0.004, 0.036 + aa, abs(edge - 0.014))) * 0.035 / (0.035 + aa);
    let rafts = smoothstep(0.14, 0.52, lace + bubbles * 0.7) * smoothstep(0.0, 0.04, edge)
              * (1.0 - smoothstep(0.04, 0.65, edge));
    let foam = clamp((rim + rafts) * (0.76 + bubbles), 0.0, 1.0);
    color = mix(color, vec3f(0.51, 0.38, 0.26), foam);
  }
  let mist = 1.0 - exp(-distanceM * 0.0013);
  let glow = pow(max(0.0, dot(ray, sun)), 14.0);
  return mix(color, vec3f(0.105, 0.116, 0.13) + sunlight * 0.27 * glow, mist);
}
`;
