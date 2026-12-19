import { defaultDirection, defaultWind } from "./controls.js";
import { sceneWGSL } from "./scene.js";

const tiers = {
  low: { quality: 0, pixels: 550_000, samples: 4 },
  medium: { quality: 1, pixels: 1_300_000, samples: 8 },
  high: { quality: 2, pixels: 3_700_000, samples: 8 },
};

function autoTier(adapter) {
  const info = adapter.info;
  const cores = navigator.hardwareConcurrency;
  if (
    info?.isFallbackAdapter ||
    /swiftshader|llvmpipe/i.test(info?.description) ||
    cores <= 4 ||
    navigator.deviceMemory <= 2
  )
    return "low";
  if (
    adapter.limits.maxTextureDimension2D < 16384 ||
    cores < 8 ||
    matchMedia("(pointer: coarse)").matches
  )
    return "medium";
  return "high";
}

// Both halves of the sequence are centred, so low can use just the first four.
const jitter = [
  [1, -3],
  [-1, 3],
  [5, 1],
  [-5, -1],
  [3, 7],
  [-3, -7],
  [7, -5],
  [-7, 5],
];

const vertex = `
struct ScreenPoint {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
}

@vertex fn quad(@builtin(vertex_index) i: u32) -> ScreenPoint {
  let uv = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return ScreenPoint(vec4f(uv * vec2f(2, -2) + vec2f(-1, 1), 0, 1), uv);
}
`;

const trace = `
${sceneWGSL}

struct Frame {
  camera: vec4f,
  viewport: vec4f,
  settings: vec4f,
  wind: vec4f,
}
@group(0) @binding(0) var<uniform> frame: Frame;

@fragment fn trace(point: ScreenPoint) -> @location(0) vec4f {
  let yaw = frame.camera.x;
  let pitch = frame.camera.y;
  let eye = vec3f(frame.wind.z, frame.camera.zw);
  let right = vec3f(cos(yaw), 0, -sin(yaw));
  let forward = vec3f(sin(yaw) * cos(pitch), sin(pitch), cos(yaw) * cos(pitch));
  let up = cross(forward, right);
  let pixel = frame.settings.w;
  let p = (point.position.xy + frame.viewport.zw - 0.5 * frame.viewport.xy) * pixel;
  let ray = normalize(forward + right * p.x - up * p.y);
  let rgb = radiance(ray, eye, frame.settings.x, frame.settings.y, frame.settings.z, pixel);
  let luminance = dot(rgb, vec3f(0.2126, 0.7152, 0.0722));
  return vec4f(rgb, log2(max(luminance, 0.0001)));
}
`;

const temporal = `
@group(0) @binding(0) var history: texture_2d_array<f32>;

@fragment fn resolve(point: ScreenPoint) -> @location(0) vec4f {
  let count = textureNumLayers(history);
  var total = vec4f(0);
  for (var i = 0u; i < count; i++) {
    total += textureLoad(history, vec2i(point.position.xy), i, 0);
  }
  return total / f32(count);
}
`;

