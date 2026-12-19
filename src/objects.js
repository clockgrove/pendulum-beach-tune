import { scans } from "./scans.js";
import { bedHeight, rocks } from "./shore.js";
import { sunDirection } from "./weather.js";

const tau = 2 * Math.PI;
const { cos, sin } = Math;

function randomSequence(seed = 71249) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

function overlaps(items, x, z, width) {
  return items.some(p =>
    (x - p.x) ** 2 + (z - p.z) ** 2 < ((Math.max(p.width, p.depth) + width) * 0.54) ** 2
  );
}

function gravelPocket(pieces) {
  const random = randomSequence(9143);
  const limit = pieces.length + 300;
  // Lay down the larger stones first, then sift smaller chips into the gaps.
  const attempts = 4500;
  for (let i = 0; i < attempts && pieces.length < limit; i++) {
    const angle = tau * random();
    const radius = Math.sqrt(random());
    const x = -1.215 + 0.29 * radius * cos(angle);
    const z = 5.02 + 0.48 * radius * sin(angle);
    const width = 0.012 + (0.05 + 0.075 * random()) * (1 - i / attempts) ** 3;
    if (overlaps(rocks, x, z, width) || overlaps(pieces, x, z, width)) continue;
    const shell = random() < 0.19;
    const depth = width * (shell ? 0.74 + random() * 0.19 : 0.73 + random() * 0.26);
    const height = width * (shell ? 0.22 + random() * 0.13 : 0.35 + random() * 0.38);
    pieces.push({
      x, z, width, depth, height, yaw: tau * random(), shell,
      base: bedHeight(x, z) - height * (0.24 + random() * 0.24),
    });
  }
}

function scatter(random) {
  const pieces = [];
  // A broken strandline with pockets of gravel around it.
  for (let i = 0; i < 110; i++) {
    const z = i < 25 ? 1.1 + random() * 5 : random() * 54 - 26;
    const x = -0.58 + 0.42 * sin(z * 0.91) - 4.2 * random() ** 2;
    const count = 1 + Math.floor(6 * random());
    for (let j = 0; j < count; j++) {
      const u = x + (random() - 0.5) * 0.63;
      const v = z + (random() - 0.5) * 0.95;
      const shell = random() < 0.17;
      const width = shell ? 0.043 + 0.065 * random() : 0.019 + 0.14 * random() ** 2;
      const depth = width * (shell ? 0.86 : 0.52 + 0.41 * random());
      const height = width * (shell ? 0.28 : 0.29 + 0.37 * random());
      if (u > -0.05 || overlaps(rocks, u, v, width) || overlaps(pieces, u, v, width)) continue;
      pieces.push({
        x: u, z: v, width, depth, height, yaw: tau * random(), shell,
        base: bedHeight(u, v) - height * (0.26 + random() * 0.28),
      });
    }
  }
  gravelPocket(pieces);
  return pieces;
}

function unit(x, y, z) {
  const length = Math.hypot(x, y, z);
  return [x / length, y / length, z / length];
}

// Ambient occlusion near buried edges, in a top-down map spanning the rock field.
export const contactSize = [1024, 4096];
export const contactScale = 54;
function contact(map, { x, z, width, depth, yaw }) {
  const [w, h] = contactSize;
  const scale = contactScale;
  const cx = x * scale + w / 2;
  const cy = (z - 8) * scale + h / 2;
  const radius = Math.max(width, depth) * scale;
  for (let j = Math.max(0, Math.floor(cy - radius)); j < Math.min(h, cy + radius); j++) {
    for (let i = Math.max(0, Math.floor(cx - radius)); i < Math.min(w, cx + radius); i++) {
      const dx = (i + 0.5 - cx) / scale;
      const dz = (j + 0.5 - cy) / scale;
      const a = (dx * cos(yaw) + dz * sin(yaw)) / width;
      const b = (dz * cos(yaw) - dx * sin(yaw)) / depth;
      const shade = 255 * Math.exp(-6.5 * (a * a + b * b));
      map[j * w + i] = Math.max(map[j * w + i], shade);
    }
  }
}

export const vertexFloats = 10;

