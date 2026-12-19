import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

test("the renderer uploads the swash fields available to sound on each new tick", { timeout: 120_000 }, async () => {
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
    const frames = await page.evaluate(async () => {
      const { createRenderer } = await import("/src/renderer.js");
      const { Camera, viewOptions } = await import("/src/controls.js");
      const renderer = await createRenderer(document.querySelector("canvas"), "low");
      const view = { ...new Camera("swash"), ...viewOptions("?wind=10&seed=8") };
      const uploads = [];
      const write = GPUQueue.prototype.writeTexture;
      GPUQueue.prototype.writeTexture = function (destination, data, layout, size) {
        write.call(this, destination, data, layout, size);
        uploads.push({ format: destination.texture.format, data: data.slice() });
      };
      const channels = ["depth", "vx", "vz", "breaking"];
      const results = [];
      let previous;
      for (const time of [0, 0, 0.025]) {
        uploads.length = 0;
        renderer.render({ ...view, time });
        await renderer.done();
        const state = renderer.swash;
        const changed = channels.filter((name) => state[name].some((v, i) => v !== (previous?.[name][i] ?? 0)));
        previous = Object.fromEntries(channels.map((name) => [name, state[name].slice()]));
        const matching = uploads.map(({ format, data }) => {
          const fields = format === "rgba16float" ? channels : ["bed", "wetness"];
          const matches = data.length === state.width * state.height * fields.length &&
            fields.every((name, c) => state[name].every((v, i) => Math.f16round(v) === data[i * fields.length + c]));
          return matches ? format : "mismatch";
        });
        results.push({ changed, matching: matching.sort() });
      }
      return results;
    });
    const updated = { changed: ["depth", "vx", "vz", "breaking"], matching: ["rg16float", "rgba16float"] };
    assert.deepEqual(frames, [updated, { changed: [], matching: [] }, updated]);
  } finally {
    await browser.close();
  }
});
