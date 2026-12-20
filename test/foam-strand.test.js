import assert from "node:assert/strict";
import test from "node:test";
import { createSwash } from "../src/swash.js";

test("a shorter run-up leaves the exposed high-water line fading until rewet", () => {
  const { frame } = createSwash();
  const { x, z, width, spacing, data, history } = frame(471 / 60);
  const row = width * Math.round((-3.4 - z) / spacing);
  const i = 4 * (row + Math.round((3.4 - x) / spacing));
  const reach = history[i + 2];
  let strength = history[i + 3];
  assert.ok(reach > 3.45 && reach < 3.46 && strength > 0.21);
  // At tick 472 the smaller run-up advances a full cell from its low point.
  for (let tick = 472; tick <= 510; tick++) {
    frame((tick + 0.5) / 60);
    strength = Math.fround(strength * (1 - 1 / 300));
    assert.ok(data[i] < 0.005);
    assert.equal(history[i + 2], reach);
    assert.equal(history[i + 3], strength);
  }
  frame(545 / 60);
  assert.ok(data[i + 4] > 0.005);
  assert.equal(history[i + 3], 0);
});

test("successive retreats can leave two distinct lines on the same row", () => {
  const { frame } = createSwash();
  frame(11);
  frame(13);
  const { x, z, width, spacing, history } = frame(15);
  const row = width * Math.round((7 - z) / spacing);
  for (const px of [1.4, 3.4]) {
    const i = 4 * (row + Math.round((px - x) / spacing));
    assert.ok(Math.abs(history[i + 2] - px) < 0.03);
    assert.ok(history[i + 3] > 0.15);
  }
});
