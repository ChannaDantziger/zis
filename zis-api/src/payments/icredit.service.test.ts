import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import type { SqlClientFactory } from '../inventory/postgres-inventory.repository.js';
import { createIcreditService } from './icredit.service.js';
import type { createIcreditClient, IcreditConfig } from './icredit-client.js';

const config: IcreditConfig = {
  mode: 'test', groupPrivateToken: '00000000-0000-4000-8000-000000000001',
  publicApiUrl: 'https://api.example.invalid', ipnSecret: 'synthetic-secret-at-least-32-characters',
};
const paymentId = '00000000-0000-4000-8000-000000000002';
const saleId = '00000000-0000-4000-8000-000000000003';
const url = 'https://testicredit.rivhit.co.il/payment/PaymentItems.aspx?Token=synthetic';
const token = 'a'.repeat(43);
const order = { order_id: '00000000-0000-4000-8000-000000000004', order_number: '1000', total: '52.00',
  customer_email: 'a@example.invalid', customer_name: 'Example', status: 'ordered', payment_status: 'pending', is_test: false };

test('payment start uses one stored provider page even when the customer retries', async () => {
  const queries: string[] = [];
  let saved = false;
  let providerCalls = 0;
  const factory = (async () => ({ release() {}, async query(sql: string) {
    queries.push(sql);
    if (sql.includes('from public.store_settings')) return { rows: [{ store_open: true, lock_mode: 'open' }] };
    if (sql.includes('order_confirmation_tokens')) return { rows: [order] };
    if (sql.includes("provider='icredit' and status='pending'")) return { rows: saved
      ? [{ payment_id: paymentId, order_id: order.order_id, amount: '52.00', status: 'pending', provider_payload: { url } }] : [] };
    if (sql.includes("status in ('pending','authorized','paid')")) return { rows: [] };
    if (sql.includes('insert into public.payments')) return { rows: [{ payment_id: paymentId }] };
    if (sql.includes('update public.payments')) saved = true;
    return { rows: [] };
  } })) as unknown as SqlClientFactory;
  const client = { async getUrl(_order: unknown, ipnUrl: string) {
    providerCalls++;
    assert.match(ipnUrl, /paymentId=00000000-0000-4000-8000-000000000002&signature=[0-9a-f]{64}/);
    return { url, privateSaleToken: saleId };
  }, async verify() { return false; } } as ReturnType<typeof createIcreditClient>;
  const service = createIcreditService(factory, config, client);
  assert.deepEqual(await service.start(token), { status: 'pending', url });
  assert.deepEqual(await service.start(token), { status: 'pending', url });
  assert.equal(providerCalls, 1);
  assert.equal(queries.filter(sql => sql.includes('insert into public.payments')).length, 1);
});

test('closed store blocks payment for an existing order before contacting the provider', async () => {
  const queries: string[] = [];
  const factory = (async () => ({ release() {}, async query(sql: string) {
    queries.push(sql);
    if (sql.includes('from public.store_settings')) return { rows: [{ store_open: false, lock_mode: 'closed' }] };
    return { rows: [] };
  } })) as unknown as SqlClientFactory;
  let providerCalls = 0;
  const client = { async getUrl() { providerCalls++; throw new Error('unexpected'); }, async verify() { return false; } } as ReturnType<typeof createIcreditClient>;
  await assert.rejects(createIcreditService(factory, config, client).start(token), { code: 'STORE_CLOSED' });
  assert.equal(providerCalls, 0);
  assert.equal(queries.some(sql => sql.includes('order_confirmation_tokens')), false);
  assert.ok(queries.includes('rollback'));
});

test('forged or unverified notifications cannot mark an order paid', async () => {
  const queries: string[] = [];
  const factory = (async () => ({ release() {}, async query(sql: string) {
    queries.push(sql);
    if (sql.includes("where payment_id=$1 and provider='icredit'")) return { rows: [{
      payment_id: paymentId, order_id: order.order_id, amount: '52.00', status: 'pending',
      provider_transaction_id: null, provider_payload: { url },
    }] };
    return { rows: [] };
  } })) as unknown as SqlClientFactory;
  const client = ({ async getUrl() { throw new Error('unexpected'); }, async verify() { return false; } }) as unknown as ReturnType<typeof createIcreditClient>;
  const service = createIcreditService(factory, config, client);
  await assert.rejects(service.receiveIpn({ paymentId, signature: '0'.repeat(64), SaleId: saleId }), { code: 'INVALID_IPN' });
  assert.equal(queries.length, 0);
  const signature = createHmac('sha256', config.ipnSecret).update(paymentId).digest('hex');
  await assert.rejects(service.receiveIpn({ paymentId, signature, SaleId: saleId }), { code: 'PAYMENT_NOT_VERIFIED' });
  assert.equal(queries.some(sql => sql.includes("set status='paid'")), false);
});

for (const inventoryEnabled of [true, false]) test(`verified duplicate notification marks paid once with inventory ${inventoryEnabled ? 'enabled' : 'suspended'}`, async () => {
  const queries: string[] = [];
  const parameters: Array<{ sql: string; values: unknown[] }> = [];
  let paid = false;
  let verifyCalls = 0;
  const payment = () => ({ payment_id: paymentId, order_id: order.order_id, amount: '52.00',
    status: paid ? 'paid' : 'pending', provider_transaction_id: paid ? saleId : null, provider_payload: { url } });
  const factory = (async () => ({ release() {}, async query(sql: string, values: unknown[] = []) {
    queries.push(sql);
    parameters.push({ sql, values });
    if (sql.includes('from public.payments where payment_id=$1')) return { rows: [payment()] };
    if (sql.includes('from public.orders where order_id=$1 for update')) return { rows: [order] };
    if (sql.includes('from public.order_items where order_id=$1')) return { rows: [{
      product_id: '00000000-0000-4000-8000-000000000005',
      product_variant_id: '00000000-0000-4000-8000-000000000006',
      quantity_sets: 2, set_size_snapshot: 1,
    }] };
    if (sql.includes('to_regclass')) return { rows: [{ present: false }] };
    if (sql.includes('select available_sets as stock')) return { rows: [{ stock: 5 }] };
    if (sql.includes('update public.product_variants')) return { rows: [{ after: 3 }] };
    if (sql.includes("update public.payments set status='paid'")) paid = true;
    return { rows: [] };
  } })) as unknown as SqlClientFactory;
  const client = ({ async getUrl() { throw new Error('unexpected'); }, async verify() {
    verifyCalls++; return true;
  } }) as unknown as ReturnType<typeof createIcreditClient>;
  const service = createIcreditService(factory, config, client, inventoryEnabled);
  const signature = createHmac('sha256', config.ipnSecret).update(paymentId).digest('hex');
  const notification = { paymentId, signature, SaleId: saleId };
  await service.receiveIpn(notification);
  await service.receiveIpn(notification);
  assert.equal(verifyCalls, 1);
  assert.equal(queries.filter(sql => sql.includes('insert into public.inventory_movements')).length, inventoryEnabled ? 1 : 0);
  assert.equal(queries.filter(sql => sql.includes("update public.payments set status='paid'")).length, 1);
  assert.equal(parameters.find(call => call.sql.includes("update public.payments set status='paid'"))?.values[2], inventoryEnabled);
  assert.equal(parameters.find(call => call.sql.includes('insert into public.admin_notifications'))?.values[1], 'new_order');
  assert.equal(queries.filter(sql => sql.includes("update public.orders set payment_status='paid'")).length, 1);
});
