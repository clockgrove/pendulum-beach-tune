// Metres in the shore coordinate system, angles in degrees, vertical field of view.
// The query freezes a study for comparison. Its view alone stays live.
export const studies = {
  "swash-foam": {
    camera: { offshore: -2.25, distance: 5.3, height: 0.43, yaw: 109, pitch: -45, fov: 43 },
    query: { t: 10.5, seed: 8, sun: 5, clouds: "overcast", wind: 6, direction: 250 },
  },
  "sand-caustics": {
    camera: { offshore: 1.88, distance: -1, height: 0.45, yaw: 90, pitch: -75, fov: 49 },
    query: { t: 10.5, seed: 8, sun: 5, clouds: "clear", wind: 6, direction: 250 },
  },
  "dry-sand-ripples": {
    camera: { offshore: -8, distance: 0, height: 0.55, yaw: -7, pitch: -18, fov: 34 },
    query: { t: 12, seed: 8, sun: 4, clouds: "clear", wind: 6, direction: 250 },
  },
  "swash-eye": {
    camera: { offshore: -2.2, distance: -2, height: 1.65, yaw: 20, pitch: -14, fov: 52 },
    query: { t: 15, seed: 8, sun: 3, clouds: "clear", wind: 6, direction: 250 },
  },
  "wet-sand-sheen": {
    camera: { offshore: -4.4, distance: -2.6, height: 1.65, yaw: 23, pitch: -17, fov: 48 },
    query: { t: 15, seed: 8, sun: 5, clouds: "scattered", wind: 6, direction: 250 },
  },
  "wet-rocks": {
    camera: { offshore: 0, distance: 0.6, height: 1.8, yaw: 34, pitch: -37, fov: 42 },
    query: { t: 12, seed: 8, sun: 5, clouds: "overcast", wind: 12, direction: 250 },
  },
  "rock-life": {
    camera: { offshore: 0.65, distance: 1.55, height: 0.63, yaw: 25, pitch: -26, fov: 31 },
    query: { t: 12, seed: 8, sun: 5, clouds: "overcast", wind: 6, direction: 250 },
  },
  "shells-pebbles": {
    camera: { offshore: -1.3, distance: 4.92, height: 0.45, yaw: 0, pitch: -78, fov: 47 },
    query: { t: 12, seed: 8, sun: 5, clouds: "clear", wind: 2, direction: 250 },
  },
  "wave-face": {
    camera: { offshore: 1.55, distance: -1, height: 0.53, yaw: 90, pitch: -10, fov: 10 },
    query: { t: 12, seed: 8, sun: 5, clouds: "clear", wind: 12, direction: 250 },
  },
  "lit-swell": {
    camera: { offshore: 3, distance: -4, height: 0.55, yaw: 20, pitch: -4.2, fov: 14 },
    query: { t: 10.5, seed: 8, sun: 1, clouds: "clear", wind: 6, direction: 250 },
  },
  "open-sea-glitter": {
    camera: { offshore: 6, distance: 0, height: 1.65, yaw: 20, pitch: -7, fov: 33 },
    query: { t: 12, seed: 8, sun: 5, clouds: "scattered", wind: 5, direction: 250 },
  },
  "cloud-shadows": {
    camera: { offshore: 360, distance: 0, height: 320, yaw: 90, pitch: -66, fov: 56 },
    query: { t: 12, seed: 8, sun: 5, clouds: "scattered", wind: 6, direction: 250 },
  },
  "windy-sea": {
    camera: { offshore: 2, distance: -2, height: 1.3, yaw: 85, pitch: -14, fov: 20 },
    query: { t: 12, seed: 8, sun: 5, clouds: "scattered", wind: 22, direction: 250 },
  },
  overcast: {
    camera: { offshore: -7, distance: -2, height: 1.75, yaw: 12, pitch: -1, fov: 25 },
    query: { t: 12, seed: 8, sun: 5, clouds: "overcast", wind: 8, direction: 250 },
  },
  "malibu-coast": {
    camera: { offshore: 24, distance: -30, height: 32, yaw: 3, pitch: 2, fov: 55 },
    query: { t: 12, seed: 8, sun: 5, clouds: "scattered", wind: 6, direction: 250 },
  },
  "sky-golden-hour": {
    camera: { offshore: 12, distance: 0, height: 1.65, yaw: 20, pitch: 2.6, fov: 20 },
    query: { t: 12, seed: 8, sun: 2.5, clouds: "clear", wind: 3, direction: 250 },
  },
  "postcard-golden-hour": {
    camera: { offshore: -18, distance: 80, height: 56, yaw: 189, pitch: -2, fov: 43 },
    query: { t: 12, seed: 8, sun: 3, clouds: "clear", wind: 6, direction: 250 },
  },
};
