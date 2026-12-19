import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PNG } from "pngjs";
import { studies } from "../src/studies.js";
import { compare } from "./look.mjs";

try {
  const [out, mode, ...extra] = process.argv.slice(2);
  assert.ok(out && !out.startsWith("--") && (mode === undefined || mode === "--report") && !extra.length,
    "Usage: node scripts/check-look.mjs OUTPUT_DIRECTORY [--report]");

  const targets = JSON.parse(readFileSync("docs/look-targets.json", "utf8"));
  const views = Object.keys(targets);
  assert.deepEqual(new Set(Object.keys(studies)), new Set(views), "Studies must cover exactly the reference views");
  const paths = views.map(view => {
    const query = new URLSearchParams({ ...studies[view].query, view, tier: "high", hud: 0 });
    return `/index.html?${query}`;
  });

  const result = execFileSync(process.execPath, [
    "scripts/gpu-capture.mjs", "--ready", "window.beachReady", "--timeout", "60",
    ...paths.map(path => `${path}@1920x1080`),
  ], { timeout: (paths.length + 1) * 60_000 });
  const { adapter, shots } = JSON.parse(result);
  assert.ok(adapter && !adapter.isFallbackAdapter, "Missing or fallback GPU adapter");
  assert.doesNotMatch(JSON.stringify(adapter), /swiftshader|llvmpipe|lavapipe|softpipe|software|basic render driver/i);
  assert.equal(shots.length, views.length);

  const frames = shots.map((shot, i) => {
    const view = views[i];
    assert.equal(shot.path, paths[i]);
    assert.deepEqual([shot.width, shot.height], [1920, 1080], view);
    assert.deepEqual(shot.console.filter(message => !message.startsWith("warning:")), [], view);
    const image = PNG.sync.read(readFileSync(shot.file));
    assert.deepEqual([image.width, image.height], [1920, 1080], view);
    const rows = compare(image, targets[view]);
    return { view, ...shot, file: join(out, view + ".png"), rows };
  });

  mkdirSync(out, { recursive: true });
  frames.forEach((frame, i) => copyFileSync(shots[i].file, frame.file));
  console.log(JSON.stringify({ adapter, frames }));
  if (mode !== "--report" && frames.some(frame => frame.rows.some(row => !row.pass))) process.exitCode = 1;
} catch (error) {
  console.error(`check-look: ${error.message}`);
  process.exitCode = 2;
}
