import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

// Isolated Chrome and synthetic responses only; no deployed or live database access.
const modules = process.argv[2];
if (!modules) throw new Error('Supply the bundled Node package directory.');
const require = createRequire(resolve(modules, 'playwright/package.json'));
const { chromium } = require('playwright');
const root = resolve(fileURLToPath(new URL('../node_modules/.cache/home-performance-browser/', import.meta.url)));
const target = 'http://home-performance.test';
const types = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.svg':'image/svg+xml', '.png':'image/png' };
const browser = await chromium.launch({ headless:true, executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe' });
try {
  for (const slow of ['', '/api/admin/home/orders', '/api/admin/notifications/unread-count']) {
    const page = await browser.newPage({ viewport:{ width:390, height:844 } });
    const calls = [], events = [];
    await page.addInitScript(() => {
      localStorage.setItem('zis_admin_access_token', 'synthetic-only-token');
      sessionStorage.setItem('zis_performance', '1');
    });
    page.on('console', async message => {
      if (message.text().startsWith('[zis-performance]')) events.push(await message.args()[1].jsonValue());
    });
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== target) return route.abort();
      if (url.pathname.startsWith('/api/')) {
        const id = randomUUID();
        calls.push({ route:url.pathname.slice(4), id });
        await new Promise(r => setTimeout(r, url.pathname === slow ? 1500 : 100));
        const data = {
          '/api/admin/home/orders': { from:url.searchParams.get('from'), to:url.searchParams.get('to'), orders:[] },
          '/api/admin/home/tasks': [],
          '/api/admin/notifications/unread-count': { unreadCount:7 },
          '/api/admin/commerce/shell-settings': { inventoryEnabled:false, orderSupportConfigured:true }, '/api/admin/commerce/settings': { business:{ inventoryEnabled:false, orderSupportPhone:'000',
            orderSupportEmail:'test@example.invalid', orderSupportWhatsapp:null }, shippingZones:[], shippingRules:[], closures:[] },
        };
        return route.fulfill({ status:data[url.pathname] === undefined ? 404 : 200,
          headers:{ 'X-Request-Id':id }, json:data[url.pathname] ?? {} });
      }
      const file = resolve(root, extname(url.pathname) ? '.'+url.pathname : 'index.html');
      assert.ok(file.startsWith(root+sep));
      try { return route.fulfill({ contentType:types[extname(file)] ?? 'application/octet-stream', body:await readFile(file) }); }
      catch { return route.fulfill({ status:404, body:'' }); }
    });
    await page.goto(target+'/', { waitUntil:'domcontentloaded' });
    await page.locator('.home-metric').first().waitFor();
    await page.locator('#home-production').waitFor();
    await page.locator('#home-tasks').waitFor();
    for (let attempt=0; attempt<100 && events.length<9; attempt++) await page.waitForTimeout(50);
    const timing = events.filter(e => e.event === 'api');
    const panels = events.filter(e => e.event === 'home-panel-commit');
    assert.equal(calls.length,4);
    assert.ok(calls.some(c=>c.route==='/admin/notifications/unread-count'));
    assert.ok(!calls.some(c=>c.route==='/admin/dashboard'));
    assert.ok(calls.some(c=>c.route==='/admin/commerce/shell-settings'));
    assert.ok(!calls.some(c=>c.route==='/admin/commerce/settings'));
    assert.equal(timing.length,4);
    assert.equal(panels.length,5);
    assert.ok(timing.every(e=>calls.some(c=>c.route===e.route&&c.id===e.requestId)&&e.outcome==='success'&&e.headersMs>=0));
    assert.ok(events.every(e=>!JSON.stringify(e).includes('synthetic-only-token')));
    const panel = name => panels.find(e=>e.panel===name).elapsedMs;
    if(slow==='/api/admin/home/orders') assert.ok(panel('orders')-panel('tasks')>1000);
    if(slow==='/api/admin/notifications/unread-count') assert.ok(panel('notifications')-panel('orders')>1000);
    console.log(JSON.stringify({ scenario:slow||'baseline', api:timing, panels }));
    await page.close();
  }
} finally { await browser.close(); }