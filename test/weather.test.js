import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

test("sun, cloud cover, moving shadows and wind reach the beach and sea", { timeout: 120_000 }, async () => {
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
      route.fulfill({ contentType: "text/html", body: '<canvas width="160" height="90"></canvas>' }),
    );
    await page.route(/^http:\/\/localhost\/src\/[\w-]+\.js$/, (route) => {
      const { pathname } = new URL(route.request().url());
      return route.fulfill({ path: fileURLToPath(new URL(".." + pathname, import.meta.url)) });
    });
    await page.goto("http://localhost/");
    const { day, dusk, grey, restored, early, later, motion, overhead, wind, photos, tones } = await page.evaluate(async () => {
      const { createRenderer } = await import("/src/renderer.js");
      const { Camera, viewOptions } = await import("/src/controls.js");
      const canvas = document.querySelector("canvas");
      const renderer = await createRenderer(canvas, "low");
      const copy = new OffscreenCanvas(canvas.width, canvas.height).getContext("2d", { willReadFrequently: true });
      const { seed } = viewOptions("?seed=8");
      const camera = new Camera();
      function patch(x, y, width, height) {
        const { data } = copy.getImageData(x, y, width, height);
        const rgb = [0, 0, 0];
        for (let i = 0; i < data.length; i += 4) {
          for (let c = 0; c < 3; c++) rgb[c] += data[i + c];
        }
        return rgb.map((sum) => sum / (width * height));
      }
      async function render(time, sun, clouds) {
        renderer.render({ ...camera, seed, time, sun, clouds, wind: 6, direction: 250, frozen: true });
        copy.drawImage(canvas, 0, 0);
        await renderer.done();
        return {
          sky: patch(0, 0, 160, 26),
          beach: patch(0, 49, 25, 15),
          glitter: patch(95, 40, 6, 8),
          wash: patch(60, 57, 37, 30),
        };
      }
      async function sky(time, wind, frozen = true) {
        renderer.render({ ...camera, pitch: 0.8, seed, time, wind, clouds: "scattered", frozen });
        copy.drawImage(canvas, 0, 0);
        await renderer.done();
        return copy.getImageData(0, 0, 160, 90).data;
      }
      async function motion() {
        const initial = await sky(12, 6);
        const shifted = await sky(12, 9);
        const sameDistance = await sky(18, 6);
        const before = await sky(60, 6, false);
        const edited = await sky(60, 20, false);
        const advanced = await sky(61, 0, false);
        const expected = await sky(19, 20); // 60 × 6 + 1 × 20 = 380 metres
        function difference(other) {
          let total = 0;
          for (let i = 0; i < shifted.length; i++) total += Math.abs(shifted[i] - other[i]);
          return total / shifted.length;
        }
        return {
          moved: difference(initial),
          matched: difference(sameDistance),
          continuous: before.every((value, i) => value === edited[i]),
          integrated: advanced.every((value, i) => value === expected[i]),
        };
      }
      async function overhead() {
        async function water(time, clouds) {
          renderer.render({ ...new Camera("cloud-shadows"), seed, time, clouds, wind: 6, frozen: true });
          copy.drawImage(canvas, 0, 0);
          await renderer.done();
          return copy.getImageData(0, 0, 160, 90).data;
        }
        const clear = await water(12, "clear");
        const early = await water(12, "scattered");
        const later = await water(18, "scattered");
        const laterClear = await water(18, "clear");
        let bright = 0;
        let moved = 0;
        let dark = 0;
        for (let i = 1; i < early.length; i += 4) {
          if (early[i] < 110) dark++;
          if (early[i] > 160 && early[i] > clear[i] + 50) {
            bright++;
            if (later[i] < laterClear[i] + 15 && early[i] > later[i] + 50) moved++;
          }
        }
        return { bright, moved, dark };
      }
      async function photographs() {
        const adjusted = document.body.appendChild(canvas.cloneNode());
        const photographer = await createRenderer(adjusted, "low", {
          photography: { exposure: 1, balance: [0.25, 0.5, 1] },
        });
        async function compare(frozen) {
          const view = { ...camera, seed, time: 12, clouds: "overcast", frozen };
          async function sample(target, source) {
            target.render(view);
            copy.drawImage(source, 0, 0);
            await target.done();
            return { sky: patch(0, 0, 160, 26), beach: patch(0, 49, 25, 15) };
          }
          return { neutral: await sample(renderer, canvas), adjusted: await sample(photographer, adjusted) };
        }
        return [await compare(false), await compare(true)];
      }
      async function splitToning() {
        const adjusted = document.body.appendChild(canvas.cloneNode());
        const toned = await createRenderer(adjusted, "low", {
          photography: { shadowRed: 2, highlightBlue: 0.5 },
        });
        const view = { ...camera, seed, time: 12, frozen: true };
        async function sample(target, source) {
          target.render(view);
          copy.drawImage(source, 0, 0);
          await target.done();
          return copy.getImageData(0, 0, 160, 90).data;
        }
        const before = await sample(renderer, canvas);
        const after = await sample(toned, adjusted);
        let shadows = 0;
        let highlights = 0;
        let unchanged = true;
        for (let i = 0; i < before.length; i += 4) {
          const red = before[i];
          const green = before[i + 1];
          const blue = before[i + 2];
          if (Math.max(red, green, blue) < 100 && after[i] > red + 10) shadows++;
          if (green > 150 && red > blue + 20 && after[i + 2] < blue - 10) highlights++;
          if (green !== after[i + 1]) unchanged = false;
          if (Math.min(red, green, blue) > 130 && red !== after[i]) unchanged = false;
          if ((blue > red || Math.max(red, green, blue) < 100) && blue !== after[i + 2]) unchanged = false;
        }
        return { shadows, highlights, unchanged };
      }
      async function windResponse() {
        // Keep the breaking waves, whitecaps and camera identical in the control.
        const baseline = document.body.appendChild(canvas.cloneNode());
        const create = GPUDevice.prototype.createRenderPipelineAsync;
        GPUDevice.prototype.createRenderPipelineAsync = function (pipeline) {
          if (pipeline.fragment?.entryPoint === "trace") pipeline.fragment.constants.skipSpray = true;
          return create.call(this, pipeline);
        };
        let still;
        try {
          still = await createRenderer(baseline, "low");
        } finally {
          GPUDevice.prototype.createRenderPipelineAsync = create;
        }
        async function compare(wind) {
          const view = { ...new Camera("sea"), seed, time: 12, wind, direction: 250, frozen: true };
          renderer.render(view);
          copy.drawImage(canvas, 0, 0);
          await renderer.done();
          const offshore = patch(0, 68, 50, 20);
          const crest = patch(84, 41, 26, 5);
          still.render(view);
          copy.clearRect(0, 0, canvas.width, canvas.height);
          copy.drawImage(baseline, 0, 0);
          await still.done();
          const control = patch(84, 41, 26, 5);
          renderer.render({ ...view, ...camera });
          copy.drawImage(canvas, 0, 0);
          await renderer.done();
          // The run-up crosses the sand to the left of the rocks in the default view.
          const { data } = copy.getImageData(0, 50, 44, 23);
          let foam = 0;
          for (let i = 0; i < data.length; i += 4) {
            if (Math.min(data[i], data[i + 1], data[i + 2]) > 160) foam++;
          }
          return { offshore, crest, control, foam };
        }
        return { moderate: await compare(6), strong: await compare(20) };
      }
      return {
        day: await render(12, 5, "clear"),
        dusk: await render(12, -3, "clear"),
        grey: await render(12, 5, "overcast"),
        early: await render(12, 5, "scattered"),
        restored: await render(12, 5, "clear"),
        later: { clouds: await render(18, 5, "scattered"), clear: await render(18, 5, "clear") },
        motion: await motion(),
        overhead: await overhead(),
        wind: await windResponse(),
        photos: await photographs(),
        tones: await splitToning(),
      };
    });

    for (const { neutral, adjusted } of photos) {
      for (const region of ["sky", "beach"]) {
        const [red, green, blue] = neutral[region];
        assert.ok(adjusted[region][0] < red - 10, region + " loses one stop of red");
        assert.equal(adjusted[region][1], green, region + " green balance cancels exposure");
        assert.ok(adjusted[region][2] > blue + 10, region + " gains one stop of blue");
      }
    }
    assert.ok(tones.shadows > 100, "split toning lifts red in shadows");
    assert.ok(tones.highlights > 100, "split toning reduces blue in warm highlights");
    assert.ok(tones.unchanged, "green, bright reds and cool or dark blues stay unchanged");
    assert.ok(overhead.bright > 500, "clouds brighten the downward view above clear water");
    assert.ok(overhead.dark > 3000, "darker sea remains visible between the clouds");
    assert.ok(overhead.moved > 100, "moving clouds reveal the sea below");
    const { moderate, strong } = wind;
    assert.deepEqual(moderate.crest, moderate.control, "no spindrift in a moderate breeze");
    assert.ok(strong.crest[1] > strong.control[1] + 20, "spray catches light above the breaking crest");
    assert.ok(strong.offshore[1] > moderate.offshore[1] + 8, "the offshore breaker brightens in a gale");
    assert.ok(strong.foam > moderate.foam + 30, "more white water spreads over the sand in a gale");
    assert.ok(motion.moved > 3, "the sky changes with wind speed");
    assert.ok(motion.matched < 1, "equal wind travel gives the same clouds");
    assert.ok(motion.continuous, "changing wind at 60 seconds leaves the clouds in place");
    assert.ok(motion.integrated, "one second of stronger wind adds 20 metres to the previous 360");
    assert.deepEqual(restored, day, "changing weather clears the previous temporal samples");
    for (const region of ["sky", "beach", "glitter", "wash"]) {
      assert.ok(dusk[region][0] < 0.8 * day[region][0], region + " darkens at dusk");
      assert.ok(Math.max(...grey[region]) - Math.min(...grey[region]) < 20, region + " loses colour under full cover");
    }
    // Compare the same waves in each pair so moving water cannot masquerade as moving shade.
    for (const region of ["beach", "glitter"]) {
      const first = day[region][0] - early[region][0];
      const second = later.clear[region][0] - later.clouds[region][0];
      assert.ok(second > first + 15, region + " passes into shadow");
    }
  } finally {
    await browser.close();
  }
});
