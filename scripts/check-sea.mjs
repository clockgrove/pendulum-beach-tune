import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import { PNG } from "pngjs";
import { Camera } from "../src/controls.js";
import { compare } from "./look.mjs";

const out = process.argv[2];
assert.ok(out, "Usage: node scripts/check-sea.mjs OUTPUT_DIRECTORY");

const winds = { calm: 1, moderate: 6, rough: 14 };
const view = "view=sea&seed=8&tier=high&hud=0";
const still = `/index.html?${view}&t=12`;
const probe = `/scripts/sea.html?${view}&wind=6`;
const sequence = ["live", "next", "live2", "live3", "live4", "live5", "live6", "live7", "live8"];
const requests = [
  ...Object.entries(winds).map(([name, speed]) => [name, `${still}&wind=${speed}`]),
  ["turned", `${still}&wind=6&direction=160`],
  ...sequence.map((name, i) => [name, `${probe}&offset=${i}`]),
  ["timing", `${probe}&timing=1`],
];
const result = execFileSync(process.execPath, [
  "scripts/gpu-capture.mjs", "--out", out, "--ready", "window.beachReady", "--timeout", "60",
  ...requests.map(([, path]) => `${path}@1920x1080`),
], { timeout: 180_000 });
const { adapter, shots } = JSON.parse(result);
assert.equal(shots.length, requests.length);
const frames = {};
for (const [i, shot] of shots.entries()) {
  const [name, path] = requests[i];
  assert.equal(shot.path, path);
  assert.deepEqual(shot.console.filter(message => !message.startsWith("warning:")), []);
  const frame = PNG.sync.read(readFileSync(shot.file));
  assert.equal(frame.width, 1920);
  assert.equal(frame.height, 1080);
  frames[name] = frame;
  const file = join(out, name + ".png");
  renameSync(shot.file, file);
  shot.file = file;
}

const timingLine = shots.at(-1).console.find(message => message.includes("sea timing "));
assert.ok(timingLine, "Missing GPU timing report");
const timing = JSON.parse(timingLine.split("sea timing ")[1]);
assert.equal(timing.isFallbackAdapter, false, "Full renderer must report a non-fallback adapter");
assert.equal(timing.baselineIsFallbackAdapter, false, "Baseline must report a non-fallback adapter");
for (const name of [timing.adapter, timing.baselineAdapter]) {
  assert.doesNotMatch(name, /swiftshader|llvmpipe/i);
}

const targets = JSON.parse(readFileSync("docs/look-targets.json", "utf8"));
const look = {};
for (const name of Object.keys(winds)) {
  look[name] = {};
  for (const photo of ["open-sea-glitter", "lit-swell", "wave-face", "windy-sea"]) {
    look[name][photo] = compare(frames[name], targets[photo]);
  }
}

function greenPixels({ data }) {
  let count = 0;
  for (let i = data.length / 2; i < data.length; i += 4) {
    if (data[i + 1] > Math.max(data[i], data[i + 2]) + 8) count++;
  }
  return count;
}

function glint(data, i) {
  return data[i] >= 150 && data[i] > data[i + 2];
}

function changingGlints(a, b) {
  let count = 0;
  for (let i = 390 * a.width * 4; i < a.data.length; i += 4) {
    if (Math.abs(a.data[i] - b.data[i]) >= 8 && glint(a.data, i) !== glint(b.data, i)) count++;
  }
  return count;
}

// Measure the horizontal spread of bright, warm reflections below the horizon.
function glitter({ data, width, height }) {
  let count = 0, squared = 0;
  for (let y = 390; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (!glint(data, i)) continue;
      count++;
      squared += (x + 0.5 - width / 2) ** 2;
    }
  }
  return { count, rmsFromSunPx: count ? Math.sqrt(squared / count) : null };
}

// Absolute per-channel changes avoid cancellation between brightening and darkening pixels.
function change(a, b, start = 540, end = 1080) {
  const histogram = new Uint32Array(256);
  let total = 0, max = 0;
  for (let i = start * a.width * 4; i < end * a.width * 4; i += 4) {
    for (let c = i; c < i + 3; c++) {
      const delta = Math.abs(a.data[c] - b.data[c]);
      histogram[delta]++;
      total += delta;
      max = Math.max(max, delta);
    }
  }
  const count = (end - start) * a.width * 3;
  let p99 = 0, remaining = count * 0.99;
  while (remaining > histogram[p99]) remaining -= histogram[p99++];
  return { mean: total / count, p99, max };
}

const { calm, moderate, rough, turned } = frames;
const wind = {
  calmToModerate: change(calm, moderate),
  moderateToRough: change(moderate, rough),
  direction: change(moderate, turned),
};
const green = { calm: greenPixels(calm), moderate: greenPixels(moderate), rough: greenPixels(rough) };
const road = { calm: glitter(calm), moderate: glitter(moderate), rough: glitter(rough) };
const { pitch, fov } = new Camera(true);
const horizon = Math.floor(540 * (1 + Math.tan(pitch) / Math.tan(fov / 2)));
const motion = sequence.slice(1).map((name, i) => {
  const a = frames[sequence[i]], b = frames[name];
  return {
    name,
    horizon: change(a, b, horizon - 1, horizon + 2),
    offshore: change(a, b, horizon + 2, horizon + 10),
    swell: change(a, b, horizon + 10, horizon + 40),
    water: change(a, b),
    changingGlints: changingGlints(a, b),
  };
});

console.log(JSON.stringify({ adapter, shots, timing, winds, wind, green, road, horizon, motion, look }));
assert.equal(timing.pairs, 40);
for (const key of ["medianFullMs", "medianBaselineMs", "medianPairedSeaMs"]) {
  assert.ok(Number.isFinite(timing[key]) && timing[key] > 0, `Invalid ${key}: ${timing[key]}`);
}
assert.ok(green.rough >= 100 && green.rough > green.calm, "Expected more green-lit water in rough seas");
for (const [name, delta] of Object.entries(wind)) {
  assert.ok(delta.mean > 1, `Little change in the water for ${name}`);
}
for (const frame of motion) {
  assert.ok(frame.changingGlints > 0, `No changing glints at ${frame.name}`);
  assert.ok(frame.water.mean > 0.1, `Water stopped moving at ${frame.name}`);
  assert.ok(frame.horizon.mean <= 1 && frame.horizon.p99 <= 4, `Horizon shimmer at ${frame.name}`);
  assert.ok(frame.offshore.mean <= 2 && frame.offshore.p99 <= 10, `Offshore shimmer at ${frame.name}`);
}
const ratio = look.moderate["open-sea-glitter"].find(row => row.name === "glitter path/side water");
assert.ok(ratio.actual > 1, "Sun path should be brighter than side water");
assert.ok(road.calm.count && road.rough.rmsFromSunPx > road.calm.rmsFromSunPx,
  "Expected a wider glitter path in rough water");
