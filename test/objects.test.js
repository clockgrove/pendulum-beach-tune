import assert from "node:assert/strict";
import { test } from "node:test";
import { shoreGeometry, vertexFloats } from "../src/objects.js";
import { scans } from "../src/scans.js";
import { bedHeight, rocks } from "../src/shore.js";

const { vertices, indices, pieces, contacts } = shoreGeometry();

test("indexed shore mesh follows each oriented scan box and carries intertidal growth", () => {
  assert.ok(vertices.every(Number.isFinite));
  assert.ok(indices.every(index => index * vertexFloats < vertices.length));
  let i = 0;
  for (const { x, z, yaw, base, width, height, depth, scan } of rocks) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const { positions } = scans[scan];
    for (let j = 0; j < positions.length; j += 3) {
      const dx = vertices[i] - x, dz = vertices[i + 2] - z;
      assert.ok(Math.abs(c * dx + s * dz - positions[j] * width) < 0.00001);
      assert.ok(Math.abs(vertices[i + 1] - base - positions[j + 1] * height) < 0.00001);
      assert.ok(Math.abs(c * dz - s * dx - positions[j + 2] * depth) < 0.00001);
      i += vertexFloats;
    }
  }
  let growth = 0;
  for (; i < vertices.length; i += vertexFloats) {
    if (vertices[i + 9] !== 3) continue;
    assert.ok(vertices[i + 1] > -0.04 && vertices[i + 1] < 0.30);
    if (vertices[i] > 0 && vertices[i + 2] > 1 && vertices[i + 2] < 3) growth++;
  }
  assert.ok(growth > 0);
  assert.ok(contacts.some(value => value > 200));
});

test("shells and pebbles sit partly inside the sand along the walk", () => {
  for (const shell of [true, false]) {
    const group = pieces.filter(p => p.shell === shell);
    assert.ok(group.some(p => p.z < -5));
    assert.ok(group.some(p => p.z > 5));
    assert.ok(group.some(p => p.z > 2 && p.z < 4 && Math.abs(p.x) < 1));
    for (const p of group) {
      const bed = bedHeight(p.x, p.z);
      assert.ok(p.base < bed && bed < p.base + p.height);
    }
  }
});
