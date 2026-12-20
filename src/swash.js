import { bedHeight } from "./terrain.js";
import { rocks } from "./rocks.js";

const width = 128;
const height = 128;
const spacing = 0.2;
const x = -12;
const size = width * height;
const cameraRow = 56;
const gravity = 9.81;
const ticks = 60;

// Match the f32 seed bitcast, hash, wind frame and travelling modes of seaSurface.
function spectrum(wind, direction, seed) {
  const bits = new Uint32Array(new Float32Array([seed]).buffer)[0];
  const energy = 0.08 + (1.84 * wind) / (wind + 7);
  const stretch = 1 / (0.65 + 0.35 * energy);
  const c = Math.cos(direction);
  const s = Math.sin(direction);
  return [
    [0.3721, -0.095, 2.563, 0.2],
    [0.5248, -0.247, 0.408, 0.168],
    [0.8869, -0.0133, 1.438, 0.113],
    [1.2668, -0.2436, 4.794, 0.066],
    [1.62, 0.68, 0, 0.028],
    [2.49, -1.01, 0, 0.017],
    [3.47, 1.74, 0, 0.011],
    [4.12, -3.21, 0, 0.008],
  ].map(([a, b, offset, amplitude], i) => {
    let n = Math.imul(i % 4, 1597334677) + Math.imul(i >> 2, 3812015801);
    n = Math.imul(n ^ bits, 2246822519);
    n = Math.imul(n ^ (n >>> 16), 3266489917);
    const phase = offset + (6.283185 * ((n ^ (n >>> 13)) >>> 0)) / 4294967296;
    const scale = i < 4 ? stretch : 1;
    const k = scale * Math.hypot(a, b);
    const kx = scale * (c * a - s * b);
    const kz = scale * (s * a + c * b);
    return {
      phase: phase + kx * (x - spacing),
      kz,
      omega: Math.sqrt(gravity * k),
      amplitude: energy * amplitude,
      normal: kx / k,
      along: kz / k,
    };
  }).filter((wave) => wave.normal > 0);
}

function ground(x, z) {
  let elevation = bedHeight(x, z);
  for (const rock of rocks) {
    const roof = rock.heightAt(x, z);
    if (roof !== null) elevation = Math.max(elevation, roof);
  }
  return elevation;
}

