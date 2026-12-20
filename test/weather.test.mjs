import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { openWebGPUPage } from "../smoke/webgpu-page.mjs";

const width = 320;
const height = 180;

function mean(values) {
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function difference(a, b) {
  return mean(a.map((value, i) => Math.abs(value - b[i])));
}

async function frame(page) {
  await page.waitForFunction(() => window.beachReady);
  const png = await page.screenshot({ style: "#controls { display: none }" });
  const rgb = await sharp(png).removeAlpha().raw().toBuffer();

  function region(left, top, right, bottom) {
    const light = [];
    const chroma = [];
    for (let y = top; y < bottom; y++) {
      for (let x = left; x < right; x++) {
        const i = 3 * (y * width + x);
        const r = rgb[i];
        const g = rgb[i + 1];
        const b = rgb[i + 2];
        light.push((r + 2 * g + b) / 4);
        chroma.push(Math.max(r, g, b) - Math.min(r, g, b));
      }
    }
    const brightness = mean(light);
    const contrast = Math.sqrt(mean(light.map((v) => (v - brightness) ** 2)));
    return { light, brightness, contrast, chroma: mean(chroma) };
  }

  // The default view looks along the shore. Stay clear of the horizon and swash.
  const core = region(0, 45, width, 70).light;
  return {
    sunRow: Math.floor(core.indexOf(Math.max(...core)) / width),
    sky: region(0, 0, width, 44),
    sea: region(0, 80, 65, 97),
    sand: region(250, 95, width, 155),
  };
}

test("Wind moves cloud shadows", { timeout: 60_000 }, async (t) => {
  const page = await openWebGPUPage(t, {
    baseURL: "http://127.0.0.1",
    viewport: { width, height },
  });
  await page.route("**/*", (route) => {
    const { pathname } = new URL(route.request().url());
    const files = [
      "/index.html",
      "/style.css",
      "/src/main.js",
      "/src/scene.js",
      "/src/quality.js",
    ];
    if (!files.includes(pathname)) return route.abort();
    return route.fulfill({
      path: fileURLToPath(new URL(".." + pathname, import.meta.url)),
    });
  });

  async function open(time) {
    await page.goto("/index.html?seed=1&t=" + time);
    await page.waitForFunction(() => window.beachReady);
    await page.keyboard.press("Shift");
    return frame(page);
  }

  const sun = page.getByLabel("Sun height");
  const clouds = page.getByLabel("Clouds");
  const wind = page.getByLabel("Wind speed");
  const golden = await open(12);
  assert.equal(await sun.inputValue(), "1");
  assert.equal(await clouds.inputValue(), "clear");
  assert.equal(await wind.inputValue(), "7");

  await sun.press("PageDown");
  await sun.press("PageDown");
  const lower = await frame(page);
  assert.ok(
    lower.sunRow >= golden.sunRow + 3,
    "the bright core sinks toward the horizon",
  );

  await sun.press("Home");
  const dusk = await frame(page);
  for (const area of ["sky", "sea", "sand"]) {
    assert.ok(
      dusk[area].brightness < golden[area].brightness * 0.7,
      area + " darkens at dusk",
    );
  }

  await clouds.selectOption("scattered");
  const twilight = await frame(page);
  await sun.press("End");
  await clouds.selectOption("overcast");
  const grey = await frame(page);
  for (const area of ["sea", "sand"]) {
    assert.ok(
      grey[area].chroma < golden[area].chroma / 2,
      area + " loses colour",
    );
    assert.ok(
      grey[area].contrast < golden[area].contrast * 0.9,
      area + " has softer light",
    );
  }

  await clouds.selectOption("scattered");
  const windy = await frame(page);
  const underCloud = (_, i) => golden.sky.light[i] - windy.sky.light[i] > 32;
  const cloudLight = (scene) => mean(scene.sky.light.filter(underCloud));
  assert.ok(
    cloudLight(twilight) < 0.7 * cloudLight(windy),
    "the clouds themselves darken as the sun sets",
  );

  await wind.press("Home");
  const still = await frame(page);
  await clouds.selectOption("clear");
  const calm = await frame(page);
  assert.ok(
    golden.sea.contrast > 2 * calm.sea.contrast,
    "wind roughens the sea",
  );

  const start = await open(0);
  await clouds.selectOption("scattered");
  const initial = await frame(page);
  assert.ok(
    difference(initial.sky.light, windy.sky.light) > 6,
    "clouds move with wind",
  );
  assert.ok(
    difference(initial.sky.light, still.sky.light) < 1,
    "clouds stay put in calm air",
  );

  // Match waves with a clear frame, then subtract the initial haze under scattered skies.
  for (const area of ["sea", "sand"]) {
    const shadow = (clear, cloudy) =>
      clear[area].brightness - cloudy[area].brightness;
    const baseline = shadow(start, initial);
    assert.ok(
      Math.abs(shadow(calm, still) - baseline) < 4,
      area + " stays sunlit without wind",
    );
    assert.ok(
      shadow(golden, windy) - baseline > 10,
      "wind carries shade over the " + area,
    );
  }
});
