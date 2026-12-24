// Synthetic API and static local admin build. No live catalog or database is accessed.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(resolve(process.argv[2], 'playwright/package.json'));
const { chromium } = require('playwright');
const root = process.argv[3] ? resolve(process.argv[3]) : resolve(fileURLToPath(new URL('../node_modules/.cache/catalog-lifecycle-browser/', import.meta.url)));
const target = 'http://catalog-lifecycle-qa.test';
const category = { categoryId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', name: 'קינוחים', status: 'active', sortOrder: 0 };
const product = { productId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', categoryId: category.categoryId, name: 'שוקולד', description: null,
  setSize: 1, pricePerUnit: '10.00', availableItems: 10, displayOrder: 0, status: 'active', version: '1', isVisible: true, visibilityReasons: [], images: [], variants: [] };
const bundles = ['fixed', 'preset'].map((compositionMode, i) => ({ bundleId: `${i ? 'd' : 'c'}`.repeat(8) + '-cccc-4ccc-8ccc-cccccccccccc',
  categoryId: category.categoryId, categoryActive: true, name: i ? 'מארז ברירת מחדל' : 'מארז קבוע', description: null, unitCount: 3, status: 'active',
  version: '1', compositionMode, defaultComponents: [{ productId: product.productId, quantity: 3 }], images: [], blockedComponentNames: [] }));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };

const browser = await chromium.launch({ headless: true, executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
try {
  for (const width of [1200, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
    await page.addInitScript(() => localStorage.setItem('zis_admin_access_token', 'qa-only-token'));
    let productDeleted = false, productRestored = false;
    const deletedBundles = new Set();
    const writes = [];
    const affected = bundles.map(({ bundleId, name, compositionMode }) => ({ bundleId, name, compositionMode }));
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== target) return route.abort();
      if (url.pathname.startsWith('/api/')) {
        const lifecycle = url.pathname.match(/^\/api\/admin\/catalog\/(product|bundle)\/([^/]+)\/(deletion-impact|delete|restore)$/);
        if (lifecycle) {
          const [, kind, id, action] = lifecycle;
          const item = kind === 'product' ? product : bundles.find(bundle => bundle.bundleId === id);
          if (action === 'deletion-impact') return route.fulfill({ json: { id, name: item.name, version: '1', affectedBundles: kind === 'product' ? affected : [] } });
          writes.push({ kind, id, action, body: route.request().postDataJSON() });
          if (action === 'delete') {
            if (kind === 'product') productDeleted = true;
            else deletedBundles.add(id);
            return route.fulfill({ json: { affectedBundles: kind === 'product' ? affected : [] } });
          }
          if (kind === 'product') { productDeleted = false; productRestored = true; }
          else deletedBundles.delete(id);
          return route.fulfill({ status: 204 });
        }
        const responses = {
          '/api/admin/products': { data: productDeleted ? [] : [productRestored ? { ...product, status: 'hidden', isVisible: false } : product], categories: [category], page: 1, pageSize: 25, totalItems: productDeleted ? 0 : 1 },
          '/api/admin/bundles': bundles.filter(bundle => !deletedBundles.has(bundle.bundleId)).map(bundle => ({ ...bundle, effectiveStatus: productDeleted || productRestored ? 'blocked' : bundle.status, blockedComponentNames: productDeleted || productRestored ? [product.name] : [] })),
          '/api/admin/catalog/deleted': [...(productDeleted ? [{ id: product.productId, kind: 'product', name: product.name, categoryName: category.name, version: '2' }] : []),
            ...bundles.filter(bundle => deletedBundles.has(bundle.bundleId)).map(bundle => ({ id: bundle.bundleId, kind: 'bundle', name: bundle.name, categoryName: category.name, version: '2' }))],
          '/api/admin/commerce/shell-settings': { inventoryEnabled:false, orderSupportConfigured:true }, '/api/admin/commerce/settings': { business: { inventoryEnabled: false }, shippingZones: [], shippingRules: [], closures: [] },
        };
        const response = responses[url.pathname];
        return route.fulfill({ status: response ? 200 : 404, json: response ?? { error: { code: 'NOT_FOUND' } } });
      }
      let file = resolve(root, '.' + decodeURIComponent(url.pathname));
      assert(file === root || file.startsWith(root + sep));
      if (!extname(file)) file = resolve(root, 'index.html');
      try { await route.fulfill({ contentType: types[extname(file)], body: await readFile(file) }); }
      catch { await route.fulfill({ status: 404, body: '' }); }
    });
    await page.goto(`${target}/catalog`);
    await page.getByRole('button', { name: /קינוחים/ }).click();
    const editProduct = page.getByRole('button', { name: 'עריכת מוצר', exact: true });
    await editProduct.hover();
    await page.getByRole('tooltip').filter({ hasText: 'עריכת מוצר' }).waitFor();
    await editProduct.click();
    await page.getByRole('button', { name: 'מחיקת מוצר', exact: true }).click();
    const deletion = page.getByRole('dialog', { name: 'מחיקת מוצר' });
    await deletion.getByText('המארזים הבאים ייחסמו לרכישה', { exact: true }).waitFor();
    await deletion.getByText(/מארז קבוע · הרכב קבוע/).waitFor();
    await deletion.getByText(/מארז ברירת מחדל · ברירת מחדל/).waitFor();
    assert.equal(writes.length, 0);
    await deletion.getByRole('button', { name: 'אישור מחיקה' }).click();
    await page.getByText('חסום לרכישה', { exact: true }).nth(1).waitFor();
    assert.equal(await page.getByRole('button', { name: 'עריכת מוצר', exact: true }).count(), 0);
    assert.deepEqual(writes[0].body.confirmedBundleIds, bundles.map(bundle => bundle.bundleId));
    await page.getByRole('button', { name: 'עריכת מארז', exact: true }).first().click();
    await page.getByRole('button', { name: 'מחיקת מארז', exact: true }).click();
    const bundleDeletion = page.getByRole('dialog', { name: 'מחיקת מארז' });
    await bundleDeletion.getByRole('button', { name: 'אישור מחיקה' }).click();
    await page.getByRole('button', { name: 'פריטים שנמחקו', exact: true }).click();
    const trash = page.getByRole('dialog', { name: 'פריטים שנמחקו' });
    await trash.getByText(product.name, { exact: true }).waitFor();
    await trash.getByText(bundles[0].name, { exact: true }).waitFor();
    await trash.getByLabel('חיפוש פריטים שנמחקו').fill(product.name);
    assert.equal(await trash.getByRole('button', { name: /^שחזור / }).count(), 1);
    page.once('dialog', dialog => dialog.accept());
    await trash.getByRole('button', { name: /^שחזור / }).click();
    await trash.getByText('אין פריטים מתאימים.', { exact: true }).waitFor();
    await trash.getByRole('button', { name: 'סגירה', exact: true }).click();
    await page.getByRole('button', { name: 'עריכת מוצר', exact: true }).waitFor();
    await page.getByText('חסום לרכישה', { exact: true }).waitFor();
    assert.equal(writes.length, 3);
    assert.equal(writes[2].action, 'restore');
    console.log(`Catalog lifecycle browser case ${width}px passed`);
    await page.close();
  }
} finally { await browser.close(); }
