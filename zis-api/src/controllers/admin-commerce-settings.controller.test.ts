import assert from 'node:assert/strict';
import test from 'node:test';
import type { Request, Response } from 'express';
import { createAdminCommerceSettingsController } from './admin-commerce-settings.controller.js';
import type { AdminUserResolver } from './admin-inventory.controller.js';
import type { CommerceSettingsService } from '../operations/commerce-settings.types.js';

test('all commerce settings writes require an explicit manager role', async () => {
  const writes = ['updateBusiness', 'createZone', 'updateZone', 'createRule', 'updateRule', 'createClosure', 'updateClosure'] as const;
  for (const role of [undefined, 'delivery_driver', 'unknown']) {
    const resolve = (async () => ({ status: 'authenticated', adminUserId: 'admin', role })) as AdminUserResolver;
    const controller = createAdminCommerceSettingsController({} as CommerceSettingsService, resolve);
    for (const write of writes) {
      await assert.rejects(controller[write]({} as Request, {} as Response), { statusCode: 403, code: 'OPERATIONS_MANAGER_REQUIRED' });
    }
  }
});

test('a manager can update business settings', async () => {
  let called = false;
  const service = { updateBusinessSettings: async () => { called = true; return {}; } } as unknown as CommerceSettingsService;
  const controller = createAdminCommerceSettingsController(service, async () => ({ status: 'authenticated', adminUserId: 'admin', role: 'operations_manager' }));
  const response = { status: () => ({ json: () => undefined }) } as unknown as Response;
  await controller.updateBusiness({ body: {} } as Request, response);
  assert.equal(called, true);
});

test('shell settings preserve active admin access and no-store, rejecting unauthenticated and forbidden identities', async () => {
  const payload = { inventoryEnabled: false, orderSupportConfigured: true };
  let calls = 0, cache = '', body: unknown;
  const svc = { getShellSettings: async () => { calls++; return payload; } } as unknown as CommerceSettingsService;
  const response = { setHeader: (_k: string, v: string) => { cache = v; }, status: () => ({ json: (v: unknown) => { body = v; } }) } as unknown as Response;
  for (const status of ['unauthenticated', 'forbidden'] as const) {
    const controller = createAdminCommerceSettingsController(svc, async () => ({ status }));
    await assert.rejects(controller.getShell({} as Request, response), { statusCode: status === 'unauthenticated' ? 401 : 403 });
  }
  assert.equal(calls, 0);
  const controller = createAdminCommerceSettingsController(svc, async () => ({ status: 'authenticated', adminUserId: 'driver', role: 'delivery_driver' }));
  await controller.getShell({} as Request, response);
  assert.equal(calls, 1); assert.deepEqual(body, payload); assert.equal(cache, 'no-store');
});

test('shell settings skip data access for a request disconnected during authorization', async () => {
  let calls = 0;
  const response = { destroyed: false, setHeader: () => {}, status: () => ({ json: () => { throw new Error('must not send'); } }) };
  const service = { getShellSettings: async () => { calls++; return { orderSupportConfigured: true }; } } as unknown as CommerceSettingsService;
  const controller = createAdminCommerceSettingsController(service, async () => {
    response.destroyed = true;
    return { status: 'authenticated', adminUserId: 'admin', role: 'operations_manager' };
  });
  await controller.getShell({} as Request, response as unknown as Response);
  assert.equal(calls, 0);
});
