import { bedHeight, rockHeight, rocks } from './shore.js';

// Fit the tide bands below the cut crown, allowing for 0.12 m of noise
// above the 0.49 m dry threshold. Tall rocks keep the still-water datum.
function tideProfile(rock) {
  const { x, z } = rock;
  const crown = rockHeight(rock, x, z);
  if (crown >= 0.61) return 'vec2f(0.0, 1.0)';
  const base = Math.max(0, bedHeight(x, z));
  return `vec2f(${base}, ${0.61 / (crown - base)})`;
}

export const rockWGSL = /* wgsl */ `
const tideProfiles = array(
  ${rocks.map(tideProfile).join(',\n  ')}
);

// Interpolate neighbouring slices so bedding and cracks wrap over the crown.
fn rockField(p: vec3f, px: f32) -> vec4f {
  let stepUV = vec2f(37.0, 71.0);
  let uv = p.xy + floor(p.z) * stepUV;
  let z = smoothstep(0.0, 1.0, fract(p.z));
  return mix(band(uv, px), band(uv + stepUV, px), z);
}

fn barnacles(uv: vec2f, px: f32, light: vec2f, grit: vec4f) -> vec3f {
  let p = uv * 92.0;
  let aa = max(0.008, px * 92.0);
  var nearest = 3.0;
  var shade = 3.0;
  var delta = vec2f(0.0);
  var shell = vec4f(0.0);
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let cell = floor(p) + vec2f(f32(i), f32(j));
      let seed = noise(cell);
      let offset = p - cell - 0.16 - seed.xy * 0.68;
      let local = offset / (0.39 + seed.z * 0.26);
      let d = length(local);
      shade = min(shade, length(local + light * 0.51));
      if (d < nearest) {
        nearest = d;
        delta = local;
        shell = seed;
      }
    }
  }

  let angle = shell.w * 6.28;
  let axis = vec2f(cos(angle), sin(angle));
  // A leaning shell exposes more fluted wall on one side of its aperture.
  let lean = (shell.xy - 0.5) * 0.32;
  let centre = delta - lean * (1.0 - smoothstep(0.51, 1.12, nearest));
  let q = vec2f(dot(centre, axis), dot(centre, vec2f(-axis.y, axis.x)) * (1.08 + 0.22 * shell.y));
  let theta = atan2(q.y, q.x + 0.0001);
  let relief = 1.0 - smoothstep(0.04, 0.34, aa);
  let lobes = 0.064 * cos(5.0 * theta + shell.z * 4.0) + 0.046 * sin(3.0 * theta);
  let radius = length(q) + relief * (lobes + 0.09 * grit.x);
  let flutes = cos((15.0 + floor(6.0 * shell.x)) * theta + 2.0 * radius);
  let ridge = flutes * (1.0 - smoothstep(0.02, 0.14, aa));
  let facing = dot(delta, light) / max(nearest, 0.01);
  let stone = vec3f(0.56, 0.55, 0.50) * (0.28 + 0.72 * smoothstep(0.89, 1.30, shade));
  let wall = vec3f(0.83, 0.78, 0.65) * (0.90 + 0.46 * facing + 0.15 * ridge);
  let lip = 1.0 - smoothstep(0.055, 0.16 + aa, abs(radius - 0.70));
  let rim = mix(wall, vec3f(1.0, 0.96, 0.82) * (0.94 + 0.11 * facing), lip);
  let gap = abs(q.y - 0.15 * abs(q.x) + grit.y * 0.05);
  let split = smoothstep(0.0, 0.056 + aa, gap);
  let rings = cos(48.0 * radius) * (1.0 - smoothstep(0.012, 0.055, aa));
  let lid = vec3f(0.66, 0.65, 0.56) * (0.25 + 0.68 * split + 0.40 * q.y + 0.10 * rings);
  let throat = vec3f(0.145, 0.113, 0.084);
  let inner = mix(throat, lid, (1.0 - smoothstep(0.44 - aa, 0.50 + aa, radius))
                             * smoothstep(0.06, 0.10, shell.y));
  let plate = mix(inner, rim, smoothstep(0.52 - aa, 0.60 + aa, radius));
  let color = mix(plate, stone, smoothstep(0.98 - aa, 1.04 + aa, radius));
  return color + grit.z * 0.34;
}

fn rockWeed(uv: vec2f, grit: vec4f) -> vec3f {
  let p = uv * vec2f(63.0, 51.0);
  var depth = 0.0;
  var blade = vec4f(0.0);
  var light = vec2f(0.0);
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let cell = floor(p) + vec2f(f32(i), f32(j));
      let seed = noise(cell + vec2f(95.0, 11.0));
      let q = p - cell - 0.18 - 0.64 * seed.xy;
      let axis = normalize(vec2f(1.63 * seed.z - 0.52, 0.48 + 0.52 * seed.w));
      let across = vec2f(axis.y, -axis.x);
      let y = dot(q, axis) / (0.69 + seed.w * 0.30);
      let x = dot(q, across) + (seed.x - 0.5) * 0.42 * y * y;
      let fork = smoothstep(-0.44, 0.58, y) * smoothstep(0.15, 0.66, seed.y);
      let bulb = smoothstep(-0.39, 0.32, y) * (1.0 - fork);
      let width = 0.44 + 0.14 * seed.w - 0.27 * fork + (bulb - 0.5) * 0.17;
      let side = (abs(x) - 0.34 * fork) / width;
      let h = 1.0 - side * side - y * y + 0.08 * grit.x;
      if (h > depth) {
        depth = h;
        blade = vec4f(sign(x) * side, y, seed.w, bulb);
        let sky = vec2f(-0.51, 0.73);
        light = vec2f(dot(sky, across), dot(sky, axis));
      }
    }
  }
  let slope = blade.xy * vec2f(1.0, 0.40 + 0.49 * blade.w);
  let gloss = slope - 0.36 * light + grit.yz * 0.51;
  let shine = exp(-(14.0 + 21.0 * blade.w) * dot(gloss, gloss)) * (0.32 + 0.23 * blade.w + grit.w * 0.82);
  let olive = vec3f(0.38, 0.44, 0.17) * (0.65 + 0.58 * blade.z + 0.23 * dot(slope, light));
  let spots = smoothstep(0.34, 0.49, grit.x) * (0.18 + shine);
  let color = olive + vec3f(0.76, 0.95, 1.0) * (shine + spots);
  return mix(vec3f(0.046, 0.058, 0.037), color, sqrt(depth));
}

fn rockColor(point: vec3f, normal: vec3f, ray: vec3f, px: f32, id: f32) -> vec3f {
  let p = point + vec3f(id * 1.39, 0.0, id * 0.71);
  let fieldA = rockField(p * 6.0, px * 6.0);
  let fieldB = rockField(p * 27.0 + 1.3 * fieldA.xyz, px * 27.0);
  let chips = rockField(p * 112.0 + fieldB.yzw, px * 112.0);
  let flakes = rockField(p * 381.0 + chips.xzy, px * 381.0);
  let grit = rockField(p * 1460.0, px * 1460.0);
  let grain = chips + 0.72 * flakes + 0.53 * grit;

  // Tilt the bedding through the stone. A chipped lip catches light on one
  // side of each fissure and the opposite face shades its interior.
  let dip = vec3f(0.35 * sin(id * 3.5 + 1.0), 1.0, -0.24);
  let layer = dot(p, dip) + 0.038 * fieldA.w + 0.009 * fieldB.z;
  let lamina = rockField(vec3f(p.x * 8.0, layer * 41.0, p.z * 9.0), px * 41.0);
  let seam = lamina.x + 0.32 * fieldA.z + 0.21 * fieldB.w + 0.18 * grain.x;
  let joint = fieldA.y + 0.26 * fieldB.y + 0.09 * grain.z;
  let split = min(abs(seam), 2.3 * abs(joint));
  let edge = 1.0 - smoothstep(0.002, 0.019, px);
  let crack = (1.0 - smoothstep(0.0, 0.058 + px * 3.0, split)) * edge;
  let lip = (1.0 - smoothstep(0.0, 0.071, abs(seam - 0.089))) * edge;
  let relief = 0.36 * fieldA.xyz + 0.52 * fieldB.xyz + 0.68 * grain.xyz;
  let slope = dip * (0.63 * lamina.z + 0.41 * lip);
  let n = normalize(normal + relief + slope);
  let diffuse = max(dot(n, sun), 0.0);
  let bounce = reflect(ray, n);
  let glint = pow(max(0.0, dot(bounce, sun)), 96.0);
  let sky = smoothstep(-0.07, 0.70, bounce.y);
  let grazing = pow(1.0 - clamp(dot(n, -ray), 0.0, 1.0), 4.0);
  let cavity = (1.0 - 0.65 * crack) * (0.86 + 0.14 * smoothstep(-0.2, 0.0, grain.y));
  let wet = vec3f(0.045, 0.089, 0.139) * (0.89 + 0.63 * fieldB.w + 0.28 * n.y)
          + vec3f(0.12, 0.17, 0.23) * sky * (0.57 + 1.93 * grazing + 0.80 * lip)
          + gold * (0.10 * diffuse + 0.78 * glint);
  let mineral = vec3f(0.61, 0.56, 0.49) + vec3f(0.32, 0.23, 0.11) * fieldA.x
              + 0.28 * lamina.y + 0.29 * grain.w + 0.21 * lip;
  let dry = mineral * (vec3f(0.58, 0.61, 0.66) + n.y * 0.30 + gold * diffuse * 0.63);
  let profile = tideProfiles[i32(id)];
  let level = (point.y - profile.x) * profile.y;
  let uneven = 0.13 * fieldA.z + 0.048 * fieldB.y + 0.021 * grain.x;
  let height = level + uneven;
  // Spray reaches the shoulders offshore, leaving the highest mineral exposed.
  let spray = smoothstep(0.0, 0.11, -bedHeight(shoreRock(i32(id)).center.xz));
  let immersion = spray * (1.0 - smoothstep(0.31, 0.56, level));
  let transmission = vec3f(1.0) - vec3f(0.48, 0.42, 0.36) * immersion;
  let cap = smoothstep(0.55, 0.626, level + 0.22 * uneven);
  // At grazing angles the reflected sky masks mineral under the last thin film.
  let glaze = (1.0 - smoothstep(0.61, 0.72, level)) * (1.0 - smoothstep(0.18, 0.87, dot(normal, -ray)));
  let drying = mix(smoothstep(0.32, 0.49, height), cap * (1.0 - 0.73 * glaze), spray);
  let film = wet + spray * vec3f(0.015, 0.035, 0.051) * (0.86 + 0.87 * sky + 0.74 * lip);
  let capMineral = dry * (vec3f(1.0) - vec3f(0.03, 0.07, 0.11) * spray);
  let stone = mix(film * transmission, capMineral, drying) * cavity;
  let tide = smoothstep(0.012, 0.047, height) * (1.0 - smoothstep(0.25, 0.31, height));
  let spread = fieldA.x + 0.48 * fieldB.z + 0.24 * grain.y;
  let shelter = smoothstep(-0.16, 0.21, fieldA.y);
  let colony = tide * smoothstep(-0.04, 0.18, spread + 0.15 * shelter);
  if (colony <= 0.0) { return stone; }

  // Project the individual shells and blades on the least foreshortened plane.
  let a = abs(normal);
  var uv = p.xy;
  var light = sun.xy;
  if (a.x > a.z) {
    uv = p.zy;
    light = sun.zy;
  }
  if (a.y > max(a.x, a.z)) {
    uv = p.xz;
    light = sun.xz;
  }
  uv += 0.006 * fieldB.xy + 0.0016 * chips.yz;
  let flecks = grit + 0.68 * band(uv * 3960.0, px * 3960.0);
  let growth = smoothstep(0.142, 0.16, height + fieldA.w * 0.10 + fieldB.x * 0.033);
  // Once the individual shells merge, retain the larger clumps and the
  // shadows between them. Fronds remain distinguishable a little longer.
  let clumps = clamp(0.66 + 0.62 * fieldB.y + 1.24 * grain.z + 0.42 * lamina.w, 0.1, 1.4);
  let coverage = cavity * clumps * (0.83 + 0.26 * n.y + 0.26 * diffuse);
  var life = vec3f(0.49, 0.46, 0.39) * coverage;
  if (growth < 1.0 && px < 0.004) {
    let shells = barnacles(uv, px, normalize(light + vec2f(0.0, 0.56)), flecks);
    life = mix(shells, life, smoothstep(0.0007, 0.004, px));
  }
  if (growth > 0.0) {
    var weed = vec3f(0.20, 0.24, 0.12) * coverage + sky * 0.06;
    if (px < 0.005) {
      weed = mix(rockWeed(uv, flecks), weed, smoothstep(0.001, 0.005, px));
    }
    life = mix(life, weed, growth);
  }
  let shade = mix(vec3f(1.0), vec3f(0.29, 0.40, 0.53), spray);
  let growthColor = life * shade * (0.97 + 0.22 * diffuse) + film * (0.47 * spray);
  return mix(stone, growthColor * transmission, colony);
}
`;
