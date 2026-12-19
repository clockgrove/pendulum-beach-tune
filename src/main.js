import { createBeachAudio } from "./audio.js";
import { bindControls, Camera, viewOptions } from "./controls.js";
import { createRenderer } from "./renderer.js";
import { soundSources } from "./sound-sources.js";
import { studies } from "./studies.js";

window.beachReady = false;

function showError(error) {
  window.beachReady = false;
  document.querySelector("#hud").hidden = true;
  document.querySelector("#error").hidden = false;
  console.error(error);
}

function bindSound(canvas, camera, options) {
  const button = document.querySelector("#sound");
  let context;
  let audio;
  let sources;
  let muted = true;

  function showState() {
    button.setAttribute("aria-pressed", String(!muted));
    button.title = muted ? "Enable sound (M)" : "Mute sound (M)";
  }

  function failed(error) {
    console.warn("Beach audio unavailable", error);
    context?.close().catch(() => {});
    context = audio = null;
    muted = true;
    showState();
  }

  function toggle() {
    try {
      context ??= new AudioContext();
      if (muted && context.state !== "running") {
        const starting = context;
        context.resume().catch((error) => {
          if (context === starting) failed(error);
        });
      }
      if (!audio) {
        audio = createBeachAudio(context);
        if (sources) audio.update(sources, camera);
      }
      muted = !muted;
      audio.setMuted(muted);
      showState();
    } catch (error) {
      failed(error);
    }
  }

  if (options.hud) {
    window.addEventListener("click", (event) => {
      if (event.isTrusted && (!audio || button.contains(event.target))) toggle();
    });
  } else {
    // Pointer capture can produce a click even after a camera drag.
    let press;
    canvas.addEventListener("pointerdown", (event) => {
      press = event.isPrimary && event.button === 0 ? event : null;
    });
    canvas.addEventListener("pointermove", (event) => {
      if (press?.pointerId !== event.pointerId) return;
      if (Math.hypot(event.clientX - press.clientX, event.clientY - press.clientY) > 5) press = null;
    });
    canvas.addEventListener("pointercancel", () => {
      press = null;
    });
    canvas.addEventListener("pointerup", (event) => {
      if (press?.pointerId !== event.pointerId) return;
      press = null;
      if (event.isTrusted) toggle();
    });
  }
  window.addEventListener("keydown", (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
    if (event.code === "KeyM") toggle();
  });

  return (swash) => {
    try {
      sources = soundSources(swash, camera, options.wind, options.direction);
      audio?.update(sources, camera);
    } catch (error) {
      failed(error);
    }
  };
}

async function start() {
  const canvas = document.querySelector("canvas");
  const options = viewOptions(location.search);
  const camera = new Camera(options.view);
  const updateSound = bindSound(canvas, camera, options);
  const renderer = await createRenderer(canvas, options.tier, {
    photography: studies[options.view]?.photography,
  });
  const frozen = options.time !== null;
  const timing = document.querySelector("#timing");
  const adapter = document.querySelector("#adapter");
  adapter.textContent = adapter.title = renderer.adapter;
  document.querySelector("#tier").textContent = renderer.tier;
  if (frozen) timing.textContent = `Paused · ${options.time} s`;
  document.querySelector("#hud").hidden = !options.hud;

  let running = false;
  let failed = false;
  let inFlight = 0;
  let revision = 0;
  let remaining;
  let previous;
  const startedAt = performance.now();
  // Round the 60 Hz period down to 16 ms to leave room for timer jitter.
  const framePeriod = Math.floor(1000 / 60);
  let deadline;
  let measuredFrom = startedAt;
  let frames = 0;

  function invalidate() {
    window.beachReady = false;
    revision++;
    remaining = renderer.samples;
    if (!running) {
      running = true;
      previous = null;
      requestAnimationFrame(frame);
    }
  }

  async function frame() {
    try {
      if (failed) return;
      if (document.hidden) {
        requestAnimationFrame(frame);
        return;
      }
      const now = performance.now();
      // Schedule before the GPU wait. A slow compositor can otherwise throttle high-tier work.
      if (!frozen && renderer.tier === "high") {
        if (deadline === undefined || now >= deadline + framePeriod) deadline = now;
        deadline += framePeriod;
        setTimeout(frame, deadline - now);
      } else if (!frozen) {
        requestAnimationFrame(frame);
      }
      if (inFlight >= 2) return;
      move(previous === null ? 0 : (now - previous) / 1000);
      previous = now;
      const time = options.time ?? Math.max(0, now - startedAt) / 1000;
      const { seed, sun, clouds, wind, direction } = options;
      const submittedRevision = revision;
      renderer.render({ ...camera, time, seed, sun, clouds, wind, direction, frozen });
      updateSound(renderer.swash);
      inFlight++;
      await renderer.done();
      inFlight--;
      if (failed) return;

      if (!frozen) {
        frames++;
        const completedAt = performance.now();
        const elapsed = completedAt - measuredFrom;
        if (elapsed >= 500 || measuredFrom === startedAt) {
          const ms = elapsed / frames;
          timing.dataset.frames = frames;
          timing.dataset.elapsed = elapsed;
          timing.textContent = `${Math.round(1000 / ms)} FPS · ${ms.toFixed(1)} ms`;
          measuredFrom = completedAt;
          frames = 0;
        }
      }
      // An input or resize during the GPU wait may have reset the history.
      if (submittedRevision === revision && remaining) remaining--;
      window.beachReady = remaining === 0;
      if (frozen) {
        if (window.beachReady) running = false;
        else requestAnimationFrame(frame);
      }
    } catch (error) {
      failed = true;
      showError(error);
    }
  }

  const move = bindControls(canvas, camera, invalidate, options);
  window.addEventListener("resize", invalidate);
  invalidate();
}

start().catch(showError);
