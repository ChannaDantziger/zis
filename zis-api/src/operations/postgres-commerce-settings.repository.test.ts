import assert from 'node:assert/strict';
import test from 'node:test';
import { createPostgresCommerceSettingsRepository } from './postgres-commerce-settings.repository.js';
import type { SqlClient } from '../inventory/postgres-inventory.repository.js';
import { ApiError } from '../http/api-error.js';
import { createPostgresCommerceRepository, readSettings } from '../commerce/postgres-commerce.repository.js';
import { readDeliveryDates } from '../commerce/delivery-dates.js';
import { assertDeliveryDateAllowed } from '../commerce/delivery-policy.js';

function fixture(configured: boolean) {
  let released = false;
  const statements: string[] = [];
  const client = { query: async (sql: string) => {
    statements.push(sql);
    if (sql.includes('from public.store_settings')) return { rows: configured ? [{ store_open: true, lock_mode: 'open', lock_message: null, minimum_product_subtotal: '0.00', max_advance_days: 7 }] : [] };
    if (sql.includes('from public.system_defaults')) return { rows: [
      { default_key: 'same_day_cutoff_time', default_value: '09:00' },
      { default_key: 'working_days', default_value: ['sunday', 'monday'] },
      { default_key: 'business_timezone', default_value: 'Asia/Jerusalem' },
      { default_key: 'dispatch_time', default_value: null },
      { default_key: 'max_advance_days', default_value: 21 },
    ] };
    return { rows: [] };
  }, release: () => { released = true; } } as unknown as SqlClient;
  return { repository: createPostgresCommerceSettingsRepository(async () => client), statements, released: () => released };
}

test('missing shop settings return an actionable configuration error without inventing or inserting values', async () => {
  const { repository, statements, released } = fixture(false);
  await assert.rejects(repository.getSettings(), (error: unknown) => error instanceof ApiError && error.statusCode === 503 && error.code === 'STORE_SETTINGS_NOT_CONFIGURED');
  assert.equal(statements.every((sql) => sql.startsWith('select ')), true);
  assert.equal(released(), true);
});

test('configured settings accept decoded PostgreSQL JSON values and empty shipping lists', async () => {
  const { repository, released } = fixture(true);
  const settings = await repository.getSettings();
  assert.equal(settings.business.sameDayCutoffTime, '09:00');
  assert.deepEqual(settings.business.workingDays, ['sunday', 'monday']);
  assert.equal(settings.business.businessTimezone, 'Asia/Jerusalem');
  assert.equal(settings.business.dispatchTime, null);
  assert.equal(settings.business.maxAdvanceDays, 21);
  assert.deepEqual(settings.shippingRules, []);
  assert.equal(released(), true);
});

test('saving an admin horizon drives the customer calendar and quote policy, including recovery from missing config', async () => {
  let horizon: number | undefined;
  const client = { async query(sql: string, values: readonly unknown[] = []) {
    if (sql.includes('insert into public.system_defaults') && values[0] === 'max_advance_days') horizon = JSON.parse(String(values[1]));
    if (sql.includes('from public.system_defaults')) return { rows: horizon === undefined ? [] : [{ default_key: 'max_advance_days', default_value: horizon }] };
    if (sql.includes('from public.store_settings') || sql.includes('update public.store_settings')) return { rows: [{ store_open: true, lock_mode: 'open', lock_message: null, minimum_product_subtotal: '0.00', max_advance_days: 99 }] };
    return { rows: [] };
  } } as unknown as SqlClient;
  const factory = async () => client;
  const repository = createPostgresCommerceSettingsRepository(factory);
  assert.equal((await repository.getSettings()).business.maxAdvanceDays, null);
  await assert.rejects(readSettings(client), { code: 'INVALID_DELIVERY_CONFIG' });
  await repository.updateBusinessSettings({ maxAdvanceDays: 3 }, 'manager');
  assert.equal((await repository.getSettings()).business.maxAdvanceDays, 3);
  assert.equal((await readSettings(client)).maxAdvanceDays, 3);
  const calendar = await readDeliveryDates(factory, new Date('2026-10-26T06:00:00Z'));
  assert.equal(calendar.maxDate, '2026-10-29');
  const context = await readSettings(client);
  const policy = { timezone: context.timezone, sameDayCutoffTime: context.sameDayCutoffTime, maxAdvanceDays: context.maxAdvanceDays,
    workingDays: context.workingDays, holidayDates: new Set<string>(), storeOpen: true };
  assert.doesNotThrow(() => assertDeliveryDateAllowed('2026-10-29', new Date('2026-10-26T06:00:00Z'), policy));
  assert.throws(() => assertDeliveryDateAllowed('2026-11-01', new Date('2026-10-26T06:00:00Z'), policy));
});

test('order support settings can be saved, published, and cleared independently', async () => {
  const defaults = new Map<string, unknown>([['max_advance_days', 7]]);
  const client = { async query(sql: string, params: readonly unknown[] = []) {
    if (sql.includes('insert into public.system_defaults')) defaults.set(String(params[0]), JSON.parse(String(params[1])));
    if (sql.includes('from public.system_defaults')) return { rows: [...defaults].map(([default_key, default_value]) => ({ default_key, default_value })) };
    if (sql.includes('public.store_settings')) return { rows: [{ store_open: true, lock_mode: 'open', lock_message: null, minimum_product_subtotal: '0.00' }] };
    return { rows: [] };
  } } as unknown as SqlClient;
  const factory = async () => client;
  const admin = createPostgresCommerceSettingsRepository(factory);
  const storefront = createPostgresCommerceRepository(factory);
  const saved = await admin.updateBusinessSettings({ orderSupportPhone: '02-5555555', orderSupportEmail: 'support@example.invalid', orderSupportWhatsapp: '+972 50-0000000' }, 'manager');
  assert.equal(saved.orderSupportPhone, '02-5555555');
  assert.equal((await storefront.getStoreStatus()).orderSupportEmail, 'support@example.invalid');
  assert.equal((await storefront.getStoreStatus()).orderSupportWhatsapp, '+972 50-0000000');
  await admin.updateBusinessSettings({ orderSupportEmail: null, orderSupportWhatsapp: null }, 'manager');
  const status = await storefront.getStoreStatus();
  assert.equal(status.orderSupportPhone, '02-5555555');
  assert.equal(status.orderSupportEmail, null);
  assert.equal(status.orderSupportWhatsapp, null);
});

test('shell settings query only support keys, uses existing validation and releases connection', async () => {
  let calls = 0, released = false;
  let value: unknown = 'invalid-email';
  const client = { query: async (sql: string, params: unknown[]) => {
    calls++;
    assert.match(sql, /from public.system_defaults/);
    assert.deepEqual(params, [['order_support_phone', 'order_support_email', 'order_support_whatsapp']]);
    return { rows: [{ default_key: 'order_support_email', default_value: value }] };
  }, release: () => { released = true; } } as unknown as SqlClient;
  const repository = createPostgresCommerceSettingsRepository(async () => client);
  assert.deepEqual(await repository.getShellSettings(), { orderSupportConfigured: false });
  assert.equal(calls, 1); assert.ok(released);
  value = 'test@example.invalid';
  assert.deepEqual(await repository.getShellSettings(), { orderSupportConfigured: true });
  assert.equal(calls, 2);
});
