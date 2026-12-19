import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { cameraBasisWGSL } from "../src/renderer.js";
import { sceneWGSL } from "../src/scene.js";

async function withBeach(run) {
  const browser = await chromium.launch({
    args: [
      "--enable-unsafe-webgpu",
      "--use-angle=swiftshader",
      "--enable-features=Vulkan",
      "--use-vulkan=swiftshader",
      "--disable-vulkan-surface",
      "--disable-gpu-compositing",
    ],
  });
  try {
    const page = await browser.newPage();
    await page.route("http://localhost/", route =>
      route.fulfill({ contentType: "text/html", body: '<canvas width="64" height="32"></canvas>' }),
    );
    await page.route(/^http:\/\/localhost\/src\/[\w-]+\.js$/, route => {
      const { pathname } = new URL(route.request().url());
      return route.fulfill({ path: fileURLToPath(new URL(".." + pathname, import.meta.url)) });
    });
    await page.goto("http://localhost/");
    await run(page);
  } finally {
    await browser.close();
  }
}

test("distant sand meets the sky without a dark seam at dusk and under overcast", async () => {
  await withBeach(async page => {
    const { samples, views } = await page.evaluate(async () => {
      const { createRenderer } = await import("/src/renderer.js");
      const { Camera, viewOptions } = await import("/src/controls.js");
      const canvas = document.querySelector("canvas");
      const renderer = await createRenderer(canvas, "low");
      const copy = new OffscreenCanvas(64, 32).getContext("2d");
      // Centre the sand plane's vanishing line between rows 15 and 16.
      const yaw = -0.05;
      const pitch = Math.atan(-0.029 * Math.sin(yaw));
      const samples = [];
      for (const query of ["sun=-3", "clouds=overcast"]) {
        const options = viewOptions("?t=12&" + query);
        renderer.render({ ...new Camera(), ...options, yaw, pitch, fov: 0.008, frozen: true });
        copy.drawImage(canvas, 0, 0);
        await renderer.done();
        samples.push(Array.from(copy.getImageData(32, 15, 1, 2).data));
      }
      // The gap between the headland and two offshore stacks moves
      // right as we walk north with the same heading.
      const views = [];
      for (const distance of [0, 24]) {
        const options = viewOptions("?t=12&clouds=overcast");
        renderer.render({ ...new Camera(), ...options, distance, yaw: 0.25, pitch: 0.037, fov: 0.205, frozen: true });
        copy.drawImage(canvas, 0, 0);
        await renderer.done();
        const row = copy.getImageData(0, 20, 64, 1).data;
        views.push(Array.from(row.filter((_, i) => i % 4 === 1)));
      }
      return { samples, views };
    });
    for (const rgba of samples) {
      for (let c = 0; c < 3; c++) {
        assert.ok(rgba[c] > 0);
        assert.ok(Math.abs(rgba[c] - rgba[c + 4]) <= 1, `sky and sand differ beyond dithering: ${rgba}`);
      }
    }
    const [beach, north] = views;
    assert.ok(beach[45] > beach[38] + 50 && beach[45] > beach[52] + 50, "sky between the two stacks");
    assert.ok(beach[48] > north[48] + 50 && north[58] > north[48] + 50, "stack shifts as the eye moves");
  });
});

const originalPostcard = { offshore: -32, distance: 40, height: 44, yaw: 187, pitch: -5, fov: 43 };
const coastProbes = /* wgsl */ `
${cameraBasisWGSL}
struct Frame { camera: vec4f, wind: vec4f, settings: vec4f }
var<private> frame: Frame;
@group(0) @binding(0) var<storage, read_write> samples: array<vec4f>;

@compute @workgroup_size(1)
fn probe(@builtin(global_invocation_id) id: vec3u) {
  frame.settings = vec4f(12, 8, 0, 0.001);
  frame.wind = vec4f(6, 4.36, 0, 0);
  var eye = vec3f(1, 2, 0);
  var ray = vec3f(0, -1, 0);
  if (id.x < 2u) {
    eye = vec3f(select(-32.0, -36.0, id.x == 1u), 44, 40);
    ray = normalize(vec3f(-32, 2.48, 140) - eye);
  } else if (id.x < 4u) {
    eye = vec3f(360, 320, 0);
    ray = normalize(vec3f(0.445, -1, 0));
  } else if (id.x < 7u) {
    eye.z = array<f32, 3>(0, 76, 120)[id.x - 4u];
  } else {
    // Pixel (1766, 248) grazes the first ridge in the original 1920 × 1080 postcard view.
    eye = vec3f(${originalPostcard.offshore}, ${originalPostcard.height}, ${originalPostcard.distance});
    let yaw = radians(f32(${originalPostcard.yaw}));
    let pitch = radians(f32(${originalPostcard.pitch}));
    frame.camera = vec4f(yaw, pitch, 0, 0);
    frame.settings.w = 2.0 * tan(radians(f32(${originalPostcard.fov})) * 0.5) / 1080.0;
    let p = (vec2f(1766.5, 248.5) - vec2f(960, 540)) * frame.settings.w;
    ray = normalize(cameraBasis() * vec3f(p.x, -p.y, 1));
  }
  var shore = shoreDistance(eye, ray);
  if (id.x == 2u || id.x == 3u) {
    // Exercise both possible roundings of the open-sea hit, one float apart.
    let plane = beachDistance(eye, ray);
    shore.distanceM = bitcast<f32>(bitcast<u32>(plane) - (id.x - 2u));
    let color = radiance(ray, eye, shore, 12, 8, 0, frame.settings.w);
    samples[id.x] = vec4f(color, f32(shore.landform));
  } else {
    let p = eye + ray * shore.distanceM;
    samples[id.x] = vec4f(p, f32(shore.landform));
  }
}
`;

