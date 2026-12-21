import assert from 'node:assert/strict';
import test from 'node:test';
import request from 'supertest';
import { createApp } from '../app.js';
import type { SqlClient } from '../inventory/postgres-inventory.repository.js';
import type { AdminCatalogService } from './admin-catalog.types.js';
import type { BulkCatalogProduct } from './admin-catalog-management.types.js';
import { listBulkProducts, updateBulkProducts } from './bulk-catalog.repository.js';

const categoryId = '00000000-0000-4000-8000-000000000001';
const actor = '00000000-0000-4000-8000-000000000002';
const firstId = '00000000-0000-4000-8000-000000000003';
const secondId = '00000000-0000-4000-8000-000000000004';
const version = '1.123456';
const products: BulkCatalogProduct[] = [
  { productId: firstId, name: 'שוקולד', pricePerUnit: '10.00', description: 'שוקולד מריר', setSize: 6, status: 'active', version },
  { productId: secondId, name: 'וניל', pricePerUnit: '12.00', description: 'וניל', setSize: 4, status: 'hidden', version },
];

function database(options: { failSecond?: boolean; missing?: boolean; unpublishable?: boolean } = {}) {
  const calls: Array<{ sql: string; values: readonly unknown[] }> = [];
  const client = { async query(sql: string, values: readonly unknown[] = []) {
    calls.push({ sql, values });
    if (sql.startsWith('select name from public.categories')) return { rows: [{ name: 'קינוחים' }] };
    if (sql.includes('as valid')) return { rows: [{ valid: !options.unpublishable }] };
    if (sql.includes('from public.products p') && sql.startsWith('select')) {
      const selected = sql.includes('for update of p') ? products.filter(product => (values[1] as string[]).includes(product.productId)) : products;
      return { rows: options.missing ? selected.slice(0, 1) : selected };
    }
    if (sql.startsWith('update public.products p')) {
      if (options.failSecond && values[0] === secondId) throw new Error('write failed');
      const product = products.find(row => row.productId === values[0])!;
      const field = (column: string, fallback: unknown) => {
        const match = sql.match(new RegExp(`\\b${column}=\\$(\\d+)`));
        return match ? values[Number(match[1]) - 1] : fallback;
      };
      return { rows: [{ ...product, pricePerUnit: field('price_per_item', product.pricePerUnit), description: field('description', product.description),
        setSize: field('set_size', product.setSize), status: field('status', product.status), version: '2' }] };
    }
    return { rows: [] };
  }, release() {} } as unknown as SqlClient;
  return { calls, factory: async () => client };
}

