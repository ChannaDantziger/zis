import type { StorageService } from '../storage/storage.service.js';
import { galleryUrls } from './gallery-urls.js';
import { EVENT_GALLERY_BUCKET } from '../contracts/media.contracts.js';
import type { EventGalleryRepository, EventGalleryService } from './event-gallery.types.js';

export function createEventGalleryService(repository: EventGalleryRepository,
  source: StorageService | ((bucket: typeof EVENT_GALLERY_BUCKET, storagePath: string) => Promise<string>)): EventGalleryService {
  return {
    async listPublished() {
      const records = await repository.listPublished();
      const urls = await galleryUrls(records.map(image => image.storagePath), source);
      return records.map((image, index) => ({
        imageId: image.imageId,
        ...urls[index],
        altText: 'תמונת גלריה',
        sortOrder: image.sortOrder,
        isFeatured: image.isFeatured,
      }));
    },
  };
}
