import assert from "node:assert/strict";
import { test } from "node:test";
import { shadowProjection, shoreGeometry, vertexFloats } from "../src/objects.js";
import { scans } from "../src/scans.js";
import { shadowDepth } from "../src/scene.js";
import { bedHeight, rocks } from "../src/shore.js";
import { studies } from "../src/studies.js";
import { sunDirection } from "../src/weather.js";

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

test("barnacles straddle the scan surface along the intertidal band", () => {
  const position = i => [vertices[i], vertices[i + 1], vertices[i + 2]];
  const sub = (a, b) => a.map((x, k) => x - b[k]);
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = ([x, y, z], [u, v, w]) => [y * w - z * v, z * u - x * w, x * v - y * u];

  // Bin scan triangles along shore for the segment intersections below.
  const faces = new Map();
  let index = 0;
  for (const rock of rocks) {
    const end = index + scans[rock.scan].indices.length;
    for (; index < end; index += 3) {
      const a = position(indices[index] * vertexFloats);
      const b = position(indices[index + 1] * vertexFloats);
      const c = position(indices[index + 2] * vertexFloats);
      if (Math.max(a[1], b[1], c[1]) < 0 || Math.min(a[1], b[1], c[1]) > 0.3) continue;
      const face = { a, ab: sub(b, a), ac: sub(c, a), rock };
      const min = Math.floor(10 * (Math.min(a[2], b[2], c[2]) - 0.02));
      const max = Math.floor(10 * (Math.max(a[2], b[2], c[2]) + 0.02));
      for (let z = min; z <= max; z++) {
        if (!faces.has(z)) faces.set(z, []);
        faces.get(z).push(face);
      }
    }
  }

  const counts = new Map();
  for (let i = 0; i < vertices.length; i += vertexFloats) {
    if (vertices[i + 9] !== 3) continue;
    const opening = position(i);
    const [x, y, z] = opening;
    assert.ok(x >= -1.81 && y >= Math.max(0.013, bedHeight(x, z) - 0.01) && y <= 0.24);
    const normal = position(i + 3);
    const depth = dot(sub(opening, position(i + vertexFloats)), normal);
    const hit = faces.get(Math.floor(10 * opening[2]))?.find(({ a, ab, ac }) => {
      const offset = sub(opening, a);
      const faceNormal = cross(ab, ac);
      const area = dot(faceNormal, normal);
      if (area <= 0) return false;
      const u = dot(cross(offset, ac), normal) / area;
      const v = dot(cross(ab, offset), normal) / area;
      const distance = dot(faceNormal, offset) / area;
      return u >= 0 && v >= 0 && u + v <= 1 && distance > 0 && distance < depth;
    });
    assert.ok(hit, `detached barnacle at ${opening}`);
    counts.set(hit.rock, (counts.get(hit.rock) ?? 0) + 1);
    i += 22 * vertexFloats; // Ten wall segments with a repeated seam, two vertices each.
  }
  assert.ok([...counts.keys()].some(rock => rock.z > 12));
  assert.ok([...counts.keys()].some(rock => rock.z < -12));
  const [large, , small] = rocks;
  assert.ok(counts.get(large) > 4 * (counts.get(small) ?? 0));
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

test("the wrack pocket packs shells and gravel reproducibly without crowding their neighbours", () => {
  assert.deepEqual(shoreGeometry([2048, 1024]).pieces, pieces);
  const pocket = pieces.filter(p => ((p.x + 1.215) / 0.29) ** 2 + ((p.z - 5.02) / 0.48) ** 2 <= 1);
  assert.ok(pocket.length <= 300);
  assert.ok(pocket.filter(p => p.shell).length >= 20);
  assert.ok(pocket.filter(p => !p.shell).length >= 130);
  const footprint = pocket.reduce((area, p) => area + Math.PI * p.width * p.depth / 4, 0);
  assert.ok(footprint > 0.5 * Math.PI * 0.29 * 0.48);
  const neighbours = [...rocks, ...pieces];
  for (const p of pocket) {
    for (const other of neighbours) {
      if (p === other) continue;
      const distance = Math.hypot(p.x - other.x, p.z - other.z);
      assert.ok(distance >= 0.54 * (p.width + Math.max(other.width, other.depth)));
    }
  }
});

test("every shell and pebble covers a sun texel above the sand receiver bias on both map sizes", () => {
  checkCoverage(shadowDepth, shadowDepth.sun);
});

test("every shell and pebble covers a biased shadow texel at the postcard bearing on both map sizes", () => {
  const { photography: { azimuth }, query: { sun } } = studies["postcard-golden-hour"];
  checkCoverage(shadowProjection(azimuth), sunDirection(sun, azimuth));
});

function checkCoverage(projection, [sx, sy, sz]) {
  const horizontal = Math.hypot(sx, sz);
  for (const [w, h] of [[2048, 1024], [4096, 2048]]) {
    const { vertices, indices, visibleIndexCount, pieces } = shoreGeometry([w, h], projection);
    assert.equal(indices.length - visibleIndexCount, 6 * pieces.length);
    const project = (x, y, z) => [
      (0.5 + (x * sz - z * sx) / horizontal / projection.width) * w,
      (0.5 - (horizontal * y - sy * (sx * x + sz * z) / horizontal - projection.centerY) / 8) * h,
    ];
    for (const [i, { x, z }] of pieces.entries()) {
      const [u, v] = project(x, bedHeight(x, z) + 9 / h, z);
      assert.ok(Math.abs(2 * u / w - 1) < 0.99 && Math.abs(2 * v / h - 1) < 0.99);
      // Nearest column and first row strictly above the biased receiver.
      const column = Math.floor(u) + 0.5;
      const row = Math.ceil(v - 0.5) - 0.5;
      assert.ok(column >= 0 && column < w && row >= 0 && row < h);
      const corner = j => {
        const k = indices[visibleIndexCount + 6 * i + j] * vertexFloats;
        return project(vertices[k], vertices[k + 1], vertices[k + 2]);
      };
      const covered = [0, 3].some(j => {
        const a = corner(j), b = corner(j + 1), c = corner(j + 2);
        const edge = ([u, v], [s, t]) => (column - u) * (t - v) - (row - v) * (s - u);
        const sides = [edge(a, b), edge(b, c), edge(c, a)];
        return sides.every(n => n >= 0) || sides.every(n => n <= 0);
      });
      assert.ok(covered, `no directional shadow at ${x},${z} on ${w}×${h}`);
    }
  }
}
