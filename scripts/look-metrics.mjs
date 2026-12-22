import sharp from "sharp";

export async function readImage(path, format) {
  const input = sharp(path);
  const metadata = await input.metadata();
  if (metadata.format !== format) throw new Error(`expected ${format.toUpperCase()} image: ${path}`);
  const { data, info: { width, height } } = await input.toColourspace("srgb").ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width, height };
}

const linear = Array.from({ length: 256 }, (_, byte) => {
  const c = byte / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});

function luminance(data, i) {
  return 0.2126 * linear[data[i]] + 0.7152 * linear[data[i + 1]] + 0.0722 * linear[data[i + 2]];
}

function mean({ data, width }, { left, top, right, bottom }) {
  const count = (right - left) * (bottom - top);
  if (!count) return null;
  let r = 0, g = 0, b = 0, light = 0;
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) {
      const i = 4 * (y * width + x);
      r += data[i];
      g += data[i + 1];
      b += data[i + 2];
      light += luminance(data, i);
    }
  }
  return { rgb: [r / count, g / count, b / count], light: light / count };
}

function feature({ data, width }, { left, top, right, bottom }, target, scale) {
  const horizontal = target.axis === "x";
  const length = horizontal ? right - left : bottom - top;
  const lines = horizontal ? bottom - top : right - left;
  const stride = horizontal ? 4 : 4 * width;
  const minRun = Math.max(1, Math.round((target.minRun ?? 1) * scale));
  const samples = [];
  for (let line = 0; line < lines; line++) {
    let i = 4 * (horizontal ? (top + line) * width + left : top * width + left + line);
    let start = null, previous = null;
    for (let p = 0; p < length; p++, i += stride) {
      const bright = luminance(data, i) >= target.threshold;
      if (bright === (target.tone === "bright")) {
        start ??= p;
      } else if (start !== null) {
        // Both transitions must be visible. A run at the far edge never closes.
        if (start > 0 && p - start >= minRun) {
          const centre = (start + p) / 2;
          if (target.metric === "width") samples.push(p - start);
          else if (previous !== null) samples.push(centre - previous);
          previous = centre;
        }
        start = null;
      }
    }
  }
  if (samples.length < 3) return null;
  samples.sort((a, b) => a - b);
  const middle = Math.floor(samples.length / 2);
  const median = samples.length % 2 ? samples[middle] : (samples[middle - 1] + samples[middle]) / 2;
  return median / scale;
}

const round = value => Math.round(value * 1000) / 1000;

export function measure(study, image) {
  const sx = image.width / study.width, sy = image.height / study.height;
  function bounds(region) {
    const [x, y, w, h] = study.regions[region];
    return {
      left: Math.round(x * sx), right: Math.round((x + w) * sx),
      top: Math.round(y * sy), bottom: Math.round((y + h) * sy)
    };
  }
  function sample(t) {
    const box = bounds(t.region);
    switch (t.metric) {
      case "rgb":
        return mean(image, box)?.rgb.map(round) ?? null;
      case "ratio": {
        const a = mean(image, box), b = mean(image, bounds(t.over));
        return a && b?.light ? round(a.light / b.light) : null;
      }
      case "width":
      case "spacing": {
        const value = feature(image, box, t, t.axis === "x" ? sx : sy);
        return value === null ? null : round(value);
      }
      default:
        throw new Error(`unknown metric: ${t.metric}`);
    }
  }
  return study.targets.map(t => {
    const { name, target, tolerance } = t;
    const value = sample(t);
    const within = (actual, expected) => round(Math.abs(actual - expected)) <= tolerance;
    const pass = Array.isArray(value)
      ? value.every((channel, i) => within(channel, target?.[i]))
      : value !== null && within(value, target);
    return { name, target, tolerance, value, status: pass ? "PASS" : "FAIL" };
  });
}
