import assert from "node:assert/strict";
import test from "node:test";
import { QualityController, isSoftwareAdapter } from "../src/quality.js";

function frames(controller, count, ms) {
  for (let i = 0; i < count; i++) controller.sample(ms);
}

test("the same 60 fps meets a 60 Hz budget but misses a 120 Hz budget", () => {
  const slow = new QualityController({ software: false, targetMs: 1000 / 60 });
  const fast = new QualityController({ software: false, targetMs: 1000 / 120 });
  for (const controller of [slow, fast]) {
    assert.equal(controller.automatic, true);
    assert.equal(controller.tier, "high");
    frames(controller, 120, 1000 / 60);
  }
  assert.equal(slow.tier, "high");
  assert.equal(fast.tier, "medium");
  frames(fast, 120, 1000 / 60);
  assert.equal(fast.tier, "low");
  frames(fast, 360, 1000 / 120);
  assert.equal(fast.tier, "medium");
  frames(fast, 360, 1000 / 120);
  assert.equal(fast.tier, "high");
});

test("a failed upshift backs off on a vsync-limited tier and later recovers", () => {
  const quality = new QualityController({ software: false, targetMs: 10 });
  const changes = [];
  for (let second = 1; second <= 40; second++) {
    const tier = quality.tier;
    frames(quality, 100, tier === "high" ? 11 : 10);
    if (tier !== quality.tier) changes.push([second, quality.tier]);
  }
  assert.deepEqual(changes, [
    [1, "medium"],
    [4, "high"],
    [5, "medium"],
    [17, "high"],
    [18, "medium"],
  ]);
  frames(quality, 2600, 10);
  assert.equal(quality.tier, "high");
  frames(quality, 1200, 10);
  assert.equal(quality.tier, "high");
});

test("interruptions, isolated stalls and small fluctuations do not flip tiers", () => {
  const quality = new QualityController({ software: false, targetMs: 10 });
  frames(quality, 90, 20);
  quality.sample(1500);
  quality.sample(200);
  frames(quality, 99, 10);
  assert.equal(quality.tier, "high");
  frames(quality, 100, 10.6);
  assert.equal(quality.tier, "medium");
  for (let i = 0; i < 5000; i++) {
    quality.sample(i % 2 ? 10.2 : 10.4);
    assert.equal(quality.tier, "medium");
  }
});

test("a manual choice lasts until automatic selection resumes", () => {
  const quality = new QualityController({ software: false, targetMs: 10 });
  quality.select("medium");
  assert.equal(quality.automatic, false);
  frames(quality, 1000, 20);
  assert.equal(quality.tier, "medium");
  quality.select("auto");
  assert.equal(quality.automatic, true);
  frames(quality, 100, 20);
  assert.equal(quality.tier, "low");
});

test("fallback and known software adapters stay low even after a manual override", () => {
  assert.equal(
    isSoftwareAdapter({ vendor: "intel", architecture: "xe" }),
    false,
  );
  for (const info of [
    { isFallbackAdapter: true },
    { architecture: "swiftshader" },
    { description: "Mesa llvmpipe (LLVM)" },
    { device: "Microsoft Basic Render Driver" },
    { vendor: "WARP" },
  ]) {
    assert.equal(isSoftwareAdapter(info), true);
    const quality = new QualityController({
      software: isSoftwareAdapter(info),
      targetMs: 10,
    });
    frames(quality, 2000, 10);
    assert.equal(quality.tier, "low");
    quality.select("high");
    assert.equal(quality.tier, "low");
  }
});

test("timing windows contain only frames from the displayed tier", () => {
  const quality = new QualityController({ software: false, targetMs: 10 });
  frames(quality, 99, 20);
  assert.equal(quality.sample(20), undefined);
  assert.equal(quality.tier, "medium");
  frames(quality, 38, 10);
  assert.equal(quality.sample(10), undefined);
  assert.equal(quality.sample(10), 10);

  frames(quality, 30, 10);
  quality.select("low");
  frames(quality, 14, 25);
  assert.equal(quality.sample(25), undefined);
  quality.select("auto");
  assert.equal(quality.sample(25), 25);
});
