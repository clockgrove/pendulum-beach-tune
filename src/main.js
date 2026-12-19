import { bindControls, Camera, viewOptions } from "./controls.js";
import { createRenderer } from "./renderer.js";

window.beachReady = false;

function showError(error) {
  window.beachReady = false;
  document.querySelector("#hud").hidden = true;
  document.querySelector("#error").hidden = false;
  console.error(error);
}

async function start() {
  const canvas = document.querySelector("canvas");
  const options = viewOptions(location.search);
  const renderer = await createRenderer(canvas, options.tier);
  const camera = new Camera(options.view);
  const frozen = options.time !== null;
  const timing = document.querySelector("#timing");
  const adapter = document.querySelector("#adapter");
  adapter.textContent = adapter.title = renderer.adapter;
  document.querySelector("#tier").textContent = renderer.tier;
  if (frozen) timing.textContent = `Paused · ${options.time} s`;
  document.querySelector("#hud").hidden = !options.hud;

  let running = false;
  let remaining;
  let previous;
  const startedAt = performance.now();
  let measuredFrom = startedAt;
  let frames = 0;

  function invalidate() {
    window.beachReady = false;
    remaining = renderer.samples;
    if (!running) {
      running = true;
      previous = null;
      requestAnimationFrame(frame);
    }
  }

  async function frame(now) {
    try {
      move(previous === null ? 0 : (now - previous) / 1000);
      previous = now;
      const time = options.time ?? Math.max(0, now - startedAt) / 1000;
      const { seed, sun, clouds, wind, direction } = options;
      renderer.render({ ...camera, time, seed, sun, clouds, wind, direction, frozen });
      if (remaining) remaining--;
      await renderer.done();

      if (!frozen) {
        frames++;
        const completedAt = performance.now();
        const elapsed = completedAt - measuredFrom;
        if (elapsed >= 500 || measuredFrom === startedAt) {
          const ms = elapsed / frames;
          timing.textContent = `${Math.round(1000 / ms)} FPS · ${ms.toFixed(1)} ms`;
          measuredFrom = completedAt;
          frames = 0;
        }
      }
      // An input or resize during the GPU wait may have reset the history.
      window.beachReady = remaining === 0;
      if (frozen && window.beachReady) running = false;
      else requestAnimationFrame(frame);
    } catch (error) {
      showError(error);
    }
  }

  const move = bindControls(canvas, camera, invalidate, options);
  window.addEventListener("resize", invalidate);
  invalidate();
}

start().catch(showError);
