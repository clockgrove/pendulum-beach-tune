import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { PNG } from "pngjs";

const out = process.argv[2];
assert.ok(out, "Usage: node scripts/check-temporal.mjs OUTPUT_DIRECTORY");

const sequence = Array.from(
  { length: 9 },
  (_, i) => `/scripts/temporal.html?seed=8&tier=high&offset=${i}@1920x1080`,
);
const requests = [
  ...sequence,
  "/index.html?t=12&seed=8&tier=high&hud=0@390x844",
  "/index.html?seed=8@1280x720",
];
const result = execFileSync(process.execPath, [
  "scripts/gpu-capture.mjs",
  "--out",
  out,
  "--ready",
  'window.beachReady && !document.querySelector("#timing")?.textContent.startsWith("—")',
  ...requests,
]);
const { adapter, shots } = JSON.parse(result);
console.log("Adapter", adapter);
assert.equal(shots.length, requests.length);

const means = [];
let previousWater;
for (const [i, shot] of shots.entries()) {
  assert.deepEqual(
    shot.console.filter((message) => !message.startsWith("warning:")),
    [],
  );
  const { width, height, data } = PNG.sync.read(readFileSync(shot.file));
  assert.equal(`${shot.path}@${width}x${height}`, requests[i]);
  if (i >= sequence.length) continue;

  // Sample the same 400 columns at the stationary horizon and in the moving sea.
  const red = (y) =>
    data.subarray((y * width + 1500) * 4, (y * width + 1900) * 4).filter((_, c) => c % 4 === 0);
  const horizon = red(441);
  const mean = horizon.reduce((sum, value) => sum + value, 0) / horizon.length;
  means.push(mean);
  console.log(`${shot.file} horizon mean red ${mean}`);
  const water = red(700);
  if (previousWater) {
    assert.ok(
      water.some((value, x) => Math.abs(value - previousWater[x]) > 1),
      "Water stopped moving",
    );
  }
  previousWater = water;
}
const spread = Math.max(...means) - Math.min(...means);
assert.ok(spread <= 1, `Horizon mean red varied by ${spread} across the jitter cycle`);
