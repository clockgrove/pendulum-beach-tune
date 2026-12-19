import { defaultDirection, defaultWind } from "./controls.js";
import { contactSize, shadowProjection, shoreGeometry, vertexFloats } from "./objects.js";
import { weatherSceneWGSL } from "./scene.js";
import { cloudNoise, sunDirection } from "./weather.js";
import { createSwash } from "./swash.js";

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

export const cameraBasisWGSL = /* wgsl */ `
fn cameraBasis() -> mat3x3f {
  let yaw = frame.camera.x;
  let pitch = frame.camera.y;
  let right = vec3f(cos(yaw), 0, -sin(yaw));
  let forward = vec3f(sin(yaw) * cos(pitch), sin(pitch), cos(yaw) * cos(pitch));
  let up = cross(forward, right);
  return mat3x3f(right, up, forward);
}
`;

const trace = `
${weatherSceneWGSL}

struct Frame {
  camera: vec4f,
  viewport: vec4f,
  settings: vec4f,
  wind: vec4f,
  solar: vec4f,
  cloudTravel: vec2f,
}
@group(0) @binding(0) var<uniform> frame: Frame;

const nearClip = 0.02;

fn hdrColor(rgb: vec3f) -> vec4f {
  let luminance = dot(rgb, vec3f(0.2126, 0.7152, 0.0722));
  return vec4f(rgb, log2(max(luminance, 0.0001)));
}

fn cameraEye() -> vec3f {
  return vec3f(frame.wind.z, frame.camera.zw);
}
${cameraBasisWGSL}
struct Surface {
  @location(0) color: vec4f,
  @builtin(frag_depth) depth: f32,
}

@fragment fn trace(point: ScreenPoint) -> Surface {
  let eye = cameraEye();
  let basis = cameraBasis();
  let pixel = frame.settings.w;
  let p = (point.position.xy + frame.viewport.zw - 0.5 * frame.viewport.xy) * pixel;
  let ray = normalize(basis * vec3f(p.x, -p.y, 1));
  let shore = shoreDistance(eye, ray);
  let distanceM = shore.distanceM;
  var rgb = radiance(ray, eye, shore, frame.settings.x, frame.settings.y, frame.settings.z, pixel);
  if (eye.y > base && ray.y < 0.0) {
    rgb = cloudLayer(rgb, eye, ray, distanceM, 20 + 10 * i32(frame.settings.z));
  }
  return Surface(hdrColor(rgb), 1.0 - nearClip / (distanceM * dot(ray, basis[2])));
}

struct MeshPoint {
  @builtin(position) position: vec4f,
  @location(0) world: vec3f,
  @location(1) normal: vec3f,
  @location(2) color: vec3f,
  @location(3) @interpolate(flat) kind: f32,
}

@vertex fn project(@location(0) world: vec3f, @location(1) normal: vec3f,
                   @location(2) color: vec3f, @location(3) kind: f32) -> MeshPoint {
  let p = transpose(cameraBasis()) * (world - cameraEye());
  let jitter = frame.viewport.zw * vec2f(-1, 1);
  let xy = 2.0 * (p.xy / frame.settings.w + jitter * p.z) / frame.viewport.xy;
  return MeshPoint(vec4f(xy, p.z - nearClip, p.z), world, normal, color, kind);
}

@fragment fn material(point: MeshPoint) -> @location(0) vec4f {
  let eye = cameraEye();
  return hdrColor(objectColor(point.world, normalize(point.normal), point.color, point.kind,
                              eye, frame.settings.w, frame.settings.z));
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

override redGain: f32;
override greenGain: f32;
override blueGain: f32;
override saturation: f32;
override contrast: f32;
override shadowRed: f32;
override highlightBlue: f32;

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
  let gain = vec3f(redGain, greenGain, blueGain);
  let x = max((base + bloom) * exposure * gain, vec3f(0));
  var film = x * (x + 0.06) / (x * (x + 0.33) + 0.09);
  var warm = 0.0;
  if (highlightBlue != 1.0) {
    warm = smoothstep(0.0, 0.18, film.r - film.b);
  }
  if (saturation != 1.0 || contrast != 1.0) {
    let luminance = dot(film, vec3f(0.2126, 0.7152, 0.0722));
    let color = mix(vec3f(luminance), film, saturation);
    let middleGrey = 0.18;
    film = clamp(middleGrey * pow(max(color / middleGrey, vec3f(0)), vec3f(contrast)), vec3f(0), vec3f(1));
  }
  if (shadowRed != 1.0 || highlightBlue != 1.0) {
    let luminance = dot(film, vec3f(0.2126, 0.7152, 0.0722));
    film.r *= mix(shadowRed, 1.0, smoothstep(0.0, 0.18, luminance));
    film.b *= mix(1.0, highlightBlue, warm * smoothstep(0.18, 1.0, luminance));
    film = clamp(film, vec3f(0), vec3f(1));
  }
  let srgb = select(1.055 * pow(film, vec3f(1.0 / 2.4)) - 0.055,
                    12.92 * film, film <= vec3f(0.0031308));
  let dither = fract(52.982 * fract(dot(point.position.xy, vec2f(0.06711, 0.00584))));
  return vec4f(srgb + (dither - 0.5) / 255.0, 1);
}
`;

