export function at(s, x, z) {
  return Math.round((z - s.z0) / s.spacing) * s.width + Math.round((x - s.x0) / s.spacing);
}
