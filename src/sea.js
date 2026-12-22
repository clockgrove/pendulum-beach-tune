// Deep-water dispersion, with logarithmic spacing and different headings in each band.
// Pack wave vectors, amplitudes and phases once per draw, shared by all fragments.
export const waveCount = 32;
export const uniformFloats = 12 + 4 * waveCount;

// Centre the sun and place the horizon 32.9% down the offshore view.
export const seaPose = {
  yaw: Math.atan2(-0.235, 0.968),
  pitch: -Math.atan((0.5 - 0.329) * 0.54),
};

export function writeWaves(data, wind, direction, time, seed) {
  const strength = Math.sqrt(wind / 7);
  const angle = direction * Math.PI / 180;
  data.set([Math.cos(angle), Math.sin(angle), strength], 8);
  for (let i = 0; i < waveCount; i++) {
    const k = 0.32 * 1.211 ** i;
    const heading = angle + (0.54 + i * 0.024) * Math.sin(i * 2.4 + 0.7);
    const amplitude = strength * 0.034 / k;
    const phase = seed * Math.sin(i * 37.6 + 9) * 53 - time * Math.sqrt(9.81 * k);
    const offset = 12 + 4 * i;
    data[offset] = k * Math.cos(heading);
    data[offset + 1] = k * Math.sin(heading);
    data[offset + 2] = amplitude;
    data[offset + 3] = phase % (2 * Math.PI);
  }
}

