import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { bedHeight, rockHeight, rocks } from '../src/shore.js';

// Read the same geometry that the fragment uses, before shading and haze.
async function sampleShore(device, shader, noise, points) {
  const module = device.createShaderModule({ code: shader + /* wgsl */ `
    struct Probe {
      geometry: vec4f,
      sand: vec4f,
      rock: vec4f,
      tones: vec4f,
    }
    @group(0) @binding(3) var<storage, read_write> data: array<Probe>;

    // Sample a stone directly because a neighbour can hide its crown from above.
    fn faceColor(id: i32, origin: vec3f, ray: vec3f) -> vec3f {
      let r = shoreRock(id);
      let p = rockLocal(r, origin - r.center);
      let d = rockLocal(r, ray);
      let t = rockIntervals(r, p, normalize(d)).entry / length(d);
      return rockColor(origin + ray * t, rockNormal(r, p + d * t), ray, 0.003, f32(id));
    }

    @compute @workgroup_size(1)
    fn sampleShore(@builtin(global_invocation_id) index: vec3u) {
      let p = data[index.x].geometry.xy;
      let eye = vec3f(p.x, 3.0, p.y);
      let down = vec3f(0.0, -1.0, 0.0);
      let ground = groundDepth(eye, down, 1.0);
      let hit = traceRocks(eye, down, ground);
      let light = rockLight(eye + down * ground, 0.001);
      data[index.x].geometry = vec4f(3.0 - ground, 3.0 - hit.t, hit.id, light);

      let cell = vec2f(f32(index.x % 32u), f32(index.x / 32u));
      let patchUV = vec2f(4.0, 1.0) + 0.016 * cell;
      let crests = sandColor(patchUV, 0.007, 0.0, vec4f(0.0));
      let grains = sandColor(patchUV, 0.002, 0.0, band(patchUV * 194.0, 0.388));
      let deposit = vec2f(1.63, 1.42) + 0.01 * cell;
      let bed = vec3f(deposit.x, bedHeight(deposit), deposit.y);
      let objects = scatterColor(bed, down, 0.001, vec3f(0.5));
      data[index.x].sand = vec4f(crests.r, abs(grains.r - crests.r), objects.r, objects.b);

      let front = vec3f(0.0, 0.0, -1.0);
      let lower = vec3f(0.13 * cell.x, 0.065 + 0.001 * cell.y, 4.0);
      let shells = rockColor(lower, front, -front, 0.0004, 0.0);
      let kelp = rockColor(lower + vec3f(0.0, 0.13, 0.0), front, -front, 0.0004, 0.0);
      data[index.x].rock = vec4f(shells.r, kelp);

      let id = i32(index.x / 9u);
      if (id < rockCount) {
        let r = shoreRock(id);
        let offset = (f32(index.x % 9u) - 4.0) * 0.04 * r.bound;
        let center = r.center + vec3f(offset, 0.0, 0.0);
        let base = max(0.0, bedHeight(center.xz));
        let crown = faceColor(id, center, down);
        let foot = faceColor(id, vec3f(center.x, base, center.z), -front);
        data[index.x].tones = vec4f(crown.rb, foot.rb);
      }
    }
  ` });
  const pipeline = await device.createComputePipelineAsync({
    layout: 'auto', compute: { module, entryPoint: 'sampleShore' },
  });
  const count = Math.max(32 * 32, points.length);
  const input = new Float32Array(count * 16);
  points.forEach((point, i) => input.set(point, i * 16));
  const size = input.byteLength;
  const data = device.createBuffer({
    size, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
  });
  const output = device.createBuffer({ size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  const group = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [...noise, { binding: 3, resource: { buffer: data } }],
  });
  device.queue.writeBuffer(data, 0, input);
  const encoder = device.createCommandEncoder();
  const pass = encoder.beginComputePass();
  pass.setPipeline(pipeline);
  pass.setBindGroup(0, group);
  pass.dispatchWorkgroups(count);
  pass.end();
  encoder.copyBufferToBuffer(data, 0, output, 0, size);
  device.queue.submit([encoder.finish()]);
  await output.mapAsync(GPUMapMode.READ);
  const values = new Float32Array(output.getMappedRange());
  const result = Array.from({ length: count }, (_, i) => Array.from(values.subarray(i * 16, i * 16 + 16)));
  output.unmap();
  output.destroy();
  data.destroy();
  return result;
}

