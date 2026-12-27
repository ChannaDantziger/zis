export const PRODUCT_MEDIA_BUCKET = 'zis-product-media';
export const EVENT_GALLERY_BUCKET = 'zis-event-gallery';
export const MAX_MEDIA_BYTES = 5 * 1024 * 1024;
export const ALLOWED_MEDIA_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const MAX_THUMBNAIL_BYTES = 80_000;

export const MAX_WEB_BYTES = 400_000;
export const MAX_SOURCE_BYTES = 20 * 1024 * 1024;

export function pairedThumbnail(path: string): string | undefined {
  return path.endsWith('.pair.webp') ? productThumbnailPath(path) : undefined;
}

export function productThumbnailPath(original: string): string {
  return `${original}.thumb.webp`;
}

// Legacy files remain in place. Sidecars can only be derived from an original gallery upload.
export function gallerySidecars(path: string) {
  if (!/^zis-event-gallery\/\d{4}-\d{2}-\d{2}\/[0-9a-f-]{36}\.(?:jpe?g|png|webp)$/i.test(path)) return;
  return { web: path + '.web.webp', thumbnail: productThumbnailPath(path) };
}

export function isProductOriginalPath(path: string): boolean {
  if (/^zis-product-media\/variants\/[a-f0-9]{64}\.pair\.webp$/.test(path)) return true;
  return /^zis-product-media\/\d{4}-\d{2}-\d{2}\/[0-9a-f-]{36}\.(?:jpe?g|png|webp)$/i.test(path);
}

export type MediaBucket = typeof PRODUCT_MEDIA_BUCKET | typeof EVENT_GALLERY_BUCKET;

export interface MediaUploadInput {
  bucket: MediaBucket;
  fileName: string;
  contentType: (typeof ALLOWED_MEDIA_TYPES)[number];
  byteLength: number;
  variants?: { thumbnail: Buffer; uploadId: string };
}

export interface MediaUploadResult {
  bucket: MediaBucket;
  storagePath: string;
  url: string;
  expiresAt: string;
}

export interface ProductImageAdminInput {
  productId: string;
  productVariantId?: string | null;
  storagePath: string;
  altText: string;
  sortOrder: number;
}

export interface EventGalleryImageAdminInput {
  storagePath: string;
  sortOrder: number;
  isPublished: boolean;
}

export interface MediaReplaceInput {
  previousStoragePath: string;
  replacement: MediaUploadResult;
}