test('bulk category reads every simple, undeleted product in the selected category', async () => {
  const f = database();
  const result = await listBulkProducts(f.factory, categoryId);
  assert.equal(result.products.length, 2);
  const selection = f.calls.find(call => call.sql.includes('from public.products p'))!;
  assert.deepEqual(selection.values, [categoryId]);
  assert.match(selection.sql, /not p\.is_deleted/);
  assert.match(selection.sql, /not exists\(select 1 from public\.product_variants/);
  assert.doesNotMatch(selection.sql, /limit|offset/i);
});

test('bulk settings update archive state and units per set, and validate publication before any write', async () => {
  const f = database();
  const updates = [{ productId: firstId, version, status: 'archived' as const, setSize: 8 },
    { productId: secondId, version, status: 'active' as const, pricePerUnit: '11.00', setSize: 8 }];
  const result = await updateBulkProducts(f.factory, categoryId, updates, actor);
  assert.deepEqual(result.products.map(row => [row.status, row.setSize]), [['archived', 8], ['active', 8]]);
  const writes = f.calls.filter(call => call.sql.startsWith('update public.products'));
  assert.ok(writes.every(call => /archived_at=case/.test(call.sql) && !call.sql.includes('available_items')));
  assert.deepEqual(f.calls.find(call => call.sql.includes('as valid'))?.values, [secondId, '11.00']);
  const invalid = database({ unpublishable: true });
  await assert.rejects(updateBulkProducts(invalid.factory, categoryId, updates, actor), { statusCode: 422 });
  assert.equal(invalid.calls.some(call => call.sql.startsWith('update public.products')), false);
  assert.equal(invalid.calls.at(-1)?.sql, 'rollback');
});

test('bulk save locks the complete batch and writes only changed price/description with per-product audit', async () => {
  const f = database();
  const result = await updateBulkProducts(f.factory, categoryId, [
    { productId: firstId, version, pricePerUnit: '15.00' },
    { productId: secondId, version, description: 'בסיס משותף\n\nוניל' },
  ], actor);
  assert.equal(result.updated, 2);
  assert.deepEqual(result.products.map(row => [row.pricePerUnit, row.description]), [['15.00', 'שוקולד מריר'], ['12.00', 'בסיס משותף\n\nוניל']]);
  const lock = f.calls.find(call => call.sql.includes('for update of p'))!;
  assert.deepEqual(lock.values, [categoryId, [firstId, secondId]]);
  const writes = f.calls.filter(call => call.sql.startsWith('update public.products'));
  assert.match(writes[0].sql, /set price_per_item=\$2::numeric,updated_at/);
  assert.match(writes[1].sql, /set description=\$2::text,updated_at/);
  assert.ok(writes.every(call => !call.sql.includes('available_items') && !call.sql.includes('set_size=')));
  assert.equal(f.calls.filter(call => call.sql.includes('insert into public.admin_audit_log')).length, 2);
  assert.equal(f.calls.at(-1)?.sql, 'commit');
});

test('a stale or missing product rejects the complete batch before writes', async () => {
  for (const options of [{ missing: true }, {}]) {
    const f = database(options);
    await assert.rejects(updateBulkProducts(f.factory, categoryId, [
      { productId: firstId, version, pricePerUnit: '15.00' },
      { productId: secondId, version: '0', description: 'חדש' },
    ], actor), { statusCode: 409 });
    assert.equal(f.calls.some(call => call.sql.startsWith('update public.products')), false);
    assert.equal(f.calls.at(-1)?.sql, 'rollback');
  }
});

test('a lost response can be safely retried when all requested values already match; failures roll back', async () => {
  const retry = database();
  assert.equal((await updateBulkProducts(retry.factory, categoryId, [{ productId: firstId, version: '0', pricePerUnit: '10.00' }], actor)).updated, 0);
  assert.equal(retry.calls.some(call => call.sql.includes('insert into public.admin_audit_log')), false);
  const f = database({ failSecond: true });
  await assert.rejects(updateBulkProducts(f.factory, categoryId, [
    { productId: firstId, version, pricePerUnit: '15.00' }, { productId: secondId, version, pricePerUnit: '15.00' },
  ], actor));
  assert.equal(f.calls.at(-1)?.sql, 'rollback');
  assert.equal(f.calls.some(call => call.sql === 'commit'), false);
});

test('bulk HTTP endpoints require a manager and accept only scoped catalog changes', async () => {
  const calls: unknown[][] = [];
  const service = { listBulkProducts: async (...args: unknown[]) => { calls.push(args); return { products }; },
    updateBulkProducts: async (...args: unknown[]) => { calls.push(args); return { products, updated: 1 }; } } as unknown as AdminCatalogService;
  const app = (role: 'delivery_driver' | 'operations_manager') => createApp({ adminCatalogService: service,
    resolveAdminUserId: async () => ({ status: 'authenticated', adminUserId: actor, role }) });
  const path = `/admin/categories/${categoryId}/products/bulk`;
  const update = { productId: firstId, version, pricePerUnit: '14.5', description: 'טעם אישי', setSize: 8, status: 'hidden' };
  await request(app('delivery_driver')).get(path).expect(403);
  await request(app('delivery_driver')).patch(path).send({ updates: [update] }).expect(403);
  const admin = app('operations_manager');
  await request(admin).get(path).expect('Cache-Control', 'no-store').expect(200);
  for (const bad of [[update, update], [{ ...update, availableItems: 100 }], [{ ...update, pricePerUnit: '-1' }], [{ ...update, setSize: 0 }], [{ ...update, setSize: 1.5 }], [{ ...update, setSize: 2147483648 }], [{ ...update, status: 'deleted' }], [{ productId: firstId, version }], []]) {
    await request(admin).patch(path).send({ updates: bad }).expect(400);
  }
  await request(admin).patch(path).send({ updates: [update] }).expect('Cache-Control', 'no-store').expect(200);
  assert.deepEqual(calls, [[categoryId], [categoryId, [{ ...update, pricePerUnit: '14.50' }], actor]]);
});
