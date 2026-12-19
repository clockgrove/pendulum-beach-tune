import { scans } from "./scans.js";
import { bedHeight, rocks } from "./shore.js";

const tau = 2 * Math.PI;
const { cos, sin } = Math;

function randomSequence() {
  let seed = 71249;
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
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
      if (u > -0.05 || [...rocks, ...pieces].some(p =>
        Math.hypot(u - p.x, v - p.z) < (Math.max(p.width, p.depth) + width) * 0.54
      )) continue;
      pieces.push({
        x: u, z: v, width, depth, height, yaw: tau * random(), shell,
        base: bedHeight(u, v) - height * (0.26 + random() * 0.28),
      });
    }
  }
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

export function shoreGeometry() {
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

  // Anchor small colonies to the scan, with a fluted wall and recessed opening.
  function colonies() {
    const end = vertices.length;
    for (let k = 0; k < end; k += vertexFloats) {
      const [x, y, z, nx, ny, nz] = vertices.slice(k, k + 6);
      if (x < -1.8 || Math.abs(z) > 12 || y < 0.023 || y > 0.23 || Math.abs(ny) > 0.91) continue;
      if (random() > 0.093 || sin(17 * x + 5 * z) + cos(33 * y + 8 * x) < -0.15) continue;
      const [tx, , tz] = unit(nz, 0, -nx);
      const count = 2 + Math.floor(random() * 6);
      for (let j = 0; j < count; j++) {
        const start = next();
        const r = 0.005 + random() * 0.009;
        const a = j * 2.4 + x;
        const u = 0.015 * Math.sqrt(j) * cos(a);
        const v = 0.015 * Math.sqrt(j) * sin(a);
        const center = [x + tx * u + ny * tz * v, y + Math.hypot(nx, nz) * v, z + tz * u - ny * tx * v];
        const normal = [nx, ny, nz];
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
    }
  }

  function debris({ x, base, z, width, height, depth, yaw, shell }) {
    const c = cos(yaw), s = sin(yaw);
    const tone = random();
    const ribs = 10 + Math.floor(5 * random());
    const rows = shell ? 7 : 5;
    const columns = shell ? ribs * 4 : 10;
    const start = next();
    function point(u, v) {
      if (shell) {
        const angle = 1.95 * (u - 0.5);
        const r = (0.088 + 0.91 * v) * (1 + 0.02 * cos(tau * ribs * u));
        const dome = 0.13 + 0.77 * sin(2.95 * v) * (1 - angle * angle);
        return [0.59 * r * sin(angle), dome + 0.076 * cos(tau * ribs * u), r * cos(angle) - 0.54];
      }
      const a = u * tau;
      const r = 0.5 * sin(Math.PI * v) * (1 + 0.075 * cos(3 * a + tone * 8) + 0.055 * sin(5 * a));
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
        const band = 0.92 + 0.08 * sin(22 * v + tone * 9) + 0.08 * cos(tau * ribs * u);
        const grey = 0.2 + 0.43 * tone;
        vertex(
          [x + c * a * width - s * d * depth, base + b * height, z + s * a * width + c * d * depth],
          [c * nx - s * nz, ny, s * nx + c * nz],
          shell ? [band, band * (0.66 + tone * 0.25), band * 0.56] : [grey, grey * 0.91, grey * 0.83],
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
  return { vertices: new Float32Array(vertices), indices: new Uint32Array(indices), pieces, contacts };
}
