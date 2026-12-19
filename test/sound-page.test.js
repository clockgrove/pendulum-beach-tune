import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

function monitorOutput() {
  // Listen in parallel with the real destination so the page still drives playback.
  window.meters = [];
  const connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (...args) {
    const result = connect.apply(this, args);
    if (args[0] instanceof AudioDestinationNode) {
      const meter = this.context.createAnalyser();
      connect.call(this, meter);
      window.meters.push(meter);
    }
    return result;
  };
}

async function checkSound(page, enabled) {
  await page.waitForFunction((enabled) => {
    const meter = window.meters[0];
    if (!meter || meter.context.state !== "running") return false;
    const samples = new Float32Array(meter.fftSize);
    meter.getFloatTimeDomainData(samples);
    return enabled ? samples.some((x) => Math.abs(x) > 0.001) : samples.every((x) => x === 0);
  }, enabled);
  assert.equal(await page.evaluate(() => window.meters.length), 1);
  assert.equal(await page.locator("#sound").getAttribute("aria-pressed"), String(enabled));
}

test("the first tap or click starts beach sound and mute lasts until toggled", { timeout: 120_000 }, async () => {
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
    const page = await browser.newPage({ viewport: { width: 360, height: 240 }, hasTouch: true });
    const url = "http://localhost/?tier=low";
    await page.route("http://localhost/?*", (route) =>
      route.fulfill({ path: fileURLToPath(new URL("../index.html", import.meta.url)) }),
    );
    await page.route(/^http:\/\/localhost\/src\/[\w-]+\.(js|css)$/, (route) => {
      const { pathname } = new URL(route.request().url());
      return route.fulfill({ path: fileURLToPath(new URL(".." + pathname, import.meta.url)) });
    });
    await page.addInitScript(monitorOutput);
    await page.goto(url + "&t=12");
    await page.waitForFunction(() => window.beachReady);
    assert.equal(await page.evaluate(() => window.meters.length), 0);
    const sound = page.getByRole("button", { name: "Sound" });
    await sound.tap();
    await checkSound(page, true);
    await sound.tap();
    await checkSound(page, false);
    await page.touchscreen.tap(180, 120);
    await checkSound(page, false);
    await page.locator("#crouch").tap();
    await page.waitForFunction(() => window.beachReady);
    await checkSound(page, false);
    await page.keyboard.press("m");
    await checkSound(page, true);
    assert.ok(await page.evaluate(() => window.meters[0].context.listener.positionY.value < 1));

    await page.goto(url + "&hud=0");
    await page.mouse.click(180, 120);
    await checkSound(page, true);
    await page.keyboard.press("m");
    await checkSound(page, false);
    await page.keyboard.press("m");
    await checkSound(page, true);

    await page.goto(url + "&hud=0&t=12");
    await page.waitForFunction(() => window.beachReady);
    await page.touchscreen.tap(180, 120);
    await checkSound(page, true);
    await page.touchscreen.tap(180, 120);
    await checkSound(page, false);
    await page.mouse.move(180, 120);
    await page.mouse.down();
    await page.mouse.move(210, 120);
    await page.mouse.move(180, 120);
    await page.mouse.up();
    await checkSound(page, false);
    await page.touchscreen.tap(180, 120);
    await checkSound(page, true);
  } finally {
    await browser.close();
  }
});
