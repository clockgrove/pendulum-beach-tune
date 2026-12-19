const linear = Array.from({ length: 256 }, (_, byte) => {
  const c = byte / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});

function luminance(data, i) {
  return 0.2126 * linear[data[i]] + 0.7152 * linear[data[i + 1]] + 0.0722 * linear[data[i + 2]];
}

function unit(x) {
  return Number.isFinite(x) && x >= 0 && x <= 1;
}

function span(from, to, length) {
  if (!unit(from) || !unit(to) || from >= to) throw new Error("Invalid normalized span");
  return [Math.floor(from * length), Math.floor(to * length)];
}

function regionMean({ data, width, height }, [left, top, right, bottom]) {
  const [x0, x1] = span(left, right, width);
  const [y0, y1] = span(top, bottom, height);
  const count = (x1 - x0) * (y1 - y0);
  if (!count) return { rgb: null, light: null };
  const rgb = [0, 0, 0];
  let light = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) rgb[c] += data[i + c];
      light += luminance(data, i);
    }
  }
  return { rgb: rgb.map(sum => sum / count), light: light / count };
}

function featureSize({ data, width, height }, feature) {
  const { name, metric, axis, at, from, to, threshold, polarity, minRun = 0 } = feature;
  if (!["x", "y"].includes(axis) || !unit(at) || at === 1 || !unit(threshold) || !unit(minRun) ||
      !["bright", "dark"].includes(polarity) || !["width", "spacing"].includes(metric)) {
    throw new Error(`Invalid feature definition for ${name}`);
  }
  const horizontal = axis === "x";
  const length = horizontal ? width : height;
  const fixed = Math.floor(at * (horizontal ? height : width));
  const [start, end] = span(from, to, length);
  const centres = [];
  let run = 0, longest = 0;
  // Flush a run that reaches the right or bottom boundary without reading past the scan.
  for (let p = start; p <= end; p++) {
    if (p < end) {
      const light = luminance(data, 4 * (horizontal ? fixed * width + p : p * width + fixed));
      if (polarity === "bright" ? light >= threshold : light <= threshold) {
        run++;
        continue;
      }
    }
    if (run && run / length >= minRun) {
      centres.push(p - run / 2);
      longest = Math.max(longest, run);
    }
    run = 0;
  }
  if (metric === "width") return longest ? longest / length : null;
  if (centres.length < 2) return null;
  const gaps = centres.slice(1).map((centre, i) => centre - centres[i]).sort((a, b) => a - b);
  const mid = Math.floor(gaps.length / 2);
  const median = gaps.length % 2 ? gaps[mid] : (gaps[mid - 1] + gaps[mid]) / 2;
  return median / length;
}

export function measure(image, view) {
  const { data, width, height } = image;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0 ||
      data.length !== width * height * 4) throw new Error("Expected an RGBA image");
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] !== 255) throw new Error("Expected an opaque frame");
  }
  const means = new Map();
  for (const [name, region] of Object.entries(view.regions)) means.set(name, regionMean(image, region.box));
  return {
    regions: Object.fromEntries(Array.from(means, ([name, mean]) => [name, mean.rgb])),
    ratios: view.ratios.map(({ between: [a, b] }) => {
      if (!means.has(a) || !means.has(b)) throw new Error(`Unknown region in ${a}/${b}`);
      const numerator = means.get(a).light, denominator = means.get(b).light;
      return numerator !== null && denominator > 0 ? numerator / denominator : null;
    }),
    features: view.features.map(feature => featureSize(image, feature))
  };
}

export function compare(image, view) {
  const measured = measure(image, view);
  const rows = [];
  function add(name, target, actual, tolerance) {
    const expected = [target].flat();
    if (!expected.every(Number.isFinite) || !Number.isFinite(tolerance) || tolerance < 0) {
      throw new Error(`Invalid target or tolerance for ${name}`);
    }
    const observed = [actual].flat();
    const pass = actual !== null && observed.length === expected.length &&
      expected.every((value, i) => observed[i] >= value - tolerance && observed[i] <= value + tolerance);
    rows.push({ name, target, actual, tolerance, pass });
  }
  for (const [name, { rgb, tolerance }] of Object.entries(view.regions)) {
    add(name, rgb, measured.regions[name], tolerance);
  }
  view.ratios.forEach(({ between, value, tolerance }, i) =>
    add(between.join("/"), value, measured.ratios[i], tolerance));
  view.features.forEach(({ name, value, tolerance }, i) => add(name, value, measured.features[i], tolerance));
  if (!rows.length) throw new Error("No targets for view");
  return rows;
}