// The azimuth is fixed for a renderer. Enclose each scan at any yaw
// inside the 0.99 sampling guard without moving the map as the sun sets.
export function shadowProjection(azimuth) {
  const [sx, , sz] = sunDirection(0, azimuth);
  let halfWidth = 16;
  for (const { x, z, width, depth } of rocks) {
    const edge = Math.abs(x * sz - z * sx) + Math.hypot(width, depth) / 2;
    halfWidth = Math.max(halfWidth, Math.ceil(edge / 0.99));
  }
  // Looking back along the beach lifts the distant rocks in light space
  // and puts their shadows behind them (past -58 m at 3 degrees).
  const reverse = sz < 0;
  return {
    width: 2 * halfWidth, centerY: reverse ? 0.5 : -0.5,
    near: 50, far: reverse ? -128 : -50,
    right: [sz, -sx],
  };
}

export function shoreGeometry([mapWidth, mapHeight] = [4096, 2048], projection = shadowProjection()) {
  const vertices = [];
  const indices = [];
  const random = randomSequence();
  const pieces = scatter(random);
  const contacts = new Uint8Array(contactSize[0] * contactSize[1]);
  const next = () => vertices.length / vertexFloats;

  function vertex(p, n, color, material) {
    vertices.push(...p, ...n, ...color, material);
  }

  function connect(i, stride) {
    indices.push(i, i + stride, i + 1, i + 1, i + stride, i + stride + 1);
  }

  function boulder({ x, base, z, width, height, depth, yaw, scan }) {
    const mesh = scans[scan];
    const start = next();
    const c = cos(yaw), s = sin(yaw);
    for (let i = 0; i < mesh.positions.length; i += 3) {
      const u = mesh.positions[i] * width;
      const v = mesh.positions[i + 2] * depth;
      const nx = mesh.normals[i] / width;
      const nz = mesh.normals[i + 2] / depth;
      vertex(
        [x + c * u - s * v, base + mesh.positions[i + 1] * height, z + s * u + c * v],
        unit(c * nx - s * nz, mesh.normals[i + 1] / height, s * nx + c * nz),
        mesh.colors.subarray(i, i + 3), 0,
      );
    }
    for (const i of mesh.indices) indices.push(start + i);
  }

  function barnacle(center, normal) {
    const start = next();
    const [nx, ny, nz] = normal;
    const [tx, , tz] = unit(nz, 0, -nx);
    const r = 0.005 + random() * 0.009;
    const a = tau * random();
    vertex(center.map((p, axis) => p + normal[axis] * r * 0.41), normal, [0.12, 0.08, 0.05], 3);
    for (let i = 0; i <= 10; i++) {
      const angle = tau * i / 10 + a;
      const radial = [tx * cos(angle) + ny * tz * sin(angle), Math.hypot(nx, nz) * sin(angle),
                      tz * cos(angle) - ny * tx * sin(angle)];
      const flute = i % 2 ? 0.82 : 1;
      const edge = start + 1 + i * 2;
      const wall = radial.map((n, axis) => n + 0.54 * normal[axis]);
      vertex(center.map((p, axis) => p + r * (flute * radial[axis] - 0.5 * normal[axis])),
        wall, [0.43, 0.36, 0.29], 3);
      vertex(center.map((p, axis) => p + r * flute * (0.51 * radial[axis] + 0.89 * normal[axis])),
        normal, [flute, flute * 0.91, flute * 0.78], 3);
      if (i < 10) {
        connect(edge, 2);
        indices.push(start, edge + 1, edge + 3);
      }
    }
  }

  function colonies() {
    const end = indices.length;
    for (let i = 0; i < end; i += 3) {
      const a = indices[i] * vertexFloats;
      const b = indices[i + 1] * vertexFloats;
      const c = indices[i + 2] * vertexFloats;
      const low = Math.min(vertices[a + 1], vertices[b + 1], vertices[c + 1]);
      const high = Math.max(vertices[a + 1], vertices[b + 1], vertices[c + 1]);
      if (low > 0.23 || high < 0.023) continue;
      const origin = vertices.slice(a, a + 3);
      const ab = origin.map((p, k) => vertices[b + k] - p);
      const ac = origin.map((p, k) => vertices[c + k] - p);
      const cross = [
        ab[1] * ac[2] - ab[2] * ac[1],
        ab[2] * ac[0] - ab[0] * ac[2],
        ab[0] * ac[1] - ab[1] * ac[0],
      ];
      const magnitude = Math.hypot(...cross);
      if (!magnitude || Math.abs(cross[1]) > 0.91 * magnitude) continue;
      const normal = cross.map(n => n / magnitude);
      const area = magnitude / 2;
      // Stochastic rounding keeps even the smallest scan faces in proportion.
      const samples = Math.min(64, Math.floor(1250 * area + random()));
      for (let j = 0; j < samples; j++) {
        const u = Math.sqrt(random());
        const v = random() * u;
        const center = origin.map((p, k) => p + ab[k] * (u - v) + ac[k] * v);
        const [x, y, z] = center;
        if (x < -1.8 || y < 0.023 || y > 0.23 || y < bedHeight(x, z)) continue;
        // Patches span face boundaries, but each foot stays on its own triangle.
        const patch = sin(39 * x + 51 * z) + cos(65 * y - 23 * x) + sin(82 * x + 71 * y - 49 * z);
        if (patch > 1.5) barnacle(center, normal);
      }
    }
  }

  function debris({ x, base, z, width, height, depth, yaw, shell }) {
    const c = cos(yaw), s = sin(yaw);
    const tone = random();
    const ribs = 10 + Math.floor(5 * random());
    const rows = shell ? 10 : width > 0.04 ? 9 : 5;
    const columns = shell ? ribs * 4 : rows * 2;
    const grey = 0.19 + 0.31 * tone;
    const warmth = sin(tone * 13);
    const amber = Math.max(0, 1 - 2 * tone);
    const stone = [grey, grey * (0.91 - 0.07 * warmth), grey * (0.89 - 0.17 * warmth)];
    const start = next();
    function point(u, v) {
      if (shell) {
        const side = 2 * u - 1;
        const angle = 1.2 * side;
        const rib = cos(tau * ribs * u);
        const r = (0.1 + 0.9 * v) * (1 + 0.016 * rib);
        const dome = 0.17 + 0.75 * sin(3.05 * v) * (1 - side ** 4);
        return [0.54 * r * sin(angle), dome + 0.052 * v * rib, r * cos(angle) - 0.52];
      }
      const a = u * tau;
      const r = 0.5 * sin(Math.PI * v) * (1 + 0.05 * cos(3 * a + tone * 8) + 0.03 * sin(5 * a));
      return [r * cos(a), 0.5 - 0.5 * cos(Math.PI * v), r * sin(a)];
    }
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i <= columns; i++) {
        const u = i / columns, v = j / rows;
        const [a, b, d] = point(u, v);
        const du = point(u + 0.001, v), dv = point(u, v + 0.001);
        const [nx, ny, nz] = shell ? unit(
          ((du[1] - b) * (dv[2] - d) - (du[2] - d) * (dv[1] - b)) / width,
          ((du[2] - d) * (dv[0] - a) - (du[0] - a) * (dv[2] - d)) / height,
          ((du[0] - a) * (dv[1] - b) - (du[1] - b) * (dv[0] - a)) / depth,
        ).map(n => -n) : unit(a / width, (b - 0.5) / height, d / depth);
        const band = 0.97 + 0.045 * sin(22 * v + tone * 9) + 0.04 * cos(tau * ribs * u);
        vertex(
          [x + c * a * width - s * d * depth, base + b * height, z + s * a * width + c * d * depth],
          [c * nx - s * nz, ny, s * nx + c * nz],
          shell ? [band, band * (1 - 0.24 * amber), band * (1 - 0.49 * amber)] : stone,
          shell ? 2 : 1,
        );
        if (i < columns && j < rows) connect(start + j * (columns + 1) + i, columns + 1);
      }
    }
  }

  for (const rock of rocks) boulder(rock);
  colonies();
  for (const piece of pieces) debris(piece);
  for (const item of [...rocks, ...pieces]) contact(contacts, item);
  const visibleIndexCount = indices.length;
  // A tiny silhouette can fall between samples, or below the receiver bias.
  // Give its core just over one texel on each axis in the sun pass only.
  // Keep the original X-aligned core where it spans a texel, otherwise
  // turn it broadside to the light.
  const [dx, dz] = Math.abs(projection.right[0]) > 0.9 ? [1, 0] : projection.right;
  const halfWidth = 0.6 * projection.width / mapWidth;
  const rise = 9 / mapHeight + 1.25 * 8 / mapHeight;
  for (const { x, z } of pieces) {
    const y = bedHeight(x, z);
    const start = next();
    for (const h of [y, y + rise]) {
      for (const u of [-halfWidth, halfWidth]) {
        vertex([x + u * dx, h, z + u * dz], [0, 0, 1], [0, 0, 0], 1);
      }
    }
    connect(start, 2);
  }
  return {
    vertices: new Float32Array(vertices), indices: new Uint32Array(indices),
    visibleIndexCount, pieces, contacts,
  };
}