export function createSwash({ wind = 7, direction = 0, seed = 49 } = {}) {
  const waves = spectrum(wind, direction, seed);
  const bed = new Float32Array(size);
  const data = new Float32Array(size * 4);
  const result = { width, height, x, z: 0, spacing, bed, data, inflow: 0 };
  const depth = new Float64Array(size);
  const vx = new Float64Array(size);
  const vz = new Float64Array(size);
  const foam = new Float64Array(size);
  const volume = new Float64Array(size);
  const mx = new Float64Array(size);
  const mz = new Float64Array(size);
  const bubbles = new Float64Array(size);
  let tick;
  let speed = 5;

  // Keep the original solved window and one adjacent replay while time
  // stands still. Use the middle half of each replay, away from its walls.
  let frozen;
  function frozenRow(row) {
    const offset = row - frozen.row;
    if (offset >= 0 && offset < height) return [frozen.data, offset * width * 4];
    const start = frozen.row + Math.floor(offset / (height / 2)) * (height / 2) - height / 4;
    if (frozen.start !== start) {
      const replay = createSwash({ wind, direction, seed });
      frozen.replay = replay.frame(frozen.seconds, (start + cameraRow) * spacing).data;
      frozen.start = start;
    }
    return [frozen.replay, (row - start) * width * 4];
  }

  function place(row, shift, reset, stillTime) {
    if (Math.abs(shift) < 8) return;
    if (stillTime !== undefined) frozen ??= { row: row - shift, seconds: stillTime, data: data.slice() };
    result.z = row * spacing;
    const count = Math.min(height, Math.abs(shift)) * width;
    // Count strips entering and leaving the moving control volume.
    const lost = shift > 0 ? 0 : size - count;
    if (!reset) {
      for (let i = lost; i < lost + count; i++) {
        result.inflow -= depth[i] * spacing * spacing;
      }
    }
    const start = shift > 0 ? size - count : 0;
    for (const field of [depth, vx, vz, foam, bed]) {
      if (shift > 0) field.copyWithin(0, count);
      else field.copyWithin(count, 0);
    }
    for (let base = start; base < start + count; base += width) {
      const worldRow = row + base / width;
      const [source, offset] = frozen ? frozenRow(worldRow) : [];
      for (let col = 0; col < width; col++) {
        const i = base + col;
        bed[i] = ground(x + col * spacing, worldRow * spacing);
        if (source) {
          const j = offset + col * 4;
          depth[i] = source[j];
          vx[i] = source[j + 1];
          vz[i] = source[j + 2];
          foam[i] = source[j + 3];
          speed = Math.max(speed, Math.hypot(vx[i], vz[i]) + Math.sqrt(gravity * depth[i]));
        } else {
          const near = (shift > 0 ? start - width : count) + col;
          const level = reset || !depth[near] ? 0 : depth[near] + bed[near];
          depth[i] = Math.max(0, level - bed[i]);
          const wet = !reset && depth[i] > 0;
          vx[i] = wet ? vx[near] : 0;
          vz[i] = wet ? vz[near] : 0;
          foam[i] = wet ? foam[near] : 0;
        }
        if (!reset) result.inflow += depth[i] * spacing * spacing;
      }
    }
  }

  // Hydrostatic reconstruction at the higher bed, then an HLL Riemann
  // flux. Remove each side's resting pressure to balance the bed slope.
  function face(i, j, across, left, u, v, air) {
    const step = i < 0 ? 0 : bed[j] - bed[i];
    const a = Math.max(0, left - Math.max(0, step));
    const b = Math.max(0, depth[j] + Math.min(0, step));
    if (a + b === 0) return 0;
    const right = across ? vz[j] : vx[j];
    const normal = across ? v : u;
    const ca = Math.sqrt(gravity * a);
    const cb = Math.sqrt(gravity * b);
    const plus = Math.max(0, normal + ca, right + cb);
    const minus = Math.min(0, normal - ca, right - cb);
    const weight = plus / (plus - minus);
    const out = weight * a * (normal - minus);
    const back = (1 - weight) * b * (right - plus);
    const flux = out + back;
    const fx = out * u + back * vx[j];
    const fz = out * v + back * vz[j];
    const white = out * air + back * foam[j];
    const head = 0.5 * gravity * (a * a - b * b);
    if (i >= 0) {
      volume[i] -= flux;
      mx[i] -= fx;
      mz[i] -= fz;
      bubbles[i] -= white;
      (across ? mz : mx)[i] += (1 - weight) * head;
    }
    volume[j] += flux;
    mx[j] += fx;
    mz[j] += fz;
    bubbles[j] += white;
    (across ? mz : mx)[j] += weight * head;
    return flux;
  }

  function advance(time, dt) {
    const ratio = dt / spacing;
    volume.fill(0);
    mx.fill(0);
    mz.fill(0);
    bubbles.fill(0);
    for (let row = 0; row < height; row++) {
      const z = result.z + row * spacing;
      let level = 0;
      let normal = 0;
      let along = 0;
      for (const wave of waves) {
        const eta = wave.amplitude * Math.cos(wave.phase + wave.kz * z - wave.omega * time);
        level += eta;
        normal += eta * wave.normal;
        along += eta * wave.along;
      }
      const start = row * width;
      const still = -bed[start];
      // Saturate the incoming swell in shallow water. Include the
      // second-order return current to avoid pumping water up the beach.
      const h = still + 0.6 * still * Math.tanh(level / (0.6 * still));
      const incident = 0.6 * still * Math.tanh(normal / (0.6 * still));
      const u = incident * Math.sqrt(gravity / still) * (2 - h / still);
      const v = along * Math.sqrt(gravity / still);
      result.inflow += face(-1, start, false, h, u, v, 0) * spacing * dt;
      for (let i = start; i < start + width; i++) {
        if (i + 1 < start + width) face(i, i + 1, false, depth[i], vx[i], vz[i], foam[i]);
        if (row + 1 < height) face(i, i + width, true, depth[i], vx[i], vz[i], foam[i]);
      }
    }

    speed = 5;
    for (let i = 0; i < size; i++) {
      const old = depth[i];
      const h = old + ratio * volume[i];
      depth[i] = h;
      if (h < 0.0002) {
        vx[i] = vz[i] = foam[i] = 0;
        continue;
      }
      const u = (old * vx[i] + ratio * mx[i]) / h;
      const v = (old * vz[i] + ratio * mz[i]) / h;
      const velocity = Math.sqrt(u * u + v * v);
      const drag = 1 / (1 + (dt * 0.005 * velocity) / h);
      vx[i] = u * drag;
      vz[i] = v * drag;
      speed = Math.max(speed, velocity * drag + Math.sqrt(gravity * h));
      // Depth-limited breakers form on the rising face of a crest once
      // wave height exceeds ~0.78 of still depth. Carry the air downstream.
      const crest = h + bed[i] - 0.39 * Math.max(0, -bed[i]);
      const breaking = Math.max(0, Math.min(1, crest * 15, volume[i] * 12));
      foam[i] = Math.max(breaking, ((old * foam[i] + ratio * bubbles[i]) / h) * (1 - dt));
    }
  }

  function frame(seconds, cameraZ = 0) {
    // Fold times beyond the safe integer tick range before tick++ can stall.
    const target = Math.floor(seconds * ticks);
    const end = Math.abs(target) < Number.MAX_SAFE_INTEGER - 9 * ticks ? target : Math.floor((seconds % 86400) * ticks);
    const row = Math.round(cameraZ / spacing) - cameraRow;
    const shift = row - Math.round(result.z / spacing);
    if (end !== tick) frozen = undefined;
    const reset = tick === undefined || end < tick || end - tick > 2 * ticks ||
      (end !== tick && Math.abs(shift) >= height);
    place(row, reset ? height : shift, reset, end === tick ? seconds : undefined);
    if (reset) {
      // Start from the same initial state for frozen shots and continuous
      // playback through the first 12 seconds. Bound the cost of late seeks.
      tick = (end < 0 ? end : Math.max(0, end - 12 * ticks)) - 9 * ticks;
      result.inflow = 0;
      speed = 5;
    }
    while (tick < end) {
      // Bound the sum of the two directional Courant numbers below one.
      let remaining = 1 / ticks;
      while (remaining > 0) {
        const step = Math.min(remaining, (0.48 * spacing) / speed);
        advance((tick + 1) / ticks - remaining, step);
        remaining -= step;
      }
      tick++;
    }
    for (let i = 0; i < size; i++) {
      data[4 * i] = depth[i];
      data[4 * i + 1] = vx[i];
      data[4 * i + 2] = vz[i];
      data[4 * i + 3] = foam[i];
    }
    return result;
  }

  return { frame };
}
