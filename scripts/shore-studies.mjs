#!/usr/bin/env node
// Run from the repository root with a real GPU: node scripts/shore-studies.mjs [OUT]
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { measure, readImage } from "./look-metrics.mjs";

const cameras = {
  "dry-sand-ripples": { x: 4.45, z: 0, heightMeters: 0.55, yaw: 0, pitch: -0.675, scale: 1 },
  "waterline-rocks": { x: 1.96, z: 13.81, heightMeters: 2.1, yaw: -0.39, pitch: -0.027, scale: 1 },
  "intertidal-detail": { x: 1.61, z: 6.15, heightMeters: 0.124, yaw: Math.PI, pitch: 0, scale: 0.63 },
  "shells-pebbles": { x: 1.77975, z: 1.57324, heightMeters: 0.253, yaw: 1.88772, pitch: -Math.PI / 2, scale: 1 },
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
