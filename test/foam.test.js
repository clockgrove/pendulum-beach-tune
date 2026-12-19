import assert from "node:assert/strict";
import { test } from "node:test";
import { viewOptions } from "../src/controls.js";
import { createSwash } from "../src/swash.js";

const view = { ...viewOptions("?seed=wash"), distance: 0 };

function at(s, x, z) {
  return Math.round((z - s.z0) / s.spacing) * s.width + Math.round((x - s.x0) / s.spacing);
}

test("white water travels up the sand and outlasts the breaking front", () => {
  const s = createSwash();
  s.update({ ...view, time: 0 });
  const front = at(s, 0, 1);
  const sand = at(s, -2, 1);
  assert.ok(s.breaking[front] > 0.5 && s.foam[front] > 0.5);
  assert.equal(s.foam[sand], 0);
  s.update({ ...view, time: 1 });
  s.update({ ...view, time: 3 });
  const fresh = s.foam[sand];
  assert.ok(fresh > 0.6);
  s.update({ ...view, time: 5 });
  assert.ok(s.breaking[sand] < 0.01);
  assert.ok(s.foam[sand] > 0.2 && s.foam[sand] < fresh / 2);
});

test("a patch of foam drifts with the current on the unbroken sheet", () => {
  const s = createSwash();
  s.update({ ...view, time: 3.5 });
  const i = at(s, -1.4, 1);
  assert.ok(s.vx[i] < -0.15 && s.breaking[i] < 0.01);
  s.foam.fill(0, 0, i);
  s.foam.fill(0, i + 1);
  s.update({ ...view, time: 3.75 });
  assert.ok(s.foam[i - 1] > 0.02 && s.foam[i - 1] > 2 * s.foam[i + 1]);
});

test("flow into a dry boulder generates foam independently of breaking", () => {
  const s = createSwash();
  s.update({ ...view, wind: 25, time: 1.2 });
  const i = at(s, 1.8, 2.4);
  assert.ok(s.bed[i - 1] > 0.4 && s.depth[i - 1] === 0 && s.vx[i] < -0.1);
  // Isolate new entrainment over a tick without changing the flow.
  s.foam.fill(0);
  s.breaking.fill(0);
  s.update({ ...view, wind: 25, time: 1.225 });
  assert.ok(s.foam[i] > s.breaking[i] + 0.04);
  assert.equal(s.foam[i - 1], 0);
});

test("the foamy reach stays on the sand through retreat and fades before the next wash", () => {
  const s = createSwash();
  const advance = time => s.update({ ...view, wind: 4, time });
  advance(6);
  const j = Math.round((1 - s.z0) / s.spacing);
  const reach = s.reach[j];
  assert.ok(reach < -1.9 && reach > -2.1 && s.strand[j] > 0.5);
  let strength = s.strand[j];
  for (const time of [8, 10, 12, 13]) {
    advance(time);
    assert.ok(s.depth[at(s, reach, 1)] < 0.003);
    assert.equal(s.reach[j], reach);
    assert.ok(s.strand[j] < strength);
    strength = s.strand[j];
  }
  assert.equal(strength, 0);
  advance(13.5);
  assert.equal(s.strand[j], 0);
  advance(14);
  assert.ok(s.reach[j] > -0.5 && s.strand[j] > 0.5);
});
