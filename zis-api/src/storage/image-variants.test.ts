import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import express from 'express';
import supertest from 'supertest';
import { createAdminMediaRouter } from '../routes/admin-media.routes.js';
import type { StorageService } from './storage.service.js';
import { EVENT_GALLERY_BUCKET } from '../contracts/media.contracts.js';
import { imageVariants } from './image-variants.js';
import { createSupabaseStorageService } from './storage.service.js';
import { displayUrls, requestSigner } from './display-urls.js';
import { PRODUCT_MEDIA_BUCKET } from '../contracts/media.contracts.js';

test('fallback auto-orients, keeps transparency and removes metadata before storage', async () => {
  const source = await sharp({ create: { width: 2000, height: 1000, channels: 4,
    background: { r: 200, g: 80, b: 30, alpha: 0.5 } } }).withMetadata({ orientation: 6 }).png().toBuffer();
  const { large, small } = await imageVariants(source, 'image/png');
  for (const [image, edge, bytes] of [[large, 1600, 400000], [small, 480, 80000]] as const) {
    const info = await sharp(image).metadata();
    assert.equal(info.height, edge);
    assert.equal(info.width, edge / 2);
    assert.equal(info.hasAlpha, true);
    assert.equal(info.exif, undefined);
    assert.ok(image.length <= bytes);
  }
  const pair = Buffer.concat([large, small]);
  assert.deepEqual(await imageVariants(pair, 'application/octet-stream'), { large, small });
  await assert.rejects(imageVariants(pair.subarray(0,-1), 'application/octet-stream'));
  await assert.rejects(imageVariants(Buffer.concat([small, large]), 'application/octet-stream'));
  await assert.rejects(imageVariants(source, 'image/jpeg'));
});

test('reject invalid or oversized images and preserve dimensions for tiny sources', async () => {
  const png = (width: number) => sharp({ create: { width, height: 12, channels: 3, background: 'red' } }).png().toBuffer();
  const pair = await imageVariants(await png(25), 'image/png');
  assert.equal((await sharp(pair.small).metadata()).width, 25);
  await assert.rejects(imageVariants(Buffer.from('RIFF1234WEBP'), 'image/webp'));
  const oversized = await sharp(await png(1601)).webp().toBuffer();
  await assert.rejects(imageVariants(Buffer.concat([oversized, pair.small]), 'application/octet-stream'));
});

test('interrupted pair upload can resume without overwriting or saving a source file', async () => {
  const paths = new Set<string>();
  let fail = true;
  const service = createSupabaseStorageService({ storage: { from: () => ({
    upload: async (path: string, body: Buffer, options: { upsert: boolean }) => {
      assert.equal(options.upsert, false);
      assert.equal(body.toString('ascii', 8, 12), 'WEBP');
      if (paths.has(path)) return { error: { statusCode: 409 } };
      if (fail && path.endsWith('.thumb.webp')) return { error: { statusCode: 503 } };
      paths.add(path);
      return { error: null };
    },
    createSignedUrl: async (path: string) => ({ data: { signedUrl: path } }),
  }) } } as never);
  const web = Buffer.from('RIFF1234WEBP');
  const upload = () => service.upload({ bucket: PRODUCT_MEDIA_BUCKET, fileName: 'display.webp',
    contentType: 'image/webp', byteLength: web.length, variants: { thumbnail: web, uploadId: 'a'.repeat(64) } }, web);
  await assert.rejects(upload);
  fail = false;
  const result = await upload();
  assert.equal((await upload()).storagePath, result.storagePath);
  assert.deepEqual([...paths], [result.storagePath, result.storagePath + '.thumb.webp']);
  assert.deepEqual(await displayUrls(result.storagePath, async path => path), {
    url: result.storagePath, thumbnailUrl: result.storagePath + '.thumb.webp',
  });
  assert.deepEqual(await displayUrls('legacy.jpg', async path => path), { url: 'legacy.jpg' });
});

