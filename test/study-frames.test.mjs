import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PNG } from "pngjs";
import { compare, measure } from "../scripts/look.mjs";

const docs = new URL("../docs/", import.meta.url);
const targets = JSON.parse(readFileSync(new URL("look-targets.json", docs), "utf8"));
const views = [
  "swash-foam", "sand-caustics", "dry-sand-ripples", "swash-eye",
  "wet-sand-sheen", "wet-rocks", "rock-life", "shells-pebbles",
  "wave-face", "lit-swell", "open-sea-glitter", "cloud-shadows",
  "windy-sea", "overcast", "malibu-coast", "sky-golden-hour",
  "postcard-golden-hour"
];

test("published shore, sea, sky and postcard frames meet all 91 targets with widths inside the scans", () => {
  let count = 0;
  for (const view of views) {
    const image = PNG.sync.read(readFileSync(new URL(`frames/look/${view}.png`, docs)));
    assert.deepEqual([image.width, image.height], [1920, 1080], view);
    const rows = compare(image, targets[view]);
    count += rows.length;
    for (const row of rows) assert.ok(row.pass, `${view} ${JSON.stringify(row)}`);

    for (const feature of targets[view].features) {
      if (feature.metric !== "width") continue;
      const length = feature.axis === "x" ? image.width : image.height;
      // Aim at pixel centres so rounding down trims exactly one pixel at each end.
      const from = (Math.floor(feature.from * length) + 1.5) / length;
      const to = (Math.floor(feature.to * length) - 0.5) / length;
      const trimmed = measure(image, { regions: {}, ratios: [], features: [{ ...feature, from, to }] });
      const original = rows.find(row => row.name === feature.name);
      assert.equal(trimmed.features[0], original.actual, `${view} ${feature.name} touches a scan endpoint`);
    }
  }
  assert.equal(count, 91);
});
