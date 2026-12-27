import { request } from '../../shared/api/http-client.js';
import type { ManagedCatalog, ManagedImage } from './catalog.types.js';
import { createImageVariants } from './product-thumbnail.js';
import { adminSessionStore } from '../../stores/admin-session.store.js';

export type ImageSample = { imageId: string; original: Blob; web: Blob; thumbnail: Blob };
type Source = Pick<ManagedImage, 'storagePath' | 'version'>;
type Sample = { sample: true; apply?: false; onImage?: (image: ImageSample, source: Source) => void };
type Maintenance = { sample?: false; apply?: boolean; onImage?: never };
type BackfillOptions = (Sample | Maintenance) & { limit?: number; skipImageIds?: string[] };

// Explicit maintenance operation. Nothing runs on import or in normal navigation.
// Dry run reads metadata only. Apply handles a bounded number of images sequentially.
export async function backfillProductThumbnails(options: BackfillOptions = {}) {
  if (options.sample && options.apply) throw new Error('Choose sample or apply');
  const limit = options.limit ?? 20;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new Error('Limit must be 1–100');
  const session = adminSessionStore.accessToken;
  const ensureSession = () => { if (!session || session !== adminSessionStore.accessToken) throw new Error('Admin session changed; stop maintenance'); };
  const candidates: ManagedImage[] = [];
  const skip = new Set(options.skipImageIds ?? []);
  let thumbnailSupported = true;
  let page = 1;
  for (;;) {
    ensureSession();
    const catalog = await request<ManagedCatalog>(`/admin/products?page=${page}`);
    thumbnailSupported = thumbnailSupported && catalog.thumbnailSupported === true;
    if (options.apply && !thumbnailSupported) throw new Error('Migration 026 must be applied first');
    candidates.push(...catalog.data.flatMap(product => product.images).filter(image => !image.thumbnailStoragePath && !image.storagePath.endsWith('.pair.webp') && image.url && !skip.has(image.imageId)));
    if (options.sample && candidates.length >= limit) break;
    if (page * catalog.pageSize >= catalog.totalItems) break;
    page++;
  }
  const results: Array<{ imageId: string; outcome: 'sample' | 'saved' | 'small-or-unsupported' | 'failed'; originalBytes?: number; webBytes?: number; thumbnailBytes?: number }> = [];
  const report = { thumbnailSupported, candidates: candidates.length, results };
  if (!options.apply && !options.sample) return report;
  for (const image of candidates.slice(0, limit)) {
    ensureSession();
    try {
      const response = await fetch(image.url!, { credentials: 'omit' });
      if (!response.ok) throw new Error('Original download failed');
      const original = await response.blob();
      const pair = await createImageVariants(new File([original], 'original', { type: original.type }));
      if (!pair) { results.push({ imageId: image.imageId, outcome: 'small-or-unsupported', originalBytes: original.size }); continue; }
      ensureSession();
      const { thumbnail, web } = pair;
      if (!options.apply) {
        options.onImage?.({ imageId: image.imageId, original, web, thumbnail }, { storagePath: image.storagePath, version: image.version });
        results.push({ imageId: image.imageId, outcome: 'sample', originalBytes: original.size, webBytes: web.size, thumbnailBytes: thumbnail.size });
        continue;
      }
      await linkThumbnail(image, thumbnail, ensureSession);
      results.push({ imageId: image.imageId, outcome: 'saved', originalBytes: original.size, thumbnailBytes: thumbnail.size });
    } catch { results.push({ imageId: image.imageId, outcome: 'failed' }); }
  }
  return report;
}

export type PreparedThumbnail = Source & Pick<ImageSample, 'imageId' | 'thumbnail'>;

export async function linkThumbnail(image: Source & { imageId: string }, thumbnail: Blob, ensureSession: () => void) {
  ensureSession();
  const saved = await request<{ storagePath: string; url: string }>('/admin/media/thumbnail', {
    method: 'POST', body: thumbnail, headers: { 'Content-Type': 'image/webp', 'X-File-Name': image.storagePath },
  });
  ensureSession();
  if (saved.storagePath !== image.storagePath + '.thumb.webp' || !saved.url) throw new Error('Invalid derivative path');
  // A previous upload may already exist. Validate the stored object before linking it.
  const { size } = await readStoredThumbnail(saved.url);
  ensureSession();
  await request('/admin/product-images/' + image.imageId, {
    method: 'PATCH', body: JSON.stringify({ version: image.version, thumbnailStoragePath: saved.storagePath }),
  });
  return size;
}

async function readStoredThumbnail(url: string) {
  const response = await fetch(url, { credentials: 'omit', cache: 'no-store' });
  if (!response.ok) throw new Error('Thumbnail is unavailable');
  const stored = await response.blob();
  if (stored.type !== 'image/webp' || !stored.size || stored.size > 80_000) throw new Error('Invalid thumbnail');
  const bitmap = await createImageBitmap(stored);
  try {
    const edge = Math.max(bitmap.width, bitmap.height);
    if (edge > 480 || edge < 1) throw new Error('Invalid thumbnail dimensions');
    return { size: stored.size, edge };
  } finally { bitmap.close(); }
}

// This check is run by the operator, never on normal catalog navigation.
export async function auditProductThumbnails() {
  const session = adminSessionStore.accessToken;
  const assertSession = () => {
    if (!session || session !== adminSessionStore.accessToken) throw new Error('Admin session changed');
  };
  const seen = new Set<string>();
  const summary = { total: 0, verified: 0, pending: 0, failed: 0, bytes: 0, largest: 0, maxEdge: 0 };
  async function check(image: ManagedImage) {
    assertSession();
    if (!image.thumbnailStoragePath && !image.storagePath.endsWith('.pair.webp')) {
      summary.pending++;
      return;
    }
    try {
      const expected = image.storagePath + '.thumb.webp';
      // The catalog can fall back to a signed original if one object is missing.
      if ((image.thumbnailStoragePath && image.thumbnailStoragePath !== expected) || !image.url ||
          !new URL(image.url).pathname.endsWith('/' + expected)) throw new Error('Thumbnail URL mismatch');
      const { size, edge } = await readStoredThumbnail(image.url);
      summary.bytes += size;
      summary.largest = Math.max(summary.largest, size);
      summary.maxEdge = Math.max(summary.maxEdge, edge);
      summary.verified++;
    } catch { summary.failed++; }
  }

  let page = 1;
  for (;;) {
    assertSession();
    const catalog = await request<ManagedCatalog>('/admin/products?page=' + page + '&freshImages=1');
    if (!catalog.thumbnailSupported || !catalog.pageSize) throw new Error('Cannot verify catalog');
    const images = catalog.data.flatMap(product => product.images);
    for (const image of images) {
      if (seen.has(image.imageId)) throw new Error('Catalog changed');
      seen.add(image.imageId);
    }
    summary.total += images.length;
    for (let start = 0; start < images.length; start += 4) {
      await Promise.all(images.slice(start, start + 4).map(check));
    }
    if (page * catalog.pageSize >= catalog.totalItems) break;
    page++;
  }
  assertSession();
  return summary;
}
