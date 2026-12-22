import { sea, uniformFloats, waveCount, writeWaves } from "./sea.js";

const shader = /* wgsl */ `
struct View {
  size: vec2f,
  time: f32,
  seed: f32,
  yaw: f32,
  pitch: f32,
  z: f32,
  eye: f32,
  wind: vec2f,
  strength: f32,
  seaView: f32,
  waves: array<vec4f, ${waveCount}>,
}

@group(0) @binding(0) var<uniform> view: View;
@group(0) @binding(1) var field: texture_2d<f32>;
@group(0) @binding(2) var linearRepeat: sampler;

@vertex fn vertex(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  let corner = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return vec4f(corner * 2.0 - 1.0, 0.0, 1.0);
}

const sun = vec3f(-0.235, 0.083, 0.968);
override skipSea: bool = false;
const gold = vec3f(1.0, 0.64, 0.32);

fn noise(p: vec2f) -> vec4f {
  let f = fract(p);
  let uv = floor(p) + f * f * (3.0 - 2.0 * f) + vec2f(0.5);
  return textureSampleLevel(field, linearRepeat, uv / 512.0, 0.0);
}

// Fade unresolved bands to their mean. Width is the projected pixel in noise cells.
fn band(p: vec2f, width: f32) -> vec4f {
  return (noise(p) - vec4f(0.5)) * (1.0 - smoothstep(0.23, 0.95, width));
}

fn roughness(p: vec2f, width: f32) -> vec4f {
  let turn = mat2x2f(1.62, 1.34, -1.34, 1.62);
  var q = p;
  var size = width;
  var weight = 0.52;
  var result = vec4f(0.0);
  for (var i = 0; i < 5; i++) {
    result += band(q, size) * weight;
    q = turn * q;
    size *= 2.1;
    weight *= 0.55;
  }
  return result;
}

fn atmosphere(ray: vec3f) -> vec3f {
  let h = max(0.0, ray.y);
  let radius = distance(ray, sun);
  let warmth = exp(-1.85 * radius * radius);
  let haze = mix(vec3f(0.58, 0.56, 0.58), vec3f(1.0, 0.687, 0.44), warmth);
  let middle = mix(vec3f(0.61, 0.66, 0.72), vec3f(0.96, 0.815, 0.67), warmth);
  let upper = mix(vec3f(0.29, 0.46, 0.61), vec3f(0.52, 0.65, 0.74), warmth);
  let gradient = mix(haze, middle, smoothstep(0.0, 0.22, h));
  let sky = mix(gradient, upper, 1.0 - exp(-3.4 * h * h - 0.88 * h));
  let aureole = 0.12 * exp(-6.0 * radius) + 0.24 * exp(-34.0 * radius);
  return sky + vec3f(0.92, 0.87, 0.58) * aureole;
}

fn daylight(ray: vec3f, pixel: f32) -> vec3f {
  let h = max(ray.y, 0.0);
  let plane = ray.xz / (0.035 + h);
  let skyPlane = vec2f(ray.x * 5.5, ray.y * 18.0);
  let coords = select(plane * vec2f(0.83, 1.85), skyPlane, view.seaView > 0.0) + vec2f(7.31 * view.seed, 8.0);
  let width = select(1.85 * pixel / ((h + 0.035) * (h + 0.035)), pixel * 18.0, view.seaView > 0.0);
  let wind = roughness(coords * 0.35, width * 0.35);
  let vapour = roughness(coords + 1.1 * wind.xy, width);
  let clouds = smoothstep(0.02, 0.30, vapour.x + 0.50 * wind.y)
             * smoothstep(0.018, 0.16, h);
  let light = distance(ray, sun);
  let tint = mix(vec3f(1.0, 0.845, 0.69), vec3f(0.83, 0.85, 0.88),
                 smoothstep(0.15, 0.68, light));
  let sky = mix(atmosphere(ray), tint, clouds * 0.39);
  let disc = 1.0 - smoothstep(0.009 - pixel, 0.009 + pixel, light);
  let core = vec3f(1.0, 0.67, 0.26) * (0.25 * exp(-90.0 * light));
  if (view.seaView > 0.0) {
    let glow = exp(-9.8 * light);
    let evening = mix(vec3f(0.83, 0.365, 0.134), vec3f(0.54, 0.41, 0.32), h * 4.8)
                + vec3f(0.91, 0.92, 0.50) * glow;
    let detail = roughness(coords * 7.4 + 2.5 * vapour.xy, width * 7.4);
    let low = roughness(coords * vec2f(3.6, 6.5) + 1.3 * detail.xy, width * 6.5);
    let layer = exp(-25.0 * h);
    let density = smoothstep(-0.04, 0.19, vapour.x + 0.5 * wind.y + h * 0.42 + detail.z * 0.32
                              + layer * (0.24 + low.z * 2.3)) * smoothstep(0.0, 0.023, h);

    let cloud = vec3f(0.168, 0.095, 0.084) + vec3f(0.99, 0.58, 0.21) * (glow + 0.32 * layer)
              + vec3f(0.16, 0.092, 0.067) * detail.y;
    let silver = (1.0 - density) * density * glow;
    let sunset = mix(evening, cloud, density) + vec3f(3.7, 2.4, 1.2) * silver;
    return mix(sunset + 4.0 * core, vec3f(1.0), disc);
  }
  return mix(sky + core, vec3f(1.0, 1.0, 0.966), disc);
}

// Three headlands with progressively less contrast through the marine layer.
fn coast(ray: vec3f, pixel: f32, sky: vec3f) -> vec3f {
  if (ray.x < -0.2 || ray.y > 0.36) { return sky; }
  let azimuth = ray.x + 0.33 * (1.0 - ray.z);
  let profile = vec2f(azimuth * 8.0, view.seed * 3.4);
  let hills = roughness(profile, pixel * 8.0);
  let ridges = roughness(profile * 5.7, pixel * 45.6);
  let land = smoothstep(vec3f(-0.18, -0.07, 0.105), vec3f(0.005, 0.14, 0.28),
                        vec3f(ray.x) + 0.09 * hills.xyz);
  let height = land * (vec3f(0.067, 0.052, 0.043) + 0.112 * hills.xyz
                       + 0.029 * ridges.xyz + vec3f(0.095 * max(0.0, ray.x)));
  let mask = smoothstep(vec3f(ray.y - pixel), vec3f(ray.y + pixel), height)
             * smoothstep(vec3f(0.0), vec3f(pixel * 2.0), height);
  let rockFace = vec2f(azimuth * 20.0 + 7.0 * ray.y, ray.y * 27.0 + 1.2 * view.seed);
  let slopes = roughness(rockFace + 1.32 * hills.wz + 0.43 * ridges.xy, pixel * 34.0);
  let haze = vec3f(1.0, 0.731, 0.51) * exp(-6.0 * distance(ray, sun));
  let rock = vec3f(0.305, 0.272, 0.288) + vec3f(0.36, 0.24, 0.15)
             * (0.81 * slopes.x + 0.68 * ridges.z + 0.49 * slopes.z - ray.y)
             + vec3f(0.09, 0.053, 0.031) * exp(-24.0 * max(ray.y, 0.0));
  var color = mix(sky, vec3f(0.73, 0.568, 0.528) + haze * 0.39, mask.x);
  color = mix(color, mix(rock, vec3f(0.85, 0.667, 0.576), 0.48) + haze * 0.33, mask.y);
  color = mix(color, rock + haze * 0.28, mask.z);
  return color;
}

fn beach(p: vec2f, px: f32, wet: f32, grain: vec4f) -> vec3f {
  let dunes = roughness(p * vec2f(1.75, 0.78), 1.75 * px);
  let phase = p.x * 49.0 + p.y * 5.4 + 17.0 * dunes.x + 5.6 * dunes.z;
  let ridge = sin(phase) - 0.28 * sin(2.0 * phase);
  let drift = sin(p.x * 38.0 - p.y * 7.4 + 12.0 * dunes.w);
  let resolved = 1.0 - smoothstep(0.009, 0.053, px);
  let slope = mix(ridge, drift, smoothstep(-0.15, 0.24, dunes.z))
              * resolved * (0.48 + 1.35 * dunes.w);
  let grit = band(p * 82.0, px * 82.0);
  let particles = grit.x * 0.21 + grain.y * 0.23;
  let loose = vec3f(0.68, 0.526, 0.384) + vec3f(0.109, 0.076, 0.048) * slope;
  let packed = vec3f(0.351, 0.254, 0.203);
  let flecks = smoothstep(0.245, 0.42, grit.z + 0.58 * grain.x);
  return mix(loose, packed, wet) + vec3f(particles - 0.18 * flecks)
         + vec3f(0.21, 0.17, 0.15) * (dunes.y + dunes.w);
}

${sea}

fn surface(ray: vec3f, ground: vec2f, footprint: vec2f, pixel: f32) -> vec3f {
  let t = view.time;
  let world = ground + vec2f(0.0, view.z);
  let p = world + vec2f(0.0, view.seed * 9.87);
  let px = max(footprint.x, footprint.y);
  let shoreDetail = 1.0 - smoothstep(0.27, 1.28, footprint.y);
  let coastWidth = footprint.x + 0.18 * min(footprint.y, 1.28);
  let sand = roughness(p * vec2f(3.2, 0.92), coastWidth * 4.0);
  let grain = band(p * 194.0, px * 194.0);
  let bay = 0.62 * sin(0.23 * world.y - 0.46) + 0.47 * sin(0.064 * world.y);
  let across = world.x - shoreDetail * bay - 0.47 * sand.y;
  let wet = 1.0 - smoothstep(0.57, 1.76, across + 0.6 * sand.z + 0.038 * grain.x);
  var color = beach(p, px, wet, grain);
  if (wet > 0.0) {
    let phase = 0.92 * t - 0.28 * world.y + 0.5 * sand.w;
    let tide = 0.41 * sin(phase) + 0.11 * sin(phase * 2.0 + 0.78);
    let water = shoreDetail * tide - across + 0.024 * grain.w;
    let swash = smoothstep(-coastWidth, coastWidth, water);
    let sea = smoothstep(0.04 - footprint.x, 1.97 + footprint.x, water);
    let run = max(-across + 0.35, 0.0);
    let cycle = 1.74 * log(1.0 + run * 0.25) + 0.146 * t
              - 0.029 * world.y + 0.16 * sand.z;
    let crest = fract(cycle + 0.12) - 0.36;
    let swell = shoreDetail * sin(cycle * 6.283 - 1.51);
    let surge = vec2f(0.33 * t, -0.08 * t);
    let rolling = roughness((p - surge) * vec2f(1.45, 0.68), px * 1.45);
    let chop = p + rolling.xy * 0.26 + vec2f(swell * 0.12, 0.0);
    let facets = roughness(chop * vec2f(2.3, 3.8) - 1.4 * surge, px * 3.8);
    let ripple = band(chop * vec2f(9.5, 17.0) - surge * 2.1, px * 17.0);
    let small = band(chop * vec2f(21.0, 35.0) + surge * 2.4, px * 35.0);
    let distant = 1.0 - smoothstep(0.057, 0.16, -ray.y);
    let waves = rolling.xy * 0.41 + facets.xy * 0.64 + ripple.xy * 0.21 + small.xy * 0.15
              + vec2f(swell * 0.125, swell * -0.026);
    let gloss = 0.012 * sand.xw + 0.005 * grain.xz;
    let slope = mix(gloss, waves, 0.19 * swash + 0.81 * sea);
    let normal = normalize(vec3f(slope.x, 1.0, slope.y));
    let reflected = reflect(ray, normal);
    let mirror = coast(reflected, pixel + 0.004, atmosphere(reflected));
    let fresnel = pow(1.0 - clamp(-dot(ray, normal), 0.0, 1.0), 3.3);
    let film = wet * (0.24 + 0.68 * fresnel + 0.16 * swash);
    color = mix(color, mirror, film);
    let green = vec3f(0.084, 0.241, 0.242) + vec3f(0.08, 0.123, 0.114) * (rolling.z + swell);
    let face = smoothstep(-0.03, 0.22, reflected.y);
    let ocean = mix(green, mirror, (0.26 + 0.61 * fresnel) * (0.36 + 0.64 * face));
    color = mix(color, ocean, sea);

    let delta = reflected - sun;
    let blur = vec3f(0.013, 0.025, 0.014) + vec3f(0.02 * sea + 0.011 * distant);
    let spec = delta / blur;
    let sparkle = 2.6 * exp(-dot(spec, spec));
    let path = exp(-abs(delta.x) * 18.0 - abs(delta.y) * 4.6);
    color += wet * (gold * path * 0.58 + vec3f(1.0, 0.82, 0.49) * sparkle);

    if (sea > 0.0) {
      let open = offshore(ray, world, length(footprint), pixel);
      color = mix(color, open, sea * smoothstep(0.2, 2.8, water));
    }
    let drift = p - vec2f(0.23 * tide + 0.07 * t, 0.033 * t);
    let cells = (drift + 0.067 * rolling.zw) * vec2f(16.0, 10.0);
    let cellWidth = max(footprint.x * 16.0, footprint.y * 10.0);
    let froth = roughness(cells, cellWidth);
    let bubbles = band(cells * 4.1, cellWidth * 4.1);
    let lace = froth.y + 0.49 * bubbles.z + 0.58 * rolling.w;
    let rim = 1.0 - smoothstep(0.008, 0.034 + coastWidth, abs(water - 0.014));
    let wake = smoothstep(0.242, 0.345, lace + 0.16 * exp(-water * 3.5)) * swash;
    let breaker = abs(crest + 0.16 * rolling.x + 0.078 * froth.w);
    let spray = 1.0 - smoothstep(0.038, 0.074 + 0.23 * coastWidth, breaker - 0.24 * lace);
    let surf = spray * smoothstep(0.4, 0.87, run) * (1.0 - smoothstep(3.5, 18.0, run));
    let holes = smoothstep(0.16, 0.29, froth.z + 0.55 * bubbles.y);
    let foam = max(rim * (0.91 + 0.5 * bubbles.y), max(wake, surf) * (1.0 - 0.86 * holes));
    let detail = shoreDetail * (1.0 - smoothstep(0.12, 0.86, coastWidth));
    let shadow = 1.0 - smoothstep(0.0, 0.031 + coastWidth, abs(water + 0.013));
    color *= 1.0 - 0.38 * shadow * detail;
    let white = vec3f(0.88, 0.817, 0.747) + vec3f(0.38 * froth.x + 0.22 * bubbles.x)
              + gold * (0.11 * path + 0.12 * rolling.z);
    color = mix(color, white, clamp(foam * detail, 0.0, 1.0));
  }
  let mist = 1.0 - exp(-0.0035 * length(ground));
  let air = mix(vec3f(0.47, 0.454, 0.492), vec3f(0.974, 0.705, 0.501),
                exp(-3.9 * distance(ray, sun)));
  return mix(color, air, mist * mix(0.87, 0.34, wet));
}

@fragment fn fragment(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let open = view.seaView > 0.0;
  let pixel = select(max(1.08 / view.size.y, 0.71 / view.size.x), 0.54 / view.size.y, open);
  let uv = (position.xy - 0.5 * view.size) * vec2f(pixel, -pixel);
  let up = uv.y * cos(view.pitch) + sin(view.pitch);
  let forward = cos(view.pitch) - uv.y * sin(view.pitch);
  let heading = vec2f(sin(view.yaw), cos(view.yaw));
  let horizontal = forward * heading + uv.x * vec2f(heading.y, -heading.x);
  let ray = normalize(vec3f(horizontal.x, up, horizontal.y));
  let depression = select(max(ray.x * 0.039, 0.0), 0.0, open) - ray.y;
  let down = max(depression, 0.0001);
  let ground = view.eye * ray.xz / down;
  let footprint = fwidth(ground);
  var horizon = depression;
  if (!open && abs(depression) < 0.016 && ray.x > 0.0) {
    let toe = roughness(vec2f(ray.x * 34.0, view.seed), 34.0 * pixel).x;
    horizon -= (0.004 + 0.009 * toe) * smoothstep(0.0, 0.20, ray.x);
  }
  var color: vec3f;
  if (horizon > -pixel) {
    if (open) {
      color = offshore(ray, ground + vec2f(-75.0, view.z), pixel * view.eye / (down * down), pixel);
    } else {
      color = surface(ray, ground, footprint, pixel);
    }
  }
  if (horizon < pixel) {
    var sky = daylight(ray, pixel);
    if (!open) { sky = coast(ray, pixel, sky); }
    color = mix(sky, color, smoothstep(-pixel, pixel, horizon));
  }
  let dither = textureLoad(field, vec2i(position.xy) % vec2i(512), 0).w - 0.5;
  return vec4f(color + vec3f(dither / 255.0), 1.0);
}
`;

