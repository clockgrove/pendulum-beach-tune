import { bedHeight, rocks } from "./shore.js";

const g = 9.81;
const spacing = 0.2;
const x0 = -14;
const width = (10 - x0) / spacing;
const height = 120;
const size = width * height;
const ticks = 40;
const halfLength = height * spacing / 2;

function terrain(x, z, y) {
  for (const rock of rocks) {
    const dx = x - rock.x;
    const dz = z - rock.z;
    if (Math.abs(dx) + Math.abs(dz) > rock.width + rock.depth) continue;
    const c = Math.cos(rock.yaw);
    const s = Math.sin(rock.yaw);
    const u = 2 * (c * dx + s * dz) / rock.width;
    const v = 2 * (c * dz - s * dx) / rock.depth;
    const r = 1 - u * u - v * v;
    if (r > 0) y = Math.max(y, rock.base + rock.height * 0.5 * (1 + Math.sqrt(r)));
  }
  return y;
}

// Same wind basis, world offset and deep-water spectrum as sea() in scene.js.
// Only the incident characteristics enter the grid. Keep a background swell
// when the local wind blows out to sea.
function incident(seed, wind, direction) {
  const waves = [];
  for (const [k, angle, amplitude] of [
    [0.37, 0.31, 0.185], [0.59, -0.49, 0.106], [0.83, 0.04, 0.089], [1.13, 0.78, 0.058],
    [1.41, -0.21, 0.043], [1.76, 0.47, 0.038], [2.29, -0.94, 0.029], [2.82, 0.17, 0.018],
  ]) {
    const theta = direction * Math.PI / 180 - angle;
    const x = Math.sin(theta);
    const z = Math.cos(theta);
    const strength = 0.11 + 0.89 * 2 * wind / (14 + wind) * Math.max(0, -x);
    const phase = k * (-Math.abs(x) * (x0 + (width - 1) * spacing + 31.7 * seed) + z * 73.1 * seed);
    waves.push({ phase, kz: k * z, omega: Math.sqrt(g * k), amplitude: amplitude * strength });
  }
  return waves;
}

