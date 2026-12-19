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
    camera: { offshore: 101.4215, distance: 0, height: 1.7308, yaw: 59.6497, pitch: -6.1062, fov: 12.1486 },
    query: { t: 12, seed: 8, sun: 5, clouds: "clear", wind: 22, direction: 220 },
    photography: { balance: [2.172, 1.565, 1.263], saturation: 1.152, contrast: 0.967 },
  },
  "lit-swell": {
    camera: { offshore: 169.69601, distance: 0, height: 0.79824, yaw: 27.45599, pitch: -11.22253, fov: 38.46864 },
    query: { t: 12, seed: 8, sun: 3, clouds: "clear", wind: 6, direction: 250 },
    photography: { balance: [6.87, 2.6783, 1.6003], saturation: 0.7194, contrast: 1.4213 },
  },
  "open-sea-glitter": {
    camera: { offshore: 101.7944, distance: 0, height: 1.5539, yaw: 21.2173, pitch: -7.4591, fov: 36.3169 },
    query: { t: 12, seed: 8, sun: 5, clouds: "clear", wind: 5, direction: 250 },
    photography: { balance: [0.364, 0.306, 0.226], saturation: 1.113, contrast: 0.82 },
  },
  "cloud-shadows": {
    camera: { offshore: 1651.67415, distance: -156.55936, height: 502.49532, yaw: 101.82831, pitch: -39.99895, fov: 70.20617 },
    query: { t: 12, seed: 8, sun: 5, clouds: "scattered", wind: 6, direction: 250 },
    photography: { balance: [1.921, 1.666, 1.3962], saturation: 1.7026, contrast: 1.5525 },
  },
  "windy-sea": {
    camera: { offshore: 109.3021, distance: 0, height: 2.5556, yaw: 88.6548, pitch: -11.5349, fov: 12.965 },
    query: { t: 12, seed: 8, sun: 5, clouds: "scattered", wind: 22, direction: 250 },
    photography: { balance: [0.442, 0.601, 0.617], saturation: 0.892, contrast: 0.966 },
  },
  overcast: {
    camera: { offshore: -23.40275, distance: -36.24787, height: 1.2151, yaw: 17.33249, pitch: 0.96631, fov: 28.5935 },
    query: { t: 12, seed: 8, sun: 5, clouds: "overcast", wind: 6, direction: 250 },
    photography: { balance: [1.066, 1.183, 1.079], saturation: 1.34, contrast: 1.106 },
  },
  "malibu-coast": {
    camera: { offshore: 101.22544, distance: -24.12859, height: 26.82863, yaw: 221.11376, pitch: 12.00816, fov: 46.87714 },
    query: { t: 12, seed: 10, sun: 5, clouds: "scattered", wind: 6, direction: 250 },
    photography: { balance: [0.4309, 0.3962, 0.3258], saturation: 0.4629, contrast: 2.8185 },
  },
  "sky-golden-hour": {
    camera: { offshore: 146.641, distance: 0, height: 2.12, yaw: 20, pitch: 4.6, fov: 22.535 },
    query: { t: 12, seed: 8, sun: 4.5, clouds: "clear", wind: 4, direction: 250 },
    photography: { balance: [0.435, 0.92, 1.361], saturation: 1.117, contrast: 1.05 },
  },
  "postcard-golden-hour": {
    camera: { offshore: -32, distance: 15, height: 34, yaw: 180, pitch: 3.1, fov: 55 },
    query: { t: 12, seed: 8, sun: 3, clouds: "clear", wind: 10, direction: 250 },
    photography: {
      azimuth: 144, balance: [0.926, 0.877, 1.136], saturation: 0.18, contrast: 1.548,
      shadowRed: 1.46, highlightBlue: 0.62,
    },
  },
};
