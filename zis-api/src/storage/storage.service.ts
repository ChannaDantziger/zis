import { validateImageSignature } from './image-signature.js';
import { measureAsync } from '../http/request-performance.js';
import { AdminSignedUrlCache } from './admin-signed-url-cache.js';
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  ALLOWED_MEDIA_TYPES,
  EVENT_GALLERY_BUCKET,
  MAX_MEDIA_BYTES,
  PRODUCT_MEDIA_BUCKET,
  gallerySidecars, pairedThumbnail, MAX_WEB_BYTES, MAX_THUMBNAIL_BYTES, productThumbnailPath, isProductOriginalPath,
  type MediaBucket,
  type MediaUploadInput,
  type MediaUploadResult,
} from '../contracts/media.contracts.js';

export interface AdminMediaScope { policy: 'admin-product-catalog'; adminUserId: string }

export interface StorageService {
  upload(input: MediaUploadInput, content: Buffer): Promise<MediaUploadResult>;
  uploadProductThumbnail?(original: string, content: Buffer): Promise<MediaUploadResult>;
  createSignedUrl(bucket: MediaBucket, storagePath: string, scope?: AdminMediaScope): Promise<MediaUploadResult>;
  createSignedUrls?(bucket: MediaBucket, storagePaths: string[], scope?: AdminMediaScope): Promise<Map<string, MediaUploadResult>>;
  galleryPreviews?(originals: string[]): Promise<Map<string, MediaUploadResult>>;
  invalidateAdminMediaCache?(): void;
  remove(bucket: MediaBucket, storagePath: string): Promise<void>;
}

const SIGNED_URL_TTL_SECONDS = 60 * 15;
const MAX_SIGN_BATCH_SIZE = 100;

