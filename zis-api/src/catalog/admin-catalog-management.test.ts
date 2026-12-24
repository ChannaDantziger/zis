import assert from 'node:assert/strict';
import test from 'node:test';
import { createAdminCatalogController } from '../controllers/admin-catalog.controller.js';
import type { AdminUserResolution } from '../controllers/admin-inventory.controller.js';
import type { AdminCatalogService } from './admin-catalog.types.js';
import { createCatalogManagementRepository } from './postgres-catalog-management.repository.js';
import type { SqlClient } from '../inventory/postgres-inventory.repository.js';
const id = '00000000-0000-4000-8000-000000000001';
const version = '1791500400.123456';
const manager: AdminUserResolution = { status: 'authenticated', adminUserId: id, role: 'operations_manager' };
function fixture(identity = manager) {
  const calls: unknown[] = [];
  const service = { listProducts: async (...args: unknown[]) => { calls.push(args); return { data: [] }; }, updateProduct: async (...args: unknown[]) => { calls.push(args); return {}; }, updateVariant: async (...args: unknown[]) => { calls.push(args); return {}; } } as unknown as AdminCatalogService;
  const controller = createAdminCatalogController(service, async () => identity);
  const headers: Record<string, string> = {};
  const response = { json: (v: unknown) => v, setHeader: (name: string, value: string) => { headers[name] = value; } } as never;
  return { controller, response, calls, headers };
}
for (const identity of [{ status: 'unauthenticated' }, { status: 'forbidden' }, { status: 'authenticated', adminUserId: id }, { status: 'authenticated', adminUserId: id, role: 'delivery_driver' }] as AdminUserResolution[]) {
  test(`catalog rejects ${JSON.stringify(identity)} before data access`, async () => {
    const f = fixture(identity);
    await assert.rejects(() => f.controller.listProducts({ query: {} } as never, f.response));
    await assert.rejects(() => f.controller.updateProduct({} as never, f.response));
    await assert.rejects(() => f.controller.createImage({} as never, f.response));
    assert.deepEqual(f.calls, []);
  });
}
test('catalog pagination rejects repeated, fractional and unbounded values', async () => {
  const f = fixture();
  for (const page of [['1','2'], '0', '1.5', '100001', '9007199254740992']) await assert.rejects(() => f.controller.listProducts({ query: { page } } as never, f.response));
  await f.controller.listProducts({ query: { page: '2' } } as never, f.response);
  assert.deepEqual(f.calls, [[2]]); assert.equal(f.headers['Cache-Control'], 'no-store');
});

test('category filter is validated before catalog data access', async () => {
  const f = fixture();
  for (const categoryId of ['', 'not-a-uuid', [id, id]]) {
    await assert.rejects(() => f.controller.listProducts({ query: { categoryId } } as never, f.response));
  }
  assert.deepEqual(f.calls, []);
  await f.controller.listProducts({ query: { page: '2', categoryId: id } } as never, f.response);
  assert.deepEqual(f.calls, [[2, undefined, id]]);
});

test('category pagination applies the same scope to count and page in one consistent statement', async () => {
  const statements: Array<{ sql: string; values?: unknown[] }> = [];
  let released = false;
  const row = { total: '31', categories: [{ categoryId: id, name: 'Category', previewImages: [] }],
    data: [{ productId: id, categoryId: id }] };
  const client = { query: async (sql: string, values?: unknown[]) => {
    statements.push({ sql, values });
    return { rows: [row] };
  }, release: () => { released = true; } } as unknown as SqlClient;
  const result = await createCatalogManagementRepository(async () => client).listProducts(2, undefined, id);
  assert.equal(statements.length, 1);
  const { sql, values } = statements[0];
  assert.deepEqual(values, [25, 25, null, id]);
  assert.match(sql, /with count_row as/);
  assert.match(sql, /where not is_deleted and \(\$3::uuid is null or product_id=\$3\) and \(\$4::uuid is null or category_id=\$4\)/);
  assert.match(sql, /where not p\.is_deleted and \(\$3::uuid is null or p\.product_id=\$3\) and \(\$4::uuid is null or p\.category_id=\$4\)/);
  assert.match(sql, /limit \$1 offset \$2/);
  assert.match(sql, /jsonb_agg\(p\.product order by p\.display_order,p\.product_name,p\.product_id\)/);
  assert.match(sql, /jsonb_agg\(to_jsonb\(c\) order by c\."sortOrder",c\.name,c\."categoryId"\)/);
  assert.equal(result.totalItems, 31); assert.equal(result.page, 2);
  assert.deepEqual(result.data, row.data); assert.deepEqual(result.categories, row.categories);
  assert.equal(released, true);
});

