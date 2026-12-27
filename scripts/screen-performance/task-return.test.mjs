import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { serve } from './server.mjs';

const { chromium } = createRequire(resolve(process.argv[2], 'playwright/package.json'))('playwright');

test('task list stays visible while revalidating, and actions wait for the latest status', async () => {
  const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
  const server = await serve(new Map(), 'admin', 'after');
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  let calls = 0, release;
  const gate = new Promise(resolve => { release = resolve; });
  try {
    await page.addInitScript(() => localStorage.setItem('zis_admin_access_token', 'fixture'));
    await page.route('**/api/admin/tasks?*', async route => {
      calls++;
      if (calls === 2) await gate;
      await route.continue();
    });
    await page.goto(server.origin + '/tasks');
    const done = page.getByRole('button', { name: 'בוצע', exact: true });
    await done.waitFor();
    await page.waitForFunction(() => !document.querySelector('[aria-label="בוצע"]:disabled'));
    await page.getByRole('link', { name: 'מוצרים וקטגוריות' }).click();
    await page.getByRole('link', { name: 'משימות', exact: true }).click();
    await done.waitFor();
    assert.equal(await done.isDisabled(), true);
    assert.equal(calls, 2);
    release();
    await page.waitForFunction(() => !document.querySelector('[aria-label="בוצע"]:disabled'));
    assert.equal(await done.isEnabled(), true);
    assert.deepEqual(server.misses.filter(value => value.includes('/api/')), []);
  } finally {
    release();
    await page.close();
    server.close();
    await browser.close();
  }
});