export function createSupabaseStorageService(supabase: SupabaseClient): StorageService {
  const adminCache = new AdminSignedUrlCache();
  return {
    upload,
    uploadProductThumbnail,
    invalidateAdminMediaCache: () => adminCache.clear(),
    createSignedUrl,
    createSignedUrls,
    galleryPreviews,
    remove,
  };

  async function upload(input: MediaUploadInput, content: Buffer): Promise<MediaUploadResult> {
    validateUpload(input, content);
    if (input.variants) {
      const { thumbnail, uploadId } = input.variants;
      if (!/^[a-f0-9]{64}$/.test(uploadId) || input.contentType !== 'image/webp' || content.length > MAX_WEB_BYTES ||
          !thumbnail.length || thumbnail.length > MAX_THUMBNAIL_BYTES) throw new Error('Invalid image pair');
      validateImageSignature('image/webp', thumbnail);
      const path = input.bucket + '/variants/' + uploadId + '.pair.webp';
      // A retry after an interrupted upload can complete the missing object without overwriting either file.
      const put = async (name: string, data: Buffer) => {
        const { error } = await supabase.storage.from(input.bucket).upload(name, data, {
          contentType: 'image/webp', cacheControl: '3600', upsert: false,
        });
        if (error && !('statusCode' in error && String(error.statusCode) === '409') &&
            error.message !== 'The resource already exists') throw new Error('Media upload failed');
      };
      await put(path, content);
      await put(productThumbnailPath(path), thumbnail);
      return createSignedUrl(input.bucket, path);
    }
    const storagePath = buildStoragePath(input.bucket, input.fileName, input.contentType);
    const { error } = await supabase.storage.from(input.bucket).upload(storagePath, content, {
      contentType: input.contentType,
      cacheControl: '3600',
      upsert: false,
    });

    if (error) {
      throw new Error('Media upload failed');
    }

    return createSignedUrl(input.bucket, storagePath);
  }

  async function uploadProductThumbnail(original: string, content: Buffer): Promise<MediaUploadResult> {
    if (!isProductOriginalPath(original) || !content.length || content.length > MAX_THUMBNAIL_BYTES) throw new Error('Invalid thumbnail');
    validateImageSignature('image/webp', content);
    const bucket = PRODUCT_MEDIA_BUCKET;
    await createSignedUrl(bucket, original);
    const path = productThumbnailPath(original);
    const { error } = await supabase.storage.from(bucket).upload(path, content, { contentType: 'image/webp', cacheControl: '3600', upsert: false });
    if (error && !('statusCode' in error && String(error.statusCode) === '409') && error.message !== 'The resource already exists') throw new Error('Thumbnail upload failed');
    adminCache.clear();
    return createSignedUrl(bucket, path);
  }

  function createSignedUrl(bucket: MediaBucket, storagePath: string, scope?: AdminMediaScope): Promise<MediaUploadResult> {
    const sign = () => measureAsync('storage.sign', async () => {
      const startedAt = Date.now();
      const { data, error } = await supabase.storage.from(bucket).createSignedUrl(storagePath, SIGNED_URL_TTL_SECONDS);
      if (error || !data?.signedUrl) throw new Error('Media URL generation failed');
      return {
        bucket,
        storagePath,
        url: data.signedUrl,
        expiresAt: new Date(startedAt + SIGNED_URL_TTL_SECONDS * 1000).toISOString(),
      };
    });
    return scope?.policy === 'admin-product-catalog' && scope.adminUserId && bucket === PRODUCT_MEDIA_BUCKET
      ? adminCache.get(JSON.stringify([scope.policy, scope.adminUserId, bucket, storagePath]), sign)
      : sign();
  }

  // Collect only misses synchronously; send one bounded batch per chunk, preserving
  // the existing per-user cache, in-flight sharing, expiry and invalidation semantics.
  async function createSignedUrls(bucket: MediaBucket, paths: string[], scope?: AdminMediaScope): Promise<Map<string, MediaUploadResult>> {
    const misses: string[] = [];
    let batch: Promise<Map<string, MediaUploadResult>> | undefined;
    const entries = await Promise.all([...new Set(paths)].map(async path => {
      const sign = () => {
        misses.push(path);
        batch ??= Promise.resolve().then(() => signMissingPaths(bucket, misses));
        return batch.then(values => {
          const result = values.get(path);
          if (!result) throw new Error('Media URL generation failed');
          return result;
        });
      };
      const result = scope?.policy === 'admin-product-catalog' && scope.adminUserId && bucket === PRODUCT_MEDIA_BUCKET
        ? await adminCache.get(JSON.stringify([scope.policy, scope.adminUserId, bucket, path]), sign)
        : await sign();
      return [path, result] as const;
    }));
    return new Map(entries);
  }

  async function galleryPreviews(originals: string[]) {
    const paths = [...new Set(originals)].flatMap(path => {
      const pair = gallerySidecars(path);
      return pair ? [pair.web, pair.thumbnail] : [];
    });
    if (!paths.length) return new Map<string, MediaUploadResult>();
    return signMissingPaths(EVENT_GALLERY_BUCKET, paths, true);
  }

  async function signMissingPaths(bucket: MediaBucket, paths: string[], optional = false): Promise<Map<string, MediaUploadResult>> {
    const chunks = Array.from({ length: Math.ceil(paths.length / MAX_SIGN_BATCH_SIZE) },
      (_, index) => paths.slice(index * MAX_SIGN_BATCH_SIZE, (index + 1) * MAX_SIGN_BATCH_SIZE));
    const results = await Promise.all(chunks.map(chunk => measureAsync('storage.sign.batch', async () => {
      const startedAt = Date.now();
      const { data, error } = await supabase.storage.from(bucket).createSignedUrls(chunk, SIGNED_URL_TTL_SECONDS);
      if (error || !data) throw new Error('Media URL generation failed');
      const requested = new Set(chunk);
      const values = new Map<string, MediaUploadResult>();
      for (const item of data) {
        if (optional && item.error) continue;
        if (item.error || !item.path || !item.signedUrl || !requested.has(item.path) || values.has(item.path))
          throw new Error('Media URL generation failed');
        values.set(item.path, { bucket, storagePath: item.path, url: item.signedUrl,
          expiresAt: new Date(startedAt + SIGNED_URL_TTL_SECONDS * 1000).toISOString() });
      }
      if (!optional && values.size !== requested.size) throw new Error('Media URL generation failed');
      return values;
    })));
    return new Map(results.flatMap(values => [...values]));
  }

  async function remove(bucket: MediaBucket, storagePath: string): Promise<void> {
    adminCache.clear();
    try {
      const thumb = pairedThumbnail(storagePath);
      const legacy = bucket === EVENT_GALLERY_BUCKET && gallerySidecars(storagePath);
      const paths = [storagePath];
      if (thumb) paths.push(thumb);
      if (legacy) paths.push(legacy.web, legacy.thumbnail);
      const { error } = await supabase.storage.from(bucket).remove(paths);
      if (error) throw new Error('Media removal failed');
    } finally { adminCache.clear(); }
  }
}

function validateUpload(input: MediaUploadInput, content: Buffer): void {
  if (!isMediaBucket(input.bucket) || !isAllowedContentType(input.contentType)) {
    throw new Error('Unsupported media bucket or content type');
  }

  if (content.length !== input.byteLength || content.length > MAX_MEDIA_BYTES || content.length === 0) {
    throw new Error('Media file size is invalid');
  }

  validateImageSignature(input.contentType, content);

  if (!input.fileName.trim()) {
    throw new Error('Media file name is required');
  }
}

function buildStoragePath(bucket: MediaBucket, fileName: string, contentType: MediaUploadInput['contentType']): string {
  const supplied = fileName.includes('.') ? fileName.slice(fileName.lastIndexOf('.')).toLowerCase() : '';
  const allowed = contentType === 'image/jpeg' ? ['.jpg', '.jpeg'] : contentType === 'image/png' ? ['.png'] : ['.webp'];
  const extension = allowed.includes(supplied) ? supplied : allowed[0];
  return `${bucket}/${new Date().toISOString().slice(0, 10)}/${randomUUID()}${extension}`;
}

function isMediaBucket(value: string): value is MediaBucket {
  return value === PRODUCT_MEDIA_BUCKET || value === EVENT_GALLERY_BUCKET;
}

function isAllowedContentType(value: string): value is (typeof ALLOWED_MEDIA_TYPES)[number] {
  return (ALLOWED_MEDIA_TYPES as readonly string[]).includes(value);
}
