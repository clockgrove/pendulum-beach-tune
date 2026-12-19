import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";
import { sceneWGSL } from "../src/scene.js";

const probes = /* wgsl */ `
struct Frame { wind: vec4f, settings: vec4f }
var<private> frame: Frame;
@group(0) @binding(0) var<storage, read_write> samples: array<vec4f>;

@compute @workgroup_size(64)
fn probe(@builtin(global_invocation_id) id: vec3u) {
  let up = vec3f(0, 1, 0);
  let grazing = normalize(vec3f(1, -0.02, 0));
  let glint = reflect(sun, up);
  let p = vec2f(f32(id.x) * 0.001, 0.31);
  let v = vec2f(-0.28, 0.13);
  let a = causticLight(p, 0.05, v, 0.0, 0.0002, 1.0);
  let b = causticLight(p, 0.05, v, 0.12, 0.0002, 1.0);
  let still = causticLight(p, 0.05, vec2f(0), 0.12, 0.0002, 1.0);
  let shade = causticLight(p, 0.05, v, 0.0, 0.0002, 0.0);
  samples[id.x] = vec4f(a, b, still, shade);

  if (id.x == 0u) {
    let ray = vec3f(0.8, -0.6, 0);
    let distant = causticLight(p, 0.05, v, 0.0, 0.03, 1.0);
    samples[512] = vec4f(bedRay(ray, up, 0.1, vec2f(0)), distant);
    let bottom = sand(-up, p, p, 1, 1, 0.001, 0.001, 0, 1);
    samples[513] = vec4f(waterBody(bottom, 0.01), 0);
    samples[514] = vec4f(waterBody(bottom, 0.14), 0);
    samples[515] = vec4f(waterBody(bottom, 0.33), 0);
    samples[516] = vec4f(waterSurface(-up, up, 0.03, 0, 0, bottom), 0);
    samples[517] = vec4f(waterSurface(grazing, up, 0.03, 0, 0, bottom), 0);
    samples[518] = vec4f(waterSurface(grazing, up, 0.03, 0, 0, vec3f(0)), 0);
    samples[519] = vec4f(bottom, 0);
    samples[520] = vec4f(waterSurface(glint, up, 0.03, 0, 1, bottom), 0);
    samples[521] = vec4f(waterSurface(glint, up, 0.03, 0, 0, bottom), 0);
    samples[522] = vec4f(waterBody(bottom, 0.08), 0);
    let shore = normalize(vec3f(0.3, -0.55, 0.79));
    samples[523] = vec4f(waterSurface(shore, up, 0.05, 0, 1, waterBody(bottom, 0.14)), 0);
  }
}
`;

test("shallow water refracts the bed, reflects the sky and focuses moving sunlight", { timeout: 120_000 }, async () => {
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
    await page.route("http://localhost/", route => route.fulfill({ contentType: "text/html", body: "" }));
    await page.goto("http://localhost/");
    const output = await page.evaluate(async code => {
      const device = await (await navigator.gpu.requestAdapter()).requestDevice();
      const module = device.createShaderModule({ code });
      const pipeline = await device.createComputePipelineAsync({
        layout: "auto", compute: { module, entryPoint: "probe" },
      });
      const size = 524 * 16;
      const buffer = device.createBuffer({ size, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
      const read = device.createBuffer({ size, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
      const group = device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer } }],
      });
      const encoder = device.createCommandEncoder();
      const pass = encoder.beginComputePass();
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, group);
      pass.dispatchWorkgroups(8);
      pass.end();
      encoder.copyBufferToBuffer(buffer, 0, read, 0, size);
      device.queue.submit([encoder.finish()]);
      await read.mapAsync(GPUMapMode.READ);
      const values = new Float32Array(read.getMappedRange());
      return Array.from({ length: size / 16 }, (_, i) => Array.from(values.subarray(i * 4, i * 4 + 4)));
    }, sceneWGSL + probes);
    const line = output.slice(0, 512);
    const [trace, shallow, green, blue, down, grazing, sky, bed, glint, shaded, wash, shore] = output.slice(512);
    // Snell's law takes the horizontal component from 0.8 to 0.6 in water.
    assert.ok(Math.abs(trace[0] - 0.075) < 0.001 && Math.abs(trace[2] - 0.125) < 0.001);
    assert.equal(trace[1], 0);
    assert.ok(shallow[0] > shallow[1] && shallow[1] > shallow[2]);
    assert.ok(wash[0] > wash[1] && wash[1] > wash[2]);
    assert.ok(green[1] > green[0] && green[1] > green[2]);
    assert.ok(shore[1] > 1.15 * Math.max(shore[0], shore[2]), "green survives the reflected sky");
    assert.ok(blue[2] > blue[1] && blue[1] > blue[0]);
    for (let c = 0; c < 3; c++) {
      assert.ok(Math.abs(down[c] - bed[c]) < 0.1 * bed[c]);
      assert.ok(sky[c] > 0.5 * grazing[c] && grazing[c] - sky[c] < 0.3 * bed[c]);
      assert.ok(glint[c] > 2 * shaded[c]);
    }
    assert.equal(trace[3], 1, "unresolved cells should leave the mean light unchanged");
    assert.ok(line.every(([, , , shade]) => shade === 0), "no focused light in shadow");
    assert.ok(line.filter(([a, b]) => a > 3 && b < 1).length > 5, "ridges leave old positions");
    assert.ok(line.filter(([a, b]) => b > 3 && a < 1).length > 5, "ridges reach new positions");
    assert.ok(line.filter(([, b, still]) => b > 3 && still < 1).length > 5, "ridges follow the current");
  } finally {
    await browser.close();
  }
});
