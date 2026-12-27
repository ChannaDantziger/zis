import type { MediaBucket } from '../contracts/media.contracts.js';
import type { StorageService } from './storage.service.js';
import { pairedThumbnail } from '../contracts/media.contracts.js';

export async function displayUrls(path: string, sign: (path: string) => Promise<string>, legacyThumbnail?: string | null) {
  const thumbnail = legacyThumbnail || pairedThumbnail(path);
  if (!thumbnail) return { url: await sign(path) };
  const [url, thumbnailUrl] = await Promise.all([sign(path), sign(thumbnail).catch(() => undefined)]);
  return { url, thumbnailUrl };
}

type MediaSigner = Pick<StorageService, 'createSignedUrl' | 'createSignedUrls'>;

// Each invocation belongs to one already-authorized response. Never share signed URLs across requests.
export function requestSigner<B extends MediaBucket>(bucket: B, source: MediaSigner | ((bucket: B, path: string) => Promise<string>)) {
  const pending = new Map<string, Promise<string>>();
  let misses: string[] = [];
  let batch: ReturnType<NonNullable<MediaSigner['createSignedUrls']>> | undefined;
  async function sign(path: string) {
    if (typeof source === 'function') return source(bucket, path);
    if (!source.createSignedUrls) return (await source.createSignedUrl(bucket, path)).url;
    misses.push(path);
    const signBatch = source.createSignedUrls;
    batch ??= Promise.resolve().then(async () => {
      const paths = misses;
      batch = undefined;
      misses = [];
      try {
        return await signBatch(bucket, paths);
      } catch (error) {
        // Missing derivatives may invalidate a batch. Keep the retry bounded to one batch of Web objects.
        const originals = paths.filter(value => !value.endsWith('.thumb.webp'));
        if (!originals.length || originals.length === paths.length) throw error;
        return signBatch(bucket, originals);
      }
    });
    const signed = (await batch).get(path);
    if (!signed) throw new Error('Media URL generation failed');
    return signed.url;
  }
  return (path: string) => {
    let result = pending.get(path);
    if (!result) {
      result = sign(path);
      pending.set(path, result);
    }
    return result;
  };
}
