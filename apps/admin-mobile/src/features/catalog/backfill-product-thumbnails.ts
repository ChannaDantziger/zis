import { request } from '../../shared/api/http-client.js';
import type { ManagedCatalog, ManagedImage } from './catalog.types.js';
import { createProductThumbnail } from './product-thumbnail.js';
import { adminSessionStore } from '../../stores/admin-session.store.js';

// Explicit maintenance operation. Nothing runs on import or in normal navigation.
// Dry run reads metadata only. Apply handles a bounded number of images sequentially.
export async function backfillProductThumbnails(options: { apply?: boolean; limit?: number; skipImageIds?: string[] } = {}) {
  const limit = options.limit ?? 20;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new Error('Limit must be 1–100');
  const session = adminSessionStore.accessToken;
  const ensureSession = () => { if (!session || session !== adminSessionStore.accessToken) throw new Error('Admin session changed; stop maintenance'); };
  const candidates: ManagedImage[] = [];
  const skip = new Set(options.skipImageIds ?? []);
  let page = 1;
  for (;;) {
    ensureSession();
    const catalog = await request<ManagedCatalog>(`/admin/products?page=${page}`);
    if (!catalog.thumbnailSupported) throw new Error('Migration 026 must be applied first');
    candidates.push(...catalog.data.flatMap(product => product.images).filter(image => !image.thumbnailStoragePath && image.url && !skip.has(image.imageId)));
    if (page * catalog.pageSize >= catalog.totalItems) break;
    page++;
  }
  const results: Array<{ imageId: string; outcome: 'saved' | 'small-or-unsupported' | 'failed'; originalBytes?: number; thumbnailBytes?: number }> = [];
  if (!options.apply) return { candidates: candidates.length, results };
  for (const image of candidates.slice(0, limit)) {
    ensureSession();
    try {
      const response = await fetch(image.url!, { credentials: 'omit' });
      if (!response.ok) throw new Error('Original download failed');
      const original = await response.blob();
      const thumbnail = await createProductThumbnail(new File([original], 'original', { type: original.type }));
      if (!thumbnail) { results.push({ imageId: image.imageId, outcome: 'small-or-unsupported', originalBytes: original.size }); continue; }
      ensureSession();
      const saved = await request<{ storagePath: string }>('/admin/media/thumbnail', { method: 'POST', body: thumbnail, headers: { 'Content-Type': 'image/webp', 'X-File-Name': image.storagePath } });
      ensureSession();
      await request(`/admin/product-images/${image.imageId}`, { method: 'PATCH', body: JSON.stringify({ version: image.version, thumbnailStoragePath: saved.storagePath }) });
      results.push({ imageId: image.imageId, outcome: 'saved', originalBytes: original.size, thumbnailBytes: thumbnail.size });
    } catch { results.push({ imageId: image.imageId, outcome: 'failed' }); }
  }
  return { candidates: candidates.length, results };
}
