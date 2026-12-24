import assert from 'node:assert/strict';
import test from 'node:test';
import { loadSource } from './load-source.mjs';

const { createProductThumbnail } = await import(await loadSource('../src/features/catalog/product-thumbnail.ts'));

test('thumbnail generation preserves aspect ratio, retries quality, closes bitmap and never changes source', async () => {
  const source = new File([new Uint8Array(500_000)], 'original.png', { type: 'image/png' });
  const qualities = [];
  let closed = false;
  const canvas = { width: 0, height: 0, getContext: () => ({ drawImage: () => {} }), toBlob: (callback, type, quality) => {
    qualities.push(quality);
    callback(new Blob([new Uint8Array(quality === 0.82 ? 250_000 : 100_000)], { type }));
  } };
  const previousBitmap = globalThis.createImageBitmap, previousDocument = globalThis.document;
  try {
    globalThis.createImageBitmap = async file => { assert.equal(file, source); return { width: 1200, height: 600, close: () => { closed = true; } }; };
    globalThis.document = { createElement: () => canvas };
    const small = await createProductThumbnail(source);
    assert.equal(canvas.width, 480); assert.equal(canvas.height, 240);
    assert.deepEqual(qualities, [0.82, 0.7]); assert.equal(small.size, 100_000); assert.equal(small.type, 'image/webp');
    assert.equal(source.size, 500_000); assert.equal(closed, true);
    assert.equal(await createProductThumbnail(new File(['x'], 'small.webp')), null);
  } finally {
    if (previousBitmap === undefined) delete globalThis.createImageBitmap; else globalThis.createImageBitmap = previousBitmap;
    if (previousDocument === undefined) delete globalThis.document; else globalThis.document = previousDocument;
  }
});