test("inland bluffs, open sea and exposed spits keep their surfaces", { timeout: 120_000 }, async () => {
  await withBeach(async page => {
    const [low, high] = await page.evaluate(async code => {
      const device = await (await navigator.gpu.requestAdapter()).requestDevice();
      const module = device.createShaderModule({ code });
      const pipeline = await device.createComputePipelineAsync({
        layout: "auto", compute: { module, entryPoint: "probe" },
      });
      const count = 8;
      const size = count * 16;
      const buffer = device.createBuffer({ size, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
      const read = device.createBuffer({ size, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
      const grid = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
      device.queue.writeBuffer(grid, 0, new Float32Array([-14, -10, 0.2, 0]));
      const dimensions = [120, 700];
      const usage = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST;
      const flow = device.createTexture({ size: dimensions, format: "r8unorm", usage });
      const empty = device.createTexture({ size: dimensions, format: "r8unorm", usage }).createView();
      const shadows = device.createTexture({ size: [1, 1], format: "depth24plus", usage }).createView();
      const group = device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer } },
          { binding: 1, resource: shadows },
          { binding: 2, resource: device.createSampler({ compare: "less-equal" }) },
          { binding: 3, resource: empty },
          { binding: 4, resource: device.createSampler() },
          { binding: 5, resource: flow.createView() },
          { binding: 6, resource: { buffer: grid } },
          { binding: 7, resource: empty },
          { binding: 10, resource: empty },
        ],
      });
      const results = [];
      for (const depth of [51, 102]) {
        const water = new Uint8Array(dimensions[0] * dimensions[1]).fill(depth);
        device.queue.writeTexture({ texture: flow }, water, { bytesPerRow: dimensions[0] }, dimensions);
        const encoder = device.createCommandEncoder();
        const pass = encoder.beginComputePass();
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, group);
        pass.dispatchWorkgroups(count);
        pass.end();
        encoder.copyBufferToBuffer(buffer, 0, read, 0, size);
        device.queue.submit([encoder.finish()]);
        await read.mapAsync(GPUMapMode.READ);
        const values = new Float32Array(read.getMappedRange());
        results.push(Array.from({ length: count }, (_, i) => Array.from(values.subarray(i * 4, i * 4 + 4))));
        read.unmap();
      }
      return results;
    }, sceneWGSL + coastProbes);
    const [parallel, outward, sea, rounded] = low;
    for (const hit of [parallel, outward]) {
      assert.equal(hit[3], -1, `expected the bluff at ${hit}`);
      assert.ok(Math.abs(hit[1] - 2.48) < 0.08 && Math.abs(hit[2] - 140) < 0.2, `bluff hit at ${hit}`);
    }
    const [x, y, z, landform] = low[7];
    const distance = Math.hypot(x - originalPostcard.offshore, y - originalPostcard.height, z - originalPostcard.distance);
    assert.equal(landform, -1, "expected the postcard bluff");
    assert.ok(Math.abs(distance - 502.6) < 0.1, `expected the first ridge, hit at ${distance} m`);
    assert.equal(sea[3], -2);
    for (let c = 0; c < 3; c++) {
      assert.ok(Math.abs(sea[c] - rounded[c]) < 0.001, `open sea changed from ${sea} to ${rounded}`);
    }
    for (const [samples, level] of [[low, 0.2], [high, 0.4]]) {
      assert.ok(Math.abs(samples[4][1] - level) < 0.001, "undisplaced wash follows the water level");
      assert.ok(Math.abs(samples[5][1] - 0.46 * level) < 0.005, "wash fades as the spit emerges");
      assert.ok(Math.abs(samples[6][1]) < 0.001, "exposed sand stays at sea level");
    }
  });
});
