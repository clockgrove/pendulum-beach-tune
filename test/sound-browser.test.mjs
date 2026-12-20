import assert from "node:assert/strict";
import test from "node:test";
import { openScenePage } from "../smoke/webgpu-page.mjs";

test("the first gesture starts the beach mix and only Sound restores it", { timeout: 60_000 }, async (t) => {
  const page = await openScenePage(t, { width: 480, height: 208 });
  await page.addInitScript(() => {
    // Tap the actual destination feed while leaving playback connected.
    window.outputs = 0;
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (target, ...args) {
      if (target === this.context.destination) {
        window.outputs++;
        const split = this.context.createChannelSplitter(2);
        connect.call(this, split);
        const channels = [0, 1].map((i) => {
          const analyser = this.context.createAnalyser();
          split.connect(analyser, i);
          return analyser;
        });
        const samples = new Float32Array(channels[0].fftSize);
        window.peak = (i) => {
          channels[i].getFloatTimeDomainData(samples);
          return Math.max(...samples);
        };
        window.clock = () => this.context.currentTime;
      }
      return connect.call(this, target, ...args);
    };
  });

  const sound = page.getByRole("button", { name: "Sound" });
  const quiet = () => page.waitForFunction(() => peak(0) < 1e-6 && peak(1) < 1e-6);
  const fromLeft = () =>
    page.waitForFunction(() => peak(0) > 0.001 && peak(0) > 3 * peak(1));

  // With offshore wind the still swash leaves only wind on the right.
  await page.goto("/index.html?t=0&wind=15&direction=180");
  assert.equal(await page.evaluate(() => outputs), 0);
  const session = await page.context().newCDPSession(page);
  await session.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: 240, y: 130 }],
  });
  await session.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await page.waitForFunction(
    () => window.beachReady && peak(1) > 0.001 && peak(1) > 3 * peak(0),
  );
  assert.equal(await sound.getAttribute("aria-pressed"), "true");

  await page.mouse.move(458, 130);
  await page.mouse.down();
  await page.mouse.move(22, 130);
  await page.mouse.up();
  await fromLeft();
  const wind = page.getByLabel("Wind speed");
  await wind.press("Home");
  await quiet();
  await wind.press("End");
  await fromLeft();

  await sound.click();
  await quiet();
  await page.mouse.click(240, 130);
  const mutedAt = await page.evaluate(() => clock());
  await page.waitForFunction((start) => clock() > start + 0.2, mutedAt);
  assert.equal(await sound.getAttribute("aria-pressed"), "false");
  assert.ok(await page.evaluate(() => peak(0) < 1e-6 && peak(1) < 1e-6));
  await sound.press("Space");
  assert.equal(await sound.getAttribute("aria-pressed"), "true");
  await fromLeft();
  assert.equal(await page.evaluate(() => outputs), 1);

  await page.goto("/index.html");
  assert.equal(await sound.getAttribute("aria-pressed"), "false");
  await sound.click();
  await page.waitForFunction(() => peak(0) > 0.001);
  assert.equal(await sound.getAttribute("aria-pressed"), "true");
  assert.equal(await page.evaluate(() => outputs), 1);
});
