import assert from 'node:assert/strict';
import test from 'node:test';
import request from 'supertest';
import { createApp } from '../app.js';
import type { SqlClient } from '../inventory/postgres-inventory.repository.js';
import type { AdminCatalogService } from './admin-catalog.types.js';
import { createCatalogLifecycleRepository } from './catalog-lifecycle.repository.js';
import { readBundleOrderContext } from '../commerce/bundle-order-context.js';
import { calculateBundleOrder } from '../commerce/bundle-calculation.js';
import { createBundlesRepository } from './bundles.repository.js';

const id = '00000000-0000-4000-8000-000000000001';
const fixed = '00000000-0000-4000-8000-000000000002';
const preset = '00000000-0000-4000-8000-000000000003';
const actor = '00000000-0000-4000-8000-000000000004';
const dependencies = [{ bundleId: fixed, name: 'קבוע', compositionMode: 'fixed' }, { bundleId: preset, name: 'ברירת מחדל', compositionMode: 'preset' }];

function fixture(deleted = false) {
  const calls: { sql: string; values?: readonly unknown[] }[] = [];
  const row = { id, name: 'שוקולד', version: '1', status: 'active', is_deleted: deleted };
  const client = { async query(sql: string, values?: readonly unknown[]) {
    calls.push({ sql, values });
    if (sql.startsWith('select *,') && sql.includes('where')) return { rows: [row] };
    if (sql.includes('from public.catalog_bundle_default_components d')) return { rows: dependencies };
    if (sql.startsWith('update public.')) return { rows: [{ ...row, is_deleted: !deleted }] };
    return { rows: [] };
  } } as unknown as SqlClient;
  return { calls, repository: createCatalogLifecycleRepository(async () => client) };
}

test('deletion impact lists both fixed and preset bundles and newly discovered dependencies require confirmation', async () => {
  const f = fixture();
  assert.deepEqual((await f.repository.deletionImpact('product', id)).affectedBundles, dependencies);
  await assert.rejects(f.repository.deleteCatalogItem('product', id, '1', [fixed], actor), { code: 'CATALOG_DEPENDENCIES_CHANGED' });
  assert.equal(f.calls.some(call => call.sql.startsWith('update public.')), false);
  assert.equal(f.calls.at(-1)?.sql, 'rollback');
  const result = await f.repository.deleteCatalogItem('product', id, '1', [fixed, preset], actor);
  assert.deepEqual(result.affectedBundles, dependencies);
  const write = f.calls.find(call => call.sql.startsWith('update public.products'))!;
  assert.match(write.sql, /is_deleted=true/);
  assert.doesNotMatch(write.sql, /available_items|order_items|product_images/);
  assert.equal(f.calls.some(call => call.sql.includes('insert into public.admin_audit_log')), true);
  assert.equal(f.calls.at(-1)?.sql, 'commit');
});

test('bundle deletion and restore preserve rows, require matching version and restore hidden', async () => {
  const f = fixture();
  await assert.rejects(f.repository.deleteCatalogItem('bundle', id, 'old', [], actor), { code: 'CATALOG_VERSION_CONFLICT' });
  await f.repository.deleteCatalogItem('bundle', id, '1', [], actor);
  assert.match(f.calls.find(call => call.sql.startsWith('update public.catalog_bundles'))!.sql, /is_deleted=true/);
  const restored = fixture(true);
  await restored.repository.restoreCatalogItem('bundle', id, '1', actor);
  assert.match(restored.calls.find(call => call.sql.startsWith('update public.catalog_bundles'))!.sql, /is_deleted=false,deleted_at=null,status='hidden'/);
  const restoredProduct = fixture(true);
  await restoredProduct.repository.restoreCatalogItem('product', id, '1', actor);
  const restoreProductSql = restoredProduct.calls.find(call => call.sql.startsWith('update public.products'))!.sql;
  assert.match(restoreProductSql, /is_deleted=false,status='hidden'/);
  assert.doesNotMatch(restoreProductSql, /deleted_at=null/);
  assert.equal(restored.calls.some(call => /^delete from public/.test(call.sql)), false);
  await restored.repository.listDeleted();
  assert.match(restored.calls.at(-1)!.sql, /where p\.is_deleted[\s\S]*where b\.is_deleted/);
});

test('a preset cannot be purchased with a substituted product if a default component was deleted concurrently', async () => {
  const otherProduct = 'active-product';
  const client = { async query(sql: string) {
    if (sql.includes('from public.catalog_bundles b')) return { rows: [{ bundle_id: preset, category_id: id, name: 'מארז', unit_count: 1,
      composition_mode: 'preset', default_components: [{ productId: fixed, quantity: 1 }] }] };
    if (sql.startsWith('select product_id,(is_deleted')) return { rows: [{ product_id: fixed, blocked: true }] };
    if (sql.includes('from public.products p')) return { rows: [{ product_id: otherProduct, category_id: id, name: 'זמין', price_per_item: '2.00', available_items: 5 }] };
    return { rows: [] };
  } } as unknown as SqlClient;
  const inputs = [{ bundleId: preset, quantity: 1, components: [{ productId: otherProduct, quantity: 1 }] }];
  const context = await readBundleOrderContext(client, inputs, []);
  assert.throws(() => calculateBundleOrder(inputs, context.bundles, context.products, []), { code: 'BUNDLE_UNAVAILABLE' });
});

test('the admin bundle list exposes an effective blocked status and keeps its publication choice', async () => {
  const client = { async query(sql: string) {
    assert.match(sql, /not b\.is_deleted/);
    return { rows: [{ bundle: { status: 'active', blockedComponentNames: ['שוקולד'] } }, { bundle: { status: 'hidden', blockedComponentNames: [] } }] };
  } } as unknown as SqlClient;
  const rows = await createBundlesRepository(async () => client).list(id);
  assert.deepEqual(rows.map(row => [row.status, row.effectiveStatus]), [['active', 'blocked'], ['hidden', 'hidden']]);
});

test('catalog lifecycle HTTP routes enforce manager authorization and confirmation input', async () => {
  const calls: unknown[][] = [];
  const service = { listDeleted: async () => [], deletionImpact: async () => ({ affectedBundles: dependencies }),
    deleteCatalogItem: async (...args: unknown[]) => { calls.push(args); return { affectedBundles: dependencies }; },
    restoreCatalogItem: async (...args: unknown[]) => { calls.push(args); } } as unknown as AdminCatalogService;
  const app = (role: 'delivery_driver' | 'operations_manager') => createApp({ adminCatalogService: service,
    resolveAdminUserId: async () => ({ status: 'authenticated', adminUserId: actor, role }) });
  const path = `/admin/catalog/product/${id}`;
  await request(app('delivery_driver')).get('/admin/catalog/deleted').expect(403);
  await request(app('delivery_driver')).post(`${path}/delete`).send({ version: '1', confirmedBundleIds: [] }).expect(403);
  const manager = app('operations_manager');
  await request(manager).get(`${path}/deletion-impact`).expect('Cache-Control', 'no-store').expect(200);
  await request(manager).post(`${path}/delete`).send({ version: '1' }).expect(400);
  await request(manager).post(`${path}/delete`).send({ version: '1', confirmedBundleIds: [fixed, preset] }).expect(200);
  await request(manager).post(`${path}/restore`).send({ version: '1' }).expect(204);
  assert.deepEqual(calls, [['product', id, '1', [fixed, preset], actor], ['product', id, '1', actor]]);
});
