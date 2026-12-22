export const sandWGSL = /* wgsl */ `
fn sandColor(p: vec2f, px: f32, wet: f32, grain: vec4f) -> vec3f {
  let dunes = roughness(p * vec2f(0.83, 0.66), px);
  let drift = band(p * vec2f(2.1, 3.8), px * 3.8);
  let scuff = band(p * vec2f(8.9, 12.3) + 0.65 * drift.xy, px * 12.3);
  let grains = band(mat2x2f(31.0, 18.0, -18.0, 31.0) * p + drift.zw, px * 36.0);
  let grit = band(p * 78.0 + scuff.xy, px * 78.0);

  // Two trains of crests meet and fork as the wind changes direction.
  let phase = dot(p, vec2f(42.0, -5.3)) + 11.3 * dunes.x + 3.9 * dunes.z
              + 2.75 * drift.y + 0.75 * scuff.z + 0.23 * grains.x;
  let crosswind = dot(p, vec2f(35.1, -10.4)) + 8.9 * dunes.w + 2.3 * drift.z + 0.57 * scuff.y;
  let change = smoothstep(-0.04, 0.18, dunes.y + 0.19 * drift.w);
  let face = mix(cos(phase), cos(crosswind), change);
  let slope = mix(sin(phase), sin(crosswind), change);
  let eroded = face + 0.32 * drift.x + 0.28 * scuff.w + 0.21 * grains.y + 0.18 * grit.x;
  let shadow = smoothstep(0.26, 1.1, eroded) + 0.105 * slope;
  let relief = (1.0 - smoothstep(0.009, 0.056, px)) * (1.0 - wet);
  let lee = mix(0.24, shadow, relief);
  let loose = mix(vec3f(0.637, 0.502, 0.349), vec3f(0.385, 0.321, 0.263), lee);
  let sand = mix(loose, vec3f(0.354, 0.258, 0.209), wet);
  let streaks = 0.17 * dunes.z + 0.075 * drift.w + 0.066 * scuff.x;

  // Resolve the coarser grains first, down to individual mineral flecks near the eye.
  let fine = band(mat2x2f(397.0, 259.0, -259.0, 397.0) * p + 1.9 * drift.xy, px * 474.0);
  let dust = band(1130.0 * p + 1.7 * grit.xy, px * 1130.0);
  let quartz = grain.y * 0.24 + fine.y * 0.29 + dust.w * 0.37;
  let gritShadow = smoothstep(0.27, 0.54, grain.x + fine.z * 0.76 + grit.y * 0.68 + grains.w * 0.43);
  let coarse = 0.18 * grit.w + 0.12 * grains.z;
  let particles = coarse + quartz - 0.17 * gritShadow + 0.11 * fine.x;
  return sand + vec3f(streaks + particles * (1.0 - 0.54 * wet));
}

// A fan of ribs from a common hinge, with growth rings centred on it.
fn shellFan(uv: vec2f, id: vec4f) -> vec2f {
  let hinge = uv + vec2f(3.4, 1.8 * (0.8 - id.x));
  return vec2f(atan2(hinge.y, hinge.x) * (83.0 + 18.0 * id.y), length(hinge));
}

fn shellFragment(id: vec4f) -> bool {
  return id.w < 0.052 || id.w > 0.117 || id.z > 0.62;
}

fn strandMaterial(q: vec3f, light: vec3f, eye: vec3f, id: vec4f, width: f32) -> vec3f {
  let uv = q.xy + id.zw * 31.0;
  let mottling = band(4.2 * uv, width * 4.2);
  let speck = band(uv * 29.0, width * 29.0);
  let sand = band(uv * 93.0, width * 93.0);
  let dust = band(uv * 157.0, width * 157.0);
  let flecks = 0.12 * speck.w + 0.30 * sand.z + 0.33 * dust.x;
  let n = normalize(q * vec3f(0.54, 0.42, 1.0) + 0.13 * speck.xyz + 0.21 * sand.xyz);
  let shine = pow(max(dot(n, normalize(light + eye)), 0.0), 20.0);
  if (id.w < 0.16) {
    let fan = shellFan(q.xy, id);
    let phase = fan.x + 0.20 * speck.x + 0.16 * sand.y;
    let resolved = 1.0 - smoothstep(0.04, 0.18, width);
    let ridge = cos(phase) * resolved;
    let lip = sin(phase) * resolved;
    let rings = sin(198.0 * fan.y + speck.y + 0.52 * ridge)
                * (1.0 - smoothstep(0.006, 0.03, width));
    let ivory = vec3f(0.985, 0.934, 0.862);
    let coral = mix(vec3f(0.725, 0.442, 0.305), vec3f(0.91, 0.79, 0.64), id.x);
    let worn = smoothstep(0.13, 0.45, mottling.y + 0.16 * speck.x);
    let nacre = mix(coral, ivory, 0.5 + 0.5 * ridge);
    let glint = 0.078 * lip * light.y + (0.036 - 0.024 * ridge) * rings + 0.31 * flecks;
    let stain = smoothstep(0.22, 0.62, id.z) * (1.0 - worn);
    let rust = mix(nacre, vec3f(0.54, 0.24, 0.105), stain * (0.36 - 0.24 * ridge));
    let porcelain = mix(vec3f(0.72, 0.77, 0.88), ivory, id.y);
    let glaze = mix(rust, porcelain, select(0.38 * worn, 0.78 + 0.21 * id.x, shellFragment(id)));
    return glaze * (0.77 + 0.23 * n.z + 0.15 * dot(n, light)) + vec3f(glint + 0.10 * shine);
  }
  let basalt = mix(vec3f(0.29, 0.243, 0.264), vec3f(0.52, 0.397, 0.288), id.x);
  let slate = mix(vec3f(0.215, 0.252, 0.32), vec3f(0.46, 0.45, 0.407), id.x);
  let tint = mix(vec3f(0.61, 0.53, 0.52), vec3f(1.24, 1.10, 0.91), id.z);
  let mineral = mix(basalt, slate, smoothstep(0.68, 0.81, id.w))
                * mix(vec3f(1.0), tint, smoothstep(0.06, 0.22, abs(id.w - 0.62)));
  let seam = q.x + (1.4 * id.y - 0.7) * q.y + id.z - 0.5 + 0.19 * mottling.x;
  let vein = 0.19 * (1.0 - smoothstep(0.011, 0.04 + 0.09 * id.x, abs(seam)))
             * smoothstep(0.91, 0.96, id.w) * (1.0 - smoothstep(0.02, 0.09, width));
  let pits = smoothstep(0.42, 0.65, sand.w + speck.y + 0.3 * mottling.z);
  let diffuse = 0.49 + 0.44 * n.z + 0.52 * max(dot(n, light), 0.0);
  return (mineral + vec3f(vein + flecks + 0.13 * mottling.y - 0.11 * pits)) * diffuse
         + vec3f(0.23 * shine);
}

fn strandDistanceSquared(q: vec3f, id: vec4f, width: f32) -> f32 {
  let uv = clamp(q.xy, vec2f(-1.0), vec2f(1.0));
  var shape = 0.27 * uv.x * uv.x * uv.y * uv.y + 0.083 * uv.x * uv.y;
  if (id.w < 0.16) {
    let lip = cos(shellFan(uv, id).x) * (1.0 - smoothstep(0.04, 0.18, width));
    shape = 0.32 * uv.x * uv.y * uv.y + 0.074 * lip;
    if (shellFragment(id)) {
      let fracture = max(uv.x + (id.y - 0.4) * uv.y, -uv.y - id.x * uv.x) - 0.27 - 0.44 * id.z;
      shape -= 4.2 * max(0.0, fracture + 0.15 * band(18.0 * uv, 18.0 * width).x);
    }
  } else {
    let angularity = smoothstep(0.04, 0.18, abs(id.w - 0.62));
    let cut = max(uv.x + id.z * uv.y, -uv.y + (id.x - 0.5) * uv.x) - 0.54 - 0.39 * id.y;
    let corners = 0.47 * uv.x * uv.x * uv.y * uv.y + 0.12 * uv.x * uv.y;
    shape += angularity * (corners - 2.8 * max(0.0, cut));
  }
  return dot(q, q) - shape;
}

fn strandLayer(point: vec3f, ray: vec3f, px: f32, base: vec3f, fine: bool) -> vec3f {
  let cellSize = select(0.084, 0.018, fine);
  let cell = floor(point.xz / cellSize);
  var visibility = 1.0;
  var nearest = 0.0;
  var coverage = 0.0;
  var object = base;
  // The low sun is along +z, so search farther up the beach for shadow casters.
  for (var z = -1; z <= 3; z++) {
    for (var x = -2; x <= 2; x++) {
      let ij = cell + vec2f(f32(x), f32(z));
      let site = ij * (cellSize / 0.084);
      let deposit = noise(site * vec2f(0.123, 0.081)).xy;
      let tide = abs(ij.x * cellSize - 1.1 - 0.64 * sin(site.y * 0.021) - 0.44 * deposit.y);
      let bank = (1.0 - smoothstep(0.26, 1.31, tide)) * smoothstep(0.27, 0.77, deposit.x);
      let shingle = smoothstep(0.58, 0.79, bank);
      if (fine && shingle == 0.0) { continue; }
      let address = vec2i(ij) + vec2i(floor(ij.yx / 379.0)) * 173 + select(0, 137, fine);
      let id = textureLoad(field, address & vec2i(511), 0);
      if (id.z > select(0.024 + 0.95 * bank, shingle, fine)) { continue; }
      let center = (ij + vec2f(0.16) + 0.68 * id.xy) * cellSize;
      let scale = fract(17.7 * id.x + 3.6 * id.z);
      let pebble = mix(0.011 + 0.035 * scale, 0.027 + 0.022 * scale, shingle);
      let radius = select(pebble, 0.006 + 0.007 * scale, fine);
      let width = px / radius;
      let weight = 1.0 - smoothstep(0.24, 0.71, width);
      let offset = (point.xz - center) / radius;
      if (weight == 0.0 || dot(offset, offset) > 25.0) { continue; }

      // Transform into the buried ellipsoid's unit sphere. Follow the beach grade.
      let angle = 35.3 * id.y;
      let axis = vec2f(cos(angle), sin(angle));
      let spin = mat2x2f(axis.x, -axis.y, axis.y, axis.x);
      let broken = id.w < 0.16 && shellFragment(id);
      let size = vec3f(0.59 + 0.34 * id.w, 1.0, select(0.35 + 0.09 * id.x, 0.21, broken));
      let burial = 0.23 + 0.24 * id.y;
      let local = vec3f(spin * offset / size.xy, burial);
      let light = vec3f(spin * sun.xz, sun.y - sun.x * 0.039);
      let beam = light / size;
      let approach = max(0.0, -dot(local, beam) / dot(beam, beam));
      let penumbra = 0.056 + 0.032 * approach + 0.6 * width;
      let caster = strandDistanceSquared(local + approach * beam, id, width);
      let bed = strandDistanceSquared(local, id, width);
      let shade = 1.0 - smoothstep(1.0 - penumbra, 1.0 + penumbra, sqrt(max(0.0, caster)));
      let contact = 1.0 - smoothstep(0.91, 1.34, sqrt(max(0.0, bed)));
      visibility = min(visibility, 1.0 - weight * (select(0.41, 0.59, fine) * shade + 0.39 * contact));
      if (dot(offset, offset) > 8.0) { continue; }

      // Intersect back from the bed, retaining the surface closest to the eye.
      let eye = vec3f(spin * -ray.xz, max(0.19, ray.x * 0.039 - ray.y));
      let direction = eye / size;
      let k = dot(direction, direction);
      let t = -dot(local, direction) / k;
      let closest = local + direction * t;
      let rim = 1.0 - strandDistanceSquared(closest, id, width);
      let edge = max(0.001, 1.6 * width);
      if (rim < -edge) { continue; }
      let hit = t + sqrt(max(0.0, rim) / k);
      let depth = hit * radius;
      if (depth <= nearest) { continue; }
      let q = local + direction * hit;
      let sandLine = 0.16 * band(37.0 * point.xz / radius, 37.0 * width).z;
      coverage = weight * smoothstep(-edge, edge, rim)
                 * smoothstep(sandLine, sandLine + 0.13, q.z - burial);
      let contactShade = 0.63 + 0.37 * smoothstep(0.0, 0.33, q.z - burial - sandLine);
      object = strandMaterial(q, light, eye, id, width) * contactShade;
      nearest = depth;
    }
  }
  return mix(base * visibility, object, coverage);
}

fn scatterColor(point: vec3f, ray: vec3f, px: f32, base: vec3f) -> vec3f {
  if (px >= 0.035 || point.x < -2.0) { return base; }
  var bed = base;
  // Include the bank's full lateral drift and the fine layer's shadow casters.
  let strand = 1.32 + 0.64 * sin(point.z * 0.25);
  if (px < 0.013 && abs(point.x - strand) < 1.07) {
    bed = strandLayer(point, ray, px, bed, true);
  }
  return strandLayer(point, ray, px, bed, false);
}
`;
