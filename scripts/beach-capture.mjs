import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readImage } from "./look-metrics.mjs";

export const views = [
  { name: "desktop", path: "/", width: 1920, height: 1080 },
  { name: "phone", path: "/", width: 390, height: 844 },
  ...[3.5, 3.5 + 1 / 30].map((time, i) => ({
    name: i === 0 ? "still-a" : "still-b",
    path: `/?t=${time}&seed=12&tier=high`, width: 1920, height: 1080,
  })),
];

// The service evaluates one expression in each page, so keep this function self-contained.
export function ready({ beachReady, beachStats: stats, location }) {
  if (!beachReady || stats?.software !== false) return false;
  const query = new URLSearchParams(location.search);
  if (query.has("t")) {
    return stats.time === Number(query.get("t")) && stats.seed === Number(query.get("seed"))
      && stats.tier === "High";
  }
  return stats.auto && stats.frames >= 120 && stats.frameMs > 0;
}

export function validate(shots) {
  if (!Array.isArray(shots) || shots.length !== views.length) throw new Error("Incomplete beach capture");
  for (const [i, { name, path, width, height }] of views.entries()) {
    const shot = shots[i];
    if (shot.path !== path || shot.width !== width || shot.height !== height) {
      throw new Error(`Expected ${name} at ${path} (${width}×${height})`);
    }
    if (!Array.isArray(shot.console) || shot.console.length) {
      throw new Error(`${name} console: ${JSON.stringify(shot.console)}`);
    }
  }
}

export async function validateFrames(shots) {
  const frames = [];
  for (const [i, { name, width, height }] of views.entries()) {
    const frame = await readImage(shots[i].file, "png");
    if (frame.width !== width || frame.height !== height) {
      throw new Error(`${name} PNG is ${frame.width}×${frame.height}, expected ${width}×${height}`);
    }
    frames.push(frame);
  }

  const [, , { data: a, width, height }, { data: b }] = frames;
  const stride = width * 3;
  // The horizon is at 40.5% of the frame. The lower-left sea is clear of the controls.
  const skyEnd = Math.floor(height * 0.4) * stride;
  if (!a.subarray(0, skyEnd).equals(b.subarray(0, skyEnd))) {
    throw new Error("Sky changed between still-a and still-b in the top 40% of the frame");
  }
  for (let y = height / 2; y < height; y++) {
    const start = y * stride;
    const end = start + stride / 4;
    if (!a.subarray(start, end).equals(b.subarray(start, end))) return;
  }
  throw new Error("No water movement in the lower-left sea between still-a and still-b");
}

async function capture(out) {
  const result = spawnSync(process.execPath, [
    "scripts/gpu-capture.mjs", "--out", out, "--ready", `(${ready})(window)`,
    ...views.map(({ path, width, height }) => `${path}@${width}x${height}`),
  ], { timeout: 9 * 60_000, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    process.exitCode = result.status ?? 1;
    return;
  }

  const { adapter, shots } = JSON.parse(result.stdout);
  validate(shots);
  await validateFrames(shots);
  console.log("Adapter", adapter);
  mkdirSync("docs/frames", { recursive: true });
  for (const [i, { name }] of views.entries()) {
    const file = `docs/frames/${name}.png`;
    copyFileSync(shots[i].file, file);
    console.log(file);
  }
}

if (import.meta.main) {
  const out = mkdtempSync(join(tmpdir(), "beach-"));
  try {
    await capture(out);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}
