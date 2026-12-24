// Synthetic API fixtures for the admin and storefront builds in node_modules/.cache/bundle-composition-browser.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(resolve(process.argv[2], 'playwright/package.json'));
const { chromium } = require('playwright');
const target = 'http://bundle-composition-qa.test';
const category = { categoryId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', slug: 'qa', name: 'קטגוריית ניסוי', status: 'active', sortOrder: 0 };
const products = ['שוקולד', 'וניל'].map((name, index) => ({ productId: `${index ? 'c' : 'b'}`.repeat(8) + '-bbbb-4bbb-8bbb-bbbbbbbbbbbb', name, categoryId: category.categoryId, category, description: null, setSize: 1, pricePerUnit: index ? '12.00' : '10.00', availableSets: 0, availableItems: 0, displayOrder: index, primaryImage: null, gallery: [], variants: [], status: 'active', version: '1', isVisible: true, visibilityReasons: [], images: [] }));
const components = products.map((product, i) => ({ productId: product.productId, quantity: i ? 1 : 2 }));
const bundles = ['fixed', 'preset'].map((compositionMode, i) => ({ bundleId: `${i ? 'e' : 'd'}`.repeat(8) + '-dddd-4ddd-8ddd-dddddddddddd', categoryId: category.categoryId, categoryName: category.name, categorySlug: category.slug, name: i ? 'מארז לבחירה' : 'מארז קבוע', unitCount: 3, description: null, images: [], status: 'draft', version: '1', compositionMode, defaultComponents: components, compositionReady: true }));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };

async function setupPage(browser, admin, responses, handle) {
  const page = await browser.newPage({ viewport: { width: 1100, height: 900 }, reducedMotion: 'reduce' });
  const root = resolve(fileURLToPath(new URL(admin ? '../../admin-mobile/node_modules/.cache/bundle-composition-browser/' : '../node_modules/.cache/bundle-composition-browser/', import.meta.url)));
  if (admin) await page.addInitScript(() => localStorage.setItem('zis_admin_access_token', 'qa-only-token'));
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== target) return route.abort();
    if (url.pathname.startsWith('/api/')) {
      if (handle && await handle(route, url)) return;
      const response = responses[url.pathname];
      return route.fulfill({ status: response ? 200 : 404, json: response ?? { error: { code: 'NOT_FOUND' } } });
    }
    let file = resolve(root, '.' + decodeURIComponent(url.pathname));
    assert(file === root || file.startsWith(root + sep));
    if (!extname(file)) file = resolve(root, 'index.html');
    try { await route.fulfill({ contentType: types[extname(file)], body: await readFile(file) }); }
    catch { await route.fulfill({ status: 404, body: '' }); }
  });
  await page.goto(target + (admin ? '/catalog' : '/'));
  return page;
}

const browser = await chromium.launch({ headless: true, executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
try {
  const storefront = await setupPage(browser, false, {
    '/api/store-status': { inventoryEnabled: false, storeOpen: true, minimumProductSubtotal: '0.00', lockMessage: null, timezone: 'Asia/Jerusalem' },
    '/api/categories': { data: [category] }, '/api/catalog': { data: products, page: { page: 1, pageSize: 24, totalItems: 2, totalPages: 1 } },
    '/api/bundle-preview': { bundles, products }, '/api/event-gallery': { data: [] }, '/api/faq': { items: [] },
  });
  await storefront.getByRole('button', { name: 'פרטי המארז', exact: true }).click();
  const modal = storefront.getByRole('dialog');
  await modal.getByText('שוקולד', { exact: true }).waitFor();
  assert.equal(await modal.getByLabel('כמות שוקולד במארז', { exact: true }).count(), 0);
  await modal.getByLabel('מספר מארזים זהים').fill('2');
  await modal.getByRole('button', { name: 'הוסף להזמנה', exact: true }).click();
  const cart = storefront.getByRole('dialog', { name: 'המוצרים לאירוע שלך' });
  await cart.getByText('מארז קבוע', { exact: true }).waitFor();
  assert.equal(await cart.getByRole('button', { name: 'לעריכת הרכב המארז' }).count(), 0);
  await storefront.keyboard.press('Escape');
  await cart.waitFor({ state: 'hidden' });
  await storefront.getByRole('button', { name: 'להרכבת המארז', exact: true }).click();
  const chocolate = modal.getByLabel('כמות שוקולד במארז', { exact: true });
  const vanilla = modal.getByLabel('כמות וניל במארז', { exact: true });
  assert.equal(await chocolate.inputValue(), '2');
  assert.equal(await vanilla.inputValue(), '1');
  await chocolate.fill('1');
  await vanilla.fill('2');
  await modal.getByRole('button', { name: 'הוסף להזמנה', exact: true }).click();
  await cart.getByText('מארז לבחירה', { exact: true }).waitFor();
  assert.equal(await cart.getByRole('button', { name: 'לעריכת הרכב המארז' }).count(), 1);
  console.log('Storefront fixed and editable preset browser cases passed');
  await storefront.close();

  const adminBundle = { ...bundles[0], compositionMode: 'automatic', defaultComponents: [] };
  const saved = [];
  const admin = await setupPage(browser, true, {
    '/api/admin/products': { data: products, categories: [category], page: 1, pageSize: 25, totalItems: 2 },
    '/api/admin/bundles': [adminBundle], '/api/admin/commerce/settings': { business: { inventoryEnabled: false }, shippingZones: [], shippingRules: [], closures: [] },
  }, async (route, url) => {
    if (url.pathname !== `/api/admin/bundles/${adminBundle.bundleId}` || route.request().method() !== 'PATCH') return false;
    const body = route.request().postDataJSON();
    saved.push(body);
    Object.assign(adminBundle, body, { version: '2' });
    await route.fulfill({ json: { bundleId: adminBundle.bundleId } });
    return true;
  });
  await admin.getByRole('button', { name: /קטגוריית ניסוי/ }).click();
  await admin.getByRole('button', { name: 'עריכת מארז', exact: true }).click();
  await admin.getByRole('textbox', { name: 'סוג הרכב' }).click();
  await admin.getByRole('option', { name: 'הרכב קבוע – ללא שינוי' }).click();
  await admin.getByRole('checkbox', { name: 'בחירת שוקולד' }).check();
  await admin.getByRole('checkbox', { name: 'בחירת וניל' }).check();
  await admin.getByLabel('כמות שוקולד במארז אחד').fill('2');
  const save = admin.getByRole('button', { name: 'שמירת שינויים', exact: true });
  const patched = admin.waitForResponse(response => response.request().method() === 'PATCH');
  await save.click();
  await patched;
  assert.equal(saved[0].compositionMode, 'fixed');
  assert.deepEqual(saved[0].defaultComponents.sort((a, b) => a.productId.localeCompare(b.productId)), components);
  console.log('Admin fixed composition browser save passed');
} finally { await browser.close(); }
