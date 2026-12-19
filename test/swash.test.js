import assert from "node:assert/strict";
import { test } from "node:test";
import { viewOptions } from "../src/controls.js";
import { createSwash } from "../src/swash.js";

const view = { ...viewOptions("?seed=wash"), distance: 0 };

function at(s, x, z) {
  return Math.round((z - s.z0) / s.spacing) * s.width + Math.round((x - s.x0) / s.spacing);
}

// Three-millimetre contour of the leading edge, measured out on open sand.
function edge(s, z) {
  const start = at(s, s.x0, z);
  for (let x = 0; x < s.width; x++) {
    if (s.depth[start + x] >= 0.003) return s.x0 + s.spacing * x;
  }
  assert.fail("no water on transect");
}

function checkBalance(s) {
  let excess = 0;
  for (let i = 0; i < s.depth.length; i++) {
    const h = s.depth[i];
    if (!(h >= 0 && h < 1 && Math.abs(s.vx[i]) < 4 && Math.abs(s.vz[i]) < 4 &&
          s.breaking[i] >= 0 && s.breaking[i] <= 1 && s.wetness[i] >= 0 && s.wetness[i] <= 1)) {
      assert.fail(`unstable state in cell ${i}`);
    }
    excess += h - Math.max(0, -s.bed[i]);
  }
  const drift = excess * s.spacing ** 2 - s.boundaryVolume;
  assert.ok(Math.abs(drift) < 0.00001, `unaccounted water ${drift} m³`);
}

test("water balances through run-up and backwash from residual swell to maximum wind", () => {
  let previousHeight = 0;
  let previousReach = 0;
  for (const wind of [0, 1, 6, 14, 25]) {
    const s = createSwash();
    let crest = 0, reach = 0, uprush = 0, backwash = 0;
    let arrival = Infinity, speed = 0;
    for (let time = 0; time <= 14; time += 0.25) {
      s.update({ ...view, wind, time });
      checkBalance(s);
      const sea = at(s, 9.6, 1);
      const shore = at(s, 0, 1);
      crest = Math.max(crest, s.depth[sea] + s.bed[sea]);
      const front = edge(s, 1);
      if (front <= -1) arrival = Math.min(arrival, time);
      speed = Math.max(speed, -s.vx[at(s, -1, 1)]);
      reach = Math.max(reach, -front);
      uprush = Math.min(uprush, s.vx[shore]);
      backwash = Math.max(backwash, s.vx[shore]);
    }
    assert.ok(crest > previousHeight && reach > previousReach, `wind ${wind}, crest ${crest}, reach ${reach}`);
    assert.ok(uprush < -0.1 && backwash > 0.1);
    assert.ok(reach + edge(s, 1) >= 0.35);
    if (wind < 6) assert.equal(arrival, Infinity);
    if (wind === 6) assert.ok(arrival >= 0.5 && arrival <= 1.5 && speed > 0.5 && speed < 0.85);
    if (wind > 6) assert.ok(arrival < 0.5 && speed > 0.85);
    previousHeight = crest;
    previousReach = reach;
  }
});

test("heavy surf passes the old inland cutoff and reverses before the rendering fade", () => {
  const s = createSwash();
  const storm = { ...view, wind: 25, direction: 300 };
  s.update({ ...storm, time: 17 });
  const rim = at(s, -6, 4);
  assert.equal(edge(s, 4), -6);
  assert.ok(s.vx[rim] < -0.2);
  s.update({ ...storm, time: 19 });
  assert.ok(s.depth[at(s, -6.2, 4)] > 0);
  // localWeight in scene.js fades the outer 2.6 m of the texture.
  for (let j = 0; j < s.height; j++) {
    const start = j * s.width;
    const first = s.depth.subarray(start, start + s.width).findIndex(h => h > 0);
    assert.ok((first + 0.5) * s.spacing >= 2.6);
  }
  s.update({ ...storm, time: 21 });
  assert.ok(s.vx[rim] > 0 && edge(s, 4) > -6);
  checkBalance(s);
});

test("a breaking front spreads unevenly, stalls up the grade and drains to a wet film", () => {
  const s = createSwash();
  s.update({ ...view, time: 0 });
  const inner = at(s, -2, 1);
  assert.ok(s.breaking[at(s, 0, 1)] > 0.5);
  assert.ok(s.depth[inner] === 0 && edge(s, 1) > -0.5);
  s.update({ ...view, time: 1 });
  const rim = at(s, -1, 1);
  assert.ok(s.depth[rim] > 0.003 && s.depth[rim] < 0.012);
  assert.ok(s.vx[rim] < -0.5 && s.breaking[rim] > 0.4);
  s.update({ ...view, time: 3 });
  assert.ok(s.vx[inner] < -0.3);
  s.update({ ...view, time: 5 });
  assert.ok(Math.abs(s.vx[inner]) < 0.1 && edge(s, 1) < -2.4);
  s.update({ ...view, time: 7 });
  assert.ok(s.vx[inner] > 0.15 && edge(s, 2) - edge(s, 1) > 0.5);
  for (let time = 8; time <= 14; time++) s.update({ ...view, time });
  assert.ok(edge(s, 1) > -0.7 && s.depth[inner] < 0.002);
  assert.ok(s.wetness[inner] > 0.5 && s.breaking[inner] < 0.01);
});

