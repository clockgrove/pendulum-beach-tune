import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

test("distant sand meets the sky without a dark seam at dusk and under overcast", async () => {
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
    const samples = await page.evaluate(async () => {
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
      return samples;
    });
    for (const rgba of samples) {
      for (let c = 0; c < 3; c++) {
        assert.ok(rgba[c] > 0);
        assert.ok(Math.abs(rgba[c] - rgba[c + 4]) <= 1, `sky and sand differ beyond dithering: ${rgba}`);
      }
    }
  } finally {
    await browser.close();
  }
});
