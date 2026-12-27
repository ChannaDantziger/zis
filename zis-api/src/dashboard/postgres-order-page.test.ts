import assert from 'node:assert/strict';
import test from 'node:test';
import { readOrderPage } from './postgres-order-page.js';
import type { SqlClient } from '../inventory/postgres-inventory.repository.js';

const query = { deliveryDate: '2026-10-09', status: 'packed', location: "x' OR 1=1 --", productVariantId: '00000000-0000-4000-8000-000000000001', sortBy: 'total', sortDirection: 'desc', page: 3, pageSize: 24 } as const;

test('order page retains total and daily variant choices even when requested page is empty', async () => {
  const calls: Array<{ sql: string; values?: readonly unknown[] }> = [];
  let released = false;
  const client = { query: async (sql: string, values?: readonly unknown[]) => {
    calls.push({ sql, values: values ? [...values] : undefined });
    if (sql.startsWith('select count')) return { rows: [{ count: 25 }] };
    if (sql.includes('as label')) return { rows: [{ value: query.productVariantId, label: 'Product · Variant' }] };
    return { rows: [] };
  }, release: () => { released = true; } } as unknown as SqlClient;
  const result = await readOrderPage(async () => client, query);
  assert.deepEqual(result.page, { page: 3, pageSize: 24, totalItems: 25, totalPages: 2 });
  assert.equal(result.data.length, 0);
  assert.equal(result.variants.length, 1);
  assert.equal(calls[0].sql, 'begin isolation level repeatable read read only');
  assert.equal(calls.at(-1)?.sql, 'commit');
  const countCall = calls.find(call => call.sql.startsWith('select count'))!;
  const listCall = calls.find(call => call.sql.includes('as "itemSummary"'))!;
  const variantsCall = calls.find(call => call.sql.includes('as label'))!;
  assert.deepEqual(countCall.values, [query.deliveryDate, query.status, query.productVariantId, `%${query.location}%`]);
  assert.deepEqual(listCall.values, [...countCall.values!, 24, 48]);
  assert.equal(listCall.sql.includes(query.location), false);
  assert.deepEqual(variantsCall.values, [query.deliveryDate]);
  assert.equal(released, true);
});

test('order page includes bundle-only orders when bundle tables exist', async () => {
  const calls: string[] = [];
  const client = { query: async (sql: string) => {
    calls.push(sql);
    if (sql.includes('to_regclass')) return { rows: [{ present: true }] };
    if (sql.startsWith('select count')) return { rows: [{ count: 1 }] };
    return { rows: [] };
  }, release() {} } as unknown as SqlClient;
  await readOrderPage(async () => client, query);
  assert.match(calls.find(sql => sql.startsWith('select count'))!, /or exists \(select 1 from public.order_bundles/);
  assert.match(calls.find(sql => sql.includes('as "itemSummary"'))!, /left join public.order_items/);
});

test('failed paginated order read rolls back and releases its client', async () => {
  const calls: string[] = [];
  let released = false;
  const client = { query: async (sql: string) => {
    calls.push(sql);
    if (sql.startsWith('select count')) throw new Error('fixture failure');
    return { rows: [] };
  }, release: () => { released = true; } } as unknown as SqlClient;
  await assert.rejects(readOrderPage(async () => client, query), /fixture failure/);
  assert.equal(calls.at(-1), 'rollback');
  assert.equal(calls.includes('commit'), false);
  assert.equal(released, true);
});

test('tab counts and filtered total share one scoped read, even beyond the last page', async () => {
  const calls: Array<{ sql: string; values?: readonly unknown[] }> = [];
  const client = { async query(sql: string, values?: readonly unknown[]) {
    calls.push({ sql, values });
    if (sql.includes('to_regclass')) return { rows: [{ present: true }] };
    if (sql.includes('as selected')) return { rows: [
      { stage: 'payment_pending', count: 4, selected: 0 },
      { stage: 'ordered', count: 9, selected: 9 },
      { stage: 'packed', count: 2, selected: 0 },
    ] };
    return { rows: [] };
  }, release() {} } as unknown as SqlClient;
  const result = await readOrderPage(async () => client, {
    ...query, status: 'ordered', paymentFilter: 'not_pending', includeStatusCounts: true,
  });
  assert.equal(result.page.totalItems, 9);
  assert.equal(result.page.totalPages, 1);
  assert.deepEqual(result.data, []);
  assert.equal(result.statusCounts?.payment_pending, 4);
  assert.equal(result.statusCounts?.ordered, 9);
  assert.equal(result.statusCounts?.delivered, 0);
  assert.equal(Object.values(result.statusCounts!).reduce((sum,n)=>sum+n,0), 15);
  assert.equal(calls.filter(c => c.sql.includes('to_regclass')).length, 1);
  assert.equal(calls.length, 6);
  const grouped = calls.find(c => c.sql.includes('as selected'))!;
  assert.match(grouped.sql, /o.status = 'ordered' and o.payment_status = 'pending'/);
  assert.match(grouped.sql, /filter \(where o.status = \$2 and o.payment_status is distinct from 'pending'\)/);
  assert.match(grouped.sql, /where o.delivery_date = \$1 and exists .*product_variant_id = \$3.*ilike \$4/);
  assert.match(grouped.sql, /or exists \(select 1 from public.order_bundles/);
  assert.equal(grouped.sql.includes(query.location), false);
  assert.deepEqual(grouped.values,[query.deliveryDate,'ordered',query.productVariantId,'%'+query.location+'%']);
});

test('an empty day returns all zero counts without a second count or repeated schema check', async () => {
  const calls: string[] = [];
  const client = { async query(sql: string) {
    calls.push(sql);
    return { rows: [] };
  }, release() {} } as unknown as SqlClient;
  const result = await readOrderPage(async () => client, { ...query, includeStatusCounts: true });
  assert.equal(result.page.totalItems,0);
  assert.deepEqual(Object.values(result.statusCounts!),Array(8).fill(0));
  assert.equal(calls.some(sql => sql.includes('from public.order_bundles')),false);
  assert.equal(calls.length,6);
});