test("exposed sand drains over twelve seconds and saturates again on the next run-up", () => {
  const s = createSwash();
  s.update({ ...view, time: 0 });
  const sand = at(s, -2.4, 0);
  assert.equal(s.wetness[sand], 0);

  for (let time = 1; time <= 10; time++) s.update({ ...view, time });
  assert.ok(s.depth[sand] > 0.002);
  assert.equal(s.wetness[sand], 1);

  s.update({ ...view, time: 11 });
  const fresh = s.wetness[sand];
  assert.ok(s.depth[sand] < 0.002 && fresh > 0.9 && fresh < 1);
  for (let time = 12; time <= 30; time++) {
    s.update({ ...view, time });
    assert.ok(s.depth[sand] < 0.002);
    const expected = fresh - (time - 11) / 12;
    if (expected > 0) assert.ok(Math.abs(s.wetness[sand] - expected) < 0.001, `wetness at ${time}s`);
    else assert.equal(s.wetness[sand], 0);
  }

  s.update({ ...view, time: 32 });
  assert.ok(s.depth[sand] > 0.002);
  assert.equal(s.wetness[sand], 1);
});

test("heavy surf divides around a high boulder and pours over a low one", () => {
  const s = createSwash();
  let split = false, overtopped = false;
  for (let time = 0; time <= 8; time += 0.125) {
    s.update({ ...view, time, wind: 25 });
    const left = at(s, 1.6, 2);
    const right = at(s, 1.6, 2.8);
    const high = at(s, 1, 2.4);
    const low = at(s, 0.6, 3.2);
    assert.ok(s.bed[high] > 0.5 && s.depth[high] === 0);
    if (s.vx[left] < 0 && s.vx[right] < 0 && s.vz[left] < -0.05 && s.vz[right] > 0.05) split = true;
    if (s.bed[low] > 0.07 && s.depth[low] > 0.01 && s.vx[low] < -0.2) overtopped = true;
  }
  assert.ok(split, "opposite lateral flows around the boulder");
  assert.ok(overtopped, "onshore current over the low rock");
  const low = at(s, 0.6, 3.2);
  assert.ok(s.depth[low] < 0.001 && s.wetness[low] > 0.5);
});

test("repeated frames, seeks and walking preserve the sampled world coordinates", () => {
  const s = createSwash();
  s.update({ ...view, time: 0 });
  const start = s.depth.slice();
  assert.equal(s.update({ ...view, time: 0 }), false);
  s.update({ ...view, time: 1 });
  assert.notDeepEqual(s.depth, start);
  s.update({ ...view, time: 0 });
  assert.deepEqual(s.depth, start);
  const sample = s.depth[at(s, 1, 1)];
  const origin = s.z0;
  s.update({ ...view, distance: 5, time: 0 });
  assert.ok(s.z0 > origin);
  assert.equal(s.depth[at(s, 1, 1)], sample);
  s.update({ ...view, time: 1e15 });
  checkBalance(s);
});

test("live frames crossing a grid boundary within one tick only shift the sheet", () => {
  const s = createSwash();
  s.update({ ...view, time: 4.975 });
  s.update({ ...view, time: 4.9917, distance: 3.99 });
  const before = s.vx.slice();
  const origin = s.z0;
  const frame = { ...view, time: 5.0083, distance: 4.02 };
  assert.equal(s.update(frame), true);
  assert.equal(s.z0, origin + 4);
  const shift = 4 / s.spacing * s.width;
  assert.deepEqual(s.vx.subarray(0, -shift), before.subarray(shift));
  assert.ok(s.vx.subarray(-shift).every(v => v === 0));
  checkBalance(s);

  // Resuming without advancing the tick must release the original frozen sheet.
  s.update({ ...frame, distance: -0.02, frozen: true });
  assert.equal(s.update({ ...frame, distance: 0, frozen: false }), false);
  s.update({ ...frame, frozen: true });
  assert.ok(s.vx.subarray(-shift).some(v => v !== 0));
  checkBalance(s);
  s.update({ ...view, time: 5.025, distance: -0.02 });
  assert.equal(s.z0, origin);
  checkBalance(s);
});

test("shifting the grid preserves unaccounted water loss in retained rows", () => {
  const s = createSwash();
  s.update({ ...view, time: 0 });
  for (const frozen of [false, true]) {
    const cell = at(s, 9.6, 1);
    const before = s.depth[cell];
    assert.ok(before > 0.05);
    s.depth[cell] -= 0.05;
    const distance = frozen ? -0.1 : 4.1;
    assert.equal(s.update({ ...view, time: 0, distance, frozen }), true);
    assert.throws(() => checkBalance(s), /unaccounted water -/);
    s.depth[at(s, 9.6, 1)] = before;
    checkBalance(s);
  }
});

test("walking along a frozen wave fills new rows and restores the original sheet", () => {
  const s = createSwash();
  const walk = distance => s.update({ ...view, time: 5, distance, frozen: true });
  const sample = (x, z) => [s.depth, s.vx, s.vz, s.breaking, s.wetness].map(a => a[at(s, x, z)]);
  walk(0);
  const start = sample(-1, 0);
  assert.ok(start[0] > 0.028);
  for (const distance of [4.1, 8.1, 12.1, 16.1]) {
    walk(distance);
    const z = s.z0 + 22;
    assert.notEqual(s.vx[at(s, 1, z)], 0);
    checkBalance(s);
  }
  assert.ok(s.z0 > 0);
  for (const distance of [11.9, 7.9, 3.9, 0]) {
    walk(distance);
    assert.deepEqual(sample(-1, 0), start);
    checkBalance(s);
  }
  s.update({ ...view, time: 5.025 });
  checkBalance(s);
});