export const sea = /* wgsl */ `
struct Water {
  slope: vec2f,
  crest: f32,
  variance: f32,
}

fn waves(p: vec2f, footprint: f32) -> Water {
  var slope = vec2f(0.0);
  var crest = 0.0;
  var variance = 0.0;
  var point = p;
  for (var i = 0; i < ${waveCount}; i++) {
    let wave = view.waves[i];
    let k = length(wave.xy);
    let phase = dot(wave.xy, point) + wave.w;
    let weight = 1.0 - smoothstep(0.5, 2.8, footprint * k);
    let steepness = wave.xy * wave.z;
    let rise = sin(phase) * weight;
    let tilt = steepness * (cos(phase) * weight);
    slope -= tilt;
    // Orbital displacement by longer waves crowds the ripples towards their crests.
    point -= tilt / k;
    crest += rise * wave.z * min(k, 1.8);
    variance += 0.5 * dot(steepness, steepness) * (1.0 - weight * weight);
  }
  return Water(slope * clamp(1.0 + 1.8 * crest, 0.65, 1.7), crest, variance);
}

// Intersect the eye ray with the swell before evaluating the short waves.
// Bound the correction at grazing angles, where several crests can overlap.
fn swell(p: vec2f, ray: vec3f, footprint: f32) -> vec2f {
  var hit = p;
  for (var step = 0; step < 3; step++) {
    var elevation = 0.0;
    for (var i = 0; i < 11; i++) {
      let wave = view.waves[i];
      let phase = dot(wave.xy, hit) + wave.w;
      let weight = 1.0 - smoothstep(0.2, 1.8, footprint * length(wave.xy));
      elevation += sin(phase) * weight * wave.z;
    }
    let parallax = elevation / max(-ray.y, 0.095 * view.strength + 0.015);
    hit = mix(hit, p - ray.xz * parallax, 0.7);
  }
  return hit;
}

fn offshore(ray: vec3f, p: vec2f, footprint: f32, pixel: f32) -> vec3f {
  if (skipSea) { return vec3f(0.05, 0.14, 0.23); }
  let hit = swell(p, ray, footprint);
  let water = waves(hit, footprint);
  let strength = view.strength;
  let rough = sqrt(water.variance);
  let height = max(0.0, -ray.y);
  let facing = normalize(sun.xz);
  let across = vec2f(facing.y, -facing.x);
  let lateral = dot(ray.xz, across);
  let towardSun = max(0.0, dot(ray.xz, facing));
  let warmth = pow(towardSun, 13.0);
  let backlight = smoothstep(0.1, 0.95, towardSun);
  // Steep wave faces foreshorten the long axis of a grazing pixel's footprint.
  // Integrate the reduced depth gradient to sample the unresolved capillary bands.
  let distanceToEye = view.eye / max(height, 0.0001);
  let depth = 0.033;
  let scale = log(1.0 + depth * distanceToEye) / (depth * distanceToEye);
  let flow = hit + (scale - 1.0) * ray.xz * distanceToEye - view.wind * (0.34 * strength * view.time);
  let crosswind = vec2f(-view.wind.y, view.wind.x);
  let windSpace = vec2f(dot(flow, crosswind), dot(flow, view.wind));
  let width = max(footprint / (1.0 + depth * distanceToEye), pixel * distanceToEye * scale);
  let swellChop = band(windSpace * vec2f(0.70, 1.03) + water.slope, width * 1.03);
  let packet = band(windSpace * vec2f(12.8, 12.5) + 1.8 * swellChop.xy, width * 12.8);
  let speck = band(windSpace * vec2f(16.3, 23.4) + packet.xy, width * 23.4);
  let grain = band(windSpace * vec2f(36.1, 55.2) + speck.zw, width * 55.2);
  var facets = 0.64 * swellChop.w + 0.88 * packet.x + 0.63 * speck.y + 0.42 * grain.z;
  var chop = swellChop.xy + 0.75 * packet.zw + 0.7 * speck.xz + 0.5 * grain.xy;

  // A grazing ray sees the combined light of many small facets. Sample the
  // distribution in angle so its projected footprint stays finite at the horizon.
  let far = smoothstep(0.024, 0.076, width);
  if (far > 0.0) {
    let axis = vec2f(dot(view.wind, across), dot(view.wind, facing));
    let drift = axis * (view.time * strength * 0.028);
    // Whole texture turns meet at the azimuth seam opposite the sun.
    let azimuth = atan2(lateral, dot(ray.xz, facing)) * (512.0 / 6.2831853);
    let shift = axis * view.seed - drift;
    let groups = band(vec2f(2.0 * azimuth, height * 364.0) + 0.43 * shift + 0.8 * water.slope,
                      pixel * 364.0);
    let flecks = band(vec2f(5.0 * azimuth, height * 845.0) + shift + groups.xy + water.slope,
                      pixel * 845.0);
    let haze = mix(0.69, 1.0, smoothstep(0.0, 0.013, height));
    facets += far * (0.46 * groups.z + 1.36 * flecks.w) * haze;
    chop += far * (groups.xy + flecks.xy);
  }
  let ripples = roughness(windSpace * 9.5, width * 9.5);
  let slope = water.slope + chop * (0.11 * strength) + ripples.xy * (0.36 * strength);
  let normal = normalize(vec3f(slope.x, 1.0, slope.y));
  let reflected = reflect(ray, normal);
  let incidence = max(0.0, -dot(ray, normal));
  let fresnel = exp(-5.2 * incidence);
  let shadow = smoothstep(-0.12 - rough, 0.15 + rough, reflected.y);
  let sky = mix(vec3f(0.22, 0.34, 0.47), vec3f(0.28, 0.174, 0.122), warmth);
  let deep = vec3f(0.019, 0.057, 0.094);
  let face = smoothstep(0.10, 0.45, incidence - 0.56 * height + water.crest);
  let through = face * backlight * exp(-4.0 * rough);
  let body = deep + through * vec3f(0.012, 0.38, 0.23);
  var color = mix(body, sky, shadow * (0.21 + 0.72 * fresnel));
  color += vec3f(0.053, 0.14, 0.15) * height * shadow;
  color += vec3f(0.086, 0.031, 0.012) * warmth * exp(-5.5 * height);

  // A sun-facing facet reflects the disc when its slope bisects the two rays.
  // Preserve the spread of slopes lost to filtering as a wider, dimmer lobe.
  let sigma = 0.010 + 0.119 * rough;
  let spread = sigma + (sun.y + height) * strength * 0.135;
  let dx = (lateral + (height + sun.y) * dot(across, slope)) / spread;
  let dy = (height - sun.y - 2.0 * dot(ray.xz, slope)) / (0.023 + 0.79 * rough);
  let glint = exp(10.0 * facets * min(1.0, strength) - 0.5 * (dx * dx + dy * dy));
  let shine = glint * (0.048 / (0.24 + 14.4 * rough)) * towardSun;
  color += vec3f(1.0, 0.54, 0.13) * (0.30 * exp(-abs(dx) * 0.86) + shine) * towardSun;
  return color;
}
`;
