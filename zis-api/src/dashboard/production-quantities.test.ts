import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ApiError } from '../http/api-error.js';
import { physicalUnits, summarizeProductionLines, type ProductionLine } from './production-quantities.js';
import { readProduction } from './postgres-production.js';
import type { SqlClient } from '../inventory/postgres-inventory.repository.js';

function line(overrides: Partial<ProductionLine> = {}): ProductionLine {
  return { orderId: 'order-1', sourceId: 'loose-1', productId: 'chocolate', productVariantId: null,
    productName: 'שוקולד', variantName: '', quantity: 2, multiplier: 4, hasOpenTask: false, ...overrides };
}

describe('physical production quantities', () => {
  it('combines 2×3 bundle units, 1×2 other bundle units, and 2×4 loose units into 16 without counting the parent', () => {
    const result = summarizeProductionLines([
      line(), line({ sourceId: 'bundle-1:chocolate', quantity: 3, multiplier: 2 }),
      line({ sourceId: 'bundle-2:chocolate', quantity: 2, multiplier: 1, hasOpenTask: true }),
    ]);
    assert.equal(result.length, 1);
    assert.equal(result[0].requiredUnits, 16);
    assert.equal(result[0].orderCount, 1);
    assert.equal(result[0].hasOpenTask, true);
  });

  it('groups by product/variant identity and uses saved names, counting each order once', () => {
    const result = summarizeProductionLines([
      line(), line({ orderId: 'order-2', productName: 'שם חדש', quantity: 1 }),
      line({ productId: 'other-product' }), line({ productVariantId: 'variant-a' }),
      line({ productVariantId: 'variant-b' }),
    ]);
    assert.equal(result.length, 4);
    const simple = result.find(item => item.productId === 'chocolate' && item.productVariantId === null)!;
    assert.equal(simple.requiredUnits, 12);
    assert.equal(simple.orderCount, 2);
    assert.equal(simple.productName, 'שוקולד');
    assert.equal(new Set(result.map(item => item.key)).size, 4);
  });

  it('keeps unidentified historical lines separate rather than merging by name', () => {
    const result = summarizeProductionLines([line({ productId: null }), line({ productId: null, sourceId: 'loose-2' })]);
    assert.equal(result.length, 2);
  });

  it('rejects missing, fractional, negative and unsafe quantities instead of showing a partial production count', () => {
    for (const multiplier of [null, 0, -1, 1.5, Number.MAX_SAFE_INTEGER])
      assert.throws(() => physicalUnits(2, multiplier), error => error instanceof ApiError && error.code === 'PRODUCTION_DATA_INVALID');
    for (const quantity of [0, -1, 1.5, NaN, Infinity]) assert.throws(() => physicalUnits(quantity, 1));
    assert.throws(() => summarizeProductionLines([line({ quantity: Number.MAX_SAFE_INTEGER, multiplier: 1 }), line()]));
    assert.deepEqual(summarizeProductionLines([]), []);
  });
});

describe('production read contract', () => {
  for (const present of [true, false]) it(`reads only eligible orders and ${present ? 'includes bundle components' : 'supports the pre-bundle schema'}`, async () => {
    const calls: Array<{ sql: string; values?: readonly unknown[] }> = [];
    const client: SqlClient = { query: async <Row extends Record<string, unknown>>(sql: string, values?: readonly unknown[]) => {
      calls.push({ sql, values });
      return { rows: (calls.length === 1 ? [{ present }] : [line()]) as unknown as Row[], rowCount: 1 };
    } };
    const result = await readProduction(client, '2026-11-29');
    const { sql, values } = calls[1];
    assert.deepEqual(values, ['2026-11-29']);
    assert.match(sql, /o\.payment_status = 'paid'/);
    assert.match(sql, /o\.status in \('ordered', 'in_preparation'\)/);
    assert.match(sql, /oi\.set_size_snapshot as multiplier/);
    assert.equal(sql.includes('join public.order_bundle_components'), present);
    if (present) {
      assert.match(sql, /c\.quantity_per_bundle, b\.quantity/);
      assert.match(sql, /join public.order_bundles b on b\.order_id = o\.order_id/);
    }
    assert.equal(result[0].requiredUnits, 8);
  });
});
