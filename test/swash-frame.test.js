import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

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
    await page.route("http://localhost/", (route) =>
      route.fulfill({ contentType: "text/html", body: '<canvas width="96" height="64"></canvas>' }),
    );
    await page.route(/^http:\/\/localhost\/src\/[\w-]+\.js$/, (route) => {
      const { pathname } = new URL(route.request().url());
      return route.fulfill({ path: fileURLToPath(new URL(".." + pathname, import.meta.url)) });
    });
    await page.goto("http://localhost/");
    await run(page);
  } finally {
    await browser.close();
  }
}

test("the renderer uploads the swash fields available to sound on each new tick", { timeout: 120_000 }, async () => {
  await withBeach(async page => {
    const frames = await page.evaluate(async () => {
      const { createRenderer } = await import("/src/renderer.js");
      const { Camera, viewOptions } = await import("/src/controls.js");
      const renderer = await createRenderer(document.querySelector("canvas"), "low");
      const view = { ...new Camera("swash"), ...viewOptions("?wind=10&seed=8") };
      const uploads = [];
      const write = GPUQueue.prototype.writeTexture;
      GPUQueue.prototype.writeTexture = function (destination, data, layout, size) {
        write.call(this, destination, data, layout, size);
        const { label, format } = destination.texture;
        uploads.push({ label, format, data: data.slice() });
      };
      const channels = ["depth", "vx", "vz", "breaking"];
      const results = [];
      let previous;
      const walk = [];
      for (const frame of [
        { time: 0 }, { time: 0 }, { time: 0.025 },
        { time: 4.9917, distance: 0 },
        { time: 4.9917, distance: 3.99 },
        { time: 5.0083, distance: 4.02 },
        { time: 5.0083, distance: 4.02, frozen: true },
        { time: 5.0083, distance: 8.02, frozen: true },
      ]) {
        uploads.length = 0;
        renderer.render({ ...view, ...frame });
        await renderer.done();
        const state = renderer.swash;
        const changed = channels.filter((name) => state[name].some((v, i) => v !== (previous?.[name][i] ?? 0)));
        previous = Object.fromEntries(channels.map((name) => [name, state[name].slice()]));
        const matching = uploads.map(({ label, format, data }) => {
          if (label === "foam") {
            const matches = format === "rgba16float" && data.length === 4 * state.width * state.height &&
              state.foam.every((v, i) => {
                const row = Math.floor(i / state.width);
                return data[4 * i] === Math.f16round(v) && data[4 * i + 1] === Math.f16round(state.reach[row]) &&
                  data[4 * i + 2] === Math.f16round(state.strand[row]) && data[4 * i + 3] === 0;
              });
            return matches ? label : "mismatch";
          }
          const fields = format === "rgba16float" ? channels : ["bed", "wetness"];
          const matches = data.length === state.width * state.height * fields.length &&
            fields.every((name, c) => state[name].every((v, i) => Math.f16round(v) === data[i * fields.length + c]));
          return matches ? format : "mismatch";
        });
        if (frame.distance !== undefined) {
          const rows = state.vx.subarray(-4 / state.spacing * state.width);
          walk.push({ z0: state.z0, moving: rows.some(v => v !== 0) });
        }
        results.push({ changed, matching: matching.sort() });
      }
      return { results, walk };
    });
    const updated = { changed: ["depth", "vx", "vz", "breaking"], matching: ["foam", "rg16float", "rgba16float"] };
    const reused = { changed: [], matching: [] };
    assert.deepEqual(frames.results, [updated, reused, updated, updated, reused, updated, reused, updated]);
    assert.deepEqual(frames.walk, [
      { z0: -12, moving: true },
      { z0: -12, moving: true },
      { z0: -8, moving: false },
      { z0: -8, moving: false },
      { z0: -4, moving: true },
    ]);
  });
});

test("separate washes leave bare sand between their stranded lines", { timeout: 120_000 }, async () => {
  await withBeach(async page => {
    const changed = await page.evaluate(async () => {
      const { createRenderer } = await import("/src/renderer.js");
      const { viewOptions } = await import("/src/controls.js");
      const canvas = document.querySelector("canvas");
      const renderer = await createRenderer(canvas, "low");
      const view = { ...viewOptions("?wind=6&seed=wash&t=19.35"), yaw: 0, pitch: -Math.PI / 2, height: 0.3, fov: 0.5 };
      // At z = 4.5 the old line is still at -2.70 m on one row. The next
      // row has a new wash, putting the average reach on bare sand at -1.68 m.
      function patches() {
        // Recentring the grid forces a fresh upload at the same tick.
        renderer.swash.update({ ...view, distance: -1 });
        return [-2.70, -1.68].map(offshore => {
          renderer.render({ ...view, distance: 4.5, offshore });
          return canvas.toDataURL();
        });
      }
      const stranded = patches();
      renderer.swash.strand.fill(0);
      const bare = patches();
      await renderer.done();
      return stranded.map((image, i) => image !== bare[i]);
    });
    assert.deepEqual(changed, [true, false]);
  });
});
