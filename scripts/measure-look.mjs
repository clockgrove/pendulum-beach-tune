#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { PNG } from "pngjs";
import { compare } from "./look.mjs";

try {
  const [view, file, ...extra] = process.argv.slice(2);
  if (!view || !file || extra.length) throw new Error("usage: node scripts/measure-look.mjs VIEW FRAME.png");
  const views = JSON.parse(readFileSync(new URL("../docs/look-targets.json", import.meta.url), "utf8"));
  if (!Object.hasOwn(views, view)) throw new Error(`Unknown view: ${view}`);
  const image = PNG.sync.read(readFileSync(file));
  const rows = compare(image, views[view]);
  for (const row of rows) console.log(JSON.stringify(row));
  process.exitCode = rows.every(row => row.pass) ? 0 : 1;
} catch (error) {
  console.error(`measure-look: ${error.message}`);
  process.exitCode = 2;
}
