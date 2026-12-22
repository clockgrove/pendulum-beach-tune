import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

test('the offshore camera stays interactive', async t => {
  const browser = await chromium.launch({
    args: [
      '--enable-unsafe-webgpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
      '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--disable-vulkan-surface',
    ],
  });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 360, height: 320 } });
  page.setDefaultTimeout(15000);
  await page.route('http://localhost/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path !== '/' && !/^\/src\/[\w.-]+\.(js|css)$/.test(path)) return route.abort();
    const file = path === '/' ? '/index.html' : path;
    return route.fulfill({ path: fileURLToPath(new URL('..' + file, import.meta.url)) });
  });

  async function open(query) {
    await page.goto('http://localhost/?view=sea' + query);
    await page.waitForFunction(() => window.beachReady);
  }

  await t.test('live playback shows quality and movement controls', async () => {
    await open('');
    const quality = page.getByLabel('Quality');
    assert.ok(await quality.isVisible());
    assert.ok(await quality.isDisabled(), 'software rendering stays at Low');
    assert.ok(await page.getByRole('button', { name: 'Walk forward' }).isVisible());
    assert.ok(await page.getByRole('button', { name: 'Crouch' }).isVisible());
  });

  await t.test('a frozen capture turns with drag and arrow keys', async () => {
    await open('&t=4');
    assert.ok(await page.locator('#controls').isHidden());
    const frozen = await page.screenshot();
    assert.ok(frozen.equals(await page.screenshot()), 'waves stay frozen');

    async function changed(before, action) {
      const deadline = Date.now() + 5000;
      do {
        const frame = await page.screenshot();
        if (!frame.equals(before)) return frame;
      } while (Date.now() < deadline);
      assert.fail('No visible change after ' + action);
    }

    await page.mouse.move(150, 150);
    await page.mouse.down();
    await page.mouse.move(185, 150);
    await page.mouse.up();
    const turned = await changed(frozen, 'horizontal drag');
    await page.keyboard.down('ArrowUp');
    await changed(turned, 'holding ArrowUp');
    await page.keyboard.up('ArrowUp');
  });
});
