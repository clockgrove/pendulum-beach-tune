import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import test from 'node:test';
import { chromium } from 'playwright';

async function serve(t) {
  const types = { html: 'text/html', css: 'text/css', js: 'text/javascript' };
  const server = createServer(async (request, response) => {
    const path = new URL(request.url, 'http://localhost').pathname;
    const match = /^\/pendulum-beach-tune\/(src\/[\w.-]+\.(?:js|css))?$/.exec(path);
    if (!match) return response.writeHead(404).end();
    const file = match[1] || 'index.html';
    try {
      const body = await readFile(new URL('../' + file, import.meta.url));
      response.setHeader('Content-Type', types[file.split('.').at(-1)]);
      response.end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  return `http://127.0.0.1:${server.address().port}/pendulum-beach-tune/`;
}

test('the WebGPU beach animates, reproduces a view and responds to input', async t => {
  const url = await serve(t);
  const browser = await chromium.launch({
    args: [
      '--enable-unsafe-webgpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
      '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--disable-vulkan-surface',
    ],
  });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 360, height: 320 }, hasTouch: true });
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error') errors.push(message.text());
  });

  // Exclude both panels so telemetry and button labels cannot count as motion.
  const scene = () => page.screenshot({ clip: { x: 0, y: 84, width: 360, height: 152 } });
  async function open(query) {
    await page.goto(url + query);
    await page.waitForFunction(() => window.beachReady);
    return scene();
  }
  async function changed(before, action) {
    const deadline = Date.now() + 5000;
    do {
      const frame = await scene();
      if (!frame.equals(before)) return frame;
    } while (Date.now() < deadline);
    assert.fail(`No visible change after ${action}`);
  }

  const live = await open('');
  assert.equal(await page.locator('#tier').innerText(), 'Low');
  assert.equal(await page.locator('#mode').innerText(), 'Auto');
  assert.equal(await page.getByLabel('Quality').isDisabled(), true);
  assert.match(await page.locator('#timing').innerText(), /\d+ fps .*\d+\.\d+ ms/);
  const canvas = await page.locator('canvas').evaluate(element => ({
    configured: Boolean(element.getContext('webgpu')?.getConfiguration()),
    width: element.width,
    height: element.height,
  }));
  assert.deepEqual(canvas, { configured: true, width: 180, height: 160 });
  await changed(live, 'waiting for the waves');

  const frozen = await open('?t=4&seed=7');
  assert.ok(frozen.equals(await scene()), 'a still view stays fixed');
  assert.ok(!frozen.equals(await open('?t=6&seed=7')), 'time changes the waves');
  assert.ok(!frozen.equals(await open('?t=4&seed=8')), 'the seed changes the scene');
  assert.ok(frozen.equals(await open('?t=4&seed=7')), 'the same URL reproduces the frame');

  await page.getByRole('button', { name: 'Crouch' }).click();
  const low = await changed(frozen, 'crouching');
  await page.getByRole('button', { name: 'Stand' }).tap();
  assert.ok(frozen.equals(await changed(low, 'standing')), 'standing restores eye height');
  await page.mouse.move(150, 150);
  await page.mouse.down();
  await page.mouse.move(185, 165);
  await page.mouse.up();
  const turned = await changed(frozen, 'dragging');
  await page.getByRole('button', { name: 'Walk forward' }).tap();
  const walked = await changed(turned, 'walking by touch');
  await page.keyboard.down('s');
  await changed(walked, 'walking by keyboard');
  await page.keyboard.up('s');
  assert.deepEqual(errors, []);
});
