// Metres, with still water at y = 0. Finer ripples are in the sand normal.
function shoreAcross(x, z) {
  const bay = 0.62 * Math.sin(0.23 * z - 0.46) + 0.47 * Math.sin(0.064 * z);
  const bank = 0.32 * Math.sin(0.73 * x + 0.61 * z) + 0.23 * Math.sin(1.14 * x - 0.85 * z);
  return x - bay + bank;
}

export function bedHeight(x, z) {
  return 0.039 * shoreAcross(x, z);
}

// Intersect a unit ball with three larger ones to cut curved faces across
// the crown and flanks. All four share the stone's stretch and rotation.
const centers = [
  [0, 0, 0],
  [-0.32, -2.6, 0.47],
  [1.35, -0.65, 0.63],
  [-1.7, 0.28, 1.65],
];

function stone(x, z, rx, ry, rz, angle, cut) {
  const y = bedHeight(x, z) - 0.035 * ry;
  const radii = [1, 3.45 - cut, 2.22 + cut, 3.03 - 0.6 * cut];
  return { x, y, z, rx, ry, rz, angle, radii };
}

export const rocks = [
  stone(1.72, 4.9, 1.18, 1.14, 0.88, -0.47, 0.02),
  stone(2.63, 4.19, 0.56, 0.49, 0.42, 1.41, 0.15),
  stone(1.34, 4.08, 0.4, 0.31, 0.29, 0.3, -0.04),
  stone(0.85, 4.43, 0.21, 0.18, 0.17, -1.23, 0.07),
  stone(3.51, 5.37, 0.41, 0.29, 0.28, 2.4, -0.08),

  stone(-1.44, 5.95, 1.06, 0.92, 0.75, 0.65, 0.05),
  stone(-2.55, 6.34, 0.91, 0.68, 0.52, -1.19, 0.16),
  stone(-1.05, 5.19, 0.43, 0.46, 0.31, -0.64, -0.06),
  stone(-2.24, 4.8, 0.52, 0.36, 0.33, 2.75, -0.09),
  stone(-3.48, 7.83, 0.76, 0.57, 0.6, 1.37, 0.11),

  stone(0.96, 8.74, 0.61, 0.53, 0.48, -2.18, 0.08),
  stone(1.41, 8.33, 0.32, 0.23, 0.21, 0.16, -0.08),
  stone(4.42, 12.65, 1.78, 1.48, 1.36, 2.65, -0.06),
  stone(3.14, 12.43, 1.09, 0.76, 0.83, 0.64, 0.15),
  stone(5.96, 11.46, 0.97, 0.83, 0.57, -0.59, 0.04),
  stone(-1.83, 19.1, 1.55, 1.32, 0.98, -0.35, -0.08),
  stone(-3.33, 20.65, 1.92, 1.08, 1.35, 1.94, 0.13),
  stone(2.74, -6.38, 1.02, 0.84, 0.75, -2.79, 0.1),
  stone(1.8, -6.64, 0.65, 0.51, 0.53, 1.35, -0.07),
];

// Top elevation in world metres, or null outside the projected footprint.
// A buried edge contributes only where it rises above bedHeight(x, z).
export function rockHeight(rock, x, z) {
  const dx = x - rock.x;
  const dz = z - rock.z;
  const c = Math.cos(rock.angle);
  const s = Math.sin(rock.angle);
  const u = (dx * c + dz * s) / rock.rx;
  const v = (dz * c - dx * s) / rock.rz;
  let bottom = -Infinity;
  let top = Infinity;
  for (const [i, [cx, cy, cz]] of centers.entries()) {
    const square = rock.radii[i] ** 2 - (u - cx) ** 2 - (v - cz) ** 2;
    if (square < 0) return null;
    const half = Math.sqrt(square);
    bottom = Math.max(bottom, cy - half);
    top = Math.min(top, cy + half);
    if (bottom > top) return null;
  }
  return rock.y + top * rock.ry;
}

function rockCase({ x, y, z, rx, ry, rz, angle, radii }, i) {
  const axis = [Math.cos(angle), Math.sin(angle)];
  const size = Math.max(rx, ry, rz);
  const label = i === rocks.length - 1 ? 'default' : `case ${i}`;
  return `${label}: { return ShoreRock(vec3f(${x}, ${y}, ${z}), ${size},
    vec3f(${1 / rx}, ${1 / ry}, ${1 / rz}), vec2f(${axis}), vec4f(${radii})); }`;
}

