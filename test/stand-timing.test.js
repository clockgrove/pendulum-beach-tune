import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

const at120 = 1000 / 120;
const at60 = 1000 / 60;

async function beach(t, { search = '', software = false } = {}) {
  let next;
  let now = 0;
  let clock = 0;
  const pending = [];
  const draws = [];
  const device = {
    limits: { maxTextureDimension2D: 8192 },
    lost: new Promise(() => {}),
    queue: { onSubmittedWorkDone: () => new Promise(resolve => pending.push(resolve)) },
  };
  const canvas = {
    clientWidth: 800, clientHeight: 600,
    renderer: { device, software, draw: frame => draws.push(frame) },
  };
  const select = {};
  const elements = { canvas, '#quality': select };
  const document = Object.assign(new EventTarget(), {
    querySelector: id => elements[id] ??= {},
    getElementById: id => elements[id] ??= {},
  });
  const window = new EventTarget();
  const globals = {
    window, document, location: { search }, devicePixelRatio: 1,
    requestAnimationFrame(callback) {
      assert.equal(next, undefined);
      next = callback;
      return 1;
    },
    cancelAnimationFrame() { next = undefined; },
  };
  Object.assign(globalThis, globals);
  t.after(() => {
    for (const key of Object.keys(globals)) delete globalThis[key];
  });
  t.mock.method(performance, 'now', () => clock);
  const hook = registerHooks({
    resolve(specifier, context, resolve) {
      if (specifier !== './renderer.js') return resolve(specifier, context);
      return { shortCircuit: true, url: 'data:text/javascript,export const createRenderer = canvas => canvas.renderer' };
    },
  });
  try {
    await import(`../src/main.js?${encodeURIComponent(t.name)}`);
  } finally {
    hook.deregister();
  }

  return {
    draws, window, select,
    get tier() { return elements['#tier'].textContent; },
    choose(mode) {
      select.value = mode;
      select.onchange();
    },
    visible(value) {
      document.hidden = !value;
      document.dispatchEvent(new Event('visibilitychange'));
    },
    async tick(interval, count = 1, cost = 5) {
      for (let i = 0; i < count; i++) {
        clock = now += interval;
        if (!next) continue;
        const callback = next;
        next = undefined;
        callback(now);
        if (cost !== Infinity) {
          clock += cost;
          for (const complete of pending.splice(0)) complete();
          await Promise.resolve();
        }
      }
    },
  };
}

test('display changes from 120 to 60 Hz and back retarget automatic quality', async t => {
  const page = await beach(t);
  await page.tick(at120, 120);
  await page.tick(at60, 240);
  assert.equal(page.tier, 'High');
  assert.equal(page.window.beachReady, true);

  await page.tick(at120, 120);
  // A slower loaded cadence returns to 120 Hz whenever submissions pause.
  let paused = 0;
  let loaded = true;
  for (let i = 0; i < 300; i++) {
    const before = page.draws.length;
    await page.tick(loaded ? at60 : at120, 1, 12);
    loaded = before < page.draws.length;
    if (!loaded) paused++;
  }
  assert.equal(page.tier, 'Low');
  assert.ok(paused < 16);

  // Callback cadence stays the same, but the new display can now sustain it.
  await page.tick(at60, 240);
  assert.equal(page.tier, 'High');
});

test('display cadence ignores skipped submissions and isolated callback stalls', async t => {
  const page = await beach(t);
  await page.tick(at120, 120);
  const before = page.draws.length;
  await page.tick(450);
  await page.tick(at120, 90);
  assert.equal(page.tier, 'High');
  assert.equal(page.draws.length - before, 91);
  for (let i = 0; i < 100; i++) {
    await page.tick(at120, 2, Infinity);
    await page.tick(at120, 2);
  }
  assert.equal(page.tier, 'Low');
  page.visible(false);
  page.visible(true);
  await page.tick(at60, 240);
  assert.equal(page.tier, 'High');
});

test('display changes leave software on Low without calibration pauses', async t => {
  const page = await beach(t, { software: true });
  await page.tick(at120, 90);
  await page.tick(at60, 90);
  assert.equal(page.draws.length, 180);
  assert.equal(page.tier, 'Low');
  assert.equal(page.select.disabled, true);
});

test('display changes preserve manual selection until Auto resumes', async t => {
  const page = await beach(t);
  await page.tick(at120, 90);
  page.choose('medium');
  await page.tick(at60, 240);
  assert.equal(page.tier, 'Medium');
  assert.equal(page.select.value, 'medium');
  page.choose('auto');
  await page.tick(at60, 240);
  assert.equal(page.tier, 'High');
});

test('waves follow visible elapsed time through slow frames, stalls, pending draws and quality changes', async t => {
  const page = await beach(t);
  await page.tick(at60, 60);
  const first = page.draws.at(-1);
  page.window.onkeydown({ code: 'KeyW', preventDefault() {} });
  await page.tick(100, 4);
  assert.ok(Math.abs(page.draws.at(-1).z - first.z - 0.3) < 1e-9);
  await page.tick(750);
  page.choose('medium');
  await page.tick(100, 3, Infinity);
  await page.tick(100, 2);
  assert.ok(Math.abs(page.draws.at(-1).time - first.time - 1.65) < 1e-9);
  page.visible(false);
  await page.tick(3000);
  page.visible(true);
  await page.tick(100, 2);
  assert.ok(Math.abs(page.draws.at(-1).time - first.time - 1.75) < 1e-9);
});

test('waves stay frozen while the camera moves', async t => {
  const page = await beach(t, { search: '?t=4' });
  await page.tick(at120);
  page.window.onkeydown({ code: 'KeyW', preventDefault() {} });
  await page.tick(at60, 120);
  assert.ok(page.draws.at(-1).z > 0);
  assert.ok(page.draws.every(draw => draw.time === 4));
  assert.equal(page.tier, 'High');
});