const post = `
@group(0) @binding(0) var hdr: texture_2d<f32>;
@group(0) @binding(1) var linear: sampler;

// Average log luminance all the way to 1x1 while spreading the highlights.
// A four-tap tent keeps the disc from popping between coarse mip texels.
@fragment fn reduce(point: ScreenPoint) -> @location(0) vec4f {
  let d = 0.75 / vec2f(textureDimensions(hdr));
  let e = d * vec2f(-1, 1);
  return 0.25 * (textureSampleLevel(hdr, linear, point.uv + d, 0) +
                 textureSampleLevel(hdr, linear, point.uv - d, 0) +
                 textureSampleLevel(hdr, linear, point.uv + e, 0) +
                 textureSampleLevel(hdr, linear, point.uv - e, 0));
}

@fragment fn highlights(point: ScreenPoint) -> @location(0) vec4f {
  let c = textureSampleLevel(hdr, linear, point.uv, 0);
  let peak = max(max(c.r, c.g), c.b);
  return vec4f(c.rgb * max(0.0, 1.0 - 1.0 / max(peak, 0.001)), c.a);
}

fn glow(uv: vec2f, level: f32) -> vec3f {
  return textureSampleLevel(hdr, linear, uv, max(level, 1.0)).rgb;
}

@fragment fn display(point: ScreenPoint) -> @location(0) vec4f {
  let last = i32(textureNumLevels(hdr)) - 1;
  let mean = exp2(textureLoad(hdr, vec2i(0), last).a);
  let exposure = clamp(0.18 / mean, 0.55, 2.8);
  let base = textureLoad(hdr, vec2i(point.position.xy), 0).rgb;
  let scale = log2(f32(textureDimensions(hdr).y) / 1080.0);
  let bloom = 0.012 * glow(point.uv, scale + 2.5)
            + 0.025 * glow(point.uv, scale + 4.0)
            + 0.045 * glow(point.uv, scale + 5.5)
            + 0.060 * glow(point.uv, scale + 7.0);
  let x = max((base + bloom) * exposure, vec3f(0));
  let film = x * (x + 0.06) / (x * (x + 0.33) + 0.09);
  let srgb = select(1.055 * pow(film, vec3f(1.0 / 2.4)) - 0.055,
                    12.92 * film, film <= vec3f(0.0031308));
  let dither = fract(52.982 * fract(dot(point.position.xy, vec2f(0.06711, 0.00584))));
  return vec4f(srgb + (dither - 0.5) / 255.0, 1);
}
`;