function createNoise(device) {
  const size = 512;
  const bytes = new Uint8Array(size * size * 4);
  let state = 1;
  for (let i = 0; i < bytes.length; i++) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    bytes[i] = state >>> 24;
  }
  const texture = device.createTexture({
    size: [size, size],
    format: "rgba8unorm",
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  device.queue.writeTexture({ texture }, bytes, { bytesPerRow: size * 4 }, [size, size]);
  return texture.createView();
}

export async function createRenderer(canvas, { skipSea = false } = {}) {
  const adapter = await navigator.gpu?.requestAdapter();
  if (!adapter) throw new Error("No WebGPU adapter available");
  const context = canvas.getContext("webgpu");
  if (!context) throw new Error("WebGPU canvas unavailable");
  const device = await adapter.requestDevice();
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: "opaque" });
  const module = device.createShaderModule({ code: shader });
  const pipeline = await device.createRenderPipelineAsync({
    layout: "auto",
    vertex: { module, entryPoint: "vertex" },
    fragment: { module, entryPoint: "fragment", constants: { skipSea }, targets: [{ format }] },
  });
  const uniforms = device.createBuffer({
    size: uniformFloats * 4,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const sampler = device.createSampler({
    addressModeU: "repeat",
    addressModeV: "repeat",
    minFilter: "linear",
    magFilter: "linear",
  });
  const bindings = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: uniforms } },
      { binding: 1, resource: createNoise(device) },
      { binding: 2, resource: sampler },
    ],
  });

  const data = new Float32Array(uniformFloats);
  function draw({
    width, height, time, seed, yaw, pitch, z, heightMeters,
    wind = 7, direction = -55, seaView = false,
  }) {
    if (width !== canvas.width) canvas.width = width;
    if (height !== canvas.height) canvas.height = height;
    if (seaView) {
      yaw = Math.atan2(-0.235, 0.968);
      pitch = -Math.atan((0.5 - 0.329) * 0.54);
    }
    data.set([width, height, time, seed, yaw, pitch, z, heightMeters]);
    data[11] = Number(seaView);
    writeWaves(data, wind, direction, time, seed);
    device.queue.writeBuffer(uniforms, 0, data);
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [{
        view: context.getCurrentTexture().createView(),
        loadOp: "clear",
        storeOp: "store",
      }],
    });
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bindings);
    pass.draw(3);
    pass.end();
    device.queue.submit([encoder.finish()]);
  }

  const info = adapter.info ?? {};
  const software = Boolean(info.isFallbackAdapter || adapter.isFallbackAdapter ||
    /swiftshader|llvmpipe|software|warp/i.test(`${info.architecture} ${info.description}`));
  return { software, draw, device };
}
