import assert from 'node:assert/strict';
import test from 'node:test';
import { loadSource } from './load-source.mjs';

const requestUrl = `data:text/javascript;base64,${Buffer.from('export const request = (...args) => globalThis.bulkCatalogRequest(...args);').toString('base64')}`;
const moduleUrl = await loadSource('../src/features/catalog/bulk-catalog.store.ts', {
  mobx: import.meta.resolve('mobx'), '../../shared/api/http-client.js': requestUrl,
});
const { BulkCatalogStore } = await import(moduleUrl);
const products = [
  { productId: 'a', name: 'שוקולד', setSize: 6, pricePerUnit: '10.00', status: 'active', description: 'שוקולד מריר', version: '1' },
  { productId: 'b', name: 'וניל', setSize: 4, pricePerUnit: '12.00', status: 'hidden', description: 'קרם וניל', version: '2' },
];
async function fixture() {
  const store = new BulkCatalogStore('category');
  const calls = [];
  globalThis.bulkCatalogRequest = async (path, options) => {
    calls.push({ path, options });
    if (!options) return { categoryId: 'category', products };
    const updates = JSON.parse(options.body).updates;
    return { products: updates.map(update => ({ ...products.find(row => row.productId === update.productId), ...update, version: '3' })), updated: updates.length };
  };
  await store.load();
  return { store, calls };
}

test('selected products receive a common price and base; individual details and other rows stay editable', async () => {
  const { store, calls } = await fixture();
  store.toggleProduct('b', false);
  store.setSharedPrice('14.5'); store.applyPrice();
  store.setSharedDescription('קינוח אישי'); store.applyDescription();
  store.setDescription(store.rows[0], 'קינוח אישי\n\nשוקולד מריר וצבע חום');
  assert.equal(calls.length, 1);
  assert.equal(store.rows[1].pricePerUnit, '12.00');
  assert.equal(store.rows[1].description, 'קרם וניל');
  assert.deepEqual(store.updates, [{ productId: 'a', version: '1', pricePerUnit: '14.50', description: 'קינוח אישי\n\nשוקולד מריר וצבע חום' }]);
  assert.equal(await store.save(), true);
  assert.equal(store.hasChanges, false);
  assert.equal(store.rows[0].version, '3');
  assert.equal(calls[1].path, '/admin/categories/category/products/bulk');
});

test('common base replacement preserves flavor details and refuses a partially matching batch', async () => {
  const { store } = await fixture();
  store.setSharedDescription('בסיס קודם'); store.applyDescription(); store.applyDescription();
  assert.equal(store.rows[0].description, 'בסיס קודם\n\nשוקולד מריר');
  store.setDescriptionMode('replaceBase'); store.setPreviousBase('בסיס קודם'); store.setSharedDescription('בסיס חדש'); store.applyDescription();
  assert.deepEqual(store.rows.map(row => row.description), ['בסיס חדש\n\nשוקולד מריר', 'בסיס חדש\n\nקרם וניל']);
  store.setPreviousBase('לא מתאים'); store.setSharedDescription('שינוי'); store.applyDescription();
  assert.match(store.actionError, /אינו מופיע/);
  assert.deepEqual(store.rows.map(row => row.description), ['בסיס חדש\n\nשוקולד מריר', 'בסיס חדש\n\nקרם וניל']);
});

test('invalid prices prevent saving and failed requests retain the full draft', async () => {
  const { store } = await fixture();
  store.setPrice(store.rows[0], '');
  assert.equal(store.canSave, false);
  store.setPrice(store.rows[0], '13.00');
  globalThis.bulkCatalogRequest = async () => { throw new Error('conflict'); };
  assert.equal(await store.save(), false);
  assert.equal(store.rows[0].pricePerUnit, '13.00');
  assert.equal(store.hasChanges, true);
  assert.match(store.error, /conflict/);
});

test('selected products receive publication status and set size with individual overrides', async () => {
  const { store, calls } = await fixture();
  store.setSharedStatus('hidden'); store.applyStatus();
  store.setSharedSetSize(8); store.applySetSize();
  store.setSetSize(store.rows[1], 0);
  assert.equal(store.canSave, false);
  store.setSetSize(store.rows[1], 10);
  store.setStatus(store.rows[1], 'draft');
  assert.deepEqual(store.updates, [{ productId: 'a', version: '1', setSize: 8, status: 'hidden' }, { productId: 'b', version: '2', setSize: 10, status: 'draft' }]);
  assert.equal(await store.save(), true);
  assert.deepEqual(JSON.parse(calls[1].options.body).updates.map(row => [row.status, row.setSize]), [['hidden', 8], ['draft', 10]]);
  assert.equal(store.hasChanges, false);
});
