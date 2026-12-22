import { chromium } from 'playwright';

export async function openShorePage(t) {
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
  return page;
}
