import assert from "node:assert/strict";
import { test } from "node:test";
import { bedHeight, rocks } from "../src/shore.js";

test("the bed rises from below the wash to uneven dry sand along the walk", () => {
  const heights = [];
  for (let z = -50; z <= 50; z += 0.5) {
    assert.ok(bedHeight(4, z) < bedHeight(1, z));
    assert.ok(bedHeight(1, z) < 0);
    assert.ok(bedHeight(0, z) === 0);
    assert.ok(bedHeight(-1, z) > 0);
    assert.ok(bedHeight(-4, z) > bedHeight(-1, z));
    heights.push(bedHeight(-4, z));
  }
  assert.ok(Math.max(...heights) - Math.min(...heights) > 0.04);
});

test("oriented footprints clear the camera and rock heights straddle the bed", () => {
  assert.ok(Object.isFrozen(rocks));
  for (const rock of rocks) {
    const { x, z, width, depth, height, yaw, base, scan } = rock;
    assert.ok(Object.isFrozen(rock));
    assert.ok([x, z, width, depth, height, yaw, base].every(Number.isFinite));
    assert.ok(width > 0 && depth > 0 && height > 0);
    assert.ok(scan === 0 || scan === 1);
    const halfSpan = (Math.abs(Math.cos(yaw)) * width + Math.abs(Math.sin(yaw)) * depth) / 2;
    assert.ok(Math.abs(x) - halfSpan > 0.15);
    assert.ok(base < bedHeight(x, z));
    assert.ok(base + height > Math.max(0, bedHeight(x, z)));
  }
  assert.ok(rocks.some(({ x, z, height }) => x > 0 && x < 1.5 && z > 1 && z < 3 && height > 0.6));
  assert.ok(rocks.some(({ x, z }) => x < -1.5 && z > 2 && z < 5));
});
