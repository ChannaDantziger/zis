import test from 'node:test';
import assert from 'node:assert/strict';
import { loadSource } from './load-source.mjs';

const moduleUrl = await loadSource('../src/features/catalog/backfill-product-thumbnails.ts', {
  '../../shared/api/http-client.js': 'data:text/javascript,export const request = (...args) => globalThis.readCatalog(...args)',
  '../../stores/admin-session.store.js': 'data:text/javascript,export const adminSessionStore = { accessToken: "test" }',
  './product-thumbnail.js': 'data:text/javascript,export const createImageVariants = async () => ({web:new Blob(["web"]),thumbnail:new Blob(["s"])})',
});
const { backfillProductThumbnails, linkThumbnail, auditProductThumbnails } = await import(moduleUrl);

test('read-only sample reports API capability, excludes paired images and stops at the limit', async () => {
  const requests = [];
  globalThis.readCatalog = async (path, init) => {
    requests.push([path, init?.method]);
    return { thumbnailSupported: true, pageSize: 1, totalItems: 4, data: [{ images: [
      { imageId: 'pair', storagePath: 'new.pair.webp', url: 'pair' },
      { imageId: 'existing', storagePath: 'x.png', thumbnailStoragePath: 'x.png.thumb.webp', url: 'existing' },
      { imageId: 'old', storagePath: 'y.png', url: 'original' },
    ] }] };
  };
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async url => {
      assert.equal(url, 'original');
      return new Response(new Blob(['source'], { type: 'image/png' }));
    };
    const previews = [];
    const report = await backfillProductThumbnails({ sample: true, limit: 1, onImage: item => previews.push(item) });
    assert.equal(previews.length, 1);
    assert.equal(previews[0].imageId, 'old');
    assert.deepEqual(await Promise.all([previews[0].original, previews[0].web, previews[0].thumbnail]
      .map(blob => blob.text())), ['source', 'web', 's']);
    assert.equal('url' in previews[0], false);
    assert.equal(report.thumbnailSupported, true);
    assert.deepEqual(report.results, [{ imageId:'old', outcome:'sample', originalBytes:6, webBytes:3, thumbnailBytes:1 }]);
    assert.deepEqual(requests, [['/admin/products?page=1', undefined]]);
    assert.equal(JSON.stringify(report).includes('http'), false);
  } finally { globalThis.fetch = originalFetch; }
});

test('missing column is visible even when catalog is empty and apply is blocked', async () => {
  globalThis.readCatalog = async () => ({ pageSize: 1, totalItems: 0, data: [] });
  const report = await backfillProductThumbnails();
  assert.equal(report.thumbnailSupported, false);
  assert.equal(report.candidates, 0);
  await assert.rejects(backfillProductThumbnails({ apply: true }), /026/);
  await assert.rejects(backfillProductThumbnails({ apply: true, sample: true }), /sample or apply/);
});

test('the full count reads all catalog pages without downloading or writing any images', async () => {
  const calls = [];
  const downloads = [];
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async url => { downloads.push(url); throw new Error('No image downloads in count mode'); };
    globalThis.readCatalog = async (path, init) => {
      calls.push([path, init?.method]);
      const page = calls.length;
      return { pageSize: 1, totalItems: 2, thumbnailSupported: true, data: [{ images: [
        { imageId: 'old-' + page, storagePath: 'old.png', url: 'source' },
        { imageId: 'new-' + page, storagePath: 'new.pair.webp', url: 'paired' },
        { imageId: 'linked-' + page, storagePath: 'x.png', thumbnailStoragePath: 'x.png.thumb.webp', url: 'linked' },
      ] }] };
    };
    const report = await backfillProductThumbnails();
    assert.deepEqual(calls, [['/admin/products?page=1', undefined], ['/admin/products?page=2', undefined]]);
    assert.deepEqual(downloads, []);
    assert.equal(report.candidates, 2);
    assert.deepEqual(report.results, []);
  } finally { globalThis.fetch = originalFetch; }
});

