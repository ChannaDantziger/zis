import assert from 'node:assert/strict';
import test from 'node:test';
import { loadSource } from './load-source.mjs';

const requestUrl = 'data:text/javascript,export const request = (...args) => globalThis.uploadRequest(...args)';
const sessionUrl = 'data:text/javascript,export const adminSessionStore = { accessToken: "test" }';
const thumbnailUrl = await loadSource('../src/features/catalog/product-thumbnail.ts', {
  '../../shared/api/http-client.js': requestUrl, '../../stores/admin-session.store.js': sessionUrl,
});
const { createImageVariants, uploadImage } = await import(thumbnailUrl);

test('both sizes use one decode, preserve aspect ratio and retry quality even for small files', async () => {
  const file = new File(['small'], 'x.png', { type: 'image/png' });
  const sizes = [];
  let closed = 0;
  globalThis.createImageBitmap = async () => ({ width: 2400, height: 1200, close: () => closed++ });
  globalThis.document = { createElement: () => ({
    getContext: () => ({ drawImage() {} }),
    toBlob(callback, type, quality) {
      sizes.push([this.width, this.height]);
      callback(new Blob([new Uint8Array(quality > 0.8 ? 450000 : 70000)], { type }));
    },
  }) };
  try {
    const pair = await createImageVariants(file);
    assert.deepEqual(sizes, [[1600,800],[1600,800],[480,240],[480,240]]);
    assert.equal(pair.thumbnail.size, 70000);
    assert.equal(pair.web.size, 70000);
    assert.equal(closed, 1);
    assert.equal(file.size, 5);
  } finally {
    delete globalThis.document;
    delete globalThis.createImageBitmap;
  }
});

test('decoder failure sends one source to the fallback and preserves retry key', async () => {
  const file = new File(['x'], 'x.jpg', { type: 'image/jpeg' });
  const keys = [];
  globalThis.uploadRequest = (path, init) => {
    assert.equal(path, '/admin/media/variants/upload');
    assert.equal(init.body, file);
    keys.push(init.headers['Idempotency-Key']);
  };
  await uploadImage(file);
  await uploadImage(file);
  assert.equal(keys.length, 2);
  assert.equal(keys[0], keys[1]);
  await assert.rejects(uploadImage(file, false, () => false));
  assert.equal(keys.length, 2);
});
