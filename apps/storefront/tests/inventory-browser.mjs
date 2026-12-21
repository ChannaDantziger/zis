// Browser regression with a synthetic API and zero actual stock. No live service is accessed.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const runtimeModules = process.argv[2];
if (!runtimeModules) throw new Error('Supply the bundled Node package directory.');
const require = createRequire(resolve(runtimeModules, 'playwright/package.json'));
const { chromium } = require('playwright');
const dist = fileURLToPath(new URL('../node_modules/.cache/inventory-browser/', import.meta.url));
const adminDist = fileURLToPath(new URL('../../admin-mobile/node_modules/.cache/inventory-browser/', import.meta.url));
const target = 'http://inventory-qa.test';
const category = { categoryId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', slug: 'qa', name: 'קטגוריית בדיקה' };
const productId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const bundleId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const product = { productId, category, name: 'מוצר אפס מלאי', description: null,
  setSize: 2, pricePerUnit: '10.00', availableSets: 0, displayOrder: 0, primaryImage: null, gallery: [], variants: [] };
const bundle = { bundleId, categoryId: category.categoryId, categoryName: category.name, categorySlug: category.slug,
  name: 'מארז אפס מלאי', unitCount: 3, description: null, images: [] };
const bundles = { bundles: [bundle], products: [{ productId, categoryId: category.categoryId, name: product.name, pricePerUnit: product.pricePerUnit, availableItems: 0, image: null }] };
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };

async function fulfillStatic(route, url, directory) {
  const root = resolve(directory);
  let file = resolve(root, '.' + decodeURIComponent(url.pathname));
  assert(file === root || file.startsWith(root + sep));
  if (!extname(file)) file = resolve(root, 'index.html');
  try { await route.fulfill({ contentType: types[extname(file)], body: await readFile(file) }); }
  catch { await route.fulfill({ status: 404, body: '' }); }
}

const browser = await chromium.launch({ headless: true, executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
try {
  for (const inventoryEnabled of [false, true]) {
    const page = await browser.newPage({ viewport: { width: 1100, height: 900 }, reducedMotion: 'reduce' });
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== target) return route.abort();
      if (url.pathname.startsWith('/api/')) {
        const responses = {
          '/api/store-status': { inventoryEnabled, storeOpen: true, minimumProductSubtotal: '0.00', lockMessage: null, timezone: 'Asia/Jerusalem', dispatchTime: '14:00', sameDayCutoffTime: '10:00' },
          '/api/categories': { data: [category] },
          '/api/catalog': { data: [product], page: { page: 1, pageSize: 24, totalItems: 1, totalPages: 1 } },
          [`/api/catalog/${productId}`]: product,
          '/api/bundle-preview': bundles,
          '/api/event-gallery': { data: [] }, '/api/faq': { items: [] },
          '/api/shipping/zones': { data: [] }, '/api/delivery-dates': { timezone: 'Asia/Jerusalem', today: '2026-12-20', maxDate: '2026-12-27', availableDates: ['2026-12-21'] },
        };
        const response = responses[url.pathname];
        return route.fulfill({ status: response ? 200 : 404, json: response ?? { error: { code: 'NOT_FOUND' } } });
      }
      await fulfillStatic(route, url, dist);
    });
    const statusLoaded = page.waitForResponse(response => response.url().endsWith('/api/store-status'));
    await page.goto(target);
    await statusLoaded;
    const productCard = page.locator('.product-card').filter({ has: page.getByRole('heading', { name: product.name, exact: true }) });
    await productCard.waitFor();
    const add = productCard.getByRole('button', { name: 'הוסף להזמנה', exact: true });
    if (inventoryEnabled) {
      assert.equal(await add.isDisabled(), true);
      await page.getByRole('button', { name: 'להרכבת המארז' }).click();
      assert.equal(await page.getByLabel(`כמות ${product.name} במארז`, { exact: true }).isDisabled(), true);
    } else {
      await add.click({ timeout: 10000 });
      await page.getByRole('dialog', { name: 'המוצרים לאירוע שלך' }).waitFor();
      await page.keyboard.press('Escape');
      await page.getByRole('dialog').waitFor({ state: 'hidden' });
      await page.getByRole('button', { name: 'להרכבת המארז' }).click();
      await page.getByRole('button', { name: 'הוסף להזמנה', exact: true }).last().click();
      const drawer = page.getByRole('dialog', { name: 'המוצרים לאירוע שלך' });
      await drawer.getByText(bundle.name, { exact: true }).waitFor();
      await drawer.getByRole('link', { name: 'להשלמת ההזמנה' }).click();
      await page.getByRole('button', { name: 'לבחירת מועד אספקה' }).click({ timeout: 10000 });
      assert.equal(await page.getByText('מצטערים, המלאי אזל.', { exact: false }).count(), 0);
    }
    await page.close();
    console.log(`Browser zero-stock case: inventoryEnabled=${inventoryEnabled} passed`);
  }
  for (const inventoryEnabled of [false, true]) {
    const page = await browser.newPage({ viewport: { width: 1100, height: 900 }, reducedMotion: 'reduce' });
    await page.addInitScript(() => localStorage.setItem('zis_admin_access_token', 'synthetic-test-token'));
    const adminProduct = { productId, categoryId: category.categoryId, name: product.name, description: null, setSize: 2,
      pricePerUnit: '10.00', availableItems: 17, displayOrder: 10, status: 'active', version: '1', isVisible: true, visibilityReasons: [], images: [] };
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== target) return route.abort();
      if (url.pathname.startsWith('/api/')) {
        const responses = {
          '/api/admin/commerce/settings': { business: { inventoryEnabled }, shippingZones: [], shippingRules: [], closures: [] },
          '/api/admin/products': { data: [adminProduct], categories: [{ ...category, status: 'active', sortOrder: 0 }], page: 1, pageSize: 25, totalItems: 1 },
          '/api/admin/bundles': [],
        };
        const response = responses[url.pathname];
        return route.fulfill({ status: response ? 200 : 404, json: response ?? { error: { code: 'NOT_FOUND' } } });
      }
      await fulfillStatic(route, url, adminDist);
    });
    const settingsLoaded = page.waitForResponse(response => response.url().endsWith('/api/admin/commerce/settings'));
    await page.goto(`${target}/catalog`);
    await settingsLoaded;
    await page.getByRole('button', { name: /קטגוריית בדיקה/ }).click();
    await page.getByRole('button', { name: 'עריכת מוצר' }).waitFor();
    assert.equal(await page.getByRole('link', { name: 'מלאי', exact: true }).count(), inventoryEnabled ? 1 : 0);
    assert.equal(await page.getByText(/17 יחידות פיזיות/).count(), inventoryEnabled ? 1 : 0);
    await page.getByRole('button', { name: 'עריכת מוצר' }).click();
    await page.getByRole('heading', { name: 'פרטי המוצר', exact: true }).waitFor();
    assert.equal(await page.getByText('מלאי ביחידות פיזיות', { exact: false }).count(), inventoryEnabled ? 1 : 0);
    await page.goto(`${target}/inventory`);
    if (inventoryEnabled) await page.getByRole('heading', { name: 'מלאי מוצרים' }).waitFor();
    else await page.getByText('ניהול המלאי מושהה כרגע.', { exact: true }).waitFor();
    await page.close();
    console.log(`Admin browser inventory case: inventoryEnabled=${inventoryEnabled} passed`);
  }
} finally { await browser.close(); }
