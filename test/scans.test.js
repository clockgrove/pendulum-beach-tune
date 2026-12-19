import assert from "node:assert/strict";
import { test } from "node:test";
import { scans } from "../src/scans.js";

test("both rock scans fill their placement box and carry normals and sRGB colours", () => {
  assert.equal(scans.length, 2);
  for (const { positions, normals, colors, indices } of scans) {
    assert.equal(positions.length % 3, 0);
    assert.equal(normals.length, positions.length);
    assert.equal(colors.length, positions.length);
    for (const [axis, low] of [-0.5, 0, -0.5].entries()) {
      const values = positions.filter((_, i) => i % 3 === axis);
      assert.equal(Math.min(...values), low);
      assert.equal(Math.max(...values), low + 1);
    }
    for (let i = 0; i < normals.length; i += 3) {
      const length = Math.hypot(normals[i], normals[i + 1], normals[i + 2]);
      assert.ok(Math.abs(length - 1) < 0.01);
    }
    assert.ok(colors.every(c => c >= 0 && c <= 1));
    assert.ok(colors.some((c, i) => c !== colors[i % 3]));
    assert.ok(indices.length > 0 && indices.length % 3 === 0);
    assert.ok(indices.every(i => i < positions.length / 3));
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i], b = indices[i + 1], c = indices[i + 2];
      assert.ok(a !== b && b !== c && c !== a);
    }
  }
});