export function createSwash() {
  const field = () => new Float32Array(size);
  const bed = field(), depth = field(), vx = field(), vz = field();
  const breaking = field(), wetness = field(), speed = field();
  const dh = field(), mx = field(), mz = field(), bubbles = field();
  const foam = field(), froth = field(), rock = new Uint8Array(size);
  const reach = new Float32Array(height), strand = new Float32Array(height);
  const state = { width, height, x0, spacing, depth, vx, vz, breaking, wetness, bed, foam, reach, strand, update };
  const fields = [depth, vx, vz, breaking, wetness, speed, foam, reach, strand];
  let tick, waves, variance, lastSeed, lastWind, lastDirection, maxSpeed, original;

  function snapshot() {
    return { z0: state.z0, data: fields.map(a => a.slice()) };
  }

  function restoreOverlap(patch) {
    const rows = Math.round((state.z0 - patch.z0) / spacing);
    if (Math.abs(rows) >= height) return;
    for (const [i, a] of fields.entries()) {
      const shift = rows * (a.length / height);
      a.set(patch.data[i].subarray(Math.max(0, shift), a.length + Math.min(0, shift)), Math.max(0, -shift));
    }
  }

  // Positive shifts shed the first rows, negative shifts the last.
  function edgeVolume(rows) {
    const count = Math.min(height, Math.abs(rows)) * width;
    const start = rows < 0 ? size - count : 0;
    let excess = 0;
    for (let i = start; i < start + count; i++) {
      excess += depth[i] - Math.max(0, -bed[i]);
    }
    return excess * spacing ** 2;
  }

  function place(z0, shift, reset) {
    for (const a of fields) {
      const offset = shift * (a.length / height);
      if (!reset) a.copyWithin(Math.max(0, -offset), Math.max(0, offset));
    }
    state.z0 = z0;
    maxSpeed = 0;
    for (let j = 0; j < height; j++) {
      const fresh = reset || j + shift < 0 || j + shift >= height;
      if (fresh) reach[j] = strand[j] = 0;
      const z = z0 + j * spacing;
      for (let i = j * width; i < (j + 1) * width; i++) {
        const x = x0 + (i % width) * spacing;
        const sand = bedHeight(x, z);
        const y = terrain(x, z, sand);
        bed[i] = y;
        rock[i] = y > sand;
        if (fresh) {
          depth[i] = Math.max(0, -bed[i]);
          vx[i] = vz[i] = breaking[i] = foam[i] = 0;
          wetness[i] = depth[i] > 0 ? 1 : 0;
          speed[i] = Math.sqrt(g * depth[i]);
        }
        maxSpeed = Math.max(maxSpeed, speed[i]);
      }
    }
  }

  // Hydrostatic reconstruction at the higher sill keeps a lake at rest,
  // including at dry rock faces. Rusanov splits the flux into two one-way
  // discharges, each carrying its own momentum and entrained air.
  function face(i, j, u, momentum) {
    const rise = bed[j] - bed[i];
    // Even a completely blocked face churns the incident water.
    if (rock[j] && rise > 0 && u[i] > 0) froth[i] += 3 * u[i] * Math.min(rise, depth[i]);
    if (rock[i] && rise < 0 && u[j] < 0) froth[j] -= 3 * u[j] * Math.min(-rise, depth[j]);
    const left = Math.max(0, depth[i] - Math.max(0, rise));
    const right = Math.max(0, depth[j] + Math.min(0, rise));
    if (left + right === 0) return;
    // Limit numerical diffusion of the short, shoaling crests while
    // keeping both split discharges one-way even in supercritical flow.
    const a = Math.max(Math.abs(u[i]), Math.abs(u[j]), 0.55 * Math.max(speed[i], speed[j]));
    const l = 0.5 * left * (u[i] + a);
    const r = 0.5 * right * (u[j] - a);
    const q = l + r;
    const qx = l * vx[i] + r * vx[j];
    const qz = l * vz[i] + r * vz[j];
    const air = l * breaking[i] + r * breaking[j];
    const film = l * foam[i] + r * foam[j];
    froth[i] -= film;
    froth[j] += film;
    dh[i] -= q;
    dh[j] += q;
    mx[i] -= qx;
    mx[j] += qx;
    mz[i] -= qz;
    mz[j] += qz;
    bubbles[i] -= air;
    bubbles[j] += air;
    // Pressure after balancing the bed step on either side.
    const force = 0.25 * g * (left * left - right * right);
    momentum[i] += force;
    momentum[j] += force;

    // The compressive jump at a steep, depth-limited bore entrains air.
    const jump = Math.abs(left - right);
    const compression = u[i] - u[j];
    if (compression > 0.05 && jump > 0.05 * (left + right) + 0.002) {
      const source = compression * jump * 4;
      bubbles[i] += source;
      bubbles[j] += source;
      froth[i] += source;
      froth[j] += source;
    }
  }

  function step(time, dt) {
    dh.fill(0);
    mx.fill(0);
    mz.fill(0);
    bubbles.fill(0);
    froth.fill(0);
    let inward = 0;
    for (let j = 0; j < height; j++) {
      const end = (j + 1) * width - 1;
      for (let i = j * width; i <= end; i++) {
        if (i < end) face(i, i + 1, vx, mx);
        if (j + 1 < height) face(i, i + width, vz, mz);
      }

      // Prescribe u - 2c for an incoming simple wave and let u + 2c
      // transmit the outgoing backwash. Limit incident height at shoaling.
      const z = state.z0 + j * spacing;
      let elevation = 0, along = 0;
      for (const wave of waves) {
        const c = Math.cos(wave.phase + wave.kz * z - wave.omega * time);
        const eta = wave.amplitude * (c + 0.12 * (2 * c * c - 1));
        elevation += eta;
        along += eta * g * wave.kz / wave.omega;
      }
      const d = -bed[end];
      if (d <= 0) continue;
      const rest = Math.sqrt(g * d);
      // Compensate the mean onshore mass transport of the incident waves.
      // A simple wave carries 3 c <eta²> / (4 d) to second order.
      elevation -= 0.75 * variance * d / (d * d + variance / 0.65 ** 2);
      const incoming = Math.sqrt(g * (d + 0.65 * d * Math.tanh(elevation / (0.65 * d)))) - rest;
      const outgoing = vx[end] + 2 * (Math.sqrt(g * depth[end]) - rest);
      const u = 0.5 * outgoing - 2 * incoming;
      const h = (rest + 0.25 * outgoing + incoming) ** 2 / g;
      const q = u < 0 ? u * h : u * depth[end];
      inward -= q;
      dh[end] -= q;
      mx[end] += 0.5 * g * (depth[end] ** 2 - h ** 2) - q * u;
      mz[end] -= q * (q < 0 ? along : vz[end]);
      if (q > 0) {
        bubbles[end] -= q * breaking[end];
        froth[end] -= q * foam[end];
      }
    }
    state.boundaryVolume += inward * dt * spacing;
    const ratio = dt / spacing;
    maxSpeed = 0;
    for (let i = 0; i < size; i++) {
      const h = depth[i];
      const next = h + ratio * dh[i];
      depth[i] = next;
      wetness[i] = next > 0.002 ? 1 : Math.max(0, wetness[i] - dt / 12);
      if (next < 0.0001) {
        vx[i] = vz[i] = breaking[i] = foam[i] = speed[i] = 0;
        continue;
      }
      const u = (h * vx[i] + ratio * mx[i]) / next;
      const v = (h * vz[i] + ratio * mz[i]) / next;
      // Semi-implicit quadratic bottom drag dominates in the last millimetres.
      const drag = 1 + dt * 0.005 * Math.sqrt(u * u + v * v) / next;
      vx[i] = u / drag;
      vz[i] = v / drag;
      speed[i] = Math.sqrt(g * next) + Math.max(Math.abs(vx[i]), Math.abs(vz[i]));
      maxSpeed = Math.max(maxSpeed, speed[i]);
      breaking[i] = Math.min(1, (h * breaking[i] + ratio * bubbles[i]) / next) / (1 + dt * 1.4);
      foam[i] = Math.min(1, (h * foam[i] + ratio * froth[i]) / next) / (1 + dt * 0.32);
    }
  }

  // Keep the landward extreme of the 3 mm contour as the sheet drains.
  function strandFoam() {
    for (let j = 0; j < height; j++) {
      strand[j] = Math.max(0, strand[j] - 1 / (12 * ticks));
      const start = j * width;
      let i = start;
      while (i < start + width && depth[i] < 0.003) i++;
      if (i === start + width || rock[i]) continue;
      const fraction = i === start ? 0 : (depth[i] - 0.003) / (depth[i] - depth[i - 1]);
      const edge = x0 + spacing * (i - start - fraction);
      if (strand[j] > 0 ? edge <= reach[j] : vx[i] < -0.05 && foam[i] > 0.05) {
        reach[j] = edge;
        strand[j] = Math.sqrt(foam[i]);
      }
    }
  }

  function update({ time, seed, wind, direction, distance, frozen = false }) {
    const target = Math.round(time * ticks);
    const offset = Math.abs(distance - (state.z0 + halfLength));
    const changed = !waves || seed !== lastSeed || wind !== lastWind || direction !== lastDirection;
    const sameTick = !changed && target === tick;
    const paused = frozen && sameTick;
    if (!paused) original = null;
    const move = offset > 4;
    if (sameTick && !move) return false;
    // A paused walk has no future steps to wet newly exposed sand. Replay
    // the shifted grid, then keep every overlapping sample and the original
    // view, even after it has scrolled entirely out of the grid.
    const previous = paused ? snapshot() : null;
    if (paused) original ??= previous;
    const reset = changed || paused || offset >= halfLength || target < tick || target - tick > 2 * ticks;
    // Count down a bounded interval even when the absolute time is too
    // large for consecutive tick numbers to be representable.
    const window = 20 * ticks;
    let steps = target - tick;
    if (reset) {
      steps = 10 * ticks + ((target % window) + window) % window;
      waves = incident(seed, wind, direction);
      variance = waves.reduce((sum, wave) => sum + 0.5 * wave.amplitude ** 2, 0);
      lastSeed = seed;
      lastWind = wind;
      lastDirection = direction;
    }
    let shift = 0, retainedVolume = 0;
    if (reset || move) {
      const z0 = Math.round(distance / 4) * 4 - halfLength;
      if (!reset || paused) {
        shift = Math.round((z0 - state.z0) / spacing);
        retainedVolume = state.boundaryVolume - edgeVolume(shift);
      }
      place(z0, shift, reset);
      state.boundaryVolume = reset ? 0 : retainedVolume;
    }
    tick = target;
    while (steps > 0) {
      let remaining = 1 / ticks;
      while (remaining > 0) {
        // The two-dimensional CFL bound also limits the sum of the four
        // outgoing discharges to less than the cell's available water.
        const dt = Math.min(remaining, 0.4 * spacing / maxSpeed);
        step((target - steps) / ticks + 1 / ticks - remaining, dt);
        remaining -= dt;
      }
      strandFoam();
      steps--;
    }
    if (paused) {
      restoreOverlap(previous);
      if (previous !== original) restoreOverlap(original);
      // Only newly exposed rows import water from the replay or original sheet.
      state.boundaryVolume = retainedVolume + edgeVolume(-shift);
      maxSpeed = 0;
      for (let i = 0; i < size; i++) maxSpeed = Math.max(maxSpeed, speed[i]);
    }
    return true;
  }

  return state;
}
