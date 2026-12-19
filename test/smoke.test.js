import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import test from "node:test";
import { chromium } from "playwright";
import { PNG } from "pngjs";

const prefix = "/pendulum-beach-tune/";

function serve(request, response) {
  const { pathname } = new URL(request.url, "http://localhost");
  const path = pathname.slice(prefix.length) || "index.html";
  if (
    !pathname.startsWith(prefix) ||
    !(path === "index.html" || /^src\/[\w-]+\.(js|css)$/.test(path))
  ) {
    response.writeHead(404).end();
    return;
  }
  const type = path.endsWith(".js") ? "javascript" : path.split(".").pop();
  response.setHeader("Content-Type", `text/${type}`);
  response.end(readFileSync(new URL(`../${path}`, import.meta.url)));
}

async function frame(page) {
  await page.waitForFunction(() => window.beachReady || !document.querySelector("#error").hidden);
  assert.ok(await page.evaluate(() => window.beachReady), "WebGPU failed to render");
  const screenshot = await page.screenshot({ style: "#hud { visibility: hidden !important }" });
  const { data } = PNG.sync.read(screenshot);
  assert.ok(
    data.some((value, i) => Math.abs(value - data[i % 4]) > 32),
    "Expected a shaded scene, got a flat image",
  );
  return data;
}

test(
  "WebGPU renders the live beach and repeatable, interactive stills",
  { timeout: 120_000 },
  async () => {
    const server = createServer(serve);
    let browser;
    try {
      await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", resolve);
      });
      const url = `http://127.0.0.1:${server.address().port}${prefix}`;
      browser = await chromium.launch({
        args: [
          "--enable-unsafe-webgpu",
          "--use-angle=swiftshader",
          "--enable-features=Vulkan",
          "--use-vulkan=swiftshader",
          "--disable-vulkan-surface",
          "--disable-gpu-compositing",
        ],
      });
      const page = await browser.newPage({ viewport: { width: 360, height: 240 }, hasTouch: true });
      page.setDefaultTimeout(20_000);
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("console", (message) => {
        if (message.type() === "error") errors.push(message.text());
      });

      await page.goto(url);
      await frame(page);
      for (const id of ["timing", "adapter", "tier"]) {
        assert.ok(await page.locator(`#${id}`).isVisible(), `${id} should be visible`);
      }
      await page
        .locator("#timing")
        .filter({ hasText: /\d+ FPS .*\d+\.\d ms/ })
        .waitFor();
      const timing = await page.locator("#timing").evaluate((element) => ({
        frames: Number(element.dataset.frames),
        elapsed: Number(element.dataset.elapsed),
        text: element.textContent,
      }));
      assert.ok(Number.isInteger(timing.frames) && timing.frames > 0);
      assert.ok(timing.elapsed > 0);
      const ms = timing.elapsed / timing.frames;
      assert.equal(timing.text, `${Math.round(1000 / ms)} FPS · ${ms.toFixed(1)} ms`);
      assert.match(await page.locator("#adapter").innerText(), /\S/);
      assert.match(await page.locator("#tier").textContent(), /^(low|medium|high)$/);

      for (const width of [320, 420, 360]) {
        await page.setViewportSize({ width, height: 240 });
        assert.ok(await page.getByText("Drag to look", { exact: true }).isVisible());
        const bar = await page.locator("#controls").boundingBox();
        assert.ok(bar.x >= 0 && bar.x + bar.width <= width, `controls overflow at ${width}px`);
        const sound = await page.locator("#sound").boundingBox();
        assert.ok(sound.width >= 44 && sound.height >= 44);
      }

      const still = url + "?t=12&tier=medium&seed=";
      await page.goto(still + "8");
      const initial = await frame(page);
      assert.equal(await page.locator("#tier").textContent(), "medium");
      await page.reload();
      assert.ok(initial.equals(await frame(page)), "reloading the same URL changed the frame");
      await page.goto(still + "9");
      const standing = await frame(page);
      assert.ok(!standing.equals(initial), "changing the seed had no effect");

      await page.getByRole("button", { name: "Weather" }).tap();
      const sun = page.getByRole("slider", { name: "Sun height" });
      const clouds = page.getByRole("combobox", { name: "Clouds" });
      const wind = page.getByRole("slider", { name: "Wind speed" });
      await sun.press("Home");
      assert.equal(await sun.getAttribute("aria-valuetext"), "-3°");
      await sun.press("End");
      await clouds.press("s");
      assert.equal(await clouds.inputValue(), "scattered");
      await clouds.press("ArrowUp");
      assert.equal(await clouds.inputValue(), "clear");
      await wind.press("ArrowRight");
      assert.equal(await wind.inputValue(), "6.1");
      assert.ok(!standing.equals(await frame(page)), "wind did not redraw the paused beach");
      await wind.press("ArrowLeft");
      await page.keyboard.press("Escape");
      assert.ok(await wind.isHidden());
      assert.ok(standing.equals(await frame(page)), "weather keys moved the camera");

      await page.locator("#crouch").tap();
      assert.ok(!standing.equals(await frame(page)), "touch crouch had no effect");
      await page.keyboard.press("c");
      assert.ok(standing.equals(await frame(page)), "standing did not restore the view");
      await page.keyboard.press("w");
      const walked = await frame(page);
      assert.ok(!walked.equals(standing), "keyboard walk had no effect");
      await page.locator("#forward").tap();
      const advanced = await frame(page);
      assert.ok(!advanced.equals(walked), "touch walk had no effect");
      await page.mouse.move(180, 120);
      await page.mouse.down();
      await page.mouse.move(210, 120);
      await page.mouse.up();
      assert.ok(!advanced.equals(await frame(page)), "drag had no effect");
      assert.deepEqual(errors, []);
    } finally {
      server.close();
      await browser?.close();
    }
  },
);
