import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import jpeg from "jpeg-js";
import { PNG } from "pngjs";

const root = new URL("../", import.meta.url);
const views = JSON.parse(readFileSync(new URL("docs/look-targets.json", root), "utf8"));
const photos = readdirSync(new URL("reference/", root)).filter(file => file.endsWith(".jpg"));

function run(...args) {
  return spawnSync(process.execPath, ["scripts/measure-look.mjs", ...args], { cwd: root, encoding: "utf8" });
}

function compareFrame(t, view, image, status) {
  const dir = mkdtempSync(join(tmpdir(), "measure-look-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "frame.png");
  writeFileSync(file, PNG.sync.write(image));
  const result = run(view, file);
  assert.equal(result.status, status, result.stderr || result.stdout);
  return result.stdout.trim().split("\n").map(line => JSON.parse(line));
}

test("the spec covers exactly the reference photographs", () => {
  assert.deepEqual(Object.keys(views).map(name => name + ".jpg").sort(), photos.sort());
});

const round = (n, digits) => Number(n.toFixed(digits));

for (const [view, { regions, ratios, features }] of Object.entries(views)) {
  test(`${view} reproduces every target at published precision`, t => {
    const image = jpeg.decode(readFileSync(new URL(`reference/${view}.jpg`, root)));
    const rows = compareFrame(t, view, image, 0);
    const colours = Object.entries(regions);
    assert.ok(colours.length >= 2 && ratios.length && features.length);
    assert.equal(rows.length, colours.length + ratios.length + features.length);
    const byName = new Map(rows.map(row => [row.name, row]));
    assert.equal(byName.size, rows.length);

    function check(name, target, tolerance, digits) {
      const row = byName.get(name);
      assert.ok(row, name);
      byName.delete(name);
      const actual = Array.isArray(target)
        ? row.actual.map(channel => round(channel, digits))
        : round(row.actual, digits);
      assert.deepEqual(actual, target, name);
      assert.deepEqual(row, { name, target, actual: row.actual, tolerance, pass: true });
    }

    for (const [name, { rgb, tolerance }] of colours) {
      assert.equal(tolerance, 12);
      check(name, rgb, tolerance, 2);
    }
    for (const { between, value, tolerance } of ratios) {
      assert.equal(tolerance, round(value * 0.2, 5));
      check(between.join("/"), value, tolerance, 4);
    }
    for (const { name, value, tolerance } of features) {
      assert.equal(tolerance, round(value * 0.25, 8));
      check(name, value, tolerance, 6);
    }
  });
}

test("blackening the sea removes the lit-swell measurements but leaves the horizon glow", t => {
  const image = jpeg.decode(readFileSync(new URL("reference/lit-swell.jpg", root)));
  // Cover the sea in the original photograph independently of the configured sample positions.
  const stride = image.width * 4;
  image.data.fill(Buffer.from([0, 0, 0, 255]), 184 * stride, 424 * stride);
  const rows = compareFrame(t, "lit-swell", image, 1);
  assert.deepEqual(Object.fromEntries(rows.map(row => [row.name, row.pass])), {
    "backlit crest": false,
    trough: false,
    "horizon glow": true,
    "backlit crest/trough": false,
    "backlit crest/horizon glow": false,
    "swell crests": false
  });
  const actual = Object.fromEntries(rows.map(row => [row.name, row.actual]));
  assert.deepEqual(actual["backlit crest"], [0, 0, 0]);
  assert.deepEqual(actual.trough, [0, 0, 0]);
  assert.equal(actual["backlit crest/trough"], null);
  assert.equal(actual["backlit crest/horizon glow"], 0);
  assert.equal(actual["swell crests"], null);
});

test("a transparent corner outside the swash-foam samples leaves all seven measurements unchanged", t => {
  const image = jpeg.decode(readFileSync(new URL("reference/swash-foam.jpg", root)));
  const original = compareFrame(t, "swash-foam", image, 0);
  assert.equal(original.length, 7);
  assert.ok(original.every(row => row.pass));
  image.data[3] = 0;
  assert.deepEqual(compareFrame(t, "swash-foam", image, 0), original);
});

test("blackening the photo fails colour and removes the bright swash rim", t => {
  const image = jpeg.decode(readFileSync(new URL("reference/swash-foam.jpg", root)));
  image.data.fill(Buffer.from([0, 0, 0, 255]));
  const rows = compareFrame(t, "swash-foam", image, 1);
  const { rgb, tolerance } = views["swash-foam"].regions["foam rim"];
  assert.deepEqual(rows.find(row => row.name === "foam rim"), {
    name: "foam rim", target: rgb, actual: [0, 0, 0], tolerance, pass: false
  });
  const rim = rows.find(row => row.name === "swash rim");
  assert.equal(rim.actual, null);
  assert.equal(rim.pass, false);
});

test("invalid arguments, unknown views and non-PNG input report command errors", () => {
  const file = "reference/swash-foam.jpg";
  for (const [args, error] of [
    [[], /usage:/],
    [["unknown", file], /Unknown view: unknown/],
    [["swash-foam", file], /^measure-look: .+/]
  ]) {
    const result = run(...args);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, error);
  }
});
