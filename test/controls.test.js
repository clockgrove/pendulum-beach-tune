import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Camera, viewOptions } from "../src/controls.js";
import { bedHeight } from "../src/shore.js";
import { studies } from "../src/studies.js";

test("time zero freezes, omitted or invalid time stays live, and only known tiers override", () => {
  const live = viewOptions("");
  assert.equal(live.time, null);
  assert.equal(live.hud, true);
  const capture = viewOptions("?t=0&tier=high&hud=0");
  assert.equal(capture.time, 0);
  assert.equal(capture.tier, "high");
  assert.equal(capture.hud, false);
  assert.equal(viewOptions("?t=12.033333333333333").time, 12 + 1 / 30);
  assert.equal(viewOptions("?t=invalid").time, null);
  assert.equal(viewOptions("?tier=ultra").tier, undefined);
});

test("sun height and cloud cover default to clear golden hour in every view", () => {
  for (const search of ["", "?sun=&clouds=", "?view=rock&sun=NaN&clouds=fog"]) {
    const options = viewOptions(search);
    assert.equal(options.sun, 5);
    assert.equal(options.clouds, "clear");
  }
  assert.equal(viewOptions("?sun=-9").sun, -3);
  assert.equal(viewOptions("?sun=12").sun, 5);
  assert.equal(viewOptions("?sun=0").sun, 0);
  assert.equal(viewOptions("?clouds=overcast").clouds, "overcast");
  for (const view of ["shore", "swash", "rock", "sea"]) {
    const options = viewOptions(`?view=${view}&sun=-1.5&clouds=scattered&wind=20`);
    assert.equal(options.sun, -1.5);
    assert.equal(options.clouds, "scattered");
    assert.equal(options.wind, 20);
  }
});

test("wind speed is bounded and direction wraps in degrees", () => {
  for (const search of ["", "?wind=&direction=", "?wind=NaN&direction=Infinity"]) {
    const options = viewOptions(search);
    assert.equal(options.wind, 6);
    assert.equal(options.direction, 250);
  }
  const calm = viewOptions("?wind=0&direction=0");
  assert.equal(calm.wind, 0);
  assert.equal(calm.direction, 0);
  assert.equal(viewOptions("?wind=3.5").wind, 3.5);
  assert.equal(viewOptions("?wind=-1").wind, 0);
  assert.equal(viewOptions("?wind=30").wind, 25);
  assert.equal(viewOptions("?direction=-90").direction, 270);
  assert.equal(viewOptions("?direction=405").direction, 45);
});

test("only view=sea starts offshore with a narrow view toward the sun", () => {
  const degree = Math.PI / 180;
  const shore = new Camera();
  assert.equal(shore.yaw, 7 * degree);
  assert.equal(shore.pitch, -6 * degree);
  assert.equal(shore.offshore, 0);
  assert.equal(shore.fov, 0);
  assert.equal(viewOptions("").sea, false);
  assert.equal(viewOptions("?view=other").sea, false);
  const options = viewOptions("?view=sea");
  const eye = new Camera(options.view);
  assert.deepEqual(eye, new Camera(options.sea));
  assert.equal(eye.yaw, 20 * degree);
  assert.equal(eye.pitch, -4 * degree);
  assert.equal(eye.offshore, 6);
  assert.equal(eye.fov, 22 * degree);
  assert.equal(eye.height, shore.height);
  eye.step(new Set(["KeyW"]), 0.05);
  assert.ok(eye.distance > 0);
  assert.equal(eye.offshore, 6);
});

test("numeric and text seeds give repeatable GPU values independent of time", () => {
  for (const seed of ["0", "8", "malibu"]) {
    const value = viewOptions(`?seed=${seed}`).seed;
    assert.equal(viewOptions(`?t=12&seed=${seed}`).seed, value);
    assert.ok(value >= 0 && value < 1);
    assert.equal(Math.fround(value), value);
    assert.notEqual(viewOptions(`?seed=${seed}1`).seed, value);
  }
});