test('the live beach draws the shared bed, two-tone stones and long soft shadows', async t => {
  const browser = await chromium.launch({
    args: [
      '--enable-unsafe-webgpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
      '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--disable-vulkan-surface',
    ],
  });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route('http://localhost/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/') return route.fulfill({ contentType: 'text/html', body: '<canvas></canvas>' });
    if (!/^\/src\/\w+\.js$/.test(path)) return route.abort();
    return route.fulfill({ path: '.' + path });
  });
  await page.goto('http://localhost/');
  const samples = rocks.flatMap(r => [[r.x, r.z], [r.x + 0.6 * r.rx, r.z]]);
  // Cross the isolated southern stone's shadow one and five metres down-sun.
  const strip = z => Array.from({ length: 401 }, (_, i) => [3.5 + 0.005 * i, z]);
  const points = [...samples, [2.74, -5.64], [2.74, -5.25], ...strip(-7.42), ...strip(-11.88)];
  await page.addScriptTag({ content: sampleShore.toString() });
  const { probes, cap, foot, sunlit, shade } = await page.evaluate(async points => {
    const { beachWGSL, createRenderer, createNoiseBindings } = await import('/src/renderer.js');
    const canvas = document.querySelector('canvas');
    const { draw, device } = await createRenderer(canvas);
    try {
      const probes = await sampleShore(device, beachWGSL, createNoiseBindings(device), points);
      draw({ width: 320, height: 180, time: 4, seed: 1, yaw: 0, pitch: -0.075, z: 0, heightMeters: 1.6 });
      const image = new OffscreenCanvas(320, 180).getContext('2d');
      image.drawImage(canvas, 0, 0);
      function mean(x, y, w, h) {
        const pixels = image.getImageData(x, y, w, h).data;
        let sum = 0;
        for (let i = 0; i < pixels.length; i += 4) sum += pixels[i] + pixels[i + 1] + pixels[i + 2];
        return sum / (3 * w * h);
      }
      // The high crown and tide line of the right foreground group, then
      // two areas of dry sand at the same distance in front of it.
      return {
        probes, cap: mean(211, 105, 23, 10), foot: mean(211, 127, 23, 8),
        sunlit: mean(310, 144, 9, 5), shade: mean(278, 144, 9, 5),
      };
    } finally {
      device.destroy();
    }
  }, points);

  for (const [i, [x, z]] of samples.entries()) {
    const [ground, top, id] = probes[i];
    const bed = Math.max(0, bedHeight(x, z));
    const heights = rocks.map(r => rockHeight(r, x, z) ?? -Infinity);
    const expected = Math.max(bed, ...heights);
    assert.ok(Math.abs(ground - bed) < 0.0001, `bed at ${x}, ${z}`);
    assert.ok(Math.abs(top - expected) < 0.0001, `surface at ${x}, ${z}`);
    assert.equal(id, heights.indexOf(expected));
  }
  const [contact, clear, ...shadow] = probes.slice(samples.length, points.length).map(p => p[3]);
  assert.ok(contact < 0.8 && clear > 0.99, `contact ${contact}, open sand ${clear}`);
  const penumbra = values => values.filter(v => v > 0.58 && v < 0.97).length;
  const near = penumbra(shadow.slice(0, 401));
  const far = penumbra(shadow.slice(401));
  assert.ok(near > 0 && far > 2 * near, `shadow edge widths ${near}, ${far}`);
  const sand = probes.map(p => p.slice(4, 8));
  const rows = Array.from({ length: 32 }, (_, i) => sand.slice(i * 32, i * 32 + 32).map(s => s[0]));
  assert.ok(rows.every(row => Math.max(...row) - Math.min(...row) > 0.16), 'ripple relief');
  assert.ok(sand.filter(([, grain]) => grain > 0.025).length > 200, 'resolved grain');
  assert.ok(sand.some(([, , red, blue]) => red > 0.78 && blue > 0.5), 'pale shell');
  assert.ok(sand.some(([, , red]) => red < 0.32), 'embedded objects shade the bed');
  assert.ok(sand.some(([, , red, blue]) => red === 0.5 && blue === 0.5), 'open sand between objects');
  for (const i of rocks.keys()) {
    const band = probes.slice(i * 9, i * 9 + 9);
    const mean = channel => band.reduce((sum, p) => sum + p[channel], 0) / band.length;
    const [red, blue, baseRed, baseBlue] = [12, 13, 14, 15].map(mean);
    assert.ok(red > 0.32 && red > blue, `rock ${i} pale mineral crown R ${red}, B ${blue}`);
    const contrast = (red + blue - baseRed - baseBlue) / 2;
    assert.ok(contrast > 0.15, `rock ${i} crown to wet foot contrast ${contrast}`);
  }
  const rock = probes.map(p => p.slice(8, 12));
  assert.ok(rock.filter(([red]) => red > 0.72).length > 5, 'bright barnacle rims');
  assert.ok(rock.filter(([, r, g, b]) => g > r && g - b > 0.16).length > 5, 'olive weed blades');
  assert.ok(cap > foot + 20, `mineral cap ${cap}, wet foot ${foot}`);
  assert.ok(sunlit > shade + 25, `lit sand ${sunlit}, cast shadow ${shade}`);
});
