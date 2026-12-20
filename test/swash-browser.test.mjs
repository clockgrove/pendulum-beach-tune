import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { openWebGPUPage } from "../smoke/webgpu-page.mjs";

async function openShore(t, query) {
  const page = await openWebGPUPage(t, {
    baseURL: "http://127.0.0.1",
    viewport: { width: 144, height: 96 },
  });
  await page.route("**/*", (route) => {
    const { pathname } = new URL(route.request().url());
    if (!/^\/(index\.html|style\.css|src\/\w+\.js)$/.test(pathname))
      return route.abort();
    return route.fulfill({
      path: fileURLToPath(new URL(".." + pathname, import.meta.url)),
    });
  });
  await page.addInitScript(() => {
    window.uploads = { count: 0 };
    const queue = GPUQueue.prototype;
    const writeTexture = queue.writeTexture;
    queue.writeTexture = function (destination, data, ...rest) {
      const format = destination.texture.format;
      window.uploads[format] = data.slice();
      window.uploads.count++;
      return writeTexture.call(this, destination, data, ...rest);
    };
    const writeBuffer = queue.writeBuffer;
    queue.writeBuffer = function (buffer, offset, data, ...rest) {
      window.uploads.view = data.slice();
      return writeBuffer.call(this, buffer, offset, data, ...rest);
    };
  });
  await page.goto("/index.html?" + query);
  await page.waitForFunction(() => window.beachReady);
  return page;
}

test("frozen benchmark shares one deterministic solve with sound and WebGPU", async (t) => {
  const page = await openShore(t, "wind=11&direction=45&seed=A&t=1.25&bench=1");
  const result = await page.evaluate(async () => {
    const { createSwash } = await import("/src/swash.js");
    const { bedHeight } = await import("/src/terrain.js");
    const model = createSwash({ wind: 11, direction: Math.PI / 4, seed: 65 });
    const expected = model.frame(1.25);
    const { width, height, x, z, spacing, data, bed } = window.beachSwash;
    const { count, view, rgba16float, r16float } = window.uploads;
    let dryRock = false;
    const matchesBed = bed.every((elevation, i) => {
      const sand = bedHeight(x + (i % width) * spacing, z + Math.floor(i / width) * spacing);
      const dry = data[4 * i] < 0.001;
      if (dry && elevation > sand + 0.01) dryRock = true;
      return elevation === expected.bed[i] &&
        r16float[i] === Math.f16round(dry ? sand : elevation);
    });
    return {
      count,
      dryRock,
      matchesBed,
      size: width * height * 4 === data.length && data.length === expected.data.length,
      matchesFlow: data.every((v, i) =>
        v === expected.data[i] && rgba16float[i] === Math.f16round(v)),
      matchesView: view[2] === 1.25 && view[10] === Math.fround(x) && view[11] === Math.fround(z),
    };
  });
  assert.deepEqual(result, {
    count: 2,
    dryRock: true,
    matchesBed: true,
    size: true,
    matchesFlow: true,
    matchesView: true,
  });
});

test("live draws refresh the same sound buffers and upload the moving water", async (t) => {
  const page = await openShore(t, "wind=9");
  await page.evaluate(() => {
    const { data } = window.beachSwash;
    window.before = { data, snapshot: data.slice(), time: window.uploads.view[2] };
  });
  await page.waitForFunction(() => window.uploads.view[2] > window.before.time + 0.05);
  assert.ok(await page.evaluate(() => {
    const { data } = window.beachSwash;
    return data === window.before.data &&
      data.some((v, i) => v !== window.before.snapshot[i]) &&
      data.every((v, i) => window.uploads.rgba16float[i] === Math.f16round(v));
  }));
});
