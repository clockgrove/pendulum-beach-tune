export const rockWGSL = /* wgsl */ `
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
      let local = offset / (0.34 + seed.z * 0.27);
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
  let q = vec2f(dot(delta, axis), dot(delta, vec2f(-axis.y, axis.x)));
  let theta = atan2(q.y, q.x + 0.0001);
  let relief = 1.0 - smoothstep(0.04, 0.34, aa);
  let radius = nearest + relief * (0.064 * cos(5.0 * theta) + 0.09 * grit.x);
  let ridge = cos(17.0 * theta + shell.x * 3.0) * (1.0 - smoothstep(0.02, 0.14, aa));
  let facing = dot(delta, light) / max(nearest, 0.01);
  let stone = vec3f(0.54, 0.52, 0.45) * (0.42 + 0.58 * smoothstep(0.91, 1.38, shade));
  let wall = vec3f(0.76, 0.69, 0.54) * (0.93 + 0.42 * facing + 0.13 * ridge);
  let lip = 1.0 - smoothstep(0.035, 0.15 + aa, abs(radius - 0.69));
  let rim = mix(wall, vec3f(1.0, 0.94, 0.76), lip);
  let gap = abs(q.y - 0.09 * abs(q.x) + grit.y * 0.05);
  let split = smoothstep(0.0, 0.056 + aa, gap);
  let lid = vec3f(0.64, 0.63, 0.55) * (0.48 + 0.43 * split + 0.19 * q.y);
  let throat = vec3f(0.20, 0.16, 0.12);
  let inner = mix(throat, lid, (1.0 - smoothstep(0.42 - aa, 0.51 + aa, radius))
                             * smoothstep(0.09, 0.14, shell.y));
  let plate = mix(inner, rim, smoothstep(0.52 - aa, 0.60 + aa, radius));
  let color = mix(plate, stone, smoothstep(0.98 - aa, 1.04 + aa, radius));
  return mix(vec3f(0.56, 0.53, 0.45), color + grit.z * 0.34, relief);
}

fn rockWeed(uv: vec2f, px: f32, grit: vec4f) -> vec3f {
  let p = vec2f(uv.x - 0.41 * uv.y, uv.y) * vec2f(78.0, 41.0);
  var depth = 0.0;
  var blade = vec3f(0.0);
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let cell = floor(p) + vec2f(f32(i), f32(j));
      let seed = noise(cell + vec2f(95.0, 11.0));
      let q = p - cell - 0.18 - 0.64 * seed.xy;
      let y = q.y / (0.64 + seed.w * 0.23);
      let x = q.x + y * (seed.z - 0.5) * 0.67 + 0.13 * y * y;
      let fork = smoothstep(-0.16, 0.77, y);
      let side = (abs(x) - 0.30 * fork) / (0.51 - 0.27 * fork);
      let h = 1.0 - side * side - y * y + 0.06 * grit.x;
      if (h > depth) {
        depth = h;
        blade = vec3f(sign(x) * side, y, seed.z);
      }
    }
  }
  let gloss = blade.xy + vec2f(0.33, -0.19) + grit.yz * 0.37;
  let shine = exp(-15.0 * dot(gloss, gloss)) * (0.48 + grit.w * 0.71);
  let olive = vec3f(0.34, 0.39, 0.15) * (0.61 + 0.53 * blade.z + 0.26 * grit.z);
  let spots = smoothstep(0.36, 0.49, grit.x) * 0.27;
  let color = olive + vec3f(0.76, 0.95, 1.0) * (shine + spots);
  let weed = mix(vec3f(0.046, 0.058, 0.037), color, sqrt(depth));
  return mix(weed, vec3f(0.23, 0.27, 0.13), smoothstep(0.001, 0.005, px));
}

fn rockColor(point: vec3f, normal: vec3f, ray: vec3f, px: f32, id: f32) -> vec3f {
  let p = point + vec3f(id * 1.39, 0.0, id * 0.71);
  let fieldA = rockField(p * 6.0, px * 6.0);
  let fieldB = rockField(p * 27.0 + 1.3 * fieldA.xyz, px * 27.0);
  let chips = rockField(p * 112.0 + fieldB.yzw, px * 112.0);
  let grit = rockField(p * 1460.0, px * 1460.0);
  let grain = fieldA + 0.74 * fieldB + 0.52 * chips + 0.39 * grit;
  let n = normalize(normal + 0.46 * grain.xyz);
  let diffuse = max(dot(n, sun), 0.0);
  let bounce = reflect(ray, n);
  let glint = pow(max(0.0, dot(bounce, sun)), 96.0);
  let sky = smoothstep(-0.21, 0.56, bounce.y);
  let grazing = pow(1.0 - clamp(dot(n, -ray), 0.0, 1.0), 4.0);
  let wet = vec3f(0.054, 0.105, 0.151) * (0.87 + 0.64 * grain.w + 0.24 * n.y)
          + vec3f(0.12, 0.14, 0.18) * sky * (0.88 + 1.53 * grazing)
          + gold * (0.12 * diffuse + 0.78 * glint);
  let vein = 1.0 - smoothstep(0.0, 0.026 + px * 2.0, abs(grain.y - 0.12));
  let mineral = vec3f(0.60, 0.55, 0.48) + vec3f(0.37, 0.29, 0.23) * grain.x
              + 0.20 * grain.w + 0.11 * vein;
  let dry = mineral * (vec3f(0.66, 0.71, 0.79) + n.y * 0.21 + gold * diffuse * 0.60);
  let height = point.y + 0.109 * fieldA.z + 0.037 * fieldB.y + 0.014 * chips.x;
  let stone = mix(wet, dry, smoothstep(0.32, 0.49, height));
  let tide = smoothstep(0.012, 0.047, height) * (1.0 - smoothstep(0.25, 0.31, height));
  let colony = tide * smoothstep(-0.05, 0.17, fieldA.x + 0.21 * fieldB.z);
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
  let growth = smoothstep(0.142, 0.16, height + fieldA.w * 0.10 + fieldB.x * 0.033);
  var life = vec3f(0.56, 0.53, 0.45);
  if (growth < 1.0 && px < 0.004) {
    life = barnacles(uv, px, normalize(light + vec2f(0.0, 0.56)), grit);
  }
  if (growth > 0.0) {
    var weed = vec3f(0.23, 0.27, 0.13);
    if (px < 0.005) { weed = rockWeed(uv, px, grit); }
    life = mix(life, weed, growth);
  }
  return mix(stone, life * (0.97 + 0.22 * diffuse), colony);
}
`;
