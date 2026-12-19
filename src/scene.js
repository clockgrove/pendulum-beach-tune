export const sceneWGSL = /* wgsl */ `
const sun = vec3f(0.340719, 0.087156, 0.936117);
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
  let banks = field(p * vec2f(0.19, 0.12), footprint * 0.14);
  let wind = field(p * vec2f(0.66, 0.41), footprint * 0.5);
  let ripple = vec2f(p.x + 0.095 * p.y + 0.28 * wind.x + 0.13 * drift.x + 0.042 * meander.x, p.y);
  let ridge = field(ripple * vec2f(14.5, 2.8), 8.0 * footprint);
  let ridges = ridge.y * (0.75 + 0.47 * wind.x) + 0.39 * field(p * 21.5, 17.0 * footprint).z;
  let grains = field(p * 220.0, 150.0 * width);
  let flecks = field(p * 64.0, footprint * 34.0);
  let grit = field(p * 34.0, 21.0 * width + 5.0 * footprint).x
           + field(p * 9.2, 6.0 * width + 1.35 * footprint).x;
  let dry = 1.0 - wet;
  let slopes = vec2f(0.029 * dry, 0.0) + (banks.yz * 0.058 + wind.yz * 0.066
             + drift.yz * 0.068 + meander.yz * 0.056 + vec2f(0.16, 0.04) * ridges
             + grains.yz * 0.12) * (0.105 + dry);
  let n = normalize(vec3f(slopes.x, 1, slopes.y));
  let diffuse = vec3f(0.24, 0.28, 0.37) + 4.0 * sunlight * max(dot(n, sun), 0.0);
  let albedo = mix(vec3f(0.35, 0.24, 0.15), vec3f(0.105, 0.069, 0.046), wet);
  let texture = 1.0 + banks.x * 0.33 + wind.x * 0.29 + drift.x * 0.24
              + meander.x * 0.18 + flecks.x * 0.48 + grains.x * 0.85 + 0.36 * grit;
  var color = albedo * diffuse * max(0.1, texture);
  if (wet > 0.0) {
    color += wet * wet * reflection(ray, n, 0.034 + 0.14 * dry, quality);
  }
  return color;
}

override skipSea: bool = false;

// Four deep-water waves in wind coordinates. A small second harmonic
// sharpens their crests while keeping the troughs round.
struct Waves {
  kx: vec4f,
  kz: vec4f,
  amplitude: vec4f,
  phase: vec4f,
}

fn waves(p: vec2f, time: f32, footprint: f32, k: vec4f, angle: vec4f, amplitude: vec4f) -> Waves {
  let kx = k * cos(angle);
  let kz = k * sin(angle);
  let phase = kx * p.x + kz * p.y - time * sqrt(9.81 * k);
  let band = 1.0 - smoothstep(vec4f(0.65), vec4f(2.8), footprint * k);
  return Waves(kx, kz, amplitude * band, phase);
}

fn heightAt(w: Waves, phase: vec4f) -> f32 {
  let c = cos(phase);
  return dot(w.amplitude, c + 0.12 * (2.0 * c * c - 1.0));
}

fn gradientAt(w: Waves, phase: vec4f) -> vec2f {
  let d = -w.amplitude * sin(phase) * (1.0 + 0.48 * cos(phase));
  return vec2f(dot(w.kx, d), dot(w.kz, d));
}

// March from the highest possible crest to the lowest trough. Bracket
// the first crossing so nearer crests can hide the surface behind them.
fn waveHit(a: Waves, b: Waves, ray: vec2f, extent: f32) -> f32 {
  if (extent <= 0.0 || dot(ray, ray) == 0.0) { return 0.0; }
  let da = a.kx * ray.x + a.kz * ray.y;
  let db = b.kx * ray.x + b.kz * ray.y;
  let steps = clamp(ceil(2.5 * extent * length(ray)), 3.0, 24.0);
  var near = extent;
  var far = -extent;
  var above = extent - heightAt(a, a.phase - da * extent) - heightAt(b, b.phase - db * extent);
  var below = 0.0;
  for (var i = 1; i <= 24; i++) {
    far = extent * (1.0 - 2.0 * f32(i) / steps);
    below = far - heightAt(a, a.phase - da * far) - heightAt(b, b.phase - db * far);
    if (below <= 0.0 || f32(i) >= steps) { break; }
    near = far;
    above = below;
  }
  for (var i = 0; i < 3; i++) {
    let h = mix(near, far, clamp(above / max(above - below, 0.000001), 0.15, 0.85));
    let d = h - heightAt(a, a.phase - da * h) - heightAt(b, b.phase - db * h);
    if (d > 0.0) {
      near = h;
      above = d;
    } else {
      far = h;
      below = d;
    }
  }
  return mix(near, far, above / max(above - below, 0.000001));
}

fn sea(ray: vec3f, p: vec2f, time: f32, edge: f32, eyeHeight: f32, footprint: f32, pixel: f32, quality: f32) -> vec3f {
  let wind = vec2f(sin(frame.wind.y), cos(frame.wind.y));
  let basis = mat2x2f(wind, vec2f(-wind.y, wind.x));
  let q = transpose(basis) * p;
  let down = max(0.001, -ray.y);
  let travel = transpose(basis) * ray.xz / down;
  let strength = 2.0 * frame.wind.x / (14.0 + frame.wind.x);
  let depth = smoothstep(-0.15, 2.8, edge);
  let resolved = smoothstep(0.005, 0.029, down);
  let lift = (0.11 + 0.89 * strength) * smoothstep(0.3, 6.0, edge) * resolved;
  let a = waves(q, time, footprint, vec4f(0.37, 0.59, 0.83, 1.13),
                vec4f(0.31, -0.49, 0.04, 0.78), vec4f(0.185, 0.106, 0.089, 0.058));
  let b = waves(q, time, footprint, vec4f(1.41, 1.76, 2.29, 2.82),
                vec4f(-0.21, 0.47, -0.94, 0.17), vec4f(0.043, 0.038, 0.029, 0.018));
  // Keep the height envelope below a crouching eye and inside the strand.
  let bound = dot(a.amplitude + b.amplitude, vec4f(1.12));
  let clearance = min(eyeHeight, max(0.0, edge) * down / max(0.001, abs(ray.x)));
  let scale = min(lift, 0.8 * clearance / max(bound, 0.001));
  let h = waveHit(a, b, travel * scale, bound);
  let shift = travel * (h * scale);
  let longSlope = gradientAt(a, a.phase - a.kx * shift.x - a.kz * shift.y);
  let shortSlope = gradientAt(b, b.phase - b.kx * shift.x - b.kz * shift.y);
  let swell = basis * (longSlope + shortSlope) * scale;


  // Advect shorter waves with the swell's orbital motion. Increase their
  // sampling rate on faces turned towards the eye.
  let point = q - shift + scale * (1.6 * longSlope + 0.52 * shortSlope);
  let span = footprint * down / max(down, down + dot(swell, ray.xz));
  let drift = vec2f(-time, 0.0);
  let chop = field(point * vec2f(1.1, 0.72) + drift * 1.4, span);
  let ripple = point + vec2f(0.29, -0.14) * chop.x;
  let c = waves(ripple, time, span, vec4f(3.83, 5.7, 8.96, 13.65),
                vec4f(-0.54, 0.89, 0.24, -1.22), vec4f(0.015, 0.011, 0.006, 0.0031));
  let turn = mat2x2f(0.8, 0.6, -0.6, 0.8);
  var fine = gradientAt(c, c.phase) + 0.116 * chop.yz
           + 0.148 * field(ripple * vec2f(3.6, 2.1) + drift * 2.6, 3.2 * span).yz
           + 0.115 * field(turn * ripple * 9.4 + drift * 4.1, 8.5 * span).yz
           + 0.098 * field(ripple * 23.7 + drift * 6.2, 19.0 * span).yz;
  if (quality > 0.0) {
    fine += 0.086 * field(turn * ripple * 63.0 + drift * 9.8, 48.0 * span).yz;
  }

  // When a pixel spans many ripples, sample the distribution of facets
  // in world directions. Radial compression foreshortens the reflections.
  let radiusScale = 1.0 / (1.0 + 3.5 * down);
  let projected = ray.xz * radiusScale;
  let angularWidth = pixel * 3.5 * radiusScale * radiusScale;
  let driftRate = wind * (0.26 + 0.42 * strength) * time;
  let group = field(projected * 123.0 - driftRate, 123.0 * angularWidth);
  let shiftRate = 0.42 * group.x + 0.17 * chop.x;
  let flecks = field(turn * (projected * 297.0 - 1.9 * driftRate) + shiftRate, 297.0 * angularWidth);
  let grain = field(projected * 558.0 - 2.7 * driftRate + shiftRate + 0.24 * flecks.x, 558.0 * angularWidth);
  let distant = smoothstep(0.003, 0.14, span);
  let facets = 0.245 * group.yz + 0.2 * (transpose(turn) * flecks.yz) + 0.15 * grain.yz;
  let crossRay = vec2f(ray.z, -ray.x);
  let spread = facets + 0.7 * crossRay * dot(facets, crossRay);
  let ripples = basis * fine * resolved + spread * (0.19 + 0.81 * distant);
  let slope = swell + ripples * (0.035 + strength) * depth;
  let normal = normalize(vec3f(-slope.x, 1.0, -slope.y));
  let face = dot(swell + 0.45 * basis * fine * strength * resolved, sun.xz);
  let transmitted = smoothstep(0.04, 0.2, face) * smoothstep(-0.09, 0.18, h)
                  * smoothstep(0.2, 0.95, dot(ray.xz, sun.xz))
                  * smoothstep(-0.12, 0.17, dot(slope, sun.xz));
  let deep = vec3f(0.0041, 0.0057, 0.0063) + vec3f(0.0, 0.004, 0.014) * smoothstep(0.0, 0.2, down);
  let body = deep * (0.94 + 0.56 * chop.x + 0.36 * flecks.x);
  let water = body + vec3f(0.009, 0.045, 0.02) * transmitted;
  let bottom = vec3f(0.057, 0.027, 0.012) * (1.0 + 0.72 * chop.x);

  let reflected = reflect(ray, normal);
  let skyRay = normalize(vec3f(reflected.x, max(0.045, reflected.y), reflected.z));
  let environment = atmosphere(skyRay, 5 + i32(quality));
  let viewCos = max(0.0, -dot(normal, ray));
  let visible = smoothstep(-0.045, 0.12, reflected.y);
  let skyTint = mix(vec3f(0.94), vec3f(0.044, 0.035, 0.025), depth);
  let skyLight = environment * fresnel(viewCos) * visible * skyTint;

  // The specular half vector gives the slope a facet needs to reflect
  // the sun. Fold unresolved slope variance into the solar reflection.
  let required = (ray.xz - sun.xz) / (sun.y + down);
  let error = slope - required;
  let roughness = 0.009 + strength * (0.024 + 0.065 * distant);
  let variance = roughness * roughness;
  let specular = exp(-dot(error, error) / variance) * 0.00132 / (variance * (0.15 + viewCos));
  let glitter = 9.0 * specular / (9.0 + specular) * smoothstep(0.0, 0.005, -ray.y);
  return mix(bottom, water, depth) + skyLight + vec3f(1.0, 0.24, 0.02) * glitter;
}

fn radiance(ray: vec3f, eye: vec3f, time: f32, seed: f32, quality: f32, pixel: f32) -> vec3f {
  let offset = seed * vec2f(31.7, 73.1);
  // The strand rises inland from the flat, water-covered part of the beach.
  let incidence = max(-ray.y, -ray.y - 0.029 * ray.x);
  if (incidence <= 0.0) { return sky(ray, quality, pixel, offset); }

  let distanceM = eye.y / max(incidence, 0.00001);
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
  var color = vec3f(0);
  if (cover < 1.0) {
    let strand = hit.x - 0.84 * bend - 0.41 * wash + 0.21 * coast + 0.035 * lace;
    let wet = smoothstep(-1.44 - aa, -0.53 + aa, strand);
    color = sand(ray, p, wet, width, footprint, quality);
  }
  if (cover > 0.0 && !skipSea) {
    color = mix(color, sea(ray, p, time, edge, eye.y, footprint, pixel, quality), cover);
  }
  if (abs(edge) < 0.65) {
    let bubbles = field(p * 118.0, width * 118.0).x;
    let rim = (1.0 - smoothstep(0.004, 0.036 + aa, abs(edge - 0.014))) * 0.035 / (0.035 + aa);
    let rafts = smoothstep(0.14, 0.52, lace + bubbles * 0.7) * smoothstep(0.0, 0.04, edge)
              * (1.0 - smoothstep(0.04, 0.65, edge));
    let fringe = smoothstep(-0.28, 0.19, lace + coast + 0.34 * wash);
    let foam = clamp((rim * (0.22 + fringe) + rafts) * (0.69 + bubbles), 0.0, 1.0);
    color = mix(color, vec3f(0.51, 0.38, 0.26), foam);
  }
  let spread = 0.13 * max(0.0, distanceM - 12.0);
  let land = 1.0 - smoothstep(-1.5 - spread, spread, hit.x);
  let seaMist = 0.19 * (1.0 - exp(-distanceM * 0.003));
  let mist = mix(seaMist, 1.0 - exp(-distanceM * 0.021), land);
  let glow = pow(max(0.0, dot(ray, sun)), 14.0);
  var haze = vec3f(0.034, 0.037, 0.045) + vec3f(0.115, 0.044, 0.015) * glow;
  if (land > 0.0 && distanceM > 32.0) {
    let horizon = normalize(vec3f(ray.x, -0.029 * ray.x, ray.z));
    haze = mix(haze, atmosphere(horizon, 10 + 3 * i32(quality)), land * smoothstep(32.0, 180.0, distanceM));
  }
  return mix(color, haze, mist);
}
`;
