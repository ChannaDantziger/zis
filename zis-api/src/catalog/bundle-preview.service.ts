import { displayUrls, requestSigner } from '../storage/display-urls.js';
import { pairedThumbnail, PRODUCT_MEDIA_BUCKET } from '../contracts/media.contracts.js';
import type { BundlePreviewRepository } from './bundle-preview.repository.js';
import type { StorageService } from '../storage/storage.service.js';

export function createBundlePreviewService(repository: BundlePreviewRepository, storage: StorageService) {
  return { async list(categoryId?: string) {
    const records = await repository.list(categoryId);
    const url = requestSigner(PRODUCT_MEDIA_BUCKET, storage);
    return {
      bundles: await Promise.all(records.bundles.map(async bundle => ({ ...bundle,
        images: await Promise.all(bundle.images.map(async ({ storagePath, ...image }) => ({ ...image, ...await displayUrls(storagePath, url) }))) }))),
      products: await Promise.all(records.products.map(async ({ image, ...product }) => ({ ...product,
        image: image ? { url: await url(pairedThumbnail(image.storagePath) ?? image.storagePath), altText: image.altText } : null }))),
    };
  } };
}
export type BundlePreviewService = ReturnType<typeof createBundlePreviewService>;
