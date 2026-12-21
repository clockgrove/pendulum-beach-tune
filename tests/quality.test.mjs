import assert from "node:assert/strict";
import test from "node:test";
import { createQuality, estimateRefresh, TIERS } from "../src/quality.js";

const targetMs = 1000 / 60;

function run(quality, count, intervalMs, workMs) {
  for (let frame = 0; frame < count; frame++) quality.sample(intervalMs, workMs);
}

test("refresh calibration ignores startup stalls and targets the measured display", () => {
  const fast = estimateRefresh([0, 8.3, 8.4, 8.3, 8.3, 55, 8.4]);
  assert.equal(fast, 8.4);
  assert.equal(estimateRefresh([]), targetMs);
  const display120 = createQuality({ targetMs: fast });
  const display60 = createQuality({ targetMs });
  for (const display of [display120, display60]) run(display, 90, targetMs, 4);
  assert.equal(display120.index, 0);
  assert.equal(display60.index, 2);
});

test("sustained missed refreshes drive downshifts even when completed work is cheap", () => {
  const quality = createQuality({ targetMs });
  assert.equal(quality.index, TIERS.length - 1);
  quality.sample(500, 500);
  run(quality, 89, targetMs, 8);
  assert.equal(quality.index, 2);
  run(quality, 30, targetMs * 2, 5);
  assert.equal(quality.index, 1);
  run(quality, 90, targetMs * 2, 5);
  assert.equal(quality.index, 0);
  run(quality, 300, targetMs, 5);
  assert.equal(quality.index, 2);
});

test("a failed upgrade settles at the sustainable tier until load drops", () => {
  const quality = createQuality({ targetMs });
  const transitions = [];
  for (let frame = 0; frame < 12000; frame++) {
    const before = quality.index;
    const overloaded = before === 2;
    quality.sample(overloaded ? 2 * targetMs : targetMs, overloaded ? 21 : 9 + frame % 3);
    if (quality.index !== before) transitions.push(quality.index);
  }
  assert.deepEqual(transitions, [1, 2, 1]);
  run(quality, 300, targetMs, 6);
  assert.equal(quality.index, 2);
});

test("manual selection lasts until Auto resumes, and software stays on Low", () => {
  const quality = createQuality({ targetMs });
  quality.choose(1);
  assert.equal(quality.auto, false);
  run(quality, 300, targetMs * 2, 28);
  assert.equal(quality.index, 1);
  run(quality, 300, targetMs, 4);
  assert.equal(quality.index, 1);
  quality.choose(null);
  assert.equal(quality.auto, true);
  run(quality, 300, targetMs, 4);
  assert.equal(quality.index, 2);

  const software = createQuality({ targetMs, software: true });
  software.choose(2);
  run(software, 300, targetMs, 1);
  assert.equal(software.index, 0);
  assert.equal(software.auto, true);
});
