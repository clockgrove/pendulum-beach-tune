#!/usr/bin/env node
// Run from the repository root with a real GPU: node scripts/shore-studies.mjs [OUT]
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { measure, readImage } from "./look-metrics.mjs";

// x and z are in metres, height is above the local bed, and angles are in radians.
// Scale multiplies the image plane dimensions at unit distance. Smaller values zoom in.
const cameras = {
  // Sunlit and shaded slopes across the dry ripple train.
  "dry-sand-ripples": {
    x: 11.034601, z: -39.511538, heightMeters: 0.442654,
    yaw: -0.036783, pitch: -0.64491, scale: 1,
  },
  // Catch the wash beside the low rock just offshore of the first group.
  "waterline-rocks": {
    x: -1.441673, z: 3.59861, heightMeters: 1.811847,
    yaw: -0.272871, pitch: -0.142948, scale: 0.705122, time: 2.666061,
  },
  // Barnacles and weed on the back of the first boulder.
  "intertidal-detail": {
    x: 1.940706, z: 6.192258, heightMeters: 0.115536,
    yaw: -2.972434, pitch: 0.022027, scale: 0.489883,
  },
  // Look straight down at the fluted shell among the pebbles.
  "shells-pebbles": {
    x: 1.779477, z: 1.57571, heightMeters: 0.271876,
    yaw: 1.925114, pitch: -Math.PI / 2, scale: 1,
  },
};

async function renderStudy(cameras) {
  const name = new URLSearchParams(location.search).get("study");
  const { createRenderer } = await import("/src/renderer.js");
  const canvas = document.createElement("canvas");
  document.body.replaceChildren(canvas);
  const { draw, device, software } = await createRenderer(canvas);
  if (software) throw new Error("Shore studies require a hardware WebGPU adapter");
  draw({ width: 1920, height: 1080, time: 4, seed: 1, ...cameras[name] });
  await device.queue.onSubmittedWorkDone();
  return true;
}

const out = process.argv[2] ?? await mkdtemp(join(tmpdir(), "shore-studies-"));
console.log("Shore captures in", out);
const names = Object.keys(cameras);
const paths = names.map(name => `/?t=4&study=${name}`);
const ready = `window.beachReady && (window.studyReady ??= (${renderStudy})(${JSON.stringify(cameras)}))`;
const capture = spawnSync(process.execPath, [
  "scripts/gpu-capture.mjs", "--out", out, "--ready", ready, "--timeout", "120",
  ...paths.map(path => path + "@1920x1080"),
], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
if (capture.error) throw capture.error;
if (capture.status !== 0) process.exit(capture.status ?? 1);

const { adapter, shots } = JSON.parse(capture.stdout);
console.dir({ adapter, shots }, { depth: null });
if (shots.length !== names.length) throw new Error("incomplete GPU capture");
const studies = JSON.parse(await readFile("docs/look.json", "utf8"));
for (const [index, shot] of shots.entries()) {
  if (shot.path !== paths[index]) throw new Error("unexpected capture: " + shot.path);
  for (const entry of shot.console) {
    if (entry.type === "error" || /^(page)?error\b/i.test(entry.text ?? entry)) {
      throw new Error("browser error in " + shot.path);
    }
  }
  const frame = await readImage(shot.file, "png");
  if (frame.width !== 1920 || frame.height !== 1080) throw new Error("wrong size: " + shot.file);
  const name = names[index];
  const targets = measure(studies[name], frame);
  console.dir({ name, targets }, { depth: null });
  if (targets.some(target => target.status !== "PASS")) process.exitCode = 1;
}
