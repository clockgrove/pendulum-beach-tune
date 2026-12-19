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
    photography: { balance: [0.557, 0.711, 0.789], saturation: 1.428, contrast: 1.157 },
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
    camera: { offshore: 101.4379, distance: 0, height: 1.7733, yaw: 59.228, pitch: -6.0389, fov: 12.0085 },
    query: { t: 12, seed: 8, sun: 5, clouds: "clear", wind: 22, direction: 220 },
    photography: { balance: [2.178, 1.791, 1.237], saturation: 1.089, contrast: 0.943 },
  },
  "lit-swell": {
    camera: { offshore: 124.8332, distance: 0, height: 2.715, yaw: 25.5664, pitch: -4.3928, fov: 17.02 },
    query: { t: 12, seed: 8, sun: 3, clouds: "clear", wind: 6, direction: 250 },
    photography: { balance: [3.055, 1.454, 0.986], saturation: 0.574, contrast: 1.682 },
  },
  "open-sea-glitter": {
    camera: { offshore: 101.7944, distance: 0, height: 1.5539, yaw: 21.2173, pitch: -7.4591, fov: 36.3169 },
    query: { t: 12, seed: 8, sun: 5, clouds: "clear", wind: 5, direction: 250 },
    photography: { balance: [0.364, 0.306, 0.226], saturation: 1.113, contrast: 0.82 },
  },
  "cloud-shadows": {
    camera: { offshore: 891.7866, distance: 0, height: 171.9934, yaw: 110.6448, pitch: -55.5039, fov: 44.4065 },
    query: { t: 12, seed: 8, sun: 5, clouds: "scattered", wind: 6, direction: 250 },
    photography: { balance: [2.189, 1.987, 1.736], saturation: 1.166, contrast: 1.612 },
  },
  "windy-sea": {
    camera: { offshore: 109.3021, distance: 0, height: 2.5556, yaw: 88.6548, pitch: -11.5349, fov: 12.965 },
    query: { t: 12, seed: 8, sun: 5, clouds: "scattered", wind: 22, direction: 250 },
    photography: { balance: [0.442, 0.601, 0.617], saturation: 0.892, contrast: 0.966 },
  },
  overcast: {
    camera: { offshore: -6.0966, distance: -25, height: 1.8413, yaw: 8.0241, pitch: 0.5083, fov: 25.2022 },
    query: { t: 12, seed: 8, sun: 5, clouds: "overcast", wind: 6, direction: 250 },
    photography: { balance: [2, 2.357, 1.927], saturation: 1.16, contrast: 0.767 },
  },
  "malibu-coast": {
    camera: { offshore: 16.65, distance: 0, height: 11.1757, yaw: 188.0123, pitch: 13.4303, fov: 41.9078 },
    query: { t: 12, seed: 10, sun: 5, clouds: "scattered", wind: 6, direction: 250 },
    photography: { balance: [0.72, 0.638, 0.502], saturation: 1.542, contrast: 1.909 },
  },
  "sky-golden-hour": {
    camera: { offshore: 146.641, distance: 0, height: 2.12, yaw: 20, pitch: 4.6, fov: 22.535 },
    query: { t: 12, seed: 8, sun: 4.5, clouds: "clear", wind: 4, direction: 250 },
    photography: { balance: [0.435, 0.92, 1.361], saturation: 1.117, contrast: 1.05 },
  },
  "postcard-golden-hour": {
    camera: { offshore: -32, distance: 40, height: 44, yaw: 187, pitch: -5, fov: 43 },
    query: { t: 12, seed: 8, sun: 3, clouds: "clear", wind: 6, direction: 250 },
  },
};
