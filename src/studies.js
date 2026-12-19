// Metres in the shore coordinate system, angles in degrees, vertical field of view.
// The query freezes a study for comparison. Its view alone stays live.
export const studies = {
  "swash-foam": {
    camera: { offshore: -1.66, distance: -2.05, height: 0.7, yaw: 114, pitch: -54, fov: 48 },
    query: { t: 11.5, seed: 8, sun: 5, clouds: "overcast", wind: 6, direction: 250 },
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
    camera: { offshore: -3.45, distance: -12, height: 0.85, yaw: 22, pitch: 4, fov: 50 },
    query: { t: 15, seed: 8, sun: 3, clouds: "scattered", wind: 6, direction: 250 },
  },
  "wet-sand-sheen": {
    camera: { offshore: -2.8, distance: -12, height: 0.68, yaw: 17, pitch: -15, fov: 48 },
    query: { t: 10, seed: 8, sun: 5, clouds: "scattered", wind: 6, direction: 250 },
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
    camera: { offshore: -1.12, distance: 5.05, height: 0.45, yaw: -109, pitch: -78, fov: 45 },
    query: { t: 8, seed: 8, sun: 5, clouds: "clear", wind: 2, direction: 250 },
  },
  "wave-face": {
    camera: { offshore: 12.5, distance: 11.44, height: 1.35, yaw: 40, pitch: -9.4, fov: 11 },
    query: { t: 12, seed: 8, sun: 5, clouds: "clear", wind: 20, direction: 220 },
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
    camera: { offshore: -27, distance: 2, height: 29, yaw: 6, pitch: 4, fov: 58 },
    query: { t: 12, seed: 8, sun: 5, clouds: "scattered", wind: 6, direction: 250 },
  },
  "sky-golden-hour": {
    camera: { offshore: 12, distance: 0, height: 1.65, yaw: 20, pitch: 2.6, fov: 20 },
    query: { t: 12, seed: 8, sun: 2.5, clouds: "clear", wind: 3, direction: 250 },
  },
  "postcard-golden-hour": {
    camera: { offshore: -32, distance: 40, height: 44, yaw: 187, pitch: -5, fov: 43 },
    query: { t: 12, seed: 8, sun: 3, clouds: "clear", wind: 6, direction: 250 },
  },
};
