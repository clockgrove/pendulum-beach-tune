import { contactScale, shadowProjection } from "./objects.js";
import { bedWGSL } from "./shore.js";
import { sprayWGSL } from "./spray.js";
import { sunDirection, weatherWGSL } from "./weather.js";

// The last boulder's shadow reaches past -35 m along the sun axis.
export const shadowDepth = {
  sun: sunDirection(5),
  ...shadowProjection(),
};

const sharedSceneWGSL = /* wgsl */ `
override shadowWidth: f32 = ${shadowDepth.width}.0;
override shadowCenterY: f32 = ${shadowDepth.centerY};
const shadowNear = ${shadowDepth.near}.0;
override shadowSpan: f32 = ${shadowDepth.near - shadowDepth.far}.0;
const sunRadius = 0.00465;
const sunlight = vec3f(1.0, 0.48, 0.205);
const pi = 3.14159265;
const seedScale = vec2f(31.7, 73.1);

// Scattering coefficients in inverse km, density scale heights in km.
const molecular = vec3f(0.0058, 0.0135, 0.031);
const aerosol = vec3f(0.012);
const scaleHeights = vec2f(8.0, 1.3);
const radius = 6371.0;

fn opticalDepth(columns: vec2f) -> vec3f {
  return molecular * columns.x + aerosol * columns.y;
}

fn atmosphere(ray: vec3f, steps: i32) -> vec3f {
  let sun = solarDirection();
  let mu = max(ray.y, 0.0);
  if (overcast()) {
    return vec3f(0.31, 0.36, 0.38) * (0.16 + 0.84 * daylight()) * (1.0 - 0.3 * mu);
  }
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
  let day = (light * vec3f(19.0, 17.5, 16.0) + diffuse) * haze;
  let afterglow = exp(-7.5 * mu) * pow(max(0.0, cosine), 5.0);
  let dusk = vec3f(0.025, 0.046, 0.079) + vec3f(0.46, 0.145, 0.045) * afterglow;
  return mix(dusk, day, daylight());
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

fn sky(eye: vec3f, ray: vec3f, quality: f32, pixel: f32, offset: vec2f) -> vec3f {
  let disc = 1.0 - smoothstep(sunRadius - 0.5 * pixel, sunRadius + 0.5 * pixel, length(ray - solarDirection()));
  return skyWithDisc(eye, ray, quality, pixel, offset, disc * directSun(), false);
}

fn skyWithDisc(eye: vec3f, ray: vec3f, quality: f32, pixel: f32, offset: vec2f, disc: f32, film: bool) -> vec3f {
  let sun = solarDirection();
  let air = atmosphere(ray, 10 + 3 * i32(quality));
  let angle = length(ray - sun);
  let halo = 3.8 / (1.0 + 3200.0 * angle * angle);
  // Thin streaks of sunlit ice high above the marine layer.
  let p = ray.xz * vec2f(1.3, 4.8) / (0.14 + ray.y) + offset;
  let w = pixel * 5.0 / ((0.14 + ray.y) * (0.14 + ray.y));
  let streak = field(p, w).x + 0.48 * field(p * 2.7, w * 2.7).x
             + 0.23 * field(p * 7.3, w * 7.3).x + 0.13 * field(p * 17.0, w * 17.0).x;
  let veil = smoothstep(0.15, 0.64, streak) * smoothstep(0.06, 0.34, ray.y);
  let amber = mix(vec3f(1.0, 0.81, 0.64), vec3f(1.0), smoothstep(0.07, 0.34, angle));
  var scattered = air * mix(vec3f(1), amber, daylight()) + vec3f(0.12, 0.085, 0.055) * veil * daylight();
  if (film) {
    let haze = 0.36 * (1.0 - smoothstep(0.16, 0.44, ray.y));
    scattered = mix(scattered, max(scattered, vec3f(scattered.r)), haze);
  }
  let glow = scattered + vec3f(1.0, 0.32, 0.045) * halo * daylight() + sunlight * 160.0 * disc;
  return cloudSky(select(glow, air, overcast()), eye, ray, 20 + 10 * i32(quality));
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
@group(0) @binding(5) var flow: texture_2d<f32>;
@group(0) @binding(6) var<uniform> grid: vec4f;
@group(0) @binding(7) var terrain: texture_2d<f32>;
@group(0) @binding(10) var foam: texture_2d<f32>;

fn lightSpace(p: vec3f) -> vec3f {
  let sun = solarDirection();
  let right = normalize(vec3f(sun.z, 0, -sun.x));
  let up = cross(sun, right);
  return vec3f(dot(p, right) / (0.5 * shadowWidth), (dot(p, up) - shadowCenterY) / 4.0,
               (shadowNear - dot(p, sun)) / shadowSpan);
}

@vertex fn shadowVertex(@location(0) p: vec3f) -> @builtin(position) vec4f {
  return vec4f(lightSpace(p), 1);
}

fn visibility(p: vec3f, normal: vec3f, quality: f32) -> f32 {
  let beam = cloudShadow(p, quality);
  if (beam <= 0.001) { return 0.0; }
  return beam * objectVisibility(p, normal, quality);
}

fn objectVisibility(p: vec3f, normal: vec3f, quality: f32) -> f32 {
  let size = vec2f(textureDimensions(shadows));
  let q = lightSpace(p + normal * (9.0 / size.y));
  let uv = q.xy * vec2f(0.5, -0.5) + 0.5;
  if (any(abs(q.xy) >= vec2f(0.99)) || q.z >= 1.0 || q.z <= 0.0) { return 1.0; }

  // Estimate blocker distance across the solar disc, then filter over its projected radius.
  let scale = 1.0 / vec2f(shadowWidth, 8.0);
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

fn surfaceLight(origin: vec3f, ray: vec3f, normal: vec3f, roughness: f32, quality: f32, light: f32, body: vec3f) -> vec3f {
  let sun = solarDirection();
  let reflected = reflect(ray, normal);
  let viewCos = max(0.0, -dot(normal, ray));
  let skyRay = normalize(vec3f(reflected.x, max(0.09, reflected.y), reflected.z));
  let environment = cloudSky(atmosphere(skyRay, 5 + i32(quality)), origin, skyRay, 5 + 2 * i32(quality));

  // Beckmann slope distribution. Broaden unresolved glints to conserve energy.
  let halfVector = normalize(sun - ray);
  let slope = cross(normal, halfVector);
  let variance = roughness * roughness;
  let alignment = exp(-dot(slope, slope) / variance);
  let specular = alignment * 0.012 / (variance * (0.18 + viewCos));
  let glitter = 22.0 * specular / (22.0 + specular);
  return mix(body, environment, fresnel(viewCos + roughness)) + sunlight * glitter * light;
}

fn reflection(origin: vec3f, ray: vec3f, normal: vec3f, roughness: f32, quality: f32, light: f32) -> vec3f {
  let visible = smoothstep(-0.04, 0.09, reflect(ray, normal).y);
  return visible * surfaceLight(origin, ray, normal, roughness, quality, light, vec3f(0));
}

fn waterSurfaceAt(origin: vec3f, ray: vec3f, normal: vec3f, roughness: f32, quality: f32, light: f32, body: vec3f) -> vec3f {
  // Facets facing below the horizon see neighbouring water.
  let visible = smoothstep(-0.065, 0.012, reflect(ray, normal).y);
  return mix(body, surfaceLight(origin, ray, normal, roughness, quality, light, body), visible);
}

${bedWGSL}

fn beachDistance(eye: vec3f, ray: vec3f) -> f32 {
  // An offshore eye can hit the wash at y = 0 even when looking inland.
  if (ray.y < 0.0 && eye.x * -ray.y + eye.y * ray.x >= 0.0) {
    return eye.y / max(-ray.y, 0.00001);
  }
  // Refine inland against the banks, fading to the plane at the hazy horizon.
  let incidence = -ray.y - grade * ray.x;
  if (incidence <= 0.0) { return 1e9; }
  let plane = (eye.y + grade * eye.x) / max(incidence, 0.00001);
  if (plane >= 60.0) { return plane; }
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

fn gridUV(p: vec2f) -> vec2f {
  return ((p - grid.xy) / grid.z + 0.5) / vec2f(textureDimensions(flow));
}

fn localWeight(uv: vec2f) -> f32 {
  let margin = min(uv, 1.0 - uv) * vec2f(textureDimensions(flow)) * grid.z;
  return smoothstep(0.2, 2.6, min(margin.x, margin.y));
}

fn strandline(z: f32) -> f32 {
  let north = smoothstep(52.0, 341.0, z) * (1.0 - smoothstep(342.0, 485.0, z));
  let south = smoothstep(99.0, 697.0, -z) * (1.0 - smoothstep(700.0, 950.0, -z));
  return 54.0 * north + 112.0 * south;
}

fn swashWeight(p: vec2f) -> f32 {
  return localWeight(gridUV(p)) * (1.0 - smoothstep(0.0, 2.0, strandline(p.y)));
}

fn waterLevel(p: vec2f) -> f32 {
  // Gather at the centre of the four texels. Hardware rounding near a
  // texel boundary otherwise selects a different cell from fract().
  let cell = (p - grid.xy) / grid.z;
  let centre = (floor(cell) + 1.0) / vec2f(textureDimensions(flow));
  let depth = textureGather(0, flow, linear, centre);
  let ground = textureGather(0, terrain, linear, centre);
  // Exclude emerged boulders before interpolation. Their visible surface
  // comes from the scanned mesh, including films draining down steep sides.
  let sandHeight = bed(p).x;
  let wet = smoothstep(vec4f(0.001), vec4f(0.014), depth);
  let level = mix(vec4f(sandHeight), ground, wet) + depth;
  let f = fract(cell);
  let row = mix(level.wx, level.zy, f.x);
  return mix(max(0.0, sandHeight), mix(row.x, row.y, f.y), swashWeight(p));
}

// Hills rise from a narrow shelf. The northern terrace is cut more
// steeply than the folded foothills on the other side of the bay.
fn bluff(p: vec2f, width: f32) -> f32 {
  let fold = field(p * vec2f(0.009, 0.016), width * 0.016).x;
  let gully = field(p * vec2f(0.031, 0.049) + fold, width * 0.049).x;
  let cut = field(p * 0.14, width * 0.14).x;
  let north = smoothstep(-60.0, 90.0, p.y);
  let toe = 39.0 + 13.0 * cos(0.021 * p.y) + 12.0 * fold + 6.0 * gully + 2.8 * cut
          + 0.16 * max(0.0, p.y - 215.0);
  let inland = -p.x - max(26.0, toe);
  let terrace = smoothstep(0.0, mix(75.0, 24.0, north) + 14.0 * fold + 9.0 * gully, inland);
  let crest = 18.0 + 9.0 * fold + 3.1 * gully + 1.1 * cut;
  let hills = smoothstep(14.0, 158.0, inland) * (33.0 + 16.0 * fold + 3.6 * gully);
  let ridge = smoothstep(125.0, 460.0, inland) * (52.0 + 55.0 * field(p * 0.005, width * 0.005).x);
  return -grade * p.x + terrace * crest + hills + ridge;
}

// Centre and horizontal radii in metres. The toes of the two distant
// points run out onto spits of sand. Smaller outcrops stand in open water.
const outcrops = array<vec4f, 5>(
  vec4f(20, 143, 10, 17), vec4f(31, 105, 3.7, 5.1), vec4f(48, 121, 3.4, 4),
  vec4f(56, 340, 44, 86), vec4f(94, -694, 82, 157)
);
const crests = array<f32, 5>(11, 3.8, 4.4, 21, 19);

fn stackHeight(p: vec2f, width: f32, index: i32) -> f32 {
  let rock = outcrops[index];
  let q = (p - rock.xy) / rock.zw;
  let span = width / rock.z;
  let joint = field(2.7 * q + rock.xy, span * 2.7).x;
  let ledge = field(8.5 * q + rock.xy, span * 8.5).x;
  let r = dot(q, q);
  return crests[index] * (0.9 - 0.67 * r - 0.86 * r * r + 0.46 * joint + 0.23 * ledge + 0.13 * q.x);
}

fn relief(p: vec2f, width: f32, index: i32) -> f32 {
  if (index < 0) { return bluff(p, width); }
  return stackHeight(p, width, index);
}

const beachSurface = -2;
struct ShoreHit {
  distanceM: f32,
  landform: i32, // -1 for the bluff, otherwise an outcrop index or beachSurface.
}

fn coastDistance(eye: vec3f, ray: vec3f, limit: f32) -> ShoreHit {
  var nearest = ShoreHit(limit, beachSurface);
  let endX = eye.x + limit * ray.x;
  if (min(eye.x, endX) >= -26.0 && max(eye.x, endX) <= 10.0) { return nearest; }
  let pixel = frame.settings.w;
  const bluffLimit = 2400.0;
  const bluffStep = 8.0;
  const nearSteps = 22;
  // Only sample relief inside its projected footprint.
  for (var i = -1; i < 5; i++) {
    var start = 0.0;
    var end = nearest.distanceM;
    var steps = 10;
    if (i < 0) {
      end = min(end, bluffLimit);
      if (ray.x == 0.0) {
        if (eye.x < -980.0 || eye.x > -26.0) { continue; }
      } else {
        let bounds = (vec2f(-980, -26) - eye.x) / ray.x;
        start = max(start, min(bounds.x, bounds.y));
        end = min(end, max(bounds.x, bounds.y));
      }
      // Local sand banks can dip below the plane beneath the cliffs.
      let incidence = -ray.y - grade * ray.x;
      if (incidence > 0.0) { end = min(end, (eye.y + grade * eye.x) / incidence); }
      steps = nearSteps + i32(ceil(bluffLimit / bluffStep));
    } else {
      let rock = outcrops[i];
      let origin = (eye.xz - rock.xy) / rock.zw;
      let dir = ray.xz / rock.zw;
      let speed = max(1e-12, dot(dir, dir));
      let centre = -dot(origin, dir) / speed;
      let closest = origin + dir * centre;
      let radius = 1.0 - dot(closest, closest);
      if (radius <= 0.0) { continue; }
      let half = sqrt(radius / speed);
      start = max(0.0, centre - half);
      end = min(end, centre + half);
      if (eye.y + ray.y * select(end, start, ray.y > 0.0) > 1.4 * crests[i]) { continue; }
    }
    if (start >= end) { continue; }
    var lo = start;
    var growth = 0.0;
    if (i < 0) { growth = pow(1.0 + (end - start) / 26.0, 1.0 / f32(nearSteps)) - 1.0; }
    var hi = end;
    var refining = false;
    var last = steps;
    for (var j = 1; j <= last; j++) {
      var t = (lo + hi) * 0.5;
      if (!refining) {
        if (i < 0) {
          if (ray.y > 0.0 && eye.y + lo * ray.y > 190.0) { break; }
          // Cap the geometric steps before they grow wider than distant ridges.
          var step = bluffStep;
          if (j < nearSteps) { step = min(step, (26.0 + lo - start) * growth); }
          t = min(end, lo + step);
        } else {
          t = mix(start, end, f32(j) / f32(steps));
        }
      }
      let p = eye + t * ray;
      if (p.y + 0.001 < relief(p.xz, t * pixel, i)) {
        hi = t;
        if (!refining) {
          // Bisect the first crossing seven times using the same relief sample site.
          refining = true;
          last = j + 7;
        }
      } else {
        if (!refining && t >= end) { break; }
        lo = t;
      }
    }
    if (refining) { nearest = ShoreHit(hi, i); }
  }
  return nearest;
}

fn shoreDistance(eye: vec3f, ray: vec3f) -> ShoreHit {
  let beach = localDistance(eye, ray);
  return coastDistance(eye, ray, beach);
}

fn localDistance(eye: vec3f, ray: vec3f) -> f32 {
  let beach = beachDistance(eye, ray);
  // Start below the highest breaker. Walk front to back so a near crest
  // can hide the trough behind it even at a crouching eye height.
  let start = max(0.025, (eye.y - 0.65) / max(0.0001, -ray.y));
  let extent = vec2f(textureDimensions(flow)) * grid.z;
  let bounds = grid.xy + select(vec2f(0), extent, ray.xz > vec2f(0));
  let reach = abs(bounds - eye.xz) / max(abs(ray.xz), vec2f(0.0001));
  let end = min(reach.x, reach.y);
  if (start >= end || ray.y > 0.3) { return beach; }
  var lo = 0.0;
  var hi = start;
  var above = eye.y;
  for (var i = 0; i < 96; i++) {
    let p = eye + hi * ray;
    // Keep the lens clear when a high wave runs under the camera.
    let gap = p.y - min(eye.y - 0.055 + hi * 0.15, waterLevel(p.xz));
    if (gap <= 0.0) {
      var below = gap;
      for (var j = 0; j < 4; j++) {
        let t = mix(lo, hi, clamp(above / (above - below), 0.06, 0.94));
        let q = eye + t * ray;
        let delta = q.y - min(eye.y - 0.055 + t * 0.15, waterLevel(q.xz));
        if (delta > 0.0) { lo = t; above = delta; }
        else { hi = t; below = delta; }
      }
      return mix(lo, hi, above / (above - below));
    }
    if (hi >= end || p.y > 0.66) { break; }
    lo = hi;
    above = gap;
    hi = min(end, hi + clamp(gap / (0.32 - ray.y), grid.z, 0.85));
  }
  return beach;
}

fn refractedSun() -> vec3f {
  return -refract(-solarDirection(), vec3f(0, 1, 0), 1.0 / 1.333);
}

fn sand(ray: vec3f, hit: vec2f, p: vec2f, wet: f32, cover: f32,
        width: f32, footprint: f32, quality: f32, light: f32) -> vec3f {
  return shadeSand(ray, hit, p, wet, cover, true, width, footprint, quality, light);
}

fn shadeSand(ray: vec3f, hit: vec2f, p: vec2f, wet: f32, cover: f32, local: bool,
             width: f32, footprint: f32, quality: f32, light: f32) -> vec3f {
  let sun = solarDirection();
  let dry = 1.0 - wet;
  let wind = field(p * vec2f(0.66, 0.41), footprint * 0.6);
  let drift = field(p * 1.9, footprint * 1.9);
  let meander = field(p * 5.0, footprint * 5.0);
  let small = field(p * 13.0, footprint * 13.0);
  let pocket = field(p * vec2f(1.25, 0.82) + 7.1, footprint * 1.25).x;

  // Interference between neighbouring wind directions splits and ends crests.
  // Shape the lee face after blending so it disappears where the waves cancel.
  let k = vec2f(39.0, 10.2);
  let l = vec2f(30.5, 6.1);
  let bend = 4.6 * drift.x + 1.6 * meander.x + 0.38 * small.x;
  let phase = vec2f(dot(p, k), dot(p, l)) + bend + vec2f(10.0, -12.0) * wind.x;
  let blend = smoothstep(-0.26, 0.26, pocket + 0.28 * meander.x);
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
  // The last water in the pores keeps the grains dark long after the
  // continuous surface film has drained from the higher ripples.
  let damp = select(wet, smoothstep(0.0, 0.76, wet), local);
  let exposed = select(0.0, 1.0 - cover, local);
  // Repeated runs of the wash flatten wind crests even after the sand dries.
  let worn = dry * smoothstep(-5.6, -1.25, hit.x - strandline(hit.y));
  let contrast = (1.0 - 0.78 * damp * exposed) * (1.0 - 0.35 * worn);
  // Grains on the lee face lie in the shadow of the crest. Let their
  // colour vary without turning each grain back towards the low sun.
  let relief = (1.0 + 1.1 * dry) * (1.0 - 0.82 * worn) * ridge * gradient
             + (1.0 - 0.55 * dry) * (0.031 * drift.yz + 0.036 * meander.yz + 0.033 * small.yz)
             + mix(0.098, 0.016, dry) * contrast * grains;
  // As the smaller wind detail disappears, retain irregular, broad variations
  // in the dry sand instead of leaving the crossing bank waves in isolation.
  let driftMap = field(hit * 0.12, footprint * 0.12);
  let dune = field(turn * hit * 0.29 + 0.36 * driftMap.yz, footprint * 0.36);
  let distant = vec2f(-grade, 0) + 0.034 * transpose(turn) * dune.yz + 0.017 * driftMap.yz;
  let banks = mix(filteredBed(hit, footprint).yz, distant, dry * smoothstep(0.035, 0.56, footprint));
  let slopes = -banks + (0.09 + 0.91 * dry) * relief + 1.6 * cover * ridge * gradient;
  let n = normalize(vec3f(slopes.x, 1, slopes.y));
  let beam = mix(4.0 * sunlight, vec3f(2.15, 1.54, 0.68), dry);
  let direct = mix(beam * max(dot(n, sun), 0.0),
                   vec3f(1.58, 1.02, 0.80) * max(dot(n, refractedSun()), 0.0), cover);
  let skyFill = mix(vec3f(0.23, 0.27, 0.35), vec3f(0.15, 0.163, 0.22), dry);
  let fill = mix(skyFill, vec3f(0.245, 0.255, 0.30), cover);
  let diffuse = ambient(fill) + light * direct;
  let saturated = select(vec3f(0.105, 0.069, 0.046), vec3f(0.079, 0.071, 0.055), local);
  let bedColor = mix(saturated, vec3f(0.218, 0.134, 0.083), cover);
  let albedo = mix(vec3f(0.34, 0.227, 0.125), bedColor, damp);
  let texture = 1.0 + wind.x * 0.29 + drift.x * 0.24 + meander.x * 0.18
              + mix(0.16 * small.x + mix(0.91, 0.42, dry) * contrast * grit, 0.32 * small.x + 0.23 * clumps.x + 0.18 * grit, cover);
  var color = albedo * diffuse * max(0.1, texture);
  if (wet > 0.0 && cover < 1.0) {
    let origin = vec3f(hit.x, 0, hit.y);
    if (!local) {
      return color + wet * wet * reflection(origin, ray, n, 0.034 + 0.14 * dry, quality, light);
    }
    let height = wave * exp(-0.56 * span * span) + 1.3 * meander.x + small.x + 0.4 * grit;
    let drainage = 0.82 + clamp(0.065 * height, -0.11, 0.11);
    let film = exposed * smoothstep(drainage - 0.07, drainage + 0.07, wet);
    if (film > 0.0) {
      // The film follows the banks but bridges individual grains.
      let slope = -banks + (0.045 + 0.3 * dry) * (ridge * gradient + 0.06 * meander.yz + 0.04 * small.yz);
      let normal = normalize(vec3f(slope.x, 1, slope.y));
      let reflected = reflect(ray, normal);
      if (reflected.y > 0.0) {
        // Spread the disc over unresolved slopes while preserving its solid angle.
        let blur = 0.012 + 0.09 * dry;
        let variance = blur * blur + sunRadius * sunRadius;
        let delta = reflected - sun;
        let disc = exp(-dot(delta, delta) / variance) * sunRadius * sunRadius / variance;
        let environment = skyWithDisc(origin, reflected, quality, blur, p - hit, disc * light, true);
        let visible = smoothstep(0.0, 0.06, reflected.y);
        color = mix(color, environment, film * visible * fresnel(-dot(normal, ray)));
      }
    }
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
  frequency: vec4f,
}

fn waves(p: vec2f, time: f32, footprint: f32, k: vec4f, angle: vec4f, amplitude: vec4f) -> Waves {
  let kx = k * cos(angle);
  let kz = k * sin(angle);
  let frequency = sqrt(9.81 * k);
  let phase = kx * p.x + kz * p.y - time * frequency;
  let band = 1.0 - smoothstep(vec4f(0.65), vec4f(2.8), footprint * k);
  return Waves(kx, kz, amplitude * band, phase, frequency);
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

fn gale() -> f32 {
  return smoothstep(8.0, 21.0, frame.wind.x);
}

fn whitecap(height: f32, short: f32) -> f32 {
  return smoothstep(0.13, 0.34, height) * smoothstep(-0.025, 0.076, short);
}

${sprayWGSL}

fn sea(origin: vec3f, ray: vec3f, p: vec2f, time: f32, edge: f32, eyeHeight: f32, footprint: f32, pixel: f32, quality: f32, light: f32) -> vec3f {
  let sun = solarDirection();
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
  let crest = smoothstep(-0.12, 0.21, h);
  let alignment = dot(ray.xz, sun.xz);
  let transmitted = smoothstep(0.015, 0.19, face) * crest * smoothstep(0.2, 0.95, alignment)
                  * smoothstep(-0.12, 0.17, dot(slope, sun.xz));
  let deep = vec3f(0.006, 0.009, 0.012) + vec3f(0.001, 0.017, 0.033) * smoothstep(0.0, 0.28, down);
  let body = deep * (0.94 + 0.56 * chop.x + 0.36 * flecks.x);
  // Diffuse skylight reaches sheltered troughs even when their facets
  // reflect another wave. In rough water the thin crests transmit more green.
  let roughSea = gale();
  let scatter = select(vec3f(0.0, 0.002, 0.012) * roughSea * (1.0 - transmitted),
                       vec3f(0.001, 0.02, 0.05), overcast());
  let tint = mix(vec3f(0.026, 0.115, 0.047), vec3f(0.036, 0.14, 0.014), roughSea);
  let water = body + scatter + tint * transmitted * light;
  let bottom = vec3f(0.057, 0.027, 0.012) * (1.0 + 0.72 * chop.x);

  let reflected = reflect(ray, normal);
  let skyRay = normalize(vec3f(reflected.x, max(0.045, reflected.y), reflected.z));
  let environment = cloudSky(atmosphere(skyRay, 5 + i32(quality)), origin, skyRay, 5 + 2 * i32(quality));
  let viewCos = max(0.0, -dot(normal, ray));
  let visible = smoothstep(-0.045, 0.12, reflected.y);
  let skyTint = mix(vec3f(0.94), vec3f(0.1, 0.115, 0.13), depth);
  let skyLight = environment * fresnel(viewCos) * visible * skyTint;

  // The specular half vector gives the slope a facet needs to reflect
  // the sun. Fold unresolved slope variance into the solar reflection.
  let required = (ray.xz - sun.xz) / max(0.001, sun.y + down);
  let error = slope - required;
  let roughness = 0.009 + strength * (0.024 + 0.065 * distant);
  let variance = roughness * roughness;
  let specular = exp(-dot(error, error) / variance) * 0.00132 / (variance * (0.15 + viewCos));
  let glitter = 9.0 * specular / (9.0 + specular) * smoothstep(0.0, 0.005, -ray.y);
  let diffuse = mix(bottom, water, depth) * (0.22 + 0.78 * daylight());
  let fill = select(mix(0.52, 1.0, light), 1.0, overcast());
  let reflectedLight = select(skyLight, environment * (0.09 + 0.89 * fresnel(viewCos)) * visible, overcast());
  // At grazing incidence the upper swell sees the bright aureole while
  // neighbouring crests shield the troughs. Keep individual glints sharp.
  let aureole = smoothstep(0.968, 0.999, alignment) * (1.0 - smoothstep(0.02, 0.22, down));
  let rim = aureole * depth * (0.035 + 0.21 * crest) * smoothstep(-0.18, 0.08, reflected.y);
  let color = fill * (diffuse + reflectedLight) + light * (vec3f(1.0, 0.28, 0.045) * glitter + sunlight * rim);
  // Shoaling surf breaks in lighter air. Offshore, whitecaps build with
  // wind power and only the stronger gusts strip spray from their tops.
  let onset = smoothstep(8.0, 20.0, frame.wind.x);
  let caps = gale() * onset * onset * onset;
  let breaking = caps * smoothstep(0.022, 0.056, down) * smoothstep(0.0, 0.85, scale);
  if (breaking == 0.0) { return color; }

  let short = heightAt(b, b.phase - b.kx * shift.x - b.kz * shift.y);
  let cap = whitecap(h, short);
  let width = pixel * eyeHeight / down;
  let raft = q - shift + 2.3 * drift;
  let bubbles = field(raft * 4.0 + chop.x, width * 4.0).x;
  let lace = field(raft * 14.0 + bubbles, width * 14.0).x;
  let froth = smoothstep(-0.15, 0.63, cap * 0.47 + chop.x + bubbles + lace);
  let white = ambient(vec3f(0.22, 0.3, 0.39)) + 0.31 * light * sunlight;
  let surface = mix(color, white, breaking * cap * froth);
  let spray = spindrift(a, b, q, travel, down, h, scale, eyeHeight, time, width, quality);
  let forward = smoothstep(0.4, 1.0, alignment);
  let droplets = white + ambient(vec3f(0.14, 0.27, 0.44)) + (0.13 + 0.65 * forward) * light * sunlight;
  return mix(surface, droplets, breaking * onset * onset * spray);
}

// Two overlapping short advections keep the texture moving with the
// current without accumulating distortion in the velocity gradients.
fn carried(p: vec2f, velocity: vec2f, time: f32, width: f32) -> vec3f {
  let phase = fract(vec2f(time * 1.7) + vec2f(0, 0.5));
  let a = field(p - velocity * (phase.x - 0.5) / 1.7, width);
  let b = field(p - velocity * (phase.y - 0.5) / 1.7 + 13.7, width);
  return mix(a, b, smoothstep(0.0, 0.5, abs(phase.x - 0.5)));
}

// The gap between the two nearest centres vanishes along shared films.
fn cellGap(p: vec2f) -> f32 {
  var nearest = vec2f(10.0);
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      let cell = vec2i(floor(p)) + vec2i(x, y);
      let jitter = vec2f(lattice(cell), lattice(cell + vec2i(31, 17)));
      let delta = vec2f(cell) + 0.5 + 0.89 * jitter - p;
      let d = dot(delta, delta);
      nearest = vec2f(min(nearest.x, d), min(nearest.y, max(nearest.x, d)));
    }
  }
  return sqrt(nearest.y) - sqrt(nearest.x);
}

fn strandCoverage(reach: vec2f, strength: f32, gap: f32, detail: f32, aa: f32) -> f32 {
  if (strength == 0.0 || gap > 0.05 + aa) { return 0.0; }
  let water = textureSampleLevel(flow, linear, gridUV(reach), 0);
  let exposed = (1.0 - smoothstep(0.002, 0.003, water.x)) * smoothstep(-0.05, 0.0, water.y);
  let radius = 0.006 + 0.032 * strength + detail;
  return (1.0 - smoothstep(radius - aa, radius + aa, gap)) * smoothstep(0.0, 0.4, strength) * exposed;
}

// Trace sunlight from the sand back to the ripples that focus it. Warp the
// gaps between adjacent cells with the same moving fields as the surface.
fn causticLight(bottom: vec2f, depth: f32, velocity: vec2f, time: f32, span: f32, lit: f32) -> f32 {
  let focus = smoothstep(0.005, 0.035, depth) * (1.0 - smoothstep(0.003, 0.018, span));
  if (focus * lit == 0.0) { return lit; }
  let underSun = refractedSun();
  let p = bottom + depth * underSun.xz / underSun.y;
  let rolls = carried(p * 4.5, velocity * 4.5, time, span * 4.5);
  let ripple = carried(p * 14.0 + 0.6 * rolls.x, velocity * 14.0, time, span * 14.0);
  let wave = carried(p * 37.0 + ripple.x, velocity * 37.0, time, span * 37.0);
  let crossWave = carried(p.yx * 23.0 + rolls.x + 0.35 * wave.x, velocity.yx * 23.0, time, span * 23.0);
  let q = p * vec2f(13, 10) + 0.75 * vec2f(ripple.x, rolls.x) + 0.22 * vec2f(wave.x, crossWave.x);
  let cell = vec2i(floor(q));
  var nearest = 4.0;
  var second = 4.0;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let id = cell + vec2i(i, j);
      let offset = 0.75 * vec2f(lattice(id), lattice(id + vec2i(73, 19)));
      let delta = vec2f(id) + 0.5 + offset - q;
      let d = dot(delta, delta);
      second = min(second, max(nearest, d));
      nearest = min(nearest, d);
    }
  }
  // Broaden the focal line under a pixel footprint, preserving its integral.
  let line = 0.062 + 0.043 * crossWave.x;
  let width = sqrt(line * line + 400.0 * span * span);
  let gap = (sqrt(second) - sqrt(nearest)) / width;
  let ridge = line / width * (exp(-gap * gap) + 0.085 * exp(-0.06 * gap * gap));
  let strength = 5.6 + 3.8 * wave.x + 3.3 * ripple.x;
  return lit * (1.0 + focus * (strength * ridge - 0.32));
}

fn bedRay(ray: vec3f, normal: vec3f, depth: f32, slope: vec2f) -> vec3f {
  let under = refract(ray, normal, 1.0 / 1.333);
  let path = depth / max(0.35, dot(slope, under.xz) - under.y);
  return vec3f(under.xz * path, path);
}

fn waterBody(bottom: vec3f, path: f32) -> vec3f {
  let transmission = exp(-path * vec3f(9.0, 5.5, 4.8));
  let surf = mix(vec3f(0.006, 0.018, 0.023), vec3f(0.008, 0.117, 0.044), smoothstep(0.08, 0.14, path));
  let scatter = mix(surf, vec3f(0.006, 0.029, 0.047), smoothstep(0.14, 0.25, path));
  return mix(scatter * (0.2 + 0.8 * daylight()), bottom, transmission);
}

fn sheet(ray: vec3f, hit: vec2f, p: vec2f, time: f32, width: f32, footprint: f32,
         quality: f32, light: f32, contact: f32) -> vec3f {
  let sun = solarDirection();
  let uv = gridUV(hit);
  let water = textureSampleLevel(flow, linear, uv, 0);
  let ground = textureSampleLevel(terrain, linear, uv, 0);
  let film = textureSampleLevel(foam, linear, uv, 0).xyz;
  let depth = water.x;
  let velocity = water.yz;
  let speed = length(velocity);
  let dx = vec2f(0.5 * grid.z, 0.0);
  let slopes = vec2f(waterLevel(hit + dx) - waterLevel(hit - dx),
                     waterLevel(hit + dx.yx) - waterLevel(hit - dx.yx)) / grid.z;
  let bedNormal = bed(hit);
  let span = width / max(0.06, abs(ray.y - dot(slopes, ray.xz)));
  let size = mix(width, span, 0.35);
  let ruffle = field(p * 3.9, span * 3.9);
  let ragged = field(p * 17.0 + ruffle.x, size * 17.0);
  let froth = field(p * 86.0, size * 86.0);
  // Convert the millimetre wetting contour to a distance in metres so
  // a centimetre-wide scalloped rim follows even a steep advancing bore.
  let gradient = max(0.016, length(slopes - bedNormal.yz));
  let edge = (depth - 0.003) / gradient + 0.16 * ruffle.x + 0.044 * ragged.x + 0.012 * froth.x;
  let aa = max(0.001, 0.6 * span);
  let cover = smoothstep(-aa, aa, edge) * smoothstep(0.0002, 0.0018, depth);
  let wet = max(cover, ground.y);
  if (cover == 0.0) {
    let beach = sand(ray, hit, p, wet, 0.0, width, footprint, quality, light) * (1.0 - 0.92 * contact);
    if (film.z == 0.0) { return beach; }
    // Adjacent rows can be on different washes. Blend their coverage, not
    // their positions, or the new wash drags the old line over bare sand.
    let row = clamp((hit.y - grid.y) / grid.z, 0.0, f32(textureDimensions(foam).y - 1u));
    let a = textureLoad(foam, vec2i(0, i32(floor(row))), 0).yz;
    let b = textureLoad(foam, vec2i(0, i32(ceil(row))), 0).yz;
    let split = a.y == 0.0 || b.y == 0.0 || abs(a.x - b.x) > grid.z;
    let reaches = select(vec2f(film.y), vec2f(a.x, b.x), split);
    let gap = abs(hit.x - reaches + 0.08 * ruffle.x + 0.046 * ragged.x + 0.014 * froth.x);
    if (min(gap.x, gap.y) > 0.05 + aa) { return beach; }
    let bead = field(p * 335.0, size * 335.0).x;
    let detail = 0.019 * froth.x + 0.012 * bead;
    var deposit: f32;
    if (split) {
      let lo = strandCoverage(vec2f(a.x, grid.y + floor(row) * grid.z), a.y, gap.x, detail, aa);
      let hi = strandCoverage(vec2f(b.x, grid.y + ceil(row) * grid.z), b.y, gap.y, detail, aa);
      deposit = mix(lo, hi, fract(row));
    } else {
      deposit = strandCoverage(vec2f(film.y, hit.y), film.z, gap.x, detail, aa);
    }
    let fizz = field(p * 826.0 + 1.5 * bead, size * 826.0).x;
    let bubbles = smoothstep(-0.36, -0.21, bead + 0.47 * fizz + 0.38 * froth.x);
    let white = (ambient(vec3f(0.18, 0.21, 0.26)) + sunlight * light * 0.42)
              * max(0.17, 0.92 + froth.x * 0.42 + bead + fizz);
    return mix(beach, white, deposit * bubbles * 0.03 / (0.03 + aa));
  }

  let rolls = carried(p * 4.5, velocity * 4.5, time, size * 4.5);
  let ripple = carried(p * 14.0 + 0.6 * rolls.x, velocity * 14.0, time, size * 14.0);
  let grain = carried(p * 51.0 + ripple.x, velocity * 51.0, time, size * 51.0);
  let rough = smoothstep(0.001, 0.045, depth) * (0.42 + 0.58 * smoothstep(0.0, 1.5, speed));
  let turn = mat2x2f(0.8, 0.6, -0.6, 0.8);
  let fine = carried(turn * p * 117.0 + grain.x, turn * velocity * 117.0, time, size * 117.0);
  let capillary = waves(turn * p + 0.007 * vec2f(ripple.x, rolls.x), time, size,
                        vec4f(125, 192, 258, 375), vec4f(-2.6, 2.94, -1.97, 2.2),
                        vec4f(0.00017, 0.0001, 0.00007, 0.000035));
  let relief = transpose(turn) * (gradientAt(capillary, capillary.phase) + 0.033 * fine.yz);
  let slope = slopes + (0.021 + 0.12 * rough + 0.12 * water.w)
                     * (rolls.yz + 0.8 * ripple.yz + 0.61 * grain.yz)
                     + relief * smoothstep(0.001, 0.012, depth) * (0.51 + 0.85 * speed / (1.0 + speed));
  let normal = normalize(vec3f(-slope.x, 1.0, -slope.y));
  let trace = bedRay(ray, normal, depth, bedNormal.yz);
  let bottom = hit + trace.xy;
  let lit = visibility(vec3f(bottom.x, bed(bottom).x, bottom.y), vec3f(0, 1, 0), quality);
  let focused = causticLight(p + trace.xy, depth, velocity, time, span, min(light, lit));
  let sandColor = sand(ray, bottom, p + trace.xy, wet, cover, width, span, quality, focused)
                * (1.0 - 0.92 * contact);
  let body = waterBody(sandColor, trace.z) * vec3f(0.96, 0.91, 0.83);
  let clear = waterSurfaceAt(vec3f(hit.x, 0, hit.y), ray, normal, 0.021 + 0.046 * rough, quality, light, body);

  let rim = (1.0 - smoothstep(0.009, 0.022 + aa, abs(edge - 0.017))) * 0.03 / (0.03 + aa);
  let bubbles = field(p * 347.0 + 1.7 * grain.x, size * 347.0).x;
  let fizz = field(turn * p * 853.0 + fine.x, size * 853.0).x;
  let density = max(film.x, water.w + 0.47 * gale() * sqrt(water.w));
  let supply = density + sqrt(density) * (0.42 * rolls.x + 0.25 * ripple.x + 0.17 * grain.x);
  let thickness = supply * (0.32 + 0.78 * supply) - 0.12 + 0.12 * fine.x + 0.16 * bubbles;
  var lace = smoothstep(0.0, 0.78, thickness);
  if (density > 0.0 && size < 0.015) {
    let cells = turn * p * 23.0 + 1.15 * vec2f(rolls.x, ripple.x) + 0.24 * vec2f(grain.x, fine.x);
    let drift = turn * velocity * 23.0;
    let phase = fract(vec2f(time * 1.7) + vec2f(0, 0.5));
    let a = cellGap(cells - drift * (phase.x - 0.5) / 1.7);
    let b = cellGap(cells - drift * (phase.y - 0.5) / 1.7 + 13.7);
    let gap = mix(a, b, smoothstep(0.0, 0.5, abs(phase.x - 0.5)));
    let blur = 0.014 + size * 25.0;
    let walls = 1.0 - smoothstep(thickness - blur, thickness + blur, gap);
    let pores = smoothstep(0.24, 0.37, fine.x + 0.43 * grain.x + 0.5 * bubbles + 0.21 * fizz);
    lace = mix(walls * (1.0 - pores), lace, smoothstep(0.004, 0.015, size));
  }
  let uprush = smoothstep(-0.08, 0.24, -velocity.x);
  let front = rim * uprush;
  let coverage = max(lace * smoothstep(0.05, 0.33, density), front);
  let aeration = max(front, smoothstep(0.22, 0.78, supply));
  let diffuse = ambient(vec3f(0.18, 0.21, 0.26)) * mix(vec3f(1), vec3f(1.62, 1.8, 3.55), aeration);
  // Looking into a low sun, raised foam hides the beam on its near side.
  // The exposed film still reflects the amber sky above the crest.
  let lowSun = smoothstep(0.0, 0.035, sun.y) * (1.0 - smoothstep(0.058, 0.087, sun.y));
  let backlight = select(lowSun, 0.0, overcast()) * smoothstep(0.84, 0.96, dot(ray, sun));
  let reflected = clear - vec3f(0, 0.04, 0.52) * backlight * max(clear - body, vec3f(0));
  let incident = diffuse + sunlight * light * (0.34 + max(0.0, dot(normal, sun)));
  let fill = vec3f(0.045, 0.04, 0.035) + sunlight * light * 0.027;
  let white = mix(incident, fill, backlight)
            * max(0.17, 0.93 + 0.3 * rolls.x + 0.32 * grain.x + 0.34 * fine.x + 0.76 * bubbles + 0.95 * fizz);
  return mix(sandColor, mix(reflected, white, coverage), cover);
}

fn cliffColor(p: vec3f, width: f32, quality: f32, index: i32) -> vec3f {
  let step = vec2f(max(0.06, width), 0);
  let offsets = array<vec2f, 4>(-step, step, -step.yx, step.yx);
  var heights: vec4f;
  for (var i = 0; i < 4; i++) {
    heights[i] = relief(p.xz + offsets[i], width, index);
  }
  let slope = heights.xz - heights.yw;
  let n = normalize(vec3f(slope.x, 2.0 * step.x, slope.y));
  let strata = mineral(p * vec3f(0.155, 0.54, 0.19), width * 0.54);
  let seam = mineral(p * 0.67 + strata.x, width * 0.67);
  let scrub = mineral(p * 2.3, width * 2.3);
  let fleck = mineral(p * 6.1, width * 6.1);
  let grain = 0.64 * strata.x + seam.x + 0.67 * scrub.x + 0.54 * fleck.x;
  let normal = normalize(n + 0.37 * strata.yzw + 0.64 * seam.yzw + 0.49 * scrub.yzw);
  let grass = smoothstep(0.34, 0.83, n.y + 0.53 * grain) * smoothstep(2.0, 8.0, p.y);
  let stone = mix(vec3f(0.058, 0.053, 0.048), vec3f(0.34, 0.236, 0.144),
                  smoothstep(1.0, 12.0, p.y) * smoothstep(-0.51, 0.36, grain));
  let albedo = mix(stone, vec3f(0.044, 0.046, 0.015), grass) * max(0.12, 1.0 + 0.97 * grain);
  let fill = ambient(vec3f(0.18, 0.215, 0.29)) * (0.48 + 0.52 * n.y);
  let direct = cloudShadow(p, quality) * max(0.0, dot(normal, solarDirection()));
  return albedo * (fill + sunlight * direct);
}

fn radiance(ray: vec3f, eye: vec3f, shore: ShoreHit, time: f32, seed: f32, quality: f32, pixel: f32) -> vec3f {
  let offset = seed * seedScale;
  let distanceM = shore.distanceM;
  if (distanceM >= 1e9) { return sky(eye, ray, quality, pixel, offset); }

  var color: vec3f;
  if (shore.landform == beachSurface) {
    color = beachColor(ray, eye, distanceM, time, offset, quality, pixel);
  } else {
    color = cliffColor(eye + ray * distanceM, distanceM * pixel, quality, shore.landform);
  }
  return aerial(color, ray, distanceM, eye, quality);
}

fn beachColor(ray: vec3f, eye: vec3f, distanceM: f32, time: f32, offset: vec2f, quality: f32, pixel: f32) -> vec3f {
  let incidence = eye.y / distanceM;
  let hit = eye.xz + ray.xz * min(distanceM, 2000.0);
  let p = hit + offset;
  let width = distanceM * pixel;
  let footprint = width / max(incidence, 0.001);
  let light = visibility(eye + ray * distanceM, vec3f(0, 1, 0), quality);
  let uv = 0.5 + (hit - vec2f(0, 8)) * ${contactScale}.0 / vec2f(textureDimensions(contacts));
  let border = min(uv, 1.0 - uv);
  let contact = textureSampleLevel(contacts, linear, uv, 0).r * smoothstep(0.0, 0.012, min(border.x, border.y));
  let spit = strandline(hit.y);
  let weight = swashWeight(hit);
  var local = vec3f(0);
  if (weight > 0.0) {
    local = sheet(ray, hit, p, time, width, footprint, quality, light, contact);
    if (weight == 1.0) { return local; }
  }

  let bend = field(p * vec2f(0.064, 0.18) + vec2f(0.0, time * 0.062), footprint * 0.18).x;
  let wash = field(p * vec2f(0.27, 0.63) - vec2f(time * 0.12, 0.0), footprint * 0.6).x;
  let tide = 0.54 + 0.81 * bend + 0.63 * wash + 0.115 * sin(0.49 * time);
  let coast = field(p * vec2f(1.2, 3.0), footprint * 2.6).x;
  let lace = field(p * 24.0, footprint * 24.0).x;
  let across = hit.x - spit;
  let edge = across - tide - 0.29 * coast - 0.081 * lace;
  let aa = max(0.002, width * (1.0 + abs(ray.x) / max(incidence, 0.001)));
  let cover = smoothstep(-aa, aa, edge);
  var color = vec3f(0);
  if (cover < 1.0) {
    let strand = across - 0.84 * bend - 0.41 * wash + 0.21 * coast + 0.035 * lace;
    let wet = smoothstep(-1.44 - aa, -0.53 + aa, strand);
    color = shadeSand(ray, hit, p, wet, 0.0, false, width, footprint, quality, light);
    let bank = field(hit * vec2f(0.12, 0.026), footprint * 0.06).x;
    color *= 1.0 - (0.31 + 0.22 * bank) * smoothstep(20.0, 130.0, distanceM);
  }
  if (cover > 0.0 && !skipSea) {
    color = mix(color, sea(vec3f(hit.x, 0, hit.y), ray, p, time, edge, eye.y, footprint, pixel, quality, light), cover);
  }
  if (!skipSea && edge > 0.0 && edge < 21.0 && distanceM > 28.0 && footprint < 7.0) {
    let breaker = field(hit * 0.065, width * 0.065).x;
    let froth = field(hit * vec2f(0.43, 0.16) + breaker, width * 0.43).x;
    let surge = sin(0.68 * edge + 4.5 * breaker + time * 0.92);
    let white = ambient(vec3f(0.23, 0.22, 0.205)) + sunlight * 0.25 * light;
    let surf = smoothstep(0.05, 1.0, 0.51 * surge + 0.25 + froth + breaker)
             * (1.0 - smoothstep(1.0, 21.0, edge)) * (1.0 - smoothstep(2.0, 7.0, footprint));
    color = mix(color, white, 0.55 * surf * smoothstep(28.0, 66.0, distanceM));
  }
  if (abs(edge) < 0.65) {
    let bubbles = field(p * 118.0, width * 118.0).x;
    let rim = (1.0 - smoothstep(0.004, 0.036 + aa, abs(edge - 0.014))) * 0.035 / (0.035 + aa);
    let rafts = smoothstep(0.14, 0.52, lace + bubbles * 0.7) * smoothstep(0.0, 0.04, edge)
              * (1.0 - smoothstep(0.04, 0.65, edge));
    let fringe = smoothstep(-0.28, 0.19, lace + coast + 0.34 * wash);
    let foam = clamp((rim * (0.22 + fringe) + rafts) * (0.69 + bubbles), 0.0, 1.0);
    color = mix(color, ambient(vec3f(0.245, 0.182, 0.125)) + light * vec3f(0.265, 0.198, 0.135), foam);
  }
  return mix(color * (1.0 - 0.92 * contact), local, weight);
}

fn aerial(color: vec3f, ray: vec3f, distanceM: f32, eye: vec3f, quality: f32) -> vec3f {
  let sun = solarDirection();
  let spread = mix(0.012, 0.16, smoothstep(300.0, 1200.0, distanceM)) * max(0.0, distanceM - 12.0);
  // Use the unclipped intersection so the widening coastal haze stays
  // offshore even beyond the 2 km limit on surface detail.
  let land = 1.0 - smoothstep(-1.5, spread, eye.x + ray.x * distanceM - strandline(eye.z + ray.z * distanceM));
  let seaMist = 0.19 * (1.0 - exp(-distanceM * 0.003)) + 0.5 * smoothstep(150.0, 1550.0, distanceM);
  let solid = max(land, smoothstep(0.0, 1.0, eye.y + ray.y * distanceM));
  let mist = mix(seaMist, 1.0 - exp(-distanceM * select(0.00165, 0.00185, overcast())), solid);
  let glow = pow(max(0.0, dot(ray, sun)), 14.0);
  var haze = vec3f(0.034, 0.037, 0.045) + vec3f(0.115, 0.044, 0.015) * glow;
  let twilight = vec3f(0.012, 0.016, 0.026) + vec3f(0.032, 0.009, 0.004) * glow;
  haze = select(mix(twilight, haze, daylight()), vec3f(0.125, 0.147, 0.16) * (0.16 + 0.84 * daylight()), overcast());
  let coastal = max(land, smoothstep(15.0, 42.0, eye.y) * 0.47);
  if (coastal > 0.0 && distanceM > 180.0) {
    let horizon = normalize(vec3f(ray.x, -grade * ray.x, ray.z));
    let air = sky(eye, horizon, quality, frame.settings.w, frame.settings.y * seedScale);
    haze = mix(haze, air, coastal * smoothstep(180.0, 1650.0, distanceM));
  }
  let desaturation = select(0.62 * (1.0 - daylight()), 0.68, overcast());
  return mix(muted(color, desaturation), haze, mist);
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
  let sun = solarDirection();
  let distanceM = distance(p, eye);
  let ray = (p - eye) / distanceM;
  let width = pixel * distanceM * inverseSqrt(max(0.12, abs(dot(ray, normal))));
  let seam = mineral(p * 6.3, width * 6.3);
  let cracks = mineral(p * 24.0, width * 24.0);
  let debris = kind > 0.5 && kind < 2.5;
  let shell = debris && kind > 1.5;
  let scale = select(1.0, 3.0, debris);
  let chip = mineral(p * (74.0 * scale), width * (74.0 * scale));
  let grit = mineral(p * (202.0 * scale), width * (202.0 * scale));
  let grain = mineral(p * (527.0 * scale), width * (527.0 * scale));
  let flecks = 0.74 * chip.x + 1.18 * grit.x + 1.35 * grain.x;
  let slope = 0.63 * cracks.yzw + chip.yzw + grit.yzw + grain.yzw;
  let tangent = slope - normal * dot(normal, slope);
  let roughness = select(0.095, 0.21, kind < 0.5);
  let n = normalize(normal + tangent * select(roughness, select(0.055, 0.014, shell), debris));
  let tide = p.y + 0.082 * seam.x + 0.04 * cracks.x + 0.023 * chip.x + 0.009 * grit.x;
  let exposure = smoothstep(-2.4, -0.2, p.x);
  var wet = exposure * (1.0 - smoothstep(0.12, 0.25, tide));
  let uv = gridUV(p.xz);
  let water = textureSampleLevel(flow, linear, uv, 0);
  let ground = textureSampleLevel(terrain, linear, uv, 0);
  let level = ground.x + water.x;
  let damp = ground.y * (1.0 - smoothstep(0.01, 0.12, tide - level));
  var runoff = 0.0;
  var albedo = color * color;
  if (kind < 0.5) {
    // Long hanging weed, broken into fine filaments along the edge of each patch.
    let strand = mineral(p * vec3f(154, 22, 154) + 1.4 * cracks.x, width * 147.0);
    let growth = seam.x + 0.69 * cracks.x + 0.46 * strand.x + 0.31 * chip.x;
    let weed = exposure * smoothstep(-0.06, 0.15, growth) * (1.0 - smoothstep(0.11, 0.24, tide));
    let splash = exposure * (1.0 - smoothstep(0.31, 0.52, tide));
    wet = max(splash, damp * localWeight(uv));
    let stone = max(vec3f(0.027), 1.68 * albedo + vec3f(0.067, 0.056, 0.049) + seam.x * 0.11);
    let ochre = vec3f(0.084, 0.034, 0.009) * (1.0 + 1.25 * strand.x);
    albedo = mix(stone * (1.0 - 0.91 * wet), ochre, weed);
    let current = smoothstep(0.06, 0.65, length(water.yz));
    let channels = smoothstep(-0.25, 0.18, strand.x + 0.7 * cracks.x);
    runoff = wet * localWeight(uv) * smoothstep(0.0005, 0.006, water.x)
           * (0.24 + 0.76 * current) * channels;
  } else if (kind < 2.5) {
    wet = 0.67 * mix(smoothstep(-1.36, -0.3, p.x), damp, localWeight(uv));
  } else {
    albedo = mix(albedo, vec3f(0.88, 0.82, 0.74), 0.52 * smoothstep(0.13, 0.58, color.r));
  }
  let contrast = select(1.0, select(0.38, 0.08, shell), debris);
  let texture = max(0.17, 1.0 + contrast * (0.52 * cracks.x + 1.02 * flecks));
  let light = visibility(p, normal, quality);
  let skyLight = ambient(vec3f(0.245, 0.274, 0.335)) * (0.63 + 0.37 * n.y);
  let direct = 3.4 * sunlight * light * max(0.0, dot(n, sun));
  let aboveBed = p.y - max(0.0, bed(p.xz).x);
  let occlusion = mix(0.37, 1.0, smoothstep(0.0, select(0.012, 0.087, kind < 0.5), aboveBed));
  var result = albedo * texture * (skyLight + direct);
  if (wet > 0.0) {
    result += wet * reflection(p, ray, n, 0.092 + 0.081 * (1.0 - wet), quality, light);
  }
  if (runoff > 0.0) {
    let fall = vec3f(water.y, -0.85, water.z);
    let along = fall - dot(fall, normal) * normal;
    let streak = carried(vec2f(p.x + 0.73 * p.z, p.y) * vec2f(51, 12),
                         vec2f(along.x + 0.73 * along.z, along.y) * vec2f(51, 12), frame.settings.x, width * 51.0);
    let film = normalize(normal + 0.13 * along * streak.z + 0.06 * tangent);
    let glint = reflection(p, ray, film, 0.032, quality, light);
    let air = (0.3 + 0.7 * water.w) * smoothstep(0.1, 0.45, streak.x + 0.4 * grit.x);
    result += runoff * (glint + air * (ambient(vec3f(0.16, 0.18, 0.23)) + 0.3 * light * sunlight));
  }
  return aerial(result * occlusion, ray, distanceM, eye, quality);
}
`;

export const weatherSceneWGSL = /* wgsl */ `
${weatherWGSL}
fn solarDirection() -> vec3f { return frame.solar.xyz; }
${sharedSceneWGSL}
`;

// Standalone clear-sky lighting needs neither a solar uniform nor cloud textures.
export const sceneWGSL = /* wgsl */ `
const sun = vec3f(${shadowDepth.sun});
fn solarDirection() -> vec3f { return sun; }
fn overcast() -> bool { return false; }
fn daylight() -> f32 { return 1.0; }
fn directSun() -> f32 { return 1.0; }
fn ambient(color: vec3f) -> vec3f { return color; }
fn muted(color: vec3f, amount: f32) -> vec3f { return color; }
fn cloudShadow(p: vec3f, quality: f32) -> f32 { return 1.0; }
fn cloudSky(air: vec3f, origin: vec3f, ray: vec3f, count: i32) -> vec3f { return air; }
fn waterSurface(ray: vec3f, normal: vec3f, roughness: f32, quality: f32, light: f32, body: vec3f) -> vec3f {
  return waterSurfaceAt(vec3f(0), ray, normal, roughness, quality, light, body);
}
${sharedSceneWGSL}
`;
