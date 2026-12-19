export const sprayWGSL = /* wgsl */ `
override skipSpray: bool = false;

// Integrate between the surface hit and the top of the spindrift. Trace
// droplets upwind to test for a breaking crest at launch.
fn spindrift(a: Waves, b: Waves, q: vec2f, travel: vec2f, down: f32, h: f32, scale: f32,
             eyeHeight: f32, time: f32, width: f32, quality: f32) -> f32 {
  if (skipSpray) { return 0.0; }
  let speed = 0.44 * frame.wind.x;
  var mist = 0.0;
  let near = max(0.0, (eyeHeight - 1.06) / down);
  let far = (eyeHeight - max(h * scale, 0.1)) / down;
  // Keep sample locations fixed in depth as the ray tilts. Otherwise each
  // slice of spray sweeps through many metres of sea near the horizon.
  let stride = 0.48 - 0.12 * quality;
  let start = floor(near / stride) * stride;
  for (var i = 0; i < 80; i++) {
    let distanceM = start + f32(i) * stride;
    if (distanceM >= far) { break; }
    let y = eyeHeight - (distanceM + 0.5 * stride) * down;
    let age = max(0.0, (y - 0.28) * 0.43);
    let offset = travel * y + vec2f(speed * age, 0);
    let long = heightAt(a, a.phase - a.kx * offset.x - a.kz * offset.y + a.frequency * age);
    let short = heightAt(b, b.phase - b.kx * offset.x - b.kz * offset.y + b.frequency * age);
    let source = whitecap(long + short, short);
    let rise = y - scale * (long + short);
    if (source <= 0.0 || rise < 0.0) { continue; }

    let launch = q - offset - vec2f(3.1 * (time - age), 0);
    let clump = field(launch * vec2f(1.4, 2.9), 2.9 * width).x;
    let drops = field(launch * vec2f(5.3, 11.5) + clump, 11.5 * width).x;
    let streak = field(launch * vec2f(19, 57) + drops, 57.0 * width).x;
    let plume = 1.0 - smoothstep(0.07, 0.56, rise - 0.56 * clump - 0.26 * drops - 0.15 * streak);
    let length = min(far, distanceM + stride) - max(near, distanceM);
    mist += source * plume * max(0.0, 0.54 + 1.5 * clump + 1.3 * drops + 1.2 * streak) * length;
  }
  return 1.0 - exp(-0.65 * mist);
}
`;
