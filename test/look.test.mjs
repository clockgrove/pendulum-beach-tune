import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import sharp from "sharp";

const studies = JSON.parse(await readFile("docs/look.json", "utf8"));

async function workspace(t) {
  const dir = await mkdtemp(join(tmpdir(), "look-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

function look(...args) {
  return execFileSync(process.execPath, ["scripts/look.mjs", ...args], { encoding: "utf8", stdio: "pipe" });
}

test("each photograph has one credited study with colour, contrast and scale targets", async () => {
  const photos = (await readdir("reference")).filter(file => /\.jpe?g$/i.test(file));
  const rows = (await readFile("reference/SOURCES.md", "utf8")).split("\n");
  assert.deepEqual(Object.keys(studies).map(name => name + ".jpg").sort(), photos.sort());
  for (const [name, study] of Object.entries(studies)) {
    assert.equal(study.reference, name + ".jpg");
    const credit = rows.find(row => row.includes("`" + study.reference + "`"));
    assert.ok(credit, name);
    const [, , , , author, licence, source] = credit.split("|").map(field => field.trim());
    assert.ok(author && licence && source.startsWith("https://"), name);
    assert.ok(study.owner && study.subject, name);
    const metrics = study.targets.map(t => t.metric);
    assert.ok(metrics.filter(m => m === "rgb").length >= 2, name);
    assert.ok(metrics.includes("ratio"), name);
    assert.ok(metrics.includes("width") || metrics.includes("spacing"), name);
    for (const target of study.targets) {
      assert.ok(Number.isFinite(target.tolerance) && target.tolerance > 0, name + " " + target.name);
    }
  }
});

function expectedReport(study) {
  return study.targets.map(({ name, target, tolerance }) => ({
    name, target, tolerance, value: target, status: "PASS"
  }));
}

for (const [name, study] of Object.entries(studies)) {
  test(`measure matches every target exactly on the ${name} photograph`, async t => {
    const frame = join(await workspace(t), "frame.png");
    const { width, height } = await sharp(join("reference", study.reference)).png().toFile(frame);
    assert.deepEqual([width, height], [study.width, study.height]);
    assert.deepEqual(JSON.parse(look("measure", name, frame)), expectedReport(study));
  });
}

test("measure scales regions and horizontal feature sizes independently of vertical sizes", async t => {
  const frame = join(await workspace(t), "wide.png");
  const study = studies["swash-foam"];
  await sharp(join("reference", study.reference))
    .resize(study.width * 2, study.height, { fit: "fill", kernel: "nearest" })
    .png().toFile(frame);
  assert.deepEqual(JSON.parse(look("measure", "swash-foam", frame)), expectedReport(study));
});

test("measure checks each colour channel and fails flat contrast and missing features", async t => {
  const frame = join(await workspace(t), "flat.png");
  const study = studies["swash-foam"];
  const foam = study.targets.find(t => t.name === "foam colour");
  const [r, g, b] = foam.target;
  const lastBlue = Math.floor(b + foam.tolerance);
  for (const [blue, foamStatus] of [[lastBlue, "PASS"], [lastBlue + 1, "FAIL"]]) {
    const background = { r: Math.round(r), g: Math.round(g), b: blue };
    await sharp({ create: { width: 320, height: 213, channels: 3, background } }).png().toFile(frame);
    const report = JSON.parse(look("measure", "swash-foam", frame));
    const expected = study.targets.map(({ name, metric, target, tolerance }) => ({
      name, target, tolerance,
      value: metric === "rgb" ? Object.values(background) : metric === "ratio" ? 1 : null,
      status: name === foam.name ? foamStatus : "FAIL"
    }));
    assert.deepEqual(report, expected);
  }
});

test("measure rejects a JPEG passed as a frame", () => {
  assert.throws(() => look("measure", "swash-foam", "reference/swash-foam.jpg"), /expected PNG/);
});

for (const height of [617, 960]) {
  test(`compare keeps native pixels and black padding with a 513×${height} frame`, async t => {
    const dir = await workspace(t);
    const frame = join(dir, "frame.png");
    const output = join(dir, "pair.png");
    const photo = "reference/swash-foam.jpg";
    const reference = await sharp(photo).metadata();
    await sharp("reference/sand-caustics.jpg")
      .extract({ left: 0, top: 0, width: 513, height }).ensureAlpha(0.5).png().toFile(frame);
    look("compare", "swash-foam", frame, output);

    const pair = await sharp(output).metadata();
    assert.equal(pair.format, "png");
    assert.equal(pair.width, reference.width + 513);
    assert.equal(pair.height, Math.max(reference.height, height));
    for (const [path, left, width] of [[photo, 0, reference.width], [frame, reference.width, 513]]) {
      const panel = await sharp(output).extract({ left, top: 0, width, height: pair.height }).raw().toBuffer();
      const pixels = await sharp(path).ensureAlpha().raw().toBuffer();
      assert.ok(panel.subarray(0, pixels.length).equals(pixels), path);
      const padding = panel.subarray(pixels.length);
      assert.ok(padding.equals(Buffer.alloc(padding.length, Buffer.from([0, 0, 0, 255]))), path);
    }
  });
}
