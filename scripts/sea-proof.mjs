#!/usr/bin/env node
// Run from the repository root with a real GPU: node scripts/sea-proof.mjs OUT
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { TIERS } from "../src/quality.js";
import { measure, readImage } from "./look-metrics.mjs";

const out = process.argv[2];
if (!out) throw new Error("usage: node scripts/sea-proof.mjs OUT");

const sea = (wind, t = 4, direction = -55) =>
  "/?" + new URLSearchParams({ view: "sea", seed: 1, wind, t, direction });
const paths = [
  sea(1), sea(7), sea(16), sea(7, 4 + 1 / 30), sea(7, 4, 35),
  "/?t=4&seed=1", "/scripts/sea-cost.html"
];
const capture = spawnSync(process.execPath, [
  "scripts/gpu-capture.mjs", "--out", out, "--ready", "window.beachReady",
  "--timeout", "30", ...paths.map(path => path + "@1920x1080")
], { encoding: "utf8", timeout: 120_000, stdio: ["ignore", "pipe", "inherit"] });
if (capture.error) throw capture.error;
if (capture.status !== 0) process.exit(capture.status ?? 1);

function check(pass, message) {
  if (!pass) {
    console.error("FAIL", message);
    process.exitCode = 1;
  }
}

const { adapter, shots } = JSON.parse(capture.stdout);
console.dir({ adapter, shots }, { depth: null });
if (shots.length !== paths.length) throw new Error("incomplete GPU capture");
const frames = [];
for (const [index, shot] of shots.entries()) {
  if (shot.path !== paths[index]) throw new Error("unexpected capture: " + shot.path);
  for (const entry of shot.console) {
    const error = entry.type === "error" || /^(page)?error\b/i.test(entry.text ?? entry);
    check(!error, "browser error in " + shot.path);
  }
  const frame = await readImage(shot.file, "png");
  if (frame.width !== 1920 || frame.height !== 1080) throw new Error("wrong size: " + shot.file);
  frames.push(frame);
}
const [calm, moderate, rough, next, turned] = frames;
const studies = JSON.parse(await readFile("docs/look.json", "utf8"));
const targets = measure(studies["open-sea-glitter"], moderate);
console.log(targets);
for (const target of targets) check(target.status === "PASS", target.name);

// Start at the first full water row under the sea camera's 32.9% horizon.
const horizon = Math.ceil(0.329 * moderate.height);
const water = horizon + 8;
function difference(a, b, top, bottom) {
  let sum = 0, max = 0;
  for (let i = top * a.width * 4; i < bottom * a.width * 4; i += 4) {
    for (let c = i; c < i + 3; c++) {
      const delta = Math.abs(a.data[c] - b.data[c]);
      sum += delta;
      max = Math.max(max, delta);
    }
  }
  return { mean: sum / ((bottom - top) * a.width * 3), max };
}

const band = difference(moderate, next, horizon, water);
const changes = {
  motion: difference(moderate, next, water, moderate.height),
  direction: difference(moderate, turned, water, moderate.height),
  calm: difference(moderate, calm, water, moderate.height),
  rough: difference(moderate, rough, water, moderate.height)
};
console.table({ horizon: band, ...changes });
check(band.max <= 3, "horizon changed by more than 3 sRGB levels");
for (const [name, delta] of Object.entries(changes)) {
  check(delta.mean > 1, name + " changed the sea by at most one sRGB level on average");
}

// Count separate bright runs and their pixels' RMS distance from the sun's column.
function lighting({ width, height, data }) {
  let brokenRows = 0, bright = 0, squared = 0, green = 0;
  for (let y = water; y < height; y++) {
    let previous = false, runs = 0;
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const r = data[i], g = data[i + 1], b = data[i + 2];
      const glint = r > 210 && g > 145;
      if (glint) {
        if (!previous) runs++;
        bright++;
        squared += (x + 0.5 - width / 2) ** 2;
      }
      previous = glint;
      if (g > 60 && g > r + 10 && g > b + 4) green++;
    }
    if (runs > 1) brokenRows++;
  }
  return { brokenRows, bright, spreadPx: Math.sqrt(squared / bright), green };
}

const light = { calm: lighting(calm), moderate: lighting(moderate), rough: lighting(rough) };
console.table(light);
check(light.rough.spreadPx > light.calm.spreadPx, "glitter road did not widen with wind");
check(light.moderate.brokenRows >= 10, "expected broken glints");
check(light.rough.green > light.calm.green, "expected more green faces in rough water");

const messages = shots.at(-1).console.map(entry => entry.text ?? entry.message ?? entry);
const report = messages.find(message => message.includes("SEA_COST "));
if (!report) throw new Error("missing SEA_COST benchmark");
const costs = JSON.parse(report.split("SEA_COST ")[1]);
console.table(costs.map(({ tier, full, control }) => ({ tier, full, control, seaMs: full - control })));
check(costs.length === TIERS.length, "unexpected tier count");
for (const { name } of TIERS) {
  const row = costs.find(({ tier }) => tier === name);
  check(row && [row.full, row.control].every(ms => Number.isFinite(ms) && ms > 0),
    "missing or invalid timings for " + name);
}