export const shoreWGSL = /* wgsl */ `
fn shoreAcross(p: vec2f) -> f32 {
  let bay = 0.62 * sin(0.23 * p.y - 0.46) + 0.47 * sin(0.064 * p.y);
  let bank = 0.32 * sin(0.73 * p.x + 0.61 * p.y) + 0.23 * sin(1.14 * p.x - 0.85 * p.y);
  return p.x - bay + bank;
}

fn bedHeight(p: vec2f) -> f32 {
  return 0.039 * shoreAcross(p);
}

struct ShoreRock {
  center: vec3f,
  bound: f32,
  stretch: vec3f,
  axis: vec2f,
  radii: vec4f,
}

const rockCenters = mat3x4f(
  ${[0, 1, 2].map(k => `vec4f(${centers.map(p => p[k])})`).join(', ')});
const rockCount = ${rocks.length};

fn shoreRock(i: i32) -> ShoreRock {
  switch i {
    ${rocks.map(rockCase).join('\n    ')}
  }
}

fn rockLocal(r: ShoreRock, v: vec3f) -> vec3f {
  return vec3f(dot(v.xz, r.axis), v.y, dot(v.xz, vec2f(-r.axis.y, r.axis.x))) * r.stretch;
}

fn rockMin(v: vec4f) -> f32 {
  return min(min(v.x, v.y), min(v.z, v.w));
}

// Four ray intervals at once. Recenter at closest approach first to
// keep small stones stable when seen along a long stretch of beach.
struct RockIntervals {
  entry: f32,
  exit: f32,
  clearance: f32,
}

fn rockIntervals(r: ShoreRock, p: vec3f, d: vec3f) -> RockIntervals {
  let along = rockCenters * d - vec4f(dot(p, d));
  let x = rockCenters[0] - p.x;
  let y = rockCenters[1] - p.y;
  let z = rockCenters[2] - p.z;
  let square = r.radii * r.radii - (x*x + y*y + z*z) + along * along;
  let halfWidth = sqrt(max(square, vec4f(0.0)));
  let entry = -rockMin(halfWidth - along);
  let exit = rockMin(halfWidth + along);
  return RockIntervals(entry, exit, rockMin(square / (2.0 * r.radii)));
}

fn rockNormal(r: ShoreRock, p: vec3f) -> vec3f {
  let x = p.x - rockCenters[0];
  let y = p.y - rockCenters[1];
  let z = p.z - rockCenters[2];
  let depth = r.radii - sqrt(x*x + y*y + z*z);
  let weight = (vec4f(1.0) - smoothstep(vec4f(0.0), vec4f(0.095), depth)) / r.radii;
  let n = vec3f(dot(weight, x), dot(weight, y), dot(weight, z)) * r.stretch;
  return normalize(vec3f(n.x * r.axis.x - n.z * r.axis.y, n.y,
                         n.x * r.axis.y + n.z * r.axis.x));
}

struct RockHit {
  t: f32,
  normal: vec3f,
  id: f32,
}

fn traceRocks(origin: vec3f, ray: vec3f, limit: f32) -> RockHit {
  var hit = RockHit(limit, vec3f(0.0), -1.0);
  for (var i = 0; i < rockCount; i++) {
    let r = shoreRock(i);
    let delta = origin - r.center;
    let t = clamp(-dot(delta, ray), 0.0, hit.t);
    let closest = delta + ray * t;
    if (dot(closest, closest) > r.bound * r.bound) { continue; }
    let p = rockLocal(r, closest);
    let v = rockLocal(r, ray);
    let scale = length(v);
    let d = v / scale;
    let span = rockIntervals(r, p, d);
    if (span.clearance < 0.0 || span.exit < span.entry) { continue; }
    let offset = select(span.entry, span.exit, span.entry < -t * scale);
    let depth = t + offset / scale;
    if (depth > 0.0 && depth < hit.t) {
      hit = RockHit(depth, rockNormal(r, p + d * offset), f32(i));
    }
  }
  return hit;
}

fn rockLight(point: vec3f, px: f32) -> f32 {
  let ray = normalize(sun);
  var light = 1.0;
  var contact = 1.0;
  for (var i = 0; i < rockCount; i++) {
    let r = shoreRock(i);
    let delta = point - r.center;
    let t = max(0.0, -dot(delta, ray));
    let closest = delta + ray * t;
    let blur = 0.004 + 0.012 * t + 0.4 * min(px, 0.2);
    let reach = r.bound + max(0.13, blur);
    if (dot(closest, closest) > reach * reach) { continue; }
    let v = rockLocal(r, ray);
    let scale = length(v);
    let span = rockIntervals(r, rockLocal(r, closest), v / scale);
    let overlap = span.exit - max(span.entry, -t * scale);
    let clearance = min(span.clearance, 0.5 * overlap) / scale;
    light = min(light, 1.0 - smoothstep(-blur, blur, clearance));
    if (dot(delta, delta) < (r.bound + 0.13) * (r.bound + 0.13)) {
      let p = rockLocal(r, delta);
      let x = p.x - rockCenters[0];
      let y = p.y - rockCenters[1];
      let z = p.z - rockCenters[2];
      let gap = -rockMin(r.radii - sqrt(x*x + y*y + z*z)) * r.bound;
      contact = min(contact, smoothstep(0.0, 0.13, gap));
    }
  }
  return mix(0.55, 1.0, light) * mix(0.62, 1.0, contact);
}
`;
