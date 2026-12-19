import assert from "node:assert/strict";
import { test } from "node:test";
import { Camera, viewOptions } from "../src/controls.js";
import { soundSources } from "../src/sound-sources.js";
import { createSwash } from "../src/swash.js";

const camera = new Camera();

function cell({ x = -1, depth = 0.04, vx = 0, vz = 0, breaking = 0 } = {}) {
  return {
    x0: x, z0: 3, width: 1, spacing: 0.2, bed: [0.05],
    depth: [depth], vx: [vx], vz: [vz], breaking: [breaking],
  };
}

test("still water and calm air are silent, with finite positions", () => {
  for (const grid of [cell(), createSwash()]) {
    for (const sound of Object.values(soundSources(grid, camera, 0, 0))) {
      assert.equal(sound.level, 0);
      assert.ok([sound.x, sound.y, sound.z].every(Number.isFinite));
    }
  }
});

test("breaking, moving shallows and seaward flow over gravel drive distinct sources", () => {
  const sample = options => soundSources(cell(options), camera, 0, 0);
  const weak = sample({ breaking: 0.3 });
  const strong = sample({ breaking: 0.9 });
  assert.ok(strong.break.level > weak.break.level && weak.break.level > 0);
  assert.equal(strong.wash.level, 0);
  assert.equal(strong.pebbles.level, 0);

  const incoming = sample({ vx: -1 });
  const outgoing = sample({ vx: 1 });
  const light = sample({ vx: 0.4 });
  assert.equal(incoming.break.level, 0);
  assert.equal(incoming.pebbles.level, 0);
  assert.equal(incoming.wash.level, outgoing.wash.level);
  assert.ok(outgoing.wash.level > light.wash.level && light.wash.level > 0);
  assert.ok(outgoing.pebbles.level > light.pebbles.level && light.pebbles.level > 0);
  assert.ok(sample({ vz: 1 }).wash.level > 0);
  assert.equal(sample({ x: 2, vx: 1 }).pebbles.level, 0);
  const deep = sample({ depth: 0.4, vx: 1 });
  assert.equal(deep.pebbles.level, 0);
  assert.equal(deep.wash.level, 0);
  assert.ok(Math.abs(outgoing.wash.y - 0.09) < 1e-8);
  assert.ok(Math.abs(outgoing.pebbles.y - 0.05) < 1e-8);
});

test("nearby cells pull the source towards the viewer and the wind comes from upwind", () => {
  const grid = {
    x0: -1, z0: 0, width: 1, spacing: 4, bed: [0, 0],
    depth: [0.04, 0.04], vx: [1, 1], vz: [0, 0], breaking: [1, 1],
  };
  const first = soundSources(grid, camera, 6, 0);
  const moved = { ...camera, distance: 4, offshore: 1 };
  const last = soundSources(grid, moved, 25, 270);
  for (const name of ["break", "wash", "pebbles"]) {
    assert.equal(first[name].x, -1);
    assert.ok(first[name].z < 2 && last[name].z > 2);
  }
  assert.ok(first.wind.z < camera.distance);
  assert.ok(last.wind.x > moved.offshore);
  assert.ok(last.wind.level > first.wind.level && first.wind.level > 0);
  assert.equal(last.wind.level, 1);
});

test("a breaking wave hisses on run-up, stalls and rattles the gravel on retreat", () => {
  const s = createSwash();
  const eye = { ...camera, distance: 1 };
  const view = viewOptions("?seed=wash");
  function sample(time, wind = view.wind) {
    s.update({ ...view, distance: eye.distance, time, wind });
    return soundSources(s, eye, wind, view.direction);
  }
  const front = sample(0);
  const row = Math.round((eye.distance - s.z0) / s.spacing) * s.width;
  const index = x => row + Math.round((x - s.x0) / s.spacing);
  assert.ok(s.breaking[index(0)] > 0.5);
  const run = sample(1);
  assert.ok(s.vx[index(-1)] < -0.5);
  assert.ok(front.break.level > run.break.level);
  assert.ok(run.wash.x < front.wash.x);
  assert.equal(run.pebbles.level, 0);
  const inner = sample(3);
  assert.ok(s.vx[index(-2)] < -0.3);
  assert.ok(inner.wash.x < run.wash.x);
  const stall = sample(5);
  assert.ok(Math.abs(s.vx[index(-2)]) < 0.1);
  assert.ok(run.wash.level > stall.wash.level);
  const retreat = sample(7);
  assert.ok(s.vx[index(-2)] > 0.15);
  assert.ok(retreat.pebbles.level > stall.pebbles.level);
  assert.ok(retreat.wash.level > 0);
  const calm = sample(7, 0);
  assert.ok(calm.wind.level < retreat.wind.level);
});
