import { createRenderer } from './renderer.js';
import { TIERS, createQuality } from './quality.js';

const canvas = document.querySelector('canvas');
const controls = document.querySelector('#controls');
const status = document.querySelector('[role=status]');
const select = document.querySelector('#quality');
const tier = document.querySelector('#tier');
const mode = document.querySelector('#mode');
const timing = document.querySelector('#timing');
const crouch = document.querySelector('#crouch');
const camera = { yaw: 0, pitch: -0.075, z: 0, heightMeters: 1.6 };
const params = new URLSearchParams(location.search);

function parameter(name, fallback) {
  const value = params.get(name);
  return value?.trim() && Number.isFinite(Number(value)) ? Number(value) : fallback;
}

const frozenTime = parameter('t', null);
const seed = parameter('seed', 1);
const live = frozenTime === null;
window.beachReady = false;

function connectInput(requestFrame) {
  const keys = new Set();
  const walkers = new Map();
  let drag;

  function look(dx, dy) {
    camera.yaw += dx;
    camera.pitch = Math.max(-1.5, Math.min(1.5, camera.pitch + dy));
  }

  canvas.onpointerdown = event => {
    if (drag || event.button !== 0) return;
    canvas.setPointerCapture(event.pointerId);
    drag = event;
  };
  canvas.onpointermove = event => {
    if (event.pointerId !== drag?.pointerId) return;
    const radians = Math.max(1.08 / canvas.clientHeight, 0.71 / canvas.clientWidth);
    look((event.clientX - drag.clientX) * radians, (drag.clientY - event.clientY) * radians);
    drag = event;
    requestFrame();
  };
  canvas.onlostpointercapture = () => { drag = null; };

  for (const [id, direction] of [['forward', 1], ['backward', -1]]) {
    const button = document.getElementById(id);
    function step() {
      camera.z += direction * 0.5;
      requestFrame();
    }
    button.onpointerdown = event => {
      if (event.button !== 0) return;
      button.setPointerCapture(event.pointerId);
      walkers.set(event.pointerId, { direction, moved: false });
      requestFrame();
    };
    button.onpointerup = event => {
      const walker = walkers.get(event.pointerId);
      if (walker && !walker.moved) step();
    };
    button.onlostpointercapture = event => walkers.delete(event.pointerId);
    button.onclick = event => {
      if (event.detail === 0) step();
    };
  }

  crouch.onclick = () => {
    const low = crouch.classList.toggle('low');
    camera.heightMeters = low ? 0.25 : 1.6;
    crouch.querySelector('span').textContent = low ? 'Stand' : 'Crouch';
    requestFrame();
  };

  window.onkeydown = event => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.code === 'KeyC' && !event.repeat) crouch.click();
    if (event.target === select && event.code.startsWith('Arrow')) return;
    if (!['KeyW', 'KeyS', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.code)) return;
    event.preventDefault();
    keys.add(event.code);
    requestFrame();
  };
  window.onkeyup = event => keys.delete(event.code);
  function release() {
    keys.clear();
    walkers.clear();
    drag = null;
  }
  window.addEventListener('blur', release);
  document.addEventListener('visibilitychange', release);

  return function move(dt) {
    const dx = keys.has('ArrowRight') - keys.has('ArrowLeft');
    const dy = keys.has('ArrowUp') - keys.has('ArrowDown');
    look(dx * dt, dy * dt);
    let walk = keys.has('KeyW') - keys.has('KeyS');
    for (const walker of walkers.values()) {
      walk += walker.direction;
      if (dt > 0) walker.moved = true;
    }
    camera.z += Math.sign(walk) * dt * 1.5;
    return Boolean(dx || dy || walk);
  };
}

function fail(error) {
  console.error(error);
  window.beachReady = false;
  controls.hidden = true;
  status.textContent = 'The beach needs WebGPU. Try reloading in a WebGPU browser with hardware acceleration enabled.';
  status.hidden = false;
}

async function start() {
  const { draw, device, software } = await createRenderer(canvas);
  const calibration = [];
  let quality;
  let animation = 0;
  let pending = 0;
  let stopped = false;
  let generation = 0;
  let previous;
  let elapsed = 0;
  let frames = 0;
  let time = frozenTime ?? 0;

  function stop(error) {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(animation);
    fail(error);
  }
  device.lost.then(stop);
  device.onuncapturederror = event => stop(event.error);

  function requestFrame() {
    if (!animation && !stopped && !document.hidden) {
      animation = requestAnimationFrame(now => frame(now).catch(stop));
    }
  }
  const move = connectInput(requestFrame);

  function resetTiming() {
    generation++;
    window.beachReady = false;
    previous = undefined;
    elapsed = frames = 0;
    timing.textContent = live ? 'Measuring…' : 'Frozen';
  }

  function showQuality() {
    const name = TIERS[quality.tier].name;
    tier.textContent = name[0].toUpperCase() + name.slice(1);
    mode.textContent = quality.mode === 'auto' ? 'Auto' : 'Manual';
    select.value = quality.mode;
    select.disabled = software;
    resetTiming();
  }
  select.onchange = () => {
    quality.select(select.value);
    showQuality();
    requestFrame();
  };

  function measure(interval, cost) {
    const before = quality.tier;
    quality.sample(interval, cost);
    if (before !== quality.tier) {
      showQuality();
      return;
    }
    frames++;
    elapsed += interval;
    if (elapsed >= 600) {
      const ms = elapsed / frames;
      timing.textContent = `${Math.round(1000 / ms)} fps · ${ms.toFixed(1)} ms`;
      frames = elapsed = 0;
      window.beachReady = true;
    }
  }

  async function frame(now) {
    animation = 0;
    if (!quality) {
      // Measure unloaded animation callbacks before the first GPU submission.
      if (live && !software && calibration.length < 13) {
        calibration.push(now);
        requestFrame();
        return;
      }
      const gaps = calibration.slice(1).map((t, i) => t - calibration[i]);
      const refreshMs = gaps.sort((a, b) => a - b)[6] || 1000 / 60;
      quality = createQuality({ software, refreshMs });
      showQuality();
    }
    if (pending >= 2) {
      requestFrame();
      return;
    }
    const interval = now - (previous ?? now);
    const dt = Math.min(interval / 1000, 0.05);
    const moving = move(dt);
    previous = now;
    if (live) time += dt;
    if (live || moving) requestFrame();

    const scale = devicePixelRatio * TIERS[quality.tier].scale;
    const limit = device.limits.maxTextureDimension2D;
    const pixels = size => Math.max(1, Math.min(limit, Math.round(size * scale)));
    const width = pixels(canvas.clientWidth);
    const height = pixels(canvas.clientHeight);
    const current = generation;
    const submitted = performance.now();
    draw({ width, height, time, seed, ...camera });
    pending++;
    await device.queue.onSubmittedWorkDone();
    const cost = performance.now() - submitted;
    pending--;
    if (stopped || generation !== current) return;

    controls.hidden = false;
    status.hidden = true;
    if (!live) window.beachReady = true;
    else if (interval > 0) measure(interval, cost);
  }

  document.addEventListener('visibilitychange', () => {
    cancelAnimationFrame(animation);
    animation = 0;
    calibration.length = 0;
    resetTiming();
    requestFrame();
  });
  window.addEventListener('resize', requestFrame);
  requestFrame();
}

start().catch(fail);
