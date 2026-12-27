import { EVENT_GALLERY_BUCKET, gallerySidecars } from '../contracts/media.contracts.js';
import { displayUrls, requestSigner } from '../storage/display-urls.js';
import type { StorageService } from '../storage/storage.service.js';

type GallerySource = StorageService | ((bucket: typeof EVENT_GALLERY_BUCKET, path: string) => Promise<string>);

// Only pass rows authorized by the calling list query. Never probe browser-supplied paths.
export async function galleryUrls(paths: string[], source: GallerySource) {
  const sign = requestSigner(EVENT_GALLERY_BUCKET, source);
  const previews = typeof source === 'function' ? undefined
    : await source.galleryPreviews?.(paths).catch(() => undefined);

  return Promise.all(paths.map(async path => {
    const pair = gallerySidecars(path);
    if (!pair || !previews) return displayUrls(path, sign);
    const thumbnailUrl = previews.get(pair.thumbnail)?.url;
    const url = previews.get(pair.web)?.url ?? await sign(path);
    return { url, thumbnailUrl };
  }));
}
