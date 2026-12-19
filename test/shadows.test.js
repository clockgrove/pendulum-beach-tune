import assert from "node:assert/strict";
import { test } from "node:test";
import { shadowDepth } from "../src/scene.js";
import { bedHeight, rocks } from "../src/shore.js";
import { sunDirection } from "../src/weather.js";

test("the sun keeps its study azimuth as the elevation changes", () => {
  assert.deepEqual(sunDirection(5), sunDirection(5, 20));
  for (const [elevation, expected] of [
    [0, [0.5, 0, -Math.sqrt(3) / 2]],
    [30, [Math.sqrt(3) / 4, 0.5, -0.75]],
  ]) {
    const direction = sunDirection(elevation, 150);
    for (const [i, value] of expected.entries()) {
      assert.ok(Math.abs(direction[i] - value) < 1e-12, `sun at ${elevation}° was ${direction}`);
    }
  }
});

test("sun depth covers the sand beyond the last boulder", () => {
  const { sun: [sx, sy, sz], near, far } = shadowDepth;
  const depth = -1.59 * sx + bedHeight(-1.59, -35.8) * sy - 35.8 * sz;
  assert.ok(far < depth && depth < near);
});

test("the whole rock field and its longest shadows fit between the light planes", () => {
  const { sun: [sx, sy, sz], near, far } = shadowDepth;
  for (const { x, z, width, depth, height, base } of rocks) {
    // Enclose every yaw in a circle and follow its top down to sea level.
    // Raised sand can only intercept those rays sooner.
    const radius = Math.hypot(width, depth) / 2;
    const top = base + height;
    const center = x * sx + z * sz;
    assert.ok(center + radius + top * sy < near);
    assert.ok(center - radius - (sx * sx + sz * sz) * top / sy > far);
  }
});
