import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PNG } from "pngjs";
import { compare } from "./look.mjs";

const out = process.argv[2];
assert.ok(out, "Usage: node scripts/check-weather.mjs OUTPUT_DIRECTORY");

const targets = JSON.parse(readFileSync("docs/look-targets.json", "utf8"));
const conditions = [
  { name: "golden-hour", photo: "postcard-golden-hour", sun: 5, clouds: "clear", wind: 6 },
  { name: "dusk", photo: "sky-golden-hour", sun: -3, clouds: "clear", wind: 6 },
  { name: "scattered", photo: "cloud-shadows", sun: 5, clouds: "scattered", wind: 6 },
  { name: "overcast", photo: "overcast", sun: 5, clouds: "overcast", wind: 6 },
  { name: "strong-wind", photo: "windy-sea", sun: 5, clouds: "clear", wind: 20 },
];
const requests = conditions.map(({ sun, clouds, wind }) =>
  `/index.html?t=12&seed=8&tier=high&hud=0&direction=250&sun=${sun}&clouds=${clouds}&wind=${wind}@1920x1080`);
const result = execFileSync(process.execPath, [
  "scripts/gpu-capture.mjs", "--ready", "window.beachReady", ...requests,
], { timeout: 660_000 });
const { adapter, shots } = JSON.parse(result);
assert.ok(adapter, "Missing GPU adapter");
assert.doesNotMatch(JSON.stringify(adapter), /swiftshader|llvmpipe/i);
assert.equal(shots.length, requests.length);

const frames = shots.map((shot, i) => {
  const condition = conditions[i];
  assert.deepEqual(shot.console.filter(message => !message.startsWith("warning:")), []);
  const image = PNG.sync.read(readFileSync(shot.file));
  assert.equal(`${shot.path}@${image.width}x${image.height}`, requests[i]);
  const rows = compare(image, targets[condition.photo]);
  return { ...condition, ...shot, file: join(out, condition.name + ".png"), rows };
});

mkdirSync(out, { recursive: true });
frames.forEach((frame, i) => copyFileSync(shots[i].file, frame.file));
console.log(JSON.stringify({ adapter, frames }));
