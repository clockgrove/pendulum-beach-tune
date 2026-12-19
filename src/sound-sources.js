function source() {
  return { level: 0, x: 0, y: 0, z: 0 };
}

function add(sound, weight, x, y, z) {
  sound.level += weight;
  sound.x += weight * x;
  sound.y += weight * y;
  sound.z += weight * z;
}

function mix(sound, halfLevel) {
  const weight = sound.level;
  if (weight > 0) {
    sound.x /= weight;
    sound.y /= weight;
    sound.z /= weight;
    sound.level = weight / (weight + halfLevel);
  }
  return sound;
}

export function soundSources(swash, camera, wind, direction) {
  const { depth, vx, vz, breaking, bed, x0, z0, width, spacing } = swash;
  const boom = source(), wash = source(), pebbles = source();
  const area = spacing * spacing;
  for (let i = 0; i < depth.length; i++) {
    const h = depth[i];
    if (h === 0) continue;
    const x = x0 + (i % width) * spacing;
    const y = bed[i] + h;
    const z = z0 + Math.floor(i / width) * spacing;
    // Favour nearby fronts without letting a cell directly under the eye dominate.
    const r2 = 1 + (x - camera.offshore) ** 2 + (y - camera.height) ** 2 + (z - camera.distance) ** 2;
    const local = area / (r2 * Math.sqrt(r2));
    add(boom, local * breaking[i] ** 2 * Math.min(1, h / 0.1), x, y, z);

    // Thin films and deeper water contribute little to the sound of the moving sheet.
    if (h >= 0.12) continue;
    const sheet = local * Math.min(1, h / 0.01) * (1 - h / 0.12);
    add(wash, sheet * (vx[i] ** 2 + vz[i] ** 2), x, y, z);
    if (vx[i] > 0 && x >= -5 && x <= -0.05) {
      add(pebbles, sheet * vx[i] ** 2, x, bed[i], z);
    }
  }

  const angle = direction * Math.PI / 180;
  return {
    break: mix(boom, 0.05),
    wash: mix(wash, 0.12),
    pebbles: mix(pebbles, 0.013),
    wind: {
      level: wind / 25,
      x: camera.offshore - 2 * Math.sin(angle),
      y: camera.height,
      z: camera.distance - 2 * Math.cos(angle),
    },
  };
}
