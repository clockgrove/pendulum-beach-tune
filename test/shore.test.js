import assert from 'node:assert/strict';
import test from 'node:test';
import { bedHeight, rocks, rockHeight } from '../src/shore.js';

test('the bed rises from submerged to dry sand along a curving waterline', () => {
  const crossings = [];
  for (let z = -20; z <= 30; z += 0.5) {
    let last = bedHeight(-5, z);
    assert.ok(last < -0.1);
    for (let x = -4.875; x <= 8; x += 0.125) {
      const height = bedHeight(x, z);
      assert.ok(height > last && height - last < 0.01);
      if (last < 0 && height >= 0) crossings.push(x);
      last = height;
    }
    assert.ok(last > 0.2);
  }
  assert.ok(Math.max(...crossings) - Math.min(...crossings) > 1);
});

test('water can locate every grounded stone, with the walk clear between groups', () => {
  let wash = false;
  let dry = false;
  for (const rock of rocks) {
    const { x, y, z, rx, ry, rz } = rock;
    const bed = bedHeight(x, z);
    const top = rockHeight(rock, x, z);
    assert.ok(y < bed && top > bed && top <= y + ry);
    assert.ok(Math.abs(x) > Math.max(rx, rz));
    assert.equal(rockHeight(rock, 0, z), null);
    wash ||= bed < 0 && top > 0;
    dry ||= bed > 0.07;
  }
  assert.ok(wash && dry);
});

test('a cut flank recedes inside the rotated bounding ellipse', () => {
  const rock = rocks[0];
  const { x, y, z, rz, angle } = rock;
  const dx = -0.85 * rz * Math.sin(angle);
  const dz = 0.85 * rz * Math.cos(angle);
  assert.equal(rockHeight(rock, x - dx, z - dz), null);
  const shoulder = rockHeight(rock, x + dx, z + dz);
  assert.ok(shoulder > y && shoulder < rockHeight(rock, x, z));
});