export async function createRenderer(canvas, requestedTier, { skipSea = false, photography = {} } = {}) {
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
  const depthStencil = { format: "depth32float", depthWriteEnabled: true, depthCompare: "less-equal" };
  const buffers = [{
    arrayStride: 4 * vertexFloats,
    attributes: [
      { shaderLocation: 0, format: "float32x3", offset: 0 },
      { shaderLocation: 1, format: "float32x3", offset: 12 },
      { shaderLocation: 2, format: "float32x3", offset: 24 },
      { shaderLocation: 3, format: "float32", offset: 36 },
    ],
  }];
  function pipeline(module, entryPoint, target, { depthStencil, constants } = {}) {
    return device.createRenderPipelineAsync({
      label: entryPoint,
      layout: "auto",
      vertex: { module, entryPoint: "quad" },
      fragment: { module, entryPoint, targets: [target], constants },
      depthStencil,
    });
  }
  const {
    exposure = 0,
    balance = [1, 1, 1],
    saturation = 1,
    contrast = 1,
    shadowRed = 1,
    highlightBlue = 1,
    azimuth,
  } = photography;
  const projection = shadowProjection(azimuth);
  const shadowConstants = {
    shadowWidth: projection.width,
    shadowCenterY: projection.centerY,
    shadowSpan: projection.near - projection.far,
  };
  const [redGain, greenGain, blueGain] = balance.map((gain) => gain * 2 ** exposure);
  const [shade, objects, sunlight, resolve, highlights, reduce, display] = await Promise.all([
    pipeline(scene, "trace", { format: hdr }, { depthStencil, constants: { skipSea, ...shadowConstants } }),
    device.createRenderPipelineAsync({
      label: "objects",
      layout: "auto",
      vertex: { module: scene, entryPoint: "project", buffers },
      fragment: { module: scene, entryPoint: "material", targets: [{ format: hdr }], constants: shadowConstants },
      depthStencil,
    }),
    device.createRenderPipelineAsync({
      label: "sunlight",
      layout: "auto",
      vertex: { module: scene, entryPoint: "shadowVertex", buffers, constants: shadowConstants },
      depthStencil,
    }),
    pipeline(accumulation, "resolve", { format: hdr }),
    pipeline(effects, "highlights", { format: hdr }),
    pipeline(effects, "reduce", { format: hdr }),
    pipeline(effects, "display", { format }, {
      constants: { redGain, greenGain, blueGain, saturation, contrast, shadowRed, highlightBlue },
    }),
  ]);
  const uniform = device.createBuffer({
    size: 96,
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
      entries: resources
        .map((resource, binding) => ({ binding, resource }))
        .filter(({ resource }) => resource !== null),
    });
  }
  function upload(data, usage) {
    const buffer = device.createBuffer({ size: data.byteLength, usage, mappedAtCreation: true });
    new data.constructor(buffer.getMappedRange()).set(data);
    buffer.unmap();
    return buffer;
  }
  const shadowSize = quality === 0 ? [2048, 1024] : [4096, 2048];
  const geometry = shoreGeometry(shadowSize, projection);
  const { visibleIndexCount } = geometry;
  const vertices = upload(geometry.vertices, GPUBufferUsage.VERTEX);
  const indices = upload(geometry.indices, GPUBufferUsage.INDEX);
  function drawGeometry(pass, indexCount) {
    pass.setVertexBuffer(0, vertices);
    pass.setIndexBuffer(indices, "uint32");
    pass.drawIndexed(indexCount);
  }

  const shadow = device.createTexture({
    size: shadowSize,
    format: depthStencil.format,
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
  }).createView();
  const lightCamera = bindings(sunlight, { buffer: uniform });
  let shadowElevation;
  function drawShadows(encoder) {
    const pass = encoder.beginRenderPass({
      colorAttachments: [],
      depthStencilAttachment: {
        view: shadow, depthLoadOp: "clear", depthClearValue: 1, depthStoreOp: "store",
      },
    });
    pass.setPipeline(sunlight);
    pass.setBindGroup(0, lightCamera);
    drawGeometry(pass, geometry.indices.length);
    pass.end();
  }

  const compare = device.createSampler({ compare: "less-equal", minFilter: "linear", magFilter: "linear" });
  const contacts = device.createTexture({
    size: contactSize,
    format: "r8unorm",
    usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING,
  });
  device.queue.writeTexture({ texture: contacts }, geometry.contacts, { bytesPerRow: contactSize[0] }, contactSize);

  const swash = createSwash();
  const size = [swash.width, swash.height];
  const usage = GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING;
  const flow = device.createTexture({ size, format: "rgba16float", usage });
  const terrain = device.createTexture({ size, format: "rg16float", usage });
  const foam = device.createTexture({ label: "foam", size, format: "rgba16float", usage });
  const grid = device.createBuffer({
    size: 16,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const water = new Float16Array(4 * swash.depth.length);
  const ground = new Float16Array(2 * swash.depth.length);
  const film = new Float16Array(4 * swash.depth.length);
  function uploadSwash() {
    const { depth, vx, vz, breaking, bed, wetness, x0, z0, spacing, width } = swash;
    for (let i = 0; i < depth.length; i++) {
      water[4 * i] = depth[i];
      water[4 * i + 1] = vx[i];
      water[4 * i + 2] = vz[i];
      water[4 * i + 3] = breaking[i];
      ground[2 * i] = bed[i];
      ground[2 * i + 1] = wetness[i];
      const row = Math.floor(i / width);
      film[4 * i] = swash.foam[i];
      film[4 * i + 1] = swash.reach[row];
      film[4 * i + 2] = swash.strand[row];
    }
    device.queue.writeTexture({ texture: flow }, water, { bytesPerRow: 8 * width }, size);
    device.queue.writeTexture({ texture: terrain }, ground, { bytesPerRow: 4 * width }, size);
    device.queue.writeTexture({ texture: foam }, film, { bytesPerRow: 8 * width }, size);
    device.queue.writeBuffer(grid, 0, new Float32Array([x0, z0, spacing, 0]));
  }
  const fields = [sampler, flow.createView(), { buffer: grid }, terrain.createView(), ...cloudNoise(device)];
  const camera = bindings(shade, { buffer: uniform }, shadow, compare, contacts.createView(), ...fields, foam.createView());
  const objectCamera = bindings(objects, { buffer: uniform }, shadow, compare, null, ...fields);

  let image, history, depth, depthView, layers, prefixes, resolved, pyramid, output;
  let previous, drift;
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
    depth?.destroy();
    depth = device.createTexture({
      size: [width, height],
      format: depthStencil.format,
      usage: GPUTextureUsage.RENDER_ATTACHMENT,
    });
    depthView = depth.createView();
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
    sun = 5,
    clouds = "clear",
    frozen = false,
  }) {
    if (failure) throw failure;
    resize();
    if (swash.update({ time, seed, wind, direction, distance, frozen })) uploadSwash();
    const angle = direction * (Math.PI / 180);
    const vx = wind * Math.sin(angle);
    const vz = wind * Math.cos(angle);
    // The wind at the start of each live interval owns that interval.
    // A frozen seek or a fresh timeline starts with constant wind from t=0.
    if (frozen || (drift && time < drift.time)) drift = undefined;
    const x = drift ? drift.x + (time - drift.time) * drift.vx : time * vx;
    const z = drift ? drift.z + (time - drift.time) * drift.vz : time * vz;
    if (!frozen) drift = { time, x, z, vx, vz };
    const pose = [yaw, pitch, height, distance, seed, offshore, fov, wind, direction, sun, clouds, frozen ? time : null];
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
        angle,
        offshore,
        fov,
        ...sunDirection(sun, azimuth),
        clouds === "overcast" ? 2 : clouds === "scattered" ? 1 : 0,
        x,
        z,
      ]),
    );

    const encoder = device.createCommandEncoder();
    if (sun !== shadowElevation) {
      drawShadows(encoder);
      shadowElevation = sun;
    }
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
    const beach = encoder.beginRenderPass({
      colorAttachments: [{ view: layers[phase], loadOp: "clear", storeOp: "store", clearValue: [0, 0, 0, 0] }],
      depthStencilAttachment: {
        view: depthView, depthLoadOp: "clear", depthClearValue: 1, depthStoreOp: "discard",
      },
    });
    beach.setPipeline(shade);
    beach.setBindGroup(0, camera);
    beach.draw(3);
    beach.setPipeline(objects);
    beach.setBindGroup(0, objectCamera);
    drawGeometry(beach, visibleIndexCount);
    beach.end();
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
    swash,
    render,
    done,
  };
}
