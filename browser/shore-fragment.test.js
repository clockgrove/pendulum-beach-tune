import assert from 'node:assert/strict';
import test from 'node:test';
import { openShorePage } from './shore-page.js';

test('a broken shell shades the sand behind it and exposes sand on its sunward side', async t => {
  const page = await openShorePage(t);
  const { shell, exposed, sand, shadow, clear } = await page.evaluate(async () => {
    const { createRenderer } = await import('/src/renderer.js');
    const canvas = document.querySelector('canvas');
    const { draw, device } = await createRenderer(canvas);
    try {
      // Look down at the fragment near (491, 1002) in the shells-pebbles study.
      const width = 128, height = 96;
      draw({
        width, height, x: 1.705912, z: 1.738879, heightMeters: 0.271876,
        yaw: 1.925114, pitch: -Math.PI / 2, scale: 0.089, time: 4, seed: 1,
      });
      const image = new OffscreenCanvas(width, height).getContext('2d');
      image.drawImage(canvas, 0, 0);
      const pixels = image.getImageData(0, 0, width, height).data;
      function green(x, y, w, h) {
        let sum = 0;
        for (let j = y; j < y + h; j++) {
          for (let i = x; i < x + w; i++) sum += pixels[4 * (j * width + i) + 1];
        }
        return sum / (w * h);
      }
      // Sunlight comes from the lower left. Compare each side to nearby sand.
      return {
        shell: green(44, 54, 20, 8),
        exposed: green(48, 70, 12, 5), sand: green(28, 68, 8, 8),
        shadow: green(78, 38, 8, 8), clear: green(92, 44, 6, 8),
      };
    } finally {
      device.destroy();
    }
  });

  assert.ok(shell > 180, `pale shell fragment ${shell}`);
  assert.ok(shadow < 0.75 * clear, `cast shadow ${shadow}, clear sand ${clear}`);
  assert.ok(exposed > 0.55 * sand, `sand below broken edge ${exposed}, nearby sand ${sand}`);
});
