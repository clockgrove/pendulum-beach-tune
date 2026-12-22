import { TIERS } from '../src/quality.js';
import { createRenderer } from '../src/renderer.js';
import { seaPose } from '../src/sea.js';

window.beachReady = false;
const output = document.querySelector('pre');

async function batch({ draw, device }, frame) {
  const count = 8;
  const start = performance.now();
  for (let i = 0; i < count; i++) draw(frame);
  await device.queue.onSubmittedWorkDone();
  return (performance.now() - start) / count;
}

function median(times) {
  return times.sort((a, b) => a - b)[Math.floor(times.length / 2)];
}

async function measure() {
  const full = await createRenderer(document.createElement('canvas'));
  const control = await createRenderer(document.createElement('canvas'), { skipSea: true });
  let failure;
  for (const { device, software } of [full, control]) {
    if (software) throw new Error('Sea timing requires a hardware GPU');
    device.lost.then(info => { failure = new Error(info.message); });
    device.onuncapturederror = event => { failure = event.error; };
  }

  const results = [];
  for (const { name, scale } of TIERS) {
    const frame = {
      width: 1920 * scale, height: 1080 * scale, time: 4, seed: 1,
      ...seaPose, z: 0, heightMeters: 1.6,
      wind: 7, direction: -55, seaView: true,
    };
    await batch(full, frame);
    await batch(control, frame);
    const fullTimes = [];
    const controlTimes = [];
    for (let i = 0; i < 7; i++) {
      fullTimes.push(await batch(full, frame));
      controlTimes.push(await batch(control, frame));
      if (failure) throw failure;
    }
    results.push({ tier: name, full: median(fullTimes), control: median(controlTimes) });
  }
  return results;
}

try {
  const results = await measure();
  output.textContent = JSON.stringify(results, null, 2);
  console.warn('SEA_COST ' + JSON.stringify(results));
} catch (error) {
  output.textContent = error.message;
  console.error(error);
}
window.beachReady = true;