test("view presets set repeatable starting poses and leave the camera movable", () => {
  const start = (search) => new Camera(viewOptions(search).view);
  const defaultView = new Camera();
  assert.deepEqual(start(""), defaultView);
  assert.deepEqual(start("?view=unknown"), defaultView);

  const rock = start("?view=rock&t=12");
  assert.equal(rock.height, 0.2);
  assert.ok(rock.distance > 0 && rock.yaw > defaultView.yaw && rock.pitch < 0);
  rock.toggleHeight();
  assert.equal(rock.height, defaultView.height);
  assert.equal(start("?view=rock").height, 0.2);

  const shore = start("?view=shore");
  assert.equal(shore.height, defaultView.height);
  assert.ok(shore.yaw < 0 && shore.pitch < defaultView.pitch);
  shore.step(new Set(["forward"]), 0.05);
  assert.ok(shore.distance > start("?view=shore").distance);
});

test("view=swash starts crouched inland looking along the waterline at any time", () => {
  const degree = Math.PI / 180;
  const eye = new Camera(viewOptions("?view=swash&t=12").view);
  assert.deepEqual(eye, new Camera(viewOptions("?view=swash").view));
  assert.equal(eye.height, 0.2);
  assert.equal(eye.offshore, -2.2);
  assert.equal(eye.distance, 0);
  assert.equal(eye.yaw, 18 * degree);
  assert.equal(eye.pitch, -9 * degree);
  eye.step(new Set(["KeyW"]), 0.05);
  assert.ok(eye.distance > 0);
  assert.equal(eye.offshore, -2.2);
  assert.equal(eye.toggleHeight(), true);
});

test("view=wet keeps the same patch of sand in frame across capture times", () => {
  const degree = Math.PI / 180;
  const eye = new Camera(viewOptions("?view=wet&t=10.5&seed=8").view);
  assert.deepEqual(eye, new Camera(viewOptions("?view=wet&t=15").view));
  assert.equal(eye.height, 0.2);
  assert.equal(eye.offshore, -2.2);
  assert.equal(eye.distance, -2.6);
  assert.equal(eye.yaw, 8 * degree);
  assert.equal(eye.pitch, -20.25 * degree);
  assert.equal(eye.fov, 0);
});

test("view=wash starts crouched looking down into the shallows at any time", () => {
  const degree = Math.PI / 180;
  const eye = new Camera(viewOptions("?view=wash&t=12").view);
  assert.deepEqual(eye, new Camera(viewOptions("?view=wash").view));
  assert.equal(eye.height, 0.2);
  assert.equal(eye.offshore, 0.8);
  assert.equal(eye.distance, 0);
  assert.equal(eye.yaw, 90 * degree);
  assert.equal(eye.pitch, -52 * degree);
  assert.equal(eye.fov, 0);
});

test("looking around and crouching preserve the walking axis and position", () => {
  const eye = new Camera();
  const start = { ...eye };
  eye.step(new Set(["ArrowRight", "ArrowUp", "KeyW"]), 0.05);
  assert.ok(eye.yaw > start.yaw && eye.pitch > start.pitch);
  assert.ok(eye.distance > start.distance);
  const distance = eye.distance;
  eye.toggleHeight();
  assert.equal(eye.height, 0.2);
  assert.equal(eye.distance, distance);
  eye.toggleHeight();
  assert.equal(eye.height, start.height);
  eye.look(Math.PI, 10);
  assert.ok(eye.pitch > 0 && eye.pitch < Math.PI / 2);
  eye.step(new Set(["backward"]), 0.05);
  assert.equal(eye.distance, start.distance);
});

test("walking is time based, cancels in opposing directions and caps stalls", () => {
  const eye = new Camera();
  const forward = new Set(["forward"]);
  for (let i = 0; i < 100; i++) eye.step(forward, 0.01);
  assert.ok(Math.abs(eye.distance - 1.8) < 1e-10);
  const distance = eye.distance;
  eye.step(new Set(["forward", "KeyS"]), 0.05);
  assert.equal(eye.distance, distance);
  eye.step(forward, 30);
  assert.ok(eye.distance - distance < 0.1);
});

