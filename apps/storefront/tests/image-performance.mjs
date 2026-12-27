// Offline local build only. Intercept every network call and control arrival order.
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { getQaResponse } from './qa-fixtures.mjs';

const { chromium } = createRequire(resolve(process.argv[2], 'playwright/package.json'))('playwright');
const root = fileURLToPath(new URL('../dist', import.meta.url));
const origin = 'http://store-qa.test';
const types = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.png':'image/png', '.svg':'image/svg+xml' };
const browser = await chromium.launch({ headless:true, executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe' });
try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport:{ width, height:900 } });
    page.setDefaultTimeout(8000);
    const errors = [];
    const calls = [];
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname.startsWith('/api/')) {
        calls.push(url.pathname);
        if (url.pathname === '/api/bundle-preview') {
          await gate;
          return route.fulfill({ json: { bundles: [], products: [] } });
        }
        if (url.pathname === '/api/faq') return route.fulfill({ json: { items: [] } });
        const { status, body } = getQaResponse(url, 'open');
        if (url.pathname === '/api/catalog') {
          for (const item of body.data) item.primaryImage.thumbnailUrl = '/thumb.png';
        }
        return route.fulfill({ status, json: body });
      }
      const name = url.pathname === '/thumb.png' ? '/zis-logo-dark.png' : url.pathname;
      const path = resolve(root, extname(name) ? '.' + name : 'index.html');
      if (!path.startsWith(root + sep)) return route.abort();
      try { return await route.fulfill({ contentType:types[extname(path)], body:await readFile(path) }); }
      catch { return route.fulfill({ status:404, body:'' }); }
    });
    try {
      await page.goto(origin + '/', { waitUntil: 'domcontentloaded' });
      const first = page.locator('.product-card').first();
      await first.waitFor();
      assert.equal(await first.locator('img').first().getAttribute('src'), '/thumb.png');
      release();
      console.log({ width, catalogMs: Math.round(await page.evaluate(() => performance.now())), calls });
      assert.equal(calls.filter(path => path === '/api/catalog').length, 1);
      await first.click();
      await page.locator('[role="dialog"] img:visible').first().waitFor();
      assert.equal(await page.locator('[role="dialog"] img:visible').first().getAttribute('src'), '/zis-logo-dark.png');
      assert.match(page.url(), /products/);
      assert.deepEqual(errors, []);
    } catch (error) {
      console.log(calls, errors, (await page.locator('body').innerText()).slice(0,300));
      throw error;
    } finally { release(); await page.close(); }
  }
} finally { await browser.close(); }
