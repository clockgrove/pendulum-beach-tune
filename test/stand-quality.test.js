import assert from 'node:assert/strict';
import test from 'node:test';
import { createQuality, TIERS } from '../src/quality.js';

function drive(quality, frames, interval, cost) {
  for (let i = 0; i < frames; i++) quality.sample(interval, cost);
}

const at60 = 1000 / 60;
const at120 = 1000 / 120;

test('the same 60 fps holds high on a 60 Hz display and misses on a 120 Hz display', () => {
  const normal = createQuality({ refreshMs: at60 });
  const fast = createQuality({ refreshMs: at120 });
  drive(normal, 60, at60, 12);
  drive(fast, 60, at60, 12);
  assert.equal(normal.tier, 2);
  assert.equal(fast.tier, 1);
  drive(fast, 60, at60, 12);
  assert.equal(fast.tier, 0);
  drive(fast, 240, at120, 5);
  assert.equal(fast.tier, 1);
  drive(fast, 240, at120, 6);
  assert.equal(fast.tier, 2);
});

test('isolated stalls and intervals near the boundary do not change the tier', () => {
  const quality = createQuality({ refreshMs: at60 });
  quality.sample(400, 390);
  drive(quality, 29, at60, 12);
  assert.equal(quality.tier, 2);
  drive(quality, 30, 2 * at60, 23);
  assert.equal(quality.tier, 1);
  for (let i = 0; i < 20; i++) {
    drive(quality, 14, at60, 10);
    quality.sample(2 * at60, 19);
    assert.equal(quality.tier, 1);
  }
  drive(quality, 240, at60, 16);
  assert.equal(quality.tier, 1);
  drive(quality, 120, at60, 10);
  assert.equal(quality.tier, 2);
});

test('repeated long stalls count lost refreshes within a window', () => {
  const quality = createQuality({ refreshMs: at60 });
  for (let i = 0; i < 2; i++) {
    drive(quality, 14, at60, 14);
    quality.sample(250, 14);
  }
  assert.equal(quality.tier, 1);
});

test('a window boundary does not hide a second long stall', () => {
  const quality = createQuality({ refreshMs: at60 });
  drive(quality, 29, at60, 14);
  quality.sample(250, 14);
  assert.equal(quality.tier, 2);
  quality.sample(250, 14);
  drive(quality, 29, at60, 14);
  assert.equal(quality.tier, 1);
});

test('spaced stalls still cost refreshes across clean windows', () => {
  const quality = createQuality({ refreshMs: at60 });
  const changes = [];
  for (let frame = 1; frame <= 4320; frame++) {
    const tier = quality.tier;
    const stalled = tier === 2 && frame % 60 === 0;
    quality.sample(stalled ? 250 : at60, tier === 2 ? 14 : 9);
    if (quality.tier !== tier) changes.push(frame);
  }
  assert.deepEqual(changes, [120, 240, 360]);
  assert.equal(quality.tier, 1);
  drive(quality, 120, at60, 7);
  assert.equal(quality.tier, 2);
});

test('mixed refresh losses on High settle on Medium', () => {
  const quality = createQuality({ refreshMs: at60 });
  const changes = [];
  for (let frame = 1; frame <= 3600; frame++) {
    const tier = quality.tier;
    const phase = frame % 30;
    const interval = phase === 29 ? 50 : phase === 0 ? 2 * at60 : at60;
    if (tier === 2) quality.sample(interval, 14);
    else quality.sample(at60, 10);
    if (quality.tier !== tier) changes.push(frame);
  }
  assert.deepEqual(changes, [60, 180, 240]);
  assert.equal(quality.tier, 1);
});

test('widely separated hitches regain grace after enough on-time frames', () => {
  const quality = createQuality({ refreshMs: at60 });
  for (let i = 0; i < 3; i++) {
    drive(quality, 179, at60, 14);
    quality.sample(250, 14);
    assert.equal(quality.tier, 2);
  }
});

test('a sustained promotion can be repeated at the same cost after a temporary overload', () => {
  const quality = createQuality({ refreshMs: at60 });
  drive(quality, 30, 2 * at60, 21);
  assert.equal(quality.tier, 1);
  drive(quality, 120, at60, 10);
  assert.equal(quality.tier, 2);
  drive(quality, 3600, at60, 14);
  drive(quality, 30, 2 * at60, 21);
  assert.equal(quality.tier, 1);
  drive(quality, 120, at60, 10);
  assert.equal(quality.tier, 2);
});

test('a longer earlier run does not penalize a minute of steady High', () => {
  const quality = createQuality({ refreshMs: at60 });
  drive(quality, 10800, at60, 14);
  drive(quality, 30, 2 * at60, 21);
  assert.equal(quality.tier, 1);
  drive(quality, 120, at60, 10);
  assert.equal(quality.tier, 2);
  drive(quality, 3600, at60, 14);
  drive(quality, 2, 250, 14);
  drive(quality, 28, at60, 14);
  assert.equal(quality.tier, 1);
  drive(quality, 120, at60, 10);
  assert.equal(quality.tier, 2);
});

