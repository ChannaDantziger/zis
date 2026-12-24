import assert from 'node:assert/strict';
import test from 'node:test';
import { createSupabaseStorageService } from './storage.service.js';

test('storage service validates media before calling Supabase', async () => {
  let uploadCalls = 0;
  const service = createSupabaseStorageService({
    storage: {
      from: () => ({
        upload: async () => {
          uploadCalls += 1;
          return { error: null };
        },
        createSignedUrl: async () => ({ data: { signedUrl: 'https://example.invalid/signed' }, error: null }),
        remove: async () => ({ error: null }),
      }),
    },
  } as never);

  await assert.rejects(
    () => service.upload({
      bucket: 'zis-product-media',
      fileName: 'bad.gif',
      contentType: 'image/gif' as never,
      byteLength: 3,
    }, Buffer.from('abc')),
    /Unsupported media bucket or content type/,
  );
  assert.equal(uploadCalls, 0);
});

test('signed URLs are reused only in the explicit authorized admin-product scope, and never across users or unscoped calls', async () => {
  let signs = 0;
  const service = createSupabaseStorageService({ storage: { from: () => ({
    createSignedUrl: async () => ({ data: { signedUrl: 'https://example.invalid/signed-' + ++signs }, error: null }),
    remove: async () => ({ error: null }),
  }) } } as never);
  const scope = { policy: 'admin-product-catalog', adminUserId: 'admin-a' } as const;
  const sign = (id: string = scope.adminUserId) => service.createSignedUrl('zis-product-media', 'object-v1', { ...scope, adminUserId: id });
  const [a, b] = await Promise.all([sign(), sign()]);
  assert.equal(a.url, b.url); assert.equal(signs, 1);
  assert.equal((await sign()).url, a.url);
  assert.notEqual((await sign('admin-b')).url, a.url);
  const [publicA, publicB] = await Promise.all([
    service.createSignedUrl('zis-product-media', 'object-v1'), service.createSignedUrl('zis-product-media', 'object-v1'),
  ]);
  assert.notEqual(publicA.url, publicB.url); assert.notEqual(publicA.url, a.url);
  service.invalidateAdminMediaCache?.();
  assert.notEqual((await sign()).url, a.url);
  await service.remove('zis-product-media', 'object-v1');
  const before = signs;
  await sign();
  assert.equal(signs, before + 1);
});

test('batch signing requests only misses, deduplicates paths, shares pending work and respects admin scopes', async () => {
  const calls: string[][] = [];
  const service = createSupabaseStorageService({ storage: { from: () => ({
    createSignedUrls: async (paths: string[]) => {
      calls.push([...paths]); const n = calls.length;
      return { data: paths.map(path => ({ path, signedUrl: 'fixture-' + n + '-' + path, error: null })), error: null };
    },
  }) } } as never);
  const scope = { policy: 'admin-product-catalog', adminUserId: 'admin-a' } as const;
  const batch = (paths: string[], actor: string = scope.adminUserId) => service.createSignedUrls!('zis-product-media', paths, { ...scope, adminUserId: actor });
  const [a, b] = await Promise.all([batch(['one', 'two', 'one']), batch(['two', 'three'])]);
  assert.equal(a.size, 2); assert.equal(a.get('two')?.url, b.get('two')?.url);
  assert.deepEqual(calls, [['one', 'two'], ['three']]);
  await batch(['one', 'two', 'three']);
  assert.equal(calls.length, 2);
  await batch(['one'], 'admin-b'); assert.equal(calls.length, 3);
  service.invalidateAdminMediaCache?.(); await batch(['one', 'two']);
  assert.equal(calls.length, 4);
  await service.createSignedUrls!('zis-product-media', ['one', 'two']);
  assert.equal(calls.length, 5);
  const many = Array.from({length: 101}, (_, i) => 'item-' + i);
  await service.createSignedUrls!('zis-product-media', many);
  assert.deepEqual(calls.slice(-2).map(c => c.length), [100, 1]);
});

test('invalid or incomplete batch responses fail closed and may be retried', async () => {
  let bad = true, calls = 0;
  const service = createSupabaseStorageService({ storage: { from: () => ({
    createSignedUrls: async (paths: string[]) => {
      calls++;
      return { data: (bad ? paths.slice(0, 1) : paths).map(path => ({ path, signedUrl: 'fixture-' + path })), error: null };
    },
  }) } } as never);
  const scope = { policy: 'admin-product-catalog', adminUserId: 'admin-a' } as const;
  const run = () => service.createSignedUrls!('zis-product-media', ['one','two'], scope);
  await assert.rejects(run(), /Media URL generation failed/);
  bad = false;
  assert.equal((await run()).size, 2);
  assert.equal(calls, 2);
});

test('thumbnail uses a distinct immutable derivative path and never overwrites the original', async () => {
  const original = 'zis-product-media/2026-12-24/11111111-1111-4111-8111-111111111111.png';
  const signs: string[] = [], uploads: Array<{ path: string; options: unknown }> = [];
  const service = createSupabaseStorageService({ storage: { from: () => ({
    createSignedUrl: async (path: string) => { signs.push(path); return { data: { signedUrl: 'fixture-' + path }, error: null }; },
    upload: async (path: string, _content: Buffer, options: unknown) => { uploads.push({ path, options }); return { error: null }; },
  }) } } as never);
  const webp = Buffer.from('RIFF1234WEBP');
  await assert.rejects(() => service.uploadProductThumbnail!('../wrong', webp), /Invalid thumbnail/);
  await assert.rejects(() => service.uploadProductThumbnail!(original, Buffer.alloc(201 * 1024)), /Invalid thumbnail/);
  const value = await service.uploadProductThumbnail!(original, webp);
  assert.equal(value.storagePath, original + '.thumb.webp');
  assert.deepEqual(signs, [original, original + '.thumb.webp']);
  assert.deepEqual(uploads, [{ path: original + '.thumb.webp', options: { contentType: 'image/webp', cacheControl: '3600', upsert: false } }]);
});