test('batch and deduplicate within a response only, with fallback for missing thumbnails', async () => {
  const calls: string[][] = [];
  const source = {
    createSignedUrl: async (_bucket: string, path: string) => ({ url: path }),
    createSignedUrls: async (_bucket: string, paths: string[]) => {
      calls.push(paths);
      return new Map(paths.map(path => [path, { url: path }]));
    },
  } as unknown as Parameters<typeof requestSigner>[1];
  const sign = requestSigner(PRODUCT_MEDIA_BUCKET, source);
  await Promise.all(Array.from({ length: 20 }, (_, i) => displayUrls(i % 2 + '.pair.webp', sign)));
  assert.deepEqual(calls, [['0.pair.webp', '0.pair.webp.thumb.webp', '1.pair.webp', '1.pair.webp.thumb.webp']]);
  await requestSigner(PRODUCT_MEDIA_BUCKET, source)('0.pair.webp');
  assert.equal(calls.length, 2);
  const broken = requestSigner(PRODUCT_MEDIA_BUCKET, {
    createSignedUrls: async (_bucket, paths) => {
      if (paths.some(path => path.endsWith('.thumb.webp'))) throw Error('missing');
      return new Map(paths.map(storagePath => [storagePath, { bucket: PRODUCT_MEDIA_BUCKET, storagePath, url: 'web', expiresAt: '' }]));
    },
    createSignedUrl: async (_bucket, storagePath) => ({ bucket: PRODUCT_MEDIA_BUCKET, storagePath, url: 'web', expiresAt: '' }),
  });
  assert.equal((await displayUrls('0.pair.webp', broken)).url, 'web');
});

test('upload routes enforce the manager role and persist only the two converted files in the correct bucket', async () => {
  const writes: Array<{ bucket: string; id: string }> = [];
  const storage = {
    upload: async (input, content) => {
      assert.ok(input.variants);
      const { thumbnail, uploadId } = input.variants;
      assert.equal((await sharp(content).metadata()).format, 'webp');
      assert.equal((await sharp(thumbnail).metadata()).format, 'webp');
      writes.push({ bucket: input.bucket, id: uploadId });
      return { bucket: input.bucket, storagePath: 'path', url: 'signed', expiresAt: '' };
    },
  } as StorageService;
  const app = express();
  app.use(createAdminMediaRouter(storage, async req => {
    if (!req.header('Authorization')) return { status: 'unauthenticated' };
    if (req.header('Authorization') !== 'Bearer manager') return { status: 'forbidden' };
    return { status: 'authenticated', role: 'operations_manager', adminUserId: 'manager' };
  }));
  app.use((error: { statusCode?: number }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    res.sendStatus(error.statusCode ?? 500);
  });
  const source = await sharp({ create: { width: 1000, height: 700, channels: 3, background: 'blue' } }).png().toBuffer();
  const key = '12345678-1234-4567-8901-123456789012';
  const send = (path: string, type: string) => supertest(app).post(path)
    .set('X-File-Name', 'image.webp').set('Content-Type', type).set('Idempotency-Key', key);
  const path = '/admin/media/variants/upload';
  await send(path, 'image/png').send(source).expect(401);
  await send(path, 'image/png').set('Authorization','Bearer denied').send(source).expect(403);
  assert.equal(writes.length, 0);
  const { large, small } = await imageVariants(source, 'image/png');
  const body = Buffer.concat([large, small]);
  for (const buffer of [body, body]) {
    await send(path, 'application/octet-stream').set('Authorization','Bearer manager').send(buffer).expect(201);
  }
  await send('/admin/event-gallery/media/variants/upload', 'image/png')
    .set('Authorization','Bearer manager').send(source).expect(201);
  assert.deepEqual(writes.map(entry => entry.bucket), [PRODUCT_MEDIA_BUCKET, PRODUCT_MEDIA_BUCKET, EVENT_GALLERY_BUCKET]);
  assert.equal(writes[0]?.id, writes[1]?.id);
});