test('verify the immutable stored WebP and check the session before patching the original version', async () => {
  const image = { imageId: 'one', storagePath: 'folder/a.png', version: 'v1' };
  const storagePath = image.storagePath + '.thumb.webp';
  const patches = [];
  const originalFetch = globalThis.fetch;
  const originalBitmap = globalThis.createImageBitmap;
  const body = new Blob(['thumb'], { type: 'image/webp' });
  let valid = true;
  globalThis.readCatalog = async (path, init) => {
    if (path === '/admin/media/thumbnail') {
      assert.equal(init.method, 'POST');
      assert.equal(init.headers['X-File-Name'], image.storagePath);
      return { storagePath, url: 'stored' };
    }
    patches.push([path, init.method, JSON.parse(init.body)]);
  };
  globalThis.fetch = async (url, init) => {
    assert.equal(url, 'stored');
    assert.equal(init.credentials, 'omit');
    return new Response(body);
  };
  try {
    globalThis.createImageBitmap = async () => ({ width: 480, height: 260, close() {} });
    const ensure = () => { if (!valid) throw new Error('changed session'); };
    assert.equal(await linkThumbnail(image, body, ensure), body.size);
    assert.deepEqual(patches, [['/admin/product-images/one', 'PATCH', {version:'v1', thumbnailStoragePath:storagePath}]]);
    globalThis.createImageBitmap = async () => ({ width: 481, height: 270, close() {} });
    await assert.rejects(linkThumbnail(image, body, ensure), /dimensions/);
    globalThis.createImageBitmap = async () => ({ width: 480, height: 260, close() { valid = false; } });
    await assert.rejects(linkThumbnail(image, body, ensure), /changed session/);
    assert.equal(patches.length, 1);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalBitmap) globalThis.createImageBitmap = originalBitmap;
    else delete globalThis.createImageBitmap;
  }
});

test('audit distinguishes linked and paired thumbnails, original fallback, oversize and missing images', async () => {
  const image = (imageId, changes = {}) => ({
    imageId, storagePath: imageId, thumbnailStoragePath: imageId + '.thumb.webp',
    url: 'https://storage.test/' + imageId + '.thumb.webp', ...changes,
  });
  const pages = [
    [image('linked'), image('missing', { thumbnailStoragePath: null }), image('lost', { url: 'https://storage.test/lost' })],
    [image('new.pair.webp', { thumbnailStoragePath: null }), image('too-big'), image('other', {thumbnailStoragePath:'different'})],
  ];
  const calls = [];
  const downloaded = [];
  const previous = { fetch: globalThis.fetch, createImageBitmap: globalThis.createImageBitmap };
  try {
    globalThis.readCatalog = async (url, init) => {
      calls.push([url, init?.method]);
      return { pageSize: 1, totalItems: 2, thumbnailSupported: true, data: [{ images: pages[calls.length - 1] }] };
    };
    globalThis.fetch = async (url, init) => {
      downloaded.push(url);
      assert.equal(init.cache, 'no-store');
      assert.equal(init.credentials, 'omit');
      const bytes = url.includes('too-big') ? 80001 : 45;
      return new Response(new Blob([new Uint8Array(bytes)], { type: 'image/webp' }));
    };
    globalThis.createImageBitmap = async () => ({ width: 480, height: 300, close() {} });
    assert.deepEqual(await auditProductThumbnails(), {
      total: 6, verified: 2, pending: 1, failed: 3, bytes: 90, largest: 45, maxEdge: 480,
    });
    assert.deepEqual(calls, [['/admin/products?page=1&freshImages=1', undefined], ['/admin/products?page=2&freshImages=1', undefined]]);
    assert.equal(downloaded.length, 3);
    assert.ok(downloaded.every(url => url.endsWith('.thumb.webp')));
  } finally {
    Object.assign(globalThis, previous);
    if (!previous.createImageBitmap) delete globalThis.createImageBitmap;
  }
});
