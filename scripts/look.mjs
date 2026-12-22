#!/usr/bin/env node
// node scripts/look.mjs measure STUDY FRAME.png
// node scripts/look.mjs compare STUDY FRAME.png OUTPUT.png
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { measure, readImage } from "./look-metrics.mjs";

async function compare(photo, frame, output) {
  const width = photo.width + frame.width;
  const height = Math.max(photo.height, frame.height);
  // Check Sharp’s default pixel limit before allocating potentially large areas of padding.
  if (width * height > 268402689) throw new Error("comparison exceeds Sharp’s pixel limit");
  // Copy whole rows to preserve even partially transparent pixels without blending.
  const data = Buffer.alloc(width * height * 4, Buffer.from([0, 0, 0, 255]));
  for (const [panel, left] of [[photo, 0], [frame, photo.width]]) {
    const stride = 4 * panel.width;
    for (let y = 0; y < panel.height; y++) {
      panel.data.copy(data, 4 * (y * width + left), y * stride, (y + 1) * stride);
    }
  }
  await sharp(data, { raw: { width, height, channels: 4 } }).png().toFile(output);
}

async function main(args) {
  const [mode, name, input, output] = args;
  if (!((mode === "measure" && args.length === 3) || (mode === "compare" && args.length === 4))) {
    throw new Error("usage: node scripts/look.mjs measure STUDY FRAME.png | compare STUDY FRAME.png OUTPUT.png");
  }
  const studies = JSON.parse(await readFile(new URL("../docs/look.json", import.meta.url), "utf8"));
  if (!Object.hasOwn(studies, name)) throw new Error(`unknown study: ${name}`);
  const study = studies[name];
  const frame = await readImage(input, "png");
  if (mode === "measure") {
    console.log(JSON.stringify(measure(study, frame), null, 2));
  } else {
    const path = fileURLToPath(new URL(`../reference/${study.reference}`, import.meta.url));
    await compare(await readImage(path, "jpeg"), frame, output);
  }
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(`look: ${error.message}`);
  process.exitCode = 1;
}