test('sustained High lets Low climb through Medium again at the original costs', () => {
  const quality = createQuality({ refreshMs: at60 });
  drive(quality, 60, 2 * at60, 21);
  assert.equal(quality.tier, 0);
  drive(quality, 120, at60, 7);
  drive(quality, 120, at60, 10);
  assert.equal(quality.tier, 2);
  drive(quality, 3600, at60, 14);
  drive(quality, 60, 2 * at60, 21);
  assert.equal(quality.tier, 0);
  drive(quality, 120, at60, 7);
  assert.equal(quality.tier, 1);
  drive(quality, 120, at60, 10);
  assert.equal(quality.tier, 2);
});

test('sustained Medium retains the penalty for a failed promotion to High', () => {
  const quality = createQuality({ refreshMs: at60 });
  drive(quality, 60, 2 * at60, 21);
  drive(quality, 120, at60, 7);
  drive(quality, 120, at60, 10);
  assert.equal(quality.tier, 2);
  drive(quality, 30, 2 * at60, 21);
  drive(quality, 1200, at60, 10);
  assert.equal(quality.tier, 1);
});

test('a failed promotion settles until the lower tier gets cheaper', () => {
  const quality = createQuality({ refreshMs: at60 });
  drive(quality, 30, 2 * at60, 21);
  drive(quality, 120, at60, 11);
  assert.equal(quality.tier, 2);
  drive(quality, 30, 2 * at60, 21);
  for (let frame = 0; frame < 1200; frame++) {
    quality.sample(at60, 10.8);
    assert.equal(quality.tier, 1);
  }
  drive(quality, 120, at60, 8);
  assert.equal(quality.tier, 2);
});

test('periodic misses after steady High windows settle on Medium until it gets cheaper', () => {
  const quality = createQuality({ refreshMs: at60 });
  const changes = [];
  for (let frame = 0; frame < 1620; frame++) {
    const tier = quality.tier;
    const phase = frame % 270;
    const missed = tier === 2 && phase >= 145 && phase < 150;
    quality.sample(missed ? 2 * at60 : at60, tier === 2 ? 14 : 9);
    if (quality.tier !== tier) changes.push(frame + 1);
  }
  assert.deepEqual(changes, [150, 270, 420]);
  assert.equal(quality.tier, 1);
  drive(quality, 120, at60, 7);
  assert.equal(quality.tier, 2);
});

test('long periodic overloads retain the failed promotion after ten steady seconds', () => {
  const quality = createQuality({ refreshMs: at60 });
  const changes = [];
  for (let frame = 0; frame < 4500; frame++) {
    const tier = quality.tier;
    const phase = frame % 750;
    const stalled = tier === 2 && phase >= 625 && phase < 630;
    quality.sample(stalled ? 250 : at60, tier === 2 ? 14 : 9);
    if (quality.tier !== tier) changes.push(frame + 1);
  }
  assert.deepEqual(changes, [630, 750, 1380]);
  assert.equal(quality.tier, 1);
  drive(quality, 120, at60, 7);
  assert.equal(quality.tier, 2);
});

test('alternating overload intervals settle on Medium until it gets cheaper', () => {
  const quality = createQuality({ refreshMs: at60 });
  const changes = [];
  let frame = 0;
  for (const good of [625, 775, 625, 775, 625, 775]) {
    for (let i = 0; i < good + 5 + 120; i++) {
      const tier = quality.tier;
      const stalled = tier === 2 && i >= good && i < good + 5;
      quality.sample(stalled ? 250 : at60, tier === 2 ? 14 : 9);
      frame++;
      if (quality.tier !== tier) changes.push(frame);
    }
  }
  assert.deepEqual(changes, [630, 750, 1530]);
  assert.equal(quality.tier, 1);
  drive(quality, 60, at60, 9); // Complete the current promotion window.
  drive(quality, 120, at60, 7);
  assert.equal(quality.tier, 2);
});

test('a longer intervening run does not erase a recurring High overload', () => {
  const quality = createQuality({ refreshMs: at60 });
  for (const good of [625, 1795, 625]) {
    assert.equal(quality.tier, 2);
    drive(quality, good, at60, 14);
    drive(quality, 5, 250, 14);
    assert.equal(quality.tier, 1);
    drive(quality, 120, at60, 9);
  }
  assert.equal(quality.tier, 1);
});

test('a manual tier holds until automatic selection starts with fresh timing', () => {
  const quality = createQuality({ refreshMs: at60 });
  drive(quality, 29, 2 * at60, 22);
  for (const [index, { name }] of TIERS.entries()) {
    quality.select(name);
    assert.equal(quality.mode, name);
    drive(quality, 120, 2 * at60, 22);
    assert.equal(quality.tier, index);
    drive(quality, 240, at60, 7);
    assert.equal(quality.tier, index);
  }
  quality.select('auto');
  assert.equal(quality.mode, 'auto');
  quality.sample(2 * at60, 22);
  assert.equal(quality.tier, 2);
  drive(quality, 29, 2 * at60, 22);
  assert.equal(quality.tier, 1);
});

test('software remains on the lowest tier even with headroom and manual requests', () => {
  const quality = createQuality({ software: true, refreshMs: at60 });
  quality.select('high');
  drive(quality, 600, at60, 4);
  assert.equal(quality.tier, 0);
  assert.equal(quality.mode, 'auto');
});