test("each look target has a replayable recipe and a movable live view", () => {
  const targets = JSON.parse(readFileSync(new URL("../docs/look-targets.json", import.meta.url), "utf8"));
  assert.deepEqual(Object.keys(studies).sort(), Object.keys(targets).sort());
  const degree = Math.PI / 180;
  for (const [view, { camera, query }] of Object.entries(studies)) {
    const options = viewOptions(new URLSearchParams({ view, ...query }).toString());
    assert.equal(options.time, query.t, view);
    assert.ok(Number.isFinite(query.t), view);
    assert.ok(String(query.seed ?? "").trim(), view);
    assert.equal(options.seed, viewOptions("?seed=" + encodeURIComponent(query.seed)).seed, view);
    for (const key of ["sun", "clouds", "wind", "direction"]) {
      assert.equal(options[key], query[key], view);
    }

    const eye = new Camera(options.view);
    assert.deepEqual({ ...eye }, {
      ...camera, yaw: camera.yaw * degree, pitch: camera.pitch * degree, fov: camera.fov * degree,
    }, view);
    assert.ok(Object.values(eye).every(Number.isFinite), view);
    assert.ok(eye.height > 0 && eye.fov > 0 && eye.fov < Math.PI, view);
    const live = viewOptions("?view=" + view);
    assert.equal(live.time, null, view);
    const start = new Camera(live.view);
    assert.deepEqual(eye, start, view);
    eye.step(new Set(["KeyW", "ArrowRight", "ArrowUp"]), 0.05);
    assert.ok(eye.distance > start.distance && eye.yaw > start.yaw && eye.pitch > start.pitch, view);
    eye.toggleHeight();
    assert.notEqual(eye.height, start.height, view);
    assert.deepEqual(new Camera(view), start, view);
  }
});

test("inland studies keep standing and crouching eyes above the sand and bluff while walking", () => {
  const forward = new Set(["KeyW"]);
  const backward = new Set(["KeyS"]);
  for (const view of ["malibu-coast", "postcard-golden-hour"]) {
    const eye = new Camera(view);
    const start = studies[view].camera;
    eye.step(forward, 0.05);
    assert.equal(eye.height, start.height);
    eye.step(backward, 0.05);
    assert.equal(eye.toggleHeight(), true);
    const upright = eye.height;
    assert.ok(upright >= bedHeight(eye.offshore, eye.distance) + 1.65);
    assert.equal(eye.toggleHeight(), false);
    assert.ok(Math.abs(upright - eye.height - 1.45) < 1e-10);

    const steps = Math.round((140 - start.distance) / 0.09);
    for (let i = 0; i < steps; i++) {
      eye.step(forward, 0.05);
      assert.ok(eye.height >= bedHeight(eye.offshore, eye.distance) + 0.2);
    }
    assert.ok(Math.abs(eye.distance - 140) < 0.05);
    assert.equal(eye.isStanding, false);
    // At (-32, 140) the bluff rises to 2.48 m, well above the sand.
    if (view === "postcard-golden-hour") assert.ok(Math.abs(eye.height - 2.68) < 0.01);
    assert.equal(eye.toggleHeight(), true);
    if (view === "postcard-golden-hour") assert.ok(Math.abs(eye.height - 4.13) < 0.01);

    for (let i = 0; i < steps; i++) {
      eye.step(backward, 0.05);
      assert.ok(eye.height >= bedHeight(eye.offshore, eye.distance) + 1.65);
    }
    assert.equal(eye.isStanding, true);
    assert.ok(Math.abs(eye.height - upright) < 1e-10);
    assert.equal(eye.toggleHeight(), false);
    assert.ok(Math.abs(upright - eye.height - 1.45) < 1e-10);
  }
});

test("study names only select poses and leave URL settings to the viewer", () => {
  const search = "?t=0&seed=malibu&sun=-1&clouds=clear&wind=0&direction=180";
  const view = "overcast";
  assert.deepEqual(viewOptions(search + "&view=" + view), { ...viewOptions(search), view });
  assert.deepEqual(new Camera("constructor"), new Camera());
});
