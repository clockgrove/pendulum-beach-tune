import { createRenderer } from './renderer.js';
import { TIERS, createQuality } from './quality.js';
import { seaPose } from './sea.js';

const canvas = document.querySelector('canvas');
const controls = document.querySelector('#controls');
const status = document.querySelector('[role=status]');
const select = document.querySelector('#quality');
const tier = document.querySelector('#tier');
const mode = document.querySelector('#mode');
const timing = document.querySelector('#timing');
const crouch = document.querySelector('#crouch');
const params = new URLSearchParams(location.search);

function parameter(name, fallback) {
  const value = params.get(name);
  return value?.trim() && Number.isFinite(Number(value)) ? Number(value) : fallback;
}

const frozenTime = parameter('t', null);
const seed = parameter('seed', 1);
const wind = Math.max(0, Math.min(24, parameter('wind', 7)));
const direction = parameter('direction', -55) % 360;
const seaView = params.get('view') === 'sea';
const camera = {
  ...(seaView ? seaPose : { yaw: 0, pitch: -0.075 }),
  z: 0, heightMeters: 1.6,
};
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
  const windowSize = 12;
  const gaps = [];
  let lastCallback;
  let refreshMs;
  let probeMs = 0;
  let checkedMs = 0;
  let retryWithHeadroom = false;
  let cheapFrames = 0;
  let quality;
  let animation = 0;
  let pending = 0;
  let stopped = false;
  let generation = 0;
  let lastDraw;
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
    lastDraw = undefined;
    elapsed = frames = cheapFrames = 0;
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
    gaps.length = probeMs = checkedMs = 0;
    quality.select(select.value);
    showQuality();
    requestFrame();
  };

  function measure(interval, cost) {
    if (cost >= 0.9 * refreshMs) cheapFrames = 0;
    else if (cheapFrames < windowSize) cheapFrames++;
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

  function setRefresh(ms) {
    refreshMs = ms;
    checkedMs = 0;
    quality = createQuality({ software, refreshMs });
    showQuality();
  }

  function close(a, b) {
    return Math.abs(a - b) < b * 0.06;
  }

  function calibrating(gap) {
    if (!live || software || (quality && quality.mode !== 'auto')) return false;

    if (gap > 0) gaps.push(gap);
    if (gaps.length < (probeMs ? 5 : windowSize)) return !quality || probeMs > 0;

    const ms = gaps.sort((a, b) => a - b)[Math.floor(gaps.length / 2)];
    const stable = gaps.filter(gap => close(gap, ms)).length >= gaps.length * 0.75;
    gaps.length = 0;
    if (!quality) {
      setRefresh(ms);
    } else if (probeMs) {
      if (!pending && stable && close(ms, probeMs) && !close(ms, refreshMs)) setRefresh(ms);
      probeMs = 0;
    } else if (stable) {
      if (close(ms, refreshMs)) checkedMs = 0;
      else if (ms < refreshMs) setRefresh(ms);
      else if (!close(ms, checkedMs) || (retryWithHeadroom && cheapFrames === windowSize)) {
        // Confirm a slowdown without submissions. Retry once if the GPU load subsides.
        retryWithHeadroom = cheapFrames < windowSize;
        checkedMs = probeMs = ms;
        generation++;
        lastDraw = undefined;
        return true;
      }
    }
    return false;
  }

  async function frame(now) {
    animation = 0;
    const gap = now - (lastCallback ?? now);
    lastCallback = now;
    if (live) time += gap / 1000;
    const moving = move(Math.min(gap / 1000, 0.05));
    if (calibrating(gap) || pending >= 2) {
      requestFrame();
      return;
    }
    const interval = now - (lastDraw ?? now);
    lastDraw = now;
    if (live || moving) requestFrame();

    const scale = devicePixelRatio * TIERS[quality.tier].scale;
    const limit = device.limits.maxTextureDimension2D;
    const pixels = size => Math.max(1, Math.min(limit, Math.round(size * scale)));
    const width = pixels(canvas.clientWidth);
    const height = pixels(canvas.clientHeight);
    const current = generation;
    const submitted = performance.now();
    draw({ width, height, time, seed, wind, direction, seaView, ...camera });
    pending++;
    await device.queue.onSubmittedWorkDone();
    const cost = performance.now() - submitted;
    pending--;
    if (stopped || generation !== current) return;

    controls.hidden = seaView && !live;
    status.hidden = true;
    if (!live) window.beachReady = true;
    else if (interval > 0) measure(interval, cost);
  }

  document.addEventListener('visibilitychange', () => {
    cancelAnimationFrame(animation);
    animation = 0;
    lastCallback = undefined;
    gaps.length = probeMs = checkedMs = 0;
    resetTiming();
    requestFrame();
  });
  window.addEventListener('resize', requestFrame);
  if (!live || software) setRefresh(1000 / 60);
  requestFrame();
}

start().catch(fail);
