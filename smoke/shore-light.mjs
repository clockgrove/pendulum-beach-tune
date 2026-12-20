import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";
import { sceneShader } from "../src/scene.js";

// Three cuts across the isolated inland boulder's shadow, spaced 5 mm per sample.
const probe = /* wgsl */ `
@group(0) @binding(1) var<storage, read_write> lightSamples: array<f32>;

@compute @workgroup_size(64)
fn probe(@builtin(global_invocation_id) id: vec3u) {
  let distanceAlong = array(1.51, 2.0, 4.0)[id.y];
  let across = (f32(id.x) - 256.0) * 0.005;
  let down = -normalize(sun.xz);
  let p = boulders[6].center.xz + down * distanceAlong + vec2f(-down.y, down.x) * across;
  lightSamples[id.y * 512u + id.x] = rockLight(vec3f(p.x, bedHeight(p), p.y), 0.001);
}
`;

test(
  "rock shadows darken at contact and soften across metres of sand",
  {
    timeout: 30_000,
  },
  async (t) => {
    const browser = await chromium.launch({
      args: [
        "--enable-unsafe-webgpu",
        "--use-angle=swiftshader",
        "--enable-unsafe-swiftshader",
        "--enable-features=Vulkan",
        "--use-vulkan=swiftshader",
        "--disable-vulkan-surface",
      ],
    });
    t.after(() => browser.close());
    const page = await browser.newPage();
    await page.route("http://localhost/", (route) =>
      route.fulfill({ contentType: "text/html", body: "<!doctype html>" }),
    );
    await page.goto("http://localhost/");
    const samples = await page.evaluate(async (code) => {
      const adapter = await navigator.gpu.requestAdapter();
      const device = await adapter.requestDevice();
      const pipeline = await device.createComputePipelineAsync({
        layout: "auto",
        compute: {
          module: device.createShaderModule({ code }),
          entryPoint: "probe",
        },
      });
      const size = 3 * 512 * 4;
      const output = device.createBuffer({
        size,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
      });
      const readback = device.createBuffer({
        size,
        usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
      });
      const encoder = device.createCommandEncoder();
      const pass = encoder.beginComputePass();
      pass.setPipeline(pipeline);
      pass.setBindGroup(
        0,
        device.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries: [{ binding: 1, resource: { buffer: output } }],
        }),
      );
      pass.dispatchWorkgroups(8, 3);
      pass.end();
      encoder.copyBufferToBuffer(output, 0, readback, 0, size);
      device.queue.submit([encoder.finish()]);
      await readback.mapAsync(GPUMapMode.READ);
      return Array.from(new Float32Array(readback.getMappedRange()));
    }, sceneShader + probe);

    const near = samples.slice(512, 1024);
    const far = samples.slice(1024);
    assert.ok(samples[256] < near[256] - 0.05, "darker at the rock's foot");
    for (const row of [near, far]) {
      assert.ok(row[256] < 0.65, "shadow reaches the centre");
      assert.ok(row[0] > 0.95 && row.at(-1) > 0.95, "sunlit on both sides");
    }
    const width = (row) =>
      row.filter((light) => light > 0.6 && light < 0.95).length;
    assert.ok(
      width(near) > 0 && width(far) > 1.5 * width(near),
      "penumbra widens",
    );
  },
);
