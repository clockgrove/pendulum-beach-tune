import assert from "node:assert/strict";
import test from "node:test";
import { createSwash } from "../src/swash.js";
import { bedHeight } from "../src/terrain.js";
import { rocks } from "../src/rocks.js";

function sample({ x, z, spacing, width, data, bed }, px, pz) {
  const i = Math.round((px - x) / spacing) + width * Math.round((pz - z) / spacing);
  const [h, u, v, breaking] = data.subarray(i * 4, i * 4 + 4);
  return { h, u, v, breaking, roof: bed[i] };
}

function edge({ x, z, spacing, width, data }, pz) {
  const start = width * Math.round((pz - z) / spacing);
  for (let i = width - 1; i >= 0; i--) {
    if (data[4 * (start + i)] > 0.005) return x + i * spacing;
  }
  assert.fail("missing waterline");
}

function checkField({ data, bed, spacing, width, height, inflow }) {
  assert.equal(data.length, width * height * 4);
  assert.equal(bed.length, width * height);
  let depth = 0;
  for (let i = 0; i < data.length; i += 4) {
    const h = data[i];
    const u = data[i + 1];
    const v = data[i + 2];
    const breaking = data[i + 3];
    assert.ok(h >= 0 && h < 2);
    assert.ok(u * u + v * v < 36);
    assert.ok(breaking >= 0 && breaking <= 1);
    if (h === 0) assert.ok(u === 0 && v === 0 && breaking === 0);
    depth += h;
  }
  return depth * spacing * spacing - inflow;
}

test("wetting and draining conserve cubic metres including signed boundary flux at all winds", () => {
  const winds = Array.from({ length: 31 }, (_, i) => i);
  for (const wind of [...winds, 0.25, 13.5, 29.9]) {
    const direction = Number.isInteger(wind) ? 0 : Math.PI / 3;
    const { frame } = createSwash({ wind, direction });
    const first = frame(0);
    let initial = 0;
    for (const bed of first.bed) initial += Math.max(0, -bed);
    initial *= first.spacing ** 2;
    let previous = first.inflow;
    let incoming = false;
    let outgoing = false;
    for (let t = 0; t <= 10; t += 0.5) {
      const field = frame(t);
      const error = checkField(field) - initial;
      assert.ok(Math.abs(error) < 1e-5, `${wind} m/s at ${t}s lost ${-error} m³`);
      incoming ||= field.inflow > previous;
      outgoing ||= field.inflow < previous;
      previous = field.inflow;
    }
    assert.ok(incoming && outgoing, `one-way flux at ${wind} m/s`);
  }
});

test("the seeded swell breaks, thins to a scalloped front, stalls and drains", () => {
  const { frame } = createSwash();
  const start = frame(0);
  const initial = edge(start, 0);
  const breaker = sample(frame(0.5), -3, 0);
  assert.ok(breaker.breaking > 0.3 && breaker.u > 0.5);
  const rising = frame(2);
  const sheet = sample(rising, 3, 0);
  assert.ok(sheet.h > 0.01 && sheet.h < breaker.h / 5 && sheet.u > 0.5);
  assert.ok(edge(rising, 0) > initial + 1);
  assert.ok(edge(rising, 5) < Math.min(edge(rising, 0), edge(rising, 8)) - 1);
  const high = frame(3.5);
  const reach = edge(high, 0);
  assert.ok(reach > 3 && Math.abs(sample(high, 3, 0).u) < 0.1);
  assert.ok(sample(frame(5), 3, 0).u < -0.15);
  frame(6.5);
  const drained = frame(8);
  assert.ok(edge(drained, 0) < reach - 1);
  assert.ok(sample(drained, 3, 0).h < 0.005);
});

test("the reef splits the flow and the lower outcrop overtops then sheds water", () => {
  const { frame } = createSwash();
  const wave = frame(0.5);
  assert.equal(sample(wave, -1.4, 4.8).h, 0);
  assert.ok(sample(wave, -2.6, 3.4).v < -0.1);
  assert.ok(sample(wave, -2.6, 5.4).v > 0.1);
  const rock = sample(wave, -4.4, -6);
  const roof = Math.max(...rocks.map((r) => r.heightAt(-4.4, -6) ?? -Infinity));
  assert.ok(roof > bedHeight(-4.4, -6) + 0.2);
  assert.ok(Math.abs(rock.roof - roof) < 1e-6);
  assert.ok(rock.h > 0.08 && rock.u > 0.5);
  const runoff = sample(frame(2.5), -4.4, -6);
  assert.ok(runoff.h > 0.005 && runoff.h < rock.h / 3 && runoff.u < -0.2);
});

test("stronger wind drives a faster, farther-reaching sheet with more breaking", () => {
  function surf(wind) {
    const field = createSwash({ wind }).frame(0);
    const reach = edge(field, 0);
    let foam = 0;
    for (let i = 3; i < field.data.length; i += 4) foam += field.data[i];
    return { reach, speed: sample(field, reach, 0).u, foam };
  }
  const calm = surf(0);
  const normal = surf(7);
  const heavy = surf(30);
  for (const key of ["reach", "speed", "foam"]) {
    assert.ok(calm[key] < normal[key] && normal[key] < heavy[key], key);
  }
});

test("seeking and continuous playback agree, and the window follows the viewer", () => {
  const { frame } = createSwash();
  const field = frame(0);
  const data = field.data;
  const startZ = field.z;
  const volume = checkField(field);
  for (let i = 1; i <= 120; i++) frame(i / 60);
  assert.equal(frame(2).data, data);
  assert.deepEqual(data, createSwash().frame(2).data);
  const different = createSwash({ seed: -1370724913 }).frame(2);
  assert.notDeepEqual(sample(field, 0, 0), sample(different, 0, 0));
  const here = sample(field, 1, 2);
  const next = frame(2, 3);
  assert.ok(next.z > startZ);
  assert.deepEqual(sample(next, 1, 2), here);
  assert.ok(Math.abs(checkField(next) - volume) < 1e-5);
  const far = frame(2, -100);
  assert.ok(far.z < -100);
  checkField(far);
  checkField(frame(1e16, -100));
});
