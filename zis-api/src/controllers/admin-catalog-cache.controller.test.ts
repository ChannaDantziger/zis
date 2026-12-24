import assert from 'node:assert/strict';
import test from 'node:test';
import type { Request, Response } from 'express';
import { createAdminCatalogController } from './admin-catalog.controller.js';
import type { AdminCatalogService } from '../catalog/admin-catalog.types.js';
import type { StorageService, AdminMediaScope } from '../storage/storage.service.js';
import { PRODUCT_MEDIA_BUCKET } from '../contracts/media.contracts.js';

test('catalog cache scope comes from authorized identity and freshImages bypasses it; writes invalidate', async () => {
  const scopes: (AdminMediaScope | undefined)[] = [];
  let clears = 0, reads = 0, writes = 0;
  const svc = {
    listProducts: async () => {
      reads++;
      return { data: [{ images: [{ storagePath: 'product-version' }] }], categories: [] };
    },
    saveCategory: async () => { writes++; return {}; },
  } as unknown as AdminCatalogService;
  const storage = { createSignedUrl: async (bucket: string, path: string, scope?: AdminMediaScope) => {
    assert.equal(bucket, PRODUCT_MEDIA_BUCKET); assert.equal(path, 'product-version');
    scopes.push(scope); return { url: 'fixture-url' };
  }, invalidateAdminMediaCache: () => { clears++; } } as unknown as StorageService;
  const res = { setHeader: () => {}, json: () => {}, status: () => ({ json: () => {} }) } as unknown as Response;
  const driver = createAdminCatalogController(svc, async () => ({ status: 'authenticated', adminUserId: 'driver', role: 'delivery_driver' }), storage);
  await assert.rejects(driver.listProducts({ method: 'GET', query: {} } as unknown as Request, res), { statusCode: 403 });
  assert.equal(reads, 0);
  const manager = createAdminCatalogController(svc, async () => ({ status: 'authenticated', adminUserId: 'server-admin', role: 'operations_manager' }), storage);
  await manager.listProducts({ method: 'GET', query: { adminUserId: 'forged' } } as unknown as Request, res);
  assert.deepEqual(scopes, [{ adminUserId: 'server-admin', policy: 'admin-product-catalog' }]);
  await manager.listProducts({ method: 'GET', query: { freshImages: '1' } } as unknown as Request, res);
  assert.equal(scopes[1], undefined); assert.equal(clears, 1);
  await manager.saveCategory({ method: 'POST', params: {}, body: { name: 'Category' } } as unknown as Request, res);
  assert.equal(writes, 1); assert.equal(clears, 2);
});

test('catalog signs distinct authorized product and category paths through one batch', async () => {
  const svc = { listProducts: async () => ({ categories: [{ previewImages: [{ storagePath: 'same' }] }],
    data: [{ images: [{ storagePath: 'same' }, { storagePath: 'other' }] }] }) } as unknown as AdminCatalogService;
  let calls = 0;
  const storage = { createSignedUrls: async (bucket: string, paths: string[], scope: AdminMediaScope) => {
    calls++; assert.equal(bucket, PRODUCT_MEDIA_BUCKET); assert.deepEqual(paths, ['same', 'other']);
    assert.deepEqual(scope, { policy: 'admin-product-catalog', adminUserId: 'actor' });
    return new Map(paths.map(path => [path, { url: 'fixture-' + path }]));
  } } as unknown as StorageService;
  let payload: any;
  const res = { setHeader: () => {}, json: (value: unknown) => { payload = value; } } as unknown as Response;
  const controller = createAdminCatalogController(svc, async () => ({ status: 'authenticated', adminUserId: 'actor', role: 'operations_manager' }), storage);
  await controller.listProducts({ method: 'GET', query: {} } as unknown as Request, res);
  assert.equal(calls, 1);
  assert.equal(payload.categories[0].previewImages[0].url, payload.data[0].images[0].url);
  assert.equal(payload.data[0].images[1].url, 'fixture-other');
});

test('catalog prefers stored thumbnails and falls back to originals if signing fails', async () => {
  const svc = { listProducts: async () => ({ categories: [{ previewImages: [{ storagePath: 'original', thumbnailStoragePath: 'thumb' }] }], data: [{ images: [{ storagePath: 'legacy' }] }] }) } as unknown as AdminCatalogService;
  let fail = false;
  const calls: string[][] = [];
  const storage = { createSignedUrls: async (_bucket: string, paths: string[]) => {
    calls.push(paths); if (fail && paths.includes('thumb')) throw new Error('missing thumbnail');
    return new Map(paths.map(path => [path, { url: 'fixture-' + path }]));
  } } as unknown as StorageService;
  let payload: any;
  const res = { setHeader: () => {}, json: (value: unknown) => { payload = value; } } as unknown as Response;
  const controller = createAdminCatalogController(svc, async () => ({ status: 'authenticated', adminUserId: 'actor', role: 'operations_manager' }), storage);
  await controller.listProducts({ method: 'GET', query: {} } as unknown as Request, res);
  assert.equal(payload.categories[0].previewImages[0].url, 'fixture-thumb');
  assert.equal(payload.categories[0].previewImages[0].storagePath, 'original');
  fail = true;
  await controller.listProducts({ method: 'GET', query: {} } as unknown as Request, res);
  assert.equal(payload.categories[0].previewImages[0].url, 'fixture-original');
  assert.deepEqual(calls, [['thumb', 'legacy'], ['thumb', 'legacy'], ['original', 'legacy']]);
});
