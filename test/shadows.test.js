import assert from "node:assert/strict";
import { test } from "node:test";
import { shadowProjection } from "../src/objects.js";
import { shadowDepth } from "../src/scene.js";
import { bedHeight, rocks } from "../src/shore.js";
import { studies } from "../src/studies.js";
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

test("the postcard map covers both distant boulders, the whole field and their shadows", () => {
  const { photography: { azimuth }, query: { sun } } = studies["postcard-golden-hour"];
  const { width, centerY, near, far } = shadowProjection(azimuth);
  for (const elevation of [sun, 5]) {
    const [sx, sy, sz] = sunDirection(elevation, azimuth);
    const h = Math.hypot(sx, sz);
    function check(x, z, base, top, radius) {
      const center = x * sx + z * sz;
      const right = (x * sz - z * sx) / h;
      const up = -sy * center / h - centerY;
      assert.ok(Math.abs(right) + radius < 0.99 * width / 2, `lateral clip at ${x},${z}`);
      assert.ok(up + h * top + sy * radius < 0.99 * 4, `top clip at ${x},${z}`);
      assert.ok(up + h * base - sy * radius > -0.99 * 4, `bottom clip at ${x},${z}`);
      assert.ok(center + radius + sy * top < near);
      assert.ok(center - radius - h * h * top / sy > far, `shadow clip at ${x},${z}`);
    }
    for (const rock of rocks) {
      const { x, z, base, height, width, depth } = rock;
      check(x, z, base, base + height, Math.hypot(width, depth) / 2);
    }
    const sand = bedHeight(-4, 55);
    check(-4, 55, sand, sand, 0);
  }
});
