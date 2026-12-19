import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PNG } from "pngjs";

const out = process.argv[2];
assert.ok(out, "Usage: node scripts/check-performance.mjs OUTPUT_DIRECTORY");
const views = [
  { name: "desktop", tier: "high", size: "1920x1080", fps: 60 },
  { name: "phone", tier: "low", size: "390x844", fps: 30 },
  { name: "beach", tier: "high", size: "1920x1080" },
];
const requests = views.map(({ tier, size, fps }) =>
  `/index.html?tier=${tier}${fps ? "" : "&t=12&seed=8&hud=0"}@${size}`,
);

// gpu-capture polls this expression. Install one observer per page to retain
// every complete HUD interval, even when successive readings are identical.
function ready() {
  if (!window.beachReady) return false;
  if (window.performanceCapture) return window.performanceCapture.done;
  const capture = window.performanceCapture = { done: false };
  const canvas = document.querySelector("canvas");
  const timing = document.querySelector("#timing");
  const intervals = [];
  let mismatch = -1;
  function finish() {
    console.warn("beach timing " + JSON.stringify({
      tier: document.querySelector("#tier").textContent,
      size: `${canvas.width}x${canvas.height}`,
      hidden: document.querySelector("#hud").hidden,
      intervals,
      mismatch,
    }));
    capture.done = true;
  }
  if (new URLSearchParams(location.search).has("t")) {
    finish();
    return true;
  }

  const warm = performance.now() + 2000;
  let elapsed = 0;
  const observer = new MutationObserver(() => {
    const ms = Number(timing.dataset.elapsed);
    if (performance.now() - ms < warm) return;
    const frames = Number(timing.dataset.frames);
    const average = ms / frames;
    const expected = `${Math.round(1000 / average)} FPS · ${average.toFixed(1)} ms`;
    if (timing.textContent !== expected) mismatch = intervals.length;
    // Keep the report within the capture service's 500-character console limit.
    intervals.push([frames, ms]);
    elapsed += ms;
    if (elapsed >= 5000) {
      observer.disconnect();
      finish();
    }
  });
  observer.observe(timing, { childList: true });
  return false;
}

const result = execFileSync(process.execPath, [
  "scripts/gpu-capture.mjs", "--ready", `(${ready})()`, "--timeout", "60", ...requests,
], { timeout: 210_000 });
const { adapter, shots } = JSON.parse(result);
assert.ok(adapter, "Missing GPU adapter");
assert.doesNotMatch(JSON.stringify(adapter), /swiftshader|llvmpipe/i);
assert.equal(shots.length, views.length);
console.log("Adapter", adapter);
mkdirSync(out, { recursive: true });
const failures = [];
for (const [i, shot] of shots.entries()) {
  const { name, tier, size, fps } = views[i];
  assert.equal(`${shot.path}@${shot.width}x${shot.height}`, requests[i]);
  assert.deepEqual(shot.console.filter(message => !message.startsWith("warning:")), []);
  const report = shot.console.find(message => message.includes("beach timing "));
  assert.ok(report, `Missing ${name} timing report`);
  const capture = JSON.parse(report.split("beach timing ")[1]);
  assert.equal(capture.tier, tier);
  assert.equal(capture.size, size);
  assert.equal(capture.hidden, !fps);
  const { width, height } = PNG.sync.read(readFileSync(shot.file));
  assert.equal(`${width}x${height}`, size);
  copyFileSync(shot.file, join(out, name + ".png"));
  if (!fps) continue;

  let frames = 0, elapsed = 0;
  assert.equal(capture.mismatch, -1, `${name} HUD mismatch at interval ${capture.mismatch}`);
  for (const [count, ms] of capture.intervals) {
    assert.ok(Number.isInteger(count) && count > 0 && Number.isFinite(ms) && ms >= 500);
    frames += count;
    elapsed += ms;
  }
  assert.ok(elapsed >= 5000);
  const actual = 1000 * frames / elapsed;
  console.log(JSON.stringify({ name, ...capture, frames, elapsed, fps: actual, ms: elapsed / frames }));
  // LOOK.md supplies no phone budget. Use 30 FPS until one is specified.
  if ((name === "desktop" ? Math.round(actual) : actual) < fps)
    failures.push(`${name}: ${actual.toFixed(2)} FPS below ${fps} FPS`);
}
assert.equal(failures.length, 0, failures.join(", "));
