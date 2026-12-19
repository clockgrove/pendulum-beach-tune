import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";

const root = new URL("../", import.meta.url);
const read = path => readFileSync(new URL(path, root), "utf8");
const credits = read("CREDITS.md");

function photoRows(markdown) {
  return markdown.split("\n")
    .filter(line => line.startsWith("| [") && line.includes(".jpg]"))
    .map(line => line.split("|").slice(1, -1).map(cell => cell.trim()));
}

test("every reference has a role, Commons source, author and matching photo credit", () => {
  const files = readdirSync(new URL("reference/", root)).filter(file => file.endsWith(".jpg")).sort();
  const sources = photoRows(read("reference/SOURCES.md"));
  const photos = photoRows(credits);
  const requiredViews = [
    "cloud-shadows", "dry-sand-ripples", "lit-swell", "malibu-coast", "open-sea-glitter",
    "overcast", "postcard-golden-hour", "rock-life", "sand-caustics", "shells-pebbles",
    "sky-golden-hour", "swash-eye", "swash-foam", "wave-face", "wet-rocks", "wet-sand-sheen", "windy-sea"
  ];
  for (const view of requiredViews) assert.ok(files.includes(`${view}.jpg`), `Missing ${view}.jpg`);
  assert.equal(sources.length, files.length);
  assert.equal(photos.length, files.length);
  for (const file of files) {
    const row = sources.find(([link]) => link === `[${file}](${file})`);
    assert.ok(row, file);
    const [, role, source, author, licence] = row;
    assert.ok(role && author, file);
    assert.match(source, /^\[.+\]\(https:\/\/commons\.wikimedia\.org\/wiki\/File:.+\)$/, file);
    assert.match(licence, /^\[CC.+\]\(https:\/\/creativecommons\.org\/.+\)$/, file);
    const link = `[${file}](reference/${file})`;
    assert.deepEqual(photos.find(([name]) => name === link), [link, source, author, licence], file);
  }
});

test("credits list the locked image library versions, sources and licences", () => {
  const { packages } = JSON.parse(read("package-lock.json"));
  for (const name of ["jpeg-js", "pngjs"]) {
    const { version, license } = packages[`node_modules/${name}`];
    const row = credits.split("\n").find(line => line.startsWith(`| ${name} ${version} |`));
    assert.ok(row, name);
    const [, , source, licence] = row.split("|").map(cell => cell.trim());
    assert.match(source, /^\[.+\]\(https:\/\/.+\)$/, name);
    assert.ok(licence.startsWith(`[${license}](https://`), name);
  }
});
