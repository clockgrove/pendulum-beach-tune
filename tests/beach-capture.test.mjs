import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import sharp from "sharp";
import { ready, validate, validateFrames, views } from "../scripts/beach-capture.mjs";
import { sceneOptions } from "../src/camera.js";

test("capture uses both live defaults and the same High view 1/30 second apart", () => {
  const [desktop, phone, a, b] = views;
  assert.deepEqual([desktop, phone], [
    { name: "desktop", path: "/", width: 1920, height: 1080 },
    { name: "phone", path: "/", width: 390, height: 844 },
  ]);
  for (const [view, time] of [[a, 3.5], [b, 3.5 + 1 / 30]]) {
    assert.deepEqual([view.width, view.height], [1920, 1080]);
    const location = new URL(view.path, "http://localhost");
    assert.deepEqual(sceneOptions(location.search), { time, seed: 12, tier: 2 });
    const beachStats = { time, seed: 12, tier: "High", software: false };
    const page = { beachReady: true, beachStats, location };
    assert.equal(ready(page), true);
    beachStats.time = time + 1;
    assert.equal(ready(page), false);
    beachStats.time = time;
    beachStats.software = true;
    assert.equal(ready(page), false);
  }
});

test("live capture requires hardware and a measured frame interval after Auto samples", () => {
  const stats = { software: false, auto: true, frames: 120, frameMs: 16.7 };
  const location = new URL("http://localhost/");
  assert.equal(ready({ beachReady: false }), false);
  assert.equal(ready({ beachReady: true, location, beachStats: stats }), true);
  for (const change of [{ software: true }, { auto: false }, { frames: 119 }, { frameMs: 0 }]) {
    assert.equal(ready({ beachReady: true, location, beachStats: { ...stats, ...change } }), false);
  }
});

test("capture rejects incomplete, mismatched or noisy results before publication", () => {
  const shots = views.map(view => ({ ...view, console: [] }));
  validate(shots);
  assert.throws(() => validate(shots.slice(1)), /Incomplete/);
  assert.throws(() => validate(shots.toReversed()), /Expected desktop/);
  assert.throws(() => validate([{ ...shots[0], width: 960 }, ...shots.slice(1)]), /1920×1080/);
  shots[3].console.push("WebGPU error");
  assert.throws(() => validate(shots), /still-b console.*WebGPU error/);
});

test("decoded frames must match the views and show stable sky with moving water", async t => {
  const dir = await mkdtemp(join(tmpdir(), "beach-frames-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const shots = views.map(view => ({ ...view, file: join(dir, view.name + ".png"), console: [] }));
  const [desktop, phone, a, b] = shots;
  for (const { file, width, height } of [desktop, phone, a]) {
    await sharp({ create: { width, height, channels: 3, background: "black" } }).png().toFile(file);
  }
  const raw = { width: b.width, height: b.height, channels: 3 };
  const data = Buffer.alloc(b.width * b.height * 3);
  const writeStill = () => sharp(data, { raw }).png().toFile(b.file);

  const changeBlue = (x, y) => { data[(y * b.width + x) * 3 + 2] = 1; };
  changeBlue(480, 540);
  changeBlue(0, 539);
  await writeStill();
  await assert.rejects(validateFrames(shots), /No water movement/);

  changeBlue(479, 540);
  await writeStill();
  await validateFrames(shots);

  changeBlue(1919, 431);
  await writeStill();
  await assert.rejects(validateFrames(shots), /Sky changed/);

  await assert.rejects(
    validateFrames([{ ...desktop, file: phone.file }, phone, a, b]), /desktop PNG.*1920×1080/,
  );
  await assert.rejects(
    validateFrames([desktop, { ...phone, file: a.file }, a, b]), /phone PNG.*390×844/,
  );
});