export async function createRenderer(canvas, requestedTier, { skipSea = false } = {}) {
  const adapter = await navigator.gpu?.requestAdapter({ powerPreference: "high-performance" });
  if (!adapter) throw new Error("No WebGPU adapter available");
  const tier = Object.hasOwn(tiers, requestedTier) ? requestedTier : autoTier(adapter);
  const { samples, quality, pixels } = tiers[tier];
  const device = await adapter.requestDevice();
  let failure;
  device.lost.then((info) => {
    failure = new Error(info.message || "WebGPU device lost");
  });
  device.addEventListener("uncapturederror", (event) => {
    failure = event.error;
  });

  const context = canvas.getContext("webgpu");
  if (!context) throw new Error("WebGPU canvas unavailable");
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format });

  const scene = device.createShaderModule({ code: vertex + trace });
  const accumulation = device.createShaderModule({ code: vertex + temporal });
  const effects = device.createShaderModule({ code: vertex + post });
  const hdr = "rgba16float";
  function pipeline(module, entryPoint, target, constants) {
    return device.createRenderPipelineAsync({
      label: entryPoint,
      layout: "auto",
      vertex: { module, entryPoint: "quad" },
      fragment: { module, entryPoint, targets: [target], constants },
    });
  }
  const [shade, resolve, highlights, reduce, display] = await Promise.all([
    pipeline(scene, "trace", { format: hdr }, skipSea ? { skipSea: true } : undefined),
    pipeline(accumulation, "resolve", { format: hdr }),
    pipeline(effects, "highlights", { format: hdr }),
    pipeline(effects, "reduce", { format: hdr }),
    pipeline(effects, "display", { format }),
  ]);
  const uniform = device.createBuffer({
    size: 64,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const sampler = device.createSampler({
    minFilter: "linear",
    magFilter: "linear",
    mipmapFilter: "linear",
  });
  function bindings(program, ...resources) {
    return device.createBindGroup({
      layout: program.getBindGroupLayout(0),
      entries: resources.map((resource, binding) => ({ binding, resource })),
    });
  }
  const camera = bindings(shade, { buffer: uniform });

  let image, history, layers, prefixes, resolved, pyramid, output;
  let previous;
  let count = 0;
  let phase = 0;
  function resize() {
    const w = Math.max(1, canvas.clientWidth);
    const h = Math.max(1, canvas.clientHeight);
    const limit = device.limits.maxTextureDimension2D;
    const scale = Math.min(devicePixelRatio, limit / Math.max(w, h), Math.sqrt(pixels / (w * h)));
    const width = Math.max(1, Math.floor(w * scale));
    const height = Math.max(1, Math.floor(h * scale));
    if (image?.width === width && image.height === height) return;
    canvas.width = width;
    canvas.height = height;
    image?.destroy();
    history?.destroy();
    history = device.createTexture({
      size: [width, height, samples],
      format: hdr,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    layers = [];
    prefixes = [];
    // After a reset only the first few phases belong to the current view.
    for (let i = 0; i < samples; i++) {
      layers.push(history.createView({ dimension: "2d", baseArrayLayer: i, arrayLayerCount: 1 }));
      const view = history.createView({ dimension: "2d-array", arrayLayerCount: i + 1 });
      prefixes.push(bindings(resolve, view));
    }
    const mipLevelCount = 1 + Math.floor(Math.log2(Math.max(width, height)));
    image = device.createTexture({
      size: [width, height],
      format: hdr,
      mipLevelCount,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    resolved = image.createView({ mipLevelCount: 1 });
    let source = resolved;
    pyramid = [];
    for (let level = 1; level < mipLevelCount; level++) {
      const program = level === 1 ? highlights : reduce;
      const view = image.createView({ baseMipLevel: level, mipLevelCount: 1 });
      pyramid.push({ program, view, group: bindings(program, source, sampler) });
      source = view;
    }
    output = bindings(display, image.createView(), sampler);
    previous = undefined;
  }

  function render({
    yaw,
    pitch,
    height,
    distance,
    time,
    seed,
    offshore = 0,
    fov = 0,
    wind = defaultWind,
    direction = defaultDirection,
  }) {
    if (failure) throw failure;
    resize();
    const pose = [yaw, pitch, height, distance, seed, offshore, fov, wind, direction];
    if (!previous || pose.some((value, i) => value !== previous[i])) {
      count = phase = 0;
      previous = pose;
    }
    const [dx, dy] = jitter[phase];
    const w = image.width,
      h = image.height;
    // The shore view needs at least 36 degrees across to keep the sun in portrait.
    const pixel = fov
      ? (2 * Math.tan(fov / 2)) / h
      : Math.max((2 * Math.tan(Math.PI / 6)) / h, (2 * Math.tan(Math.PI / 10)) / w);
    device.queue.writeBuffer(
      uniform,
      0,
      new Float32Array([
        yaw,
        pitch,
        height,
        distance,
        w,
        h,
        dx / 16,
        dy / 16,
        time,
        seed,
        quality,
        pixel,
        wind,
        direction * (Math.PI / 180),
        offshore,
        fov,
      ]),
    );

    const encoder = device.createCommandEncoder();
    function draw(program, view, group) {
      const pass = encoder.beginRenderPass({
        colorAttachments: [
          {
            view,
            loadOp: "clear",
            storeOp: "store",
            clearValue: [0, 0, 0, 0],
          },
        ],
      });
      pass.setPipeline(program);
      pass.setBindGroup(0, group);
      pass.draw(3);
      pass.end();
    }
    // Replace the previous sample at this jitter offset so each phase keeps equal weight.
    draw(shade, layers[phase], camera);
    phase = (phase + 1) % samples;
    count = Math.min(count + 1, samples);
    draw(resolve, resolved, prefixes[count - 1]);
    for (const { program, view, group } of pyramid) draw(program, view, group);
    draw(display, context.getCurrentTexture().createView(), output);
    device.queue.submit([encoder.finish()]);
  }

  async function done() {
    await device.queue.onSubmittedWorkDone();
    if (failure) throw failure;
  }

  const info = adapter.info;
  const name = info?.description || [info?.vendor, info?.architecture].filter(Boolean).join(" ");
  return {
    adapter: name || "WebGPU",
    isFallbackAdapter: info?.isFallbackAdapter,
    tier,
    samples,
    render,
    done,
  };
}
