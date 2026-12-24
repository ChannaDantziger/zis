import assert from 'node:assert/strict';
import test from 'node:test';
import { AdminSignedUrlCache } from './admin-signed-url-cache.js';
import type { MediaUploadResult } from '../contracts/media.contracts.js';

test('cache has bounded TTL, respects expiry margin, does not retain failed or invalidated signing', async () => {
  let now = 1000, calls = 0;
  const cache = new AdminSignedUrlCache(() => now);
  const value = (): MediaUploadResult => ({ bucket: 'zis-product-media', storagePath: 'object', url: 'fixture-' + ++calls,
    expiresAt: new Date(now + 900_000).toISOString() });
  const sign = async () => value();
  const first = await cache.get('key', sign);
  now += 59_999;
  assert.equal((await cache.get('key', sign)).url, first.url);
  now += 1;
  assert.notEqual((await cache.get('key', sign)).url, first.url);
  const expired = async () => ({ ...value(), expiresAt: new Date(now + 30_000).toISOString() });
  const e = await cache.get('near-expiry', expired);
  assert.notEqual((await cache.get('near-expiry', expired)).url, e.url);
  await assert.rejects(cache.get('bad', async () => { throw new Error('failed'); }), /failed/);
  await cache.get('bad', sign);
  let resolve!: (v: MediaUploadResult) => void;
  const pending = cache.get('race', () => new Promise(r => { resolve = r; }));
  cache.clear();
  const fresh = await cache.get('race', sign);
  resolve(value()); await pending;
  assert.equal((await cache.get('race', sign)).url, fresh.url);
});
