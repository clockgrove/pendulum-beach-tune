// Metres, with +x offshore, y up and z along the waterline. Low, crossing
// sand banks taper out in the wash so the walking line stays at sea level.
const grade = 0.029;
const amplitude = [0.053, 0.024, 0.009, 0.003];
const kx = [-0.48, 1.17, 2.89, -4.71];
const kz = [0.37, 0.75, -1.74, -4.98];
const phase = [0.7, 1.7, -0.6, 2.2];

export function bedHeight(x, z) {
  const plane = -grade * x;
  let banks = 0;
  for (let i = 0; i < amplitude.length; i++) {
    banks += amplitude[i] * Math.sin(kx[i] * x + kz[i] * z + phase[i]);
  }
  return plane + banks * plane / Math.sqrt(0.04 + plane * plane);
}

// Unfiltered lattice and field values from scene.js at the eye.
function lattice(x, z) {
  let h = Math.imul(x, 0x9e3779b1) + Math.imul(z, 0x85ebca77);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32 - 0.5;
}

function smooth(t) {
  t = Math.max(0, Math.min(1, t));
  return t * t * (3 - 2 * t);
}

function field(x, z) {
  const i = Math.floor(x);
  const j = Math.floor(z);
  const u = smooth(x - i);
  const v = smooth(z - j);
  const a = lattice(i, j);
  const b = lattice(i + 1, j);
  const c = lattice(i, j + 1);
  const d = lattice(i + 1, j + 1);
  return a + u * (b - a) + v * (c - a) + u * v * (a - b - c + d);
}

export function groundHeight(x, z) {
  const sand = bedHeight(x, z);
  if (x >= -26) return sand;

  // The inland walking lines reach at most 6 m past the bluff toe.
  // Only the terrace contributes there, with hills starting at 14 m.
  const fold = field(x * 0.009, z * 0.016);
  const gully = field(x * 0.031 + fold, z * 0.049 + fold);
  const cut = field(x * 0.14, z * 0.14);
  const toe = 39 + 13 * Math.cos(0.021 * z) + 12 * fold + 6 * gully + 2.8 * cut
            + 0.16 * Math.max(0, z - 215);
  const inland = -x - Math.max(26, toe);
  const north = smooth((z + 60) / 150);
  const terrace = smooth(inland / (75 - 51 * north + 14 * fold + 9 * gully));
  const crest = 18 + 9 * fold + 3.1 * gully + 1.1 * cut;
  return Math.max(sand, -grade * x + terrace * crest);
}

export const bedWGSL = /* wgsl */ `
const grade = ${grade};
const bankHeight = ${amplitude.join(" + ")};

// Height and its two horizontal derivatives.
fn filteredBed(p: vec2f, footprint: f32) -> vec3f {
  let plane = -grade * p.x;
  let kx = vec4f(${kx});
  let kz = vec4f(${kz});
  // Apply the same Gaussian footprint as the smaller ripples to each bank frequency.
  let span2 = (kx * kx + kz * kz) * (footprint * footprint);
  let amplitude = vec4f(${amplitude}) * exp(-0.56 * span2);
  let phase = kx * p.x + kz * p.y + vec4f(${phase});
  let banks = dot(amplitude, sin(phase));
  let slopes = amplitude * cos(phase);
  let inv = inverseSqrt(0.04 + plane * plane);
  let weight = plane * inv;
  let dx = -grade * (1.0 + banks * 0.04 * inv * inv * inv);
  return vec3f(plane, dx, 0) + weight * vec3f(banks, dot(slopes, kx), dot(slopes, kz));
}

fn bed(p: vec2f) -> vec3f {
  return filteredBed(p, 0.0);
}
`;

// Full dimensions. Yaw in radians rotates local +x toward world +z.
function rock(scan, x, z, width, depth, height, yaw, buried) {
  const base = bedHeight(x, z) - buried * height;
  return Object.freeze({ x, z, width, depth, height, yaw, base, scan });
}

export const rocks = Object.freeze([
  rock(0, 1.05, 2.4, 1.35, 1.02, 0.8, -0.32, 0.22),
  rock(1, 1.89, 2.04, 0.68, 0.41, 0.3, 1.72, 0.31),
  rock(0, 0.54, 3.12, 0.37, 0.28, 0.17, 0.46, 0.28),
  rock(1, 2.53, 2.86, 1.11, 0.64, 0.44, -2.07, 0.29),
  rock(0, 3.28, 3.16, 0.68, 0.74, 0.34, 2.43, 0.36),

  rock(1, -1.56, 3.63, 0.85, 0.5, 0.37, -0.53, 0.32),
  rock(0, -1.07, 3.46, 0.24, 0.31, 0.16, 0.87, 0.35),
  rock(0, -2.19, 4.1, 0.94, 0.86, 0.61, -2.81, 0.23),
  rock(1, -2.85, 4.02, 0.48, 0.3, 0.19, 2.36, 0.24),
  rock(1, -0.65, 6.68, 0.89, 0.48, 0.32, 1.42, 0.3),
  rock(0, 0.85, 7.21, 0.71, 0.48, 0.42, 0.78, 0.36),
  rock(1, 4.37, 8.71, 2.65, 1.41, 1.12, 0.76, 0.21),
  rock(0, 3.08, 9.33, 1.1, 0.81, 0.64, -1.9, 0.3),
  rock(0, 6.44, 8.95, 1.45, 1.73, 0.89, -0.55, 0.22),
  rock(1, -4.72, 10.2, 1.93, 1.03, 0.83, 1.46, 0.29),
  rock(0, -3.78, 10.47, 0.81, 0.74, 0.56, -1.4, 0.38),
  rock(0, -2.81, 11.62, 0.58, 0.4, 0.22, 2.89, 0.39),
  rock(1, 1.7, 18.8, 2.11, 1.26, 0.88, 2.3, 0.31),
  rock(0, 3.06, 19.71, 1.52, 1.08, 0.88, -0.27, 0.35),
  rock(1, -1.72, 24.4, 1.91, 1.15, 0.66, 1.13, 0.26),
  rock(0, -2.56, 24.1, 0.69, 0.79, 0.59, 1.36, 0.27),
  rock(0, 7.5, 38.4, 4.62, 3.1, 2.54, 1.8, 0.33),
  rock(1, 4.6, 40.1, 3.88, 2.52, 1.6, 2.94, 0.34),

  rock(1, -2.15, -3.65, 1.51, 0.81, 0.61, 0.19, 0.31),
  rock(0, -2.68, -4.28, 0.74, 0.63, 0.43, 1.25, 0.22),
  rock(0, 1.26, -6.03, 1.68, 0.98, 1.08, 0.93, 0.27),
  rock(1, 2.43, -6.72, 1.89, 1.2, 0.9, -1.08, 0.3),
  rock(1, 0.75, -7.2, 0.78, 0.44, 0.32, 1.5, 0.34),
  rock(0, -1.43, -14.5, 0.66, 0.82, 0.48, 2.38, 0.3),
  rock(1, -4.2, -17.48, 2.51, 1.39, 1.03, -0.86, 0.35),
  rock(0, 1.95, -24.6, 2.62, 1.6, 1.61, 0.48, 0.27),
  rock(1, 3.88, -25.32, 2.18, 1.28, 0.87, 1.15, 0.33),
]);
