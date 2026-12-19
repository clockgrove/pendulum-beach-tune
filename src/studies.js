// Metres in the shore coordinate system, angles in degrees, vertical field of view.
// The query freezes a study for comparison. Its view alone stays live.
export const studies = {
  "swash-foam": {
    camera: { offshore: -2.43766, distance: 9.57055, height: 0.85, yaw: 118.61, pitch: -54.43, fov: 41.54 },
    query: { t: 3, seed: 8, sun: 5, clouds: "overcast", wind: 6, direction: 250 },
    photography: { exposure: -0.15, balance: [1.1, 1, 1.05] },
  },
  "sand-caustics": {
    camera: { offshore: 1.88, distance: -1, height: 0.45, yaw: 92.54, pitch: -69.8, fov: 42.73 },
    query: { t: 10.5, seed: 8, sun: 5, clouds: "clear", wind: 6, direction: 250 },
    photography: { exposure: 0.51, balance: [1.01, 1, 1.02] },
  },
  "dry-sand-ripples": {
    camera: { offshore: -8, distance: 0, height: 0.55, yaw: -12.36, pitch: -13.87, fov: 37.21 },
    query: { t: 12, seed: 8, sun: 4, clouds: "clear", wind: 6, direction: 250 },
    photography: { exposure: -0.54, balance: [0.98, 1, 0.96] },
  },
  "swash-eye": {
    camera: { offshore: -3.1145, distance: -14.3222, height: 1.0668, yaw: 19.5058, pitch: -1.6214, fov: 32.1939 },
    query: { t: 5.5, seed: 8, sun: 3.2, clouds: "clear", wind: 6, direction: 250 },
    photography: { balance: [0.573, 0.7, 0.683], saturation: 1.241, contrast: 1.136 },
  },
  "wet-sand-sheen": {
    camera: { offshore: -2.6, distance: -14, height: 0.68, yaw: 26.08, pitch: -10.84, fov: 31.56 },
    query: { t: 10.6, seed: 8, sun: 5, clouds: "scattered", wind: 6, direction: 250 },
    photography: { exposure: 0.22, balance: [0.65, 1, 1.4] },
  },
  "wet-rocks": {
    camera: { offshore: 1.46, distance: 1.19, height: 0.73, yaw: 30.43, pitch: -14.45, fov: 23.03 },
    query: { t: 11, seed: 8, sun: 5, clouds: "overcast", wind: 9, direction: 250 },
    photography: { exposure: 0.9, balance: [0.96, 1, 1.09] },
  },
  "rock-life": {
    camera: { offshore: 0.65, distance: 1.55, height: 0.31, yaw: 29.83, pitch: -24.97, fov: 26.18 },
    query: { t: 8, seed: 8, sun: 5, clouds: "overcast", wind: 6, direction: 250 },
    photography: { exposure: 0.12, balance: [1.13, 1, 0.92] },
  },
  "shells-pebbles": {
    camera: { offshore: -1.33502, distance: 5.08845, height: 0.45, yaw: 121, pitch: -82, fov: 23 },
    query: { t: 8, seed: 8, sun: 5, clouds: "clear", wind: 2, direction: 250 },
    photography: { exposure: -0.1, balance: [1.13, 1, 0.97] },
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
