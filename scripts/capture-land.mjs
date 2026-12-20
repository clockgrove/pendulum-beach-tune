// Run from the repository root on the GPU host. Pass a scratch directory
// to keep every pair for visual inspection, in the order below, first then next.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";

const studies = [
  ["dry-sand-ripples", "study=dry-sand-ripples"],
  ["wet-rocks", "study=wet-rocks"],
  ["barnacles", "study=barnacles"],
  ["shore-detail", "study=shore-detail"],
  ["wet-sand-sheen", "study=wet-sand-sheen&clouds=scattered", 8.75],
  ["sky-golden-hour", "view=sky-golden-hour"],
  ["cloud-shadows", "view=cloud-shadows"],
  ["overcast", "view=overcast"],
];
const views = [
  ...studies,
  ["opening", "clouds=clear"],
  ["scattered", "clouds=scattered"],
  ["dusk", "sun=0"],
  ["storm", "clouds=overcast&wind=24"],
];

function capture(tier, batch, out) {
  const paths = batch.flatMap(([, query, time = 12]) =>
    [time, time + 1 / 30].map(
      (t) => `/index.html?${query}&t=${t}&seed=1&tier=${tier}`,
    ),
  );
  const result = execFileSync(
    process.execPath,
    [
      "scripts/gpu-capture.mjs",
      "--out",
      out,
      "--ready",
      `window.beachReady && !window.beachStats.software && window.beachStats.tier === '${tier}'`,
      ...paths.map((path) => `${path}@1920x1080`),
    ],
    { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], timeout: 300_000 },
  );
  const { adapter, shots } = JSON.parse(result);
  console.log("GPU", adapter, tier, out);
  assert.equal(shots.length, paths.length);
  for (const [i, shot] of shots.entries()) {
    assert.equal(shot.path, paths[i]);
    assert.deepEqual(shot.console, [], shot.path);
  }
  return shots;
}

async function pixels(file) {
  const image = sharp(file);
  const { format, width, height } = await image.metadata();
  assert.equal(format, "png");
  assert.equal(width, 1920);
  assert.equal(height, 1080);
  return image.removeAlpha().raw().toBuffer();
}

async function compare(name, first, next) {
  const a = await pixels(first);
  const b = await pixels(next);
  // Dry sand is still. On clear views the top quarter only contains
  // sky with slowly drifting cirrus. Elsewhere the wash and cloud shadows
  // can cross a pixel in one step, so report motion for visual review.
  const sky = ["sky-golden-hour", "wet-rocks", "opening", "dusk"].includes(name);
  const length = sky ? a.length / 4 : a.length;
  let peak = 0;
  let sum = 0;
  for (let i = 0; i < length; i++) {
    const delta = Math.abs(a[i] - b[i]);
    peak = Math.max(peak, delta);
    sum += delta;
  }
  console.log(name, sky ? "sky" : "frame", "peak", peak, "mean", sum / length);
  if (name === "dry-sand-ripples") assert.equal(peak, 0, name);
  if (sky) assert.ok(peak <= 2, `${name} sky changed by ${peak} levels`);
}

const work = process.argv[2] ?? mkdtempSync(join(tmpdir(), "land-"));
const frames = new Map();
try {
  for (const tier of ["high", "medium", "low"]) {
    for (let start = 0; start < views.length; start += 4) {
      const batch = views.slice(start, start + 4);
      const shots = capture(tier, batch, join(work, tier, String(start)));
      for (const [i, [name]] of batch.entries()) {
        const first = shots[2 * i].file;
        await compare(name, first, shots[2 * i + 1].file);
        if (tier === "high") frames.set(name, first);
      }
    }
    if (tier === "high") {
      const misses = [];
      for (const [name] of studies) {
        const result = spawnSync(
          process.execPath,
          ["scripts/look.mjs", "measure", name, frames.get(name)],
          { stdio: "inherit" },
        );
        if (result.error) throw result.error;
        if (result.status !== 0) misses.push(name);
      }
      assert.deepEqual(misses, [], "photographic measurements failed");
    }
  }

  const out = "docs/frames/land";
  mkdirSync(out, { recursive: true });
  for (const [name] of studies) {
    copyFileSync(frames.get(name), join(out, `${name}.png`));
  }
} finally {
  if (!process.argv[2]) rmSync(work, { recursive: true, force: true });
}
