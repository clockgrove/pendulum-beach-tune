import assert from "node:assert/strict";
import test from "node:test";
import { compare, measure } from "../scripts/look.mjs";

function frame(width, pixels) {
  const data = Buffer.from(pixels.flatMap(p => Array.isArray(p) ? [...p, 255] : [p, p, p, 255]));
  return { width, height: pixels.length / width, data };
}

const bands = {
  regions: {
    top: { box: [0, 0, 1, 0.5], rgb: [127, 128, 127], tolerance: 0.5 },
    bottom: { box: [0, 0.5, 1, 1], rgb: [128, 128, 128], tolerance: 0 }
  },
  ratios: [{ between: ["top", "bottom"], value: 2.32, tolerance: 0.01 }],
  features: []
};

test("averages sRGB channels and takes the ratio of mean per-pixel linear luminances", () => {
  const image = frame(2, [0, 255, 128, 128]);
  const [top, bottom, ratio] = compare(image, bands);
  assert.deepEqual(top.actual, [127.5, 127.5, 127.5]);
  assert.deepEqual(bottom.actual, [128, 128, 128]);
  assert.ok(Math.abs(ratio.actual - 0.5 / 0.21586050011389926) < 1e-12);
  assert.ok(top.pass && bottom.pass && ratio.pass);
  const changed = frame(2, [0, [255, 255, 254], 128, [128, 128, 129]]);
  const rows = compare(changed, bands);
  assert.equal(rows[0].pass, true);
  assert.equal(rows[1].pass, false);
});

test("uses sRGB primary weights and the low-intensity linear segment", () => {
  const result = measure(frame(1, [[255, 0, 0], 10]), bands);
  assert.deepEqual(result.regions.top, [255, 0, 0]);
  assert.ok(Math.abs(result.ratios[0] - 0.2126 * 255 * 12.92 / 10) < 1e-12);
});

const edge = { name: "edge", metric: "width", axis: "x", at: 0.5, from: 0.25, to: 0.875,
  polarity: "bright", threshold: 0.5, value: 0.25, tolerance: 0 };
const pitch = { ...edge, name: "pitch", metric: "spacing", axis: "y", from: 0, to: 1,
  polarity: "dark", threshold: 0, value: 0.375, tolerance: 0 };

test("width counts the longest clipped run in units of the whole image axis", () => {
  const view = { ...bands, features: [edge] };
  const pixels = [255, 255, 255, 128, 0, 255, 255, 255];
  for (const scale of [1, 3]) {
    const line = pixels.flatMap(p => Array(scale).fill(p));
    const image = frame(line.length, [...line.map(() => 255), ...line]);
    assert.equal(compare(image, view).at(-1).pass, true);
  }
});

test("vertical spacing uses the median distance between run centres", () => {
  const view = { ...bands, features: [pitch] };
  const scan = line => measure(frame(2, line.flatMap(p => [255, p])), view).features[0];
  // Centres at 1, 3.5 and 7 give gaps of 2.5 and 3.5 pixels.
  assert.equal(scan([0, 0, 255, 0, 255, 255, 0, 0]), 3 / 8);
  assert.equal(scan([0, 255, 0, 255, 0, 255, 255, 255, 255, 0]), 2 / 10);
});

test("a minimum run length excludes isolated flecks and retains runs exactly at the limit", () => {
  const view = { ...bands, features: [{ ...pitch, minRun: 0.25 }] };
  const image = frame(1, [0, 0, 255, 0, 255, 255, 0, 0]);
  assert.equal(measure(image, view).features[0], 6 / 8);
});

test("missing runs, an isolated run, zero denominator and empty boxes fail even with generous tolerance", () => {
  const view = { ...bands, features: [edge, pitch].map(f => ({ ...f, tolerance: 1 })) };
  const rows = compare(frame(8, Array(16).fill(0)), view);
  assert.deepEqual(rows.slice(2).map(row => [row.actual, row.pass]), [[null, false], [null, false], [null, false]]);
  assert.equal(compare(frame(1, [255]), bands)[0].actual, null);
});

test("only pixels in region boxes and feature scans must be opaque", () => {
  const image = frame(4, [0, 128, 255, 0, 0, 255, 255, 0]);
  const view = { regions: { patch: { box: [0.25, 0, 0.5, 0.5] } }, ratios: [], features: [edge] };
  image.data[3] = 0;
  image.data[7 * 4 + 3] = 128;
  assert.deepEqual(measure(image, view), { regions: { patch: [128, 128, 128] }, ratios: [], features: [0.5] });
  image.data[1 * 4 + 3] = 128;
  assert.throws(() => measure(image, view), /opaque/);
  image.data[1 * 4 + 3] = 255;
  image.data[5 * 4 + 3] = 0;
  assert.throws(() => measure(image, view), /opaque/);
});

test("rejects transparency, invalid coordinates and unknown ratio regions", () => {
  const image = frame(2, [0, 255]);
  assert.throws(() => measure(image, { ...bands, features: [{ ...edge, at: 1 }] }), /Invalid feature/);
  assert.throws(() => measure(image, { ...bands, features: [{ ...edge, from: -1 }] }), /Invalid normalized span/);
  assert.throws(() => measure(image, { ...bands, ratios: [{ between: ["top", "missing"] }] }), /Unknown region/);
  image.data[3] = 0;
  assert.throws(() => measure(image, bands), /opaque/);
});
