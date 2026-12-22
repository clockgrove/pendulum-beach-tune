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

fn strandMaterial(q: vec3f, light: vec3f, eye: vec3f, id: vec4f, width: f32) -> vec3f {
  let uv = q.xy + id.zw * 31.0;
  let speck = band(uv * 29.0, width * 29.0);
  let sand = band(uv * 93.0, width * 93.0);
  let flecks = 0.12 * speck.w + 0.26 * sand.z;
  let n = normalize(q * vec3f(0.54, 0.42, 1.0) + 0.16 * speck.xyz);
  let shine = pow(max(dot(n, normalize(light + eye)), 0.0), 20.0);
  if (id.w < 0.16) {
    // The flutes spread from the hinge. Finer growth rings run across them.
    let curved = (q.y + 0.16 * q.x * q.x) / (1.0 + 0.18 * q.x);
    let phase = curved * (22.0 + id.y * 6.0) + 0.22 * speck.x;
    let resolved = 1.0 - smoothstep(0.04, 0.18, width);
    let ridge = cos(phase) * resolved;
    let lip = sin(phase) * resolved;
    let rings = sin(198.0 * (q.x - 0.24 * q.y * q.y) + speck.y)
                * (1.0 - smoothstep(0.006, 0.03, width));
    let ivory = vec3f(0.967, 0.885, 0.787);
    let coral = mix(vec3f(0.825, 0.523, 0.35), vec3f(0.91, 0.79, 0.64), id.x);
    let nacre = mix(coral, ivory, 0.5 + 0.5 * ridge);
    let glint = 0.07 * lip * light.y + 0.036 * rings + 0.25 * flecks;
    return nacre * (0.79 + 0.23 * n.z + 0.12 * dot(n, light)) + vec3f(glint + 0.10 * shine);
  }
  let mottling = band(4.2 * uv, width * 4.2);
  let mineral = mix(vec3f(0.26, 0.24, 0.265), vec3f(0.52, 0.377, 0.288), id.x);
  let vein = 0.19 * (1.0 - smoothstep(0.012, 0.05, abs(q.x + 0.4 * q.y + 0.15 * mottling.x)))
             * smoothstep(0.7, 0.9, id.w) * (1.0 - smoothstep(0.02, 0.09, width));
  let diffuse = 0.56 + 0.39 * n.z + 0.54 * max(dot(n, light), 0.0);
  return (mineral + vec3f(vein + flecks + 0.11 * mottling.y)) * diffuse + vec3f(0.23 * shine);
}

fn scatterColor(point: vec3f, ray: vec3f, px: f32, base: vec3f) -> vec3f {
  if (px >= 0.033 || point.x < -2.0) { return base; }
  let cellSize = 0.084;
  let cell = floor(point.xz / cellSize);
  var visibility = 1.0;
  var nearest = 0.0;
  var coverage = 0.0;
  var object = base;
  // The low sun is along +z, so search farther up the beach for shadow casters.
  for (var z = -1; z <= 3; z++) {
    for (var x = -2; x <= 2; x++) {
      let ij = cell + vec2f(f32(x), f32(z));
      let deposit = noise(ij * vec2f(0.123, 0.081)).xy;
      let tide = abs(ij.x * cellSize - 1.1 - 0.64 * sin(ij.y * 0.021) - 0.44 * deposit.y);
      let bank = (1.0 - smoothstep(0.26, 1.31, tide)) * smoothstep(0.27, 0.77, deposit.x);
      let address = vec2i(ij) + vec2i(floor(ij.yx / 379.0)) * 173;
      let id = textureLoad(field, address & vec2i(511), 0);
      if (id.z > 0.024 + 0.95 * bank) { continue; }
      let center = (ij + vec2f(0.16) + 0.68 * id.xy) * cellSize;
      let radius = 0.011 + 0.035 * fract(17.7 * id.x + 3.6 * id.z);
      let weight = 1.0 - smoothstep(0.24, 0.71, px / radius);
      let offset = (point.xz - center) / radius;
      if (weight == 0.0 || dot(offset, offset) > 25.0) { continue; }

      // Transform into the buried ellipsoid's unit sphere. Follow the beach grade.
      let angle = 35.3 * id.y;
      let axis = vec2f(cos(angle), sin(angle));
      let spin = mat2x2f(axis.x, -axis.y, axis.y, axis.x);
      let size = vec3f(0.59 + 0.34 * id.w, 1.0, 0.35 + 0.09 * id.x);
      let burial = 0.23 + 0.24 * id.y;
      let local = vec3f(spin * offset / size.xy, burial);
      let light = vec3f(spin * sun.xz, sun.y - sun.x * 0.039);
      let beam = light / size;
      let approach = max(0.0, -dot(local, beam) / dot(beam, beam));
      let penumbra = 0.056 + 0.032 * approach + 0.6 * px / radius;
      let shade = 1.0 - smoothstep(1.0 - penumbra, 1.0 + penumbra, length(local + approach * beam));
      let contact = 1.0 - smoothstep(0.91, 1.34, length(local));
      visibility = min(visibility, 1.0 - weight * (0.41 * shade + 0.39 * contact));
      if (dot(offset, offset) > 8.0) { continue; }

      // Intersect back from the bed, retaining the surface closest to the eye.
      let eye = vec3f(spin * -ray.xz, max(0.19, ray.x * 0.039 - ray.y));
      let direction = eye / size;
      let k = dot(direction, direction);
      let t = -dot(local, direction) / k;
      let closest = local + direction * t;
      let uv = clamp(closest.xy, vec2f(-1.0), vec2f(1.0));
      var shape = 0.27 * uv.x * uv.x * uv.y * uv.y + 0.083 * uv.x * uv.y;
      if (id.w < 0.16) {
        let flutes = (uv.y + 0.16 * uv.x * uv.x) / (1.0 + 0.18 * uv.x);
        let lip = cos(flutes * (22.0 + id.y * 6.0)) * (1.0 - smoothstep(0.04, 0.18, px / radius));
        shape = 0.26 * uv.x * uv.y * uv.y + 0.053 * lip;
      }
      let rim = 1.0 + shape - dot(closest, closest);
      let edge = max(0.001, 1.6 * px / radius);
      if (rim < -edge) { continue; }
      let hit = t + sqrt(max(0.0, rim) / k);
      let depth = hit * radius;
      if (depth <= nearest) { continue; }
      let q = local + direction * hit;
      let sandLine = 0.085 * band(37.0 * point.xz / radius, 37.0 * px / radius).z;
      coverage = weight * smoothstep(-edge, edge, rim)
                 * smoothstep(sandLine, sandLine + 0.13, q.z - burial);
      object = strandMaterial(q, light, eye, id, px / radius);
      nearest = depth;
    }
  }
  return mix(base * visibility, object, coverage);
}
`;
