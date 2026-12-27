import { strToU8, unzipSync, zipSync } from 'fflate';
import { request } from '../../shared/api/http-client.js';
import { adminSessionStore } from '../../stores/admin-session.store.js';
import { backfillProductThumbnails, linkThumbnail, type PreparedThumbnail } from './backfill-product-thumbnails.js';
import type { ManagedCatalog } from './catalog.types.js';

type Item = PreparedThumbnail & { original: Blob };
const maxBytes = 128 * 1024 * 1024;

export async function prepareBatch(total: number, progress: (n: number) => void) {
  const session = adminSessionStore.accessToken;
  const ensureSession = () => {
    if (!session || session !== adminSessionStore.accessToken) throw new Error('Admin session changed');
  };
  const items: Item[] = [];
  let originalBytes = 0;
  const report = await backfillProductThumbnails({
    sample: true, limit: total,
    onImage: ({ imageId, original, thumbnail }, source) => {
      originalBytes += original.size;
      if (originalBytes > maxBytes) throw new Error('Backup too large');
      items.push({ imageId, original, thumbnail, ...source });
      progress(items.length);
    },
  });
  ensureSession();
  if (!report.thumbnailSupported || report.candidates !== total || items.length !== total ||
      new Set(items.map(item => item.imageId)).size !== total) throw new Error('Incomplete sample');
  const files: Record<string, Uint8Array> = {};
  const manifest = [];
  for (const { imageId, storagePath, version, original } of items) {
    const extension = storagePath.split('.').pop()?.toLowerCase();
    if (!extension || !['jpg','jpeg','webp','png'].includes(extension) || !/^[a-f0-9-]{36}$/i.test(imageId)) {
      throw new Error('Unsupported source');
    }
    const name = imageId + '.' + extension;
    files[name] = new Uint8Array(await original.arrayBuffer());
    manifest.push({ imageId, version, storagePath, name, bytes: original.size });
  }
  files['manifest.json'] = strToU8(JSON.stringify(manifest, null, 2));
  const bytes = zipSync(files, { level: 0 });
  const restored = unzipSync(bytes);
  for (const [name, source] of Object.entries(files)) {
    const copy = restored[name];
    if (!copy || copy.length !== source.length || !copy.every((value, i) => value === source[i])) throw new Error('Backup check failed');
  }
  ensureSession();
  const archive = new Blob([new Uint8Array(bytes)], { type: 'application/zip' });
  return {
    archive, originalBytes,
    async save(notify: (saved: number) => void) {
      let count = 0, thumbnailBytes = 0;
      for (const item of items) {
        ensureSession();
        const size = await linkThumbnail(item, item.thumbnail, ensureSession);
        thumbnailBytes += size;
        notify(++count);
      }
      const remaining = new Map(items.map(item => [item.imageId, item.storagePath]));
      let page = 1;
      for (;;) {
        ensureSession();
        const data = await request<ManagedCatalog>('/admin/products?page=' + page + '&freshImages=1');
        for (const image of data.data.flatMap(product => product.images)) {
          const original = remaining.get(image.imageId);
          if (!original) continue;
          const expected = original + '.thumb.webp';
          if (image.storagePath !== original || image.thumbnailStoragePath !== expected || !image.url ||
              !new URL(image.url).pathname.endsWith('/' + expected)) throw new Error('Unexpected image linkage');
          remaining.delete(image.imageId);
        }
        if (page * data.pageSize >= data.totalItems) break;
        page++;
      }
      ensureSession();
      if (remaining.size) throw new Error('Catalog changed');
      return { count, thumbnailBytes };
    },
  };
}
