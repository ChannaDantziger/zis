// Synthetic session, in-memory conversion and local fixtures only.
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import { loadSource } from './load-source.mjs';
import assert from 'node:assert/strict';
const [, , runtime, ...files] = process.argv;
const { chromium } = createRequire(resolve(runtime, 'playwright/package.json'))('playwright');
const moduleUrl = await loadSource('../src/features/catalog/product-thumbnail.ts', {
  '../../shared/api/http-client.js': 'data:text/javascript,export const request = () => { throw Error("network disabled") }',
  '../../stores/admin-session.store.js': 'data:text/javascript,export const adminSessionStore = {}',
});
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
try {
  for (const width of [1200, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 850 }, isMobile: width === 390 });
    for (const file of files) {
      const source = await readFile(file);
      const result = await page.evaluate(async ({ url, bytes }) => {
        const { createImageVariants } = await import(url);
        const file = new File([Uint8Array.from(atob(bytes), c => c.charCodeAt(0))], 'fixture.png', { type: 'image/png' });
        const start = performance.now();
        const pair = await createImageVariants(file);
        if (!pair) throw Error('Browser did not encode the pair');
        const sizes = [];
        for (const variant of [pair.web, pair.thumbnail]) {
          const bitmap = await createImageBitmap(variant);
          sizes.push([bitmap.width, bitmap.height, variant.size]);
          bitmap.close();
        }
        return { sizes, elapsedMs: Math.round(performance.now() - start) };
      }, { url: moduleUrl, bytes: source.toString('base64') });
      const [web, thumb] = result.sizes;
      assert.ok(Math.max(...web.slice(0,2)) <= 1600 && web[2] <= 400000);
      assert.ok(Math.max(...thumb.slice(0,2)) <= 480 && thumb[2] <= 80000);
      console.log({ width, original: source.length, ...result });
    }
    await page.close();
  }
} finally { await browser.close(); }
