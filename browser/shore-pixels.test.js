import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';

test('standing and crouching views resolve sand, intertidal growth and widening shadows', async t => {
  const browser = await chromium.launch({
    args: [
      '--enable-unsafe-webgpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
      '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--disable-vulkan-surface',
    ],
  });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route('http://localhost/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/') return route.fulfill({ contentType: 'text/html', body: '<canvas></canvas>' });
    if (!/^\/src\/\w+\.js$/.test(path)) return route.abort();
    return route.fulfill({ path: '.' + path });
  });
  await page.goto('http://localhost/');
  const samples = await page.evaluate(async () => {
    const { createRenderer } = await import('/src/renderer.js');
    const canvas = document.querySelector('canvas');
    const { draw, device } = await createRenderer(canvas);

    function inland(width, height, z, pitch, heightMeters) {
      draw({ width, height, z, pitch, heightMeters, yaw: Math.PI / 2, time: 4, seed: 1 });
      const image = new OffscreenCanvas(width, height).getContext('2d');
      image.drawImage(canvas, 0, 0);
      const pixels = image.getImageData(0, 0, width, height).data;
      const green = (x, y) => pixels[4 * (y * width + x) + 1];
      function mean(x, y, w, h, read = green) {
        let sum = 0;
        for (let j = y; j < y + h; j++) {
          for (let i = x; i < x + w; i++) sum += read(i, j);
        }
        return sum / (w * h);
      }
      const contrast = (dx, dy) => (x, y) => Math.abs(green(x, y) - green(x + dx, y + dy));
      const matches = test => (x, y) => {
        const i = 4 * (y * width + x);
        return test(pixels[i], pixels[i + 1], pixels[i + 2]);
      };
      return { green, mean, contrast, matches };
    }

    try {
      // Cross the crests on dry sand, then resolve grains and a deposit at the water's edge.
      const dry = inland(360, 320, -4.45, -0.85, 1.6);
      const ripples = (dx, dy) => dry.mean(77, 15, 100, 69, dry.contrast(dx, dy));
      const beach = inland(320, 256, -5.12, -1.04, 0.25);
      const rock = inland(336, 448, 4.97, -0.08, 0.25);
      const shade = inland(560, 240, -9.4, -0.46, 1.6);

      // Follow the outer edge of the southern boulder's shadow. Normalise each
      // column to its own lit and shaded sand so a slanted hard edge stays sharp.
      function penumbra(left, top, bottom) {
        const { green, mean } = shade;
        return mean(left, top, 60, 1, x => {
          const light = green(x, top);
          const dark = green(x, bottom);
          if (light - dark < 25) return 0;
          const margin = (light - dark) * 0.18;
          let width = 0;
          for (let y = top; y <= bottom; y++) {
            const value = green(x, y);
            if (value > dark + margin && value < light - margin) width++;
          }
          return width;
        });
      }
      return {
        across: ripples(0, 5), along: ripples(5, 0), nextCrest: ripples(0, 10),
        grain: beach.mean(10, 152, 100, 65, beach.contrast(1, 0)),
        shell: beach.mean(118, 226, 32, 17),
        ribs: beach.mean(118, 226, 32, 17, beach.contrast(3, 0)),
        pebble: beach.mean(115, 86, 43, 20, beach.matches((r, g, b) => b > r + 6)),
        lee: beach.mean(170, 87, 5, 17), clear: beach.mean(176, 108, 26, 24),
        weed: rock.mean(190, 184, 65, 32, rock.matches((r, g, b) => g > r && g > b + 29)),
        rims: rock.mean(165, 220, 80, 33, rock.matches((r, g, b) => r > 140 && r > b + 18 && g > b + 9)),
        // Both patches are inside the cast shadow, just outside the stone's outline.
        contact: shade.mean(129, 112, 3, 7), open: shade.mean(138, 112, 3, 7),
        near: penumbra(135, 93, 105), far: penumbra(335, 80, 89),
      };
    } finally {
      device.destroy();
    }
  });

  const { across, along, nextCrest, grain, shell, ribs, pebble, lee, clear } = samples;
  const { weed, rims, contact, open, near, far } = samples;
  assert.ok(across > 15 && across > 1.6 * along && across > 1.3 * nextCrest,
    `wind ripple contrast across ${across}, along ${along}, next crest ${nextCrest}`);
  assert.ok(grain > 2, `adjacent grain contrast ${grain}`);
  assert.ok(shell > 150 && ribs > 20, `pale shell ${shell}, rib contrast ${ribs}`);
  assert.ok(pebble > 0.7 && clear > lee + 15, `blue pebble ${pebble}, shaded edge ${lee}, sand ${clear}`);
  assert.ok(weed > 0.1, `olive weed coverage ${weed}`);
  assert.ok(rims > 0.03, `bright barnacle rim coverage ${rims}`);
  assert.ok(open > contact + 9, `sand at rock foot ${contact}, open shade ${open}`);
  assert.ok(near > 0 && far > 0.6 && far > 1.5 * near, `mean edge widths ${near}, ${far}`);
});