test('empty catalog page retains total and categories; failed SELECT releases without transaction commands', async () => {
  for (const fails of [false, true]) {
    let calls = 0, released = false;
    const categories = [{ categoryId: id, name: 'Category', previewImages: [] }];
    const client = { query: async (_sql: string, values?: unknown[]) => {
      calls++;
      assert.deepEqual(values, [25, 100, id, null]);
      if (fails) throw new Error('fixture read failed');
      return { rows: [{ total: '3', categories, data: [] }] };
    }, release: () => { released = true; } } as unknown as SqlClient;
    const repo = createCatalogManagementRepository(async () => client);
    if (fails) await assert.rejects(repo.listProducts(5, id), /fixture read failed/);
    else assert.deepEqual(await repo.listProducts(5, id), { data: [], categories, page: 5, pageSize: 25, totalItems: 3 });
    assert.equal(calls, 1);
    assert.ok(released);
  }
});

test('variant edits cannot overwrite inventory or internal product code', async () => {
  const f = fixture();
  await f.controller.updateVariant({ params: { productVariantId: id }, body: { name: ' שוקולד ', pricePerUnit: '24.5', lowStockThresholdSets: 3, defaultProductionQuantitySets: 10, status: 'hidden', version, availableSets: 999, productCode: 'spoofed' } } as never, f.response);
  assert.deepEqual(f.calls, [[{ productVariantId: id, name: 'שוקולד', pricePerUnit: '24.50', lowStockThresholdSets: 3, defaultProductionQuantitySets: 10, status: 'hidden', version }, id]]);
});

test('a product with variant pricing can keep its null product price during a regular edit', async () => {
  const f = fixture();
  await f.controller.updateProduct({ params: { productId: id }, body: {
    categoryId: id, name: 'מארז טעמים', description: 'תיאור חדש', setSize: 4,
    pricePerUnit: null, availableItems: 0, displayOrder: 10, status: 'active', version,
  } } as never, f.response);
  const [input] = f.calls[0] as [{ pricePerUnit: string | null; name: string }];
  assert.equal(input.pricePerUnit, null); assert.equal(input.name, 'מארז טעמים');
});
function databaseFixture(currentVersion: string) {
  const statements: Array<{ sql: string; values?: unknown[] }> = [];
  let released = false;
  const client = { query: async (sql: string, values?: unknown[]) => { statements.push({ sql, values }); return { rows: sql.includes('for update') ? [{ version: currentVersion, price_per_item: '10.00' }] : [] }; }, release: () => { released = true; } } as unknown as SqlClient;
  return { repository: createCatalogManagementRepository(async () => client), statements, released: () => released };
}
const variantInput = { productVariantId: id, name: 'New', pricePerUnit: '25.00', lowStockThresholdSets: 3, defaultProductionQuantitySets: 10, status: 'active' as const, version };
test('stale catalog edit rolls back without updating or auditing', async () => {
  const f = databaseFixture('changed');
  await assert.rejects(() => f.repository.updateVariant(variantInput, id), (e: unknown) => (e as { statusCode: number }).statusCode === 409);
  assert.equal(f.statements.at(-1)?.sql, 'rollback');
  assert.equal(f.statements.some((s) => s.sql.startsWith('update') || s.sql.includes('admin_audit_log')), false);
  assert.equal(f.released(), true);
});
test('price update preserves inventory and commits its before value in the same Audit transaction', async () => {
  const f = databaseFixture(version);
  await f.repository.updateVariant(variantInput, id);
  const update = f.statements.find((s) => s.sql.startsWith('update'))!;
  assert.ok(update); assert.equal(update.sql.includes('available_sets'), false);
  const audit = f.statements.find((s) => s.sql.includes('admin_audit_log'))!;
  assert.equal((audit.values?.[4] as { price_per_item: string }).price_per_item, '10.00');
  assert.equal(f.statements.at(-1)?.sql, 'commit'); assert.equal(f.released(), true);
});

test('suspended inventory preserves the locked product quantity even if an older client sends another value', async () => {
  const statements: Array<{ sql: string; values?: unknown[] }> = [];
  const client = { query: async (sql: string, values?: unknown[]) => {
    statements.push({ sql, values });
    return { rows: sql.includes('for update') ? [{ version, category_id: id, available_items: 17 }] : [] };
  } } as unknown as SqlClient;
  const repository = createCatalogManagementRepository(async () => client, false);
  await repository.updateProduct({ productId: id, categoryId: id, name: 'שם חדש', description: null, setSize: 2,
    pricePerUnit: '25.00', availableItems: 999, displayOrder: 10, status: 'hidden', version }, id);
  assert.equal(statements.find(statement => statement.sql.startsWith('update public.products'))?.values?.[6], 17);
  assert.equal((statements.find(statement => statement.sql.includes('admin_audit_log'))?.values?.[5] as { availableItems: number }).availableItems, 17);
  assert.equal(statements.at(-1)?.sql, 'commit');
});
