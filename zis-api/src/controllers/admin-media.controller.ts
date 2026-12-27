import { imageVariants } from '../storage/image-variants.js';
import { createHash, randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import { ApiError } from '../http/api-error.js';
import {
  ALLOWED_MEDIA_TYPES,
  MAX_SOURCE_BYTES,
  PRODUCT_MEDIA_BUCKET,
  MAX_THUMBNAIL_BYTES, isProductOriginalPath,
  type MediaBucket,
} from '../contracts/media.contracts.js';
import type { AdminUserResolver } from './admin-inventory.controller.js';
import type { StorageService } from '../storage/storage.service.js';

export function createAdminMediaController(
  storage: StorageService,
  resolveAdminUserId: AdminUserResolver,
) {
  return async function uploadMedia(request: Request, response: Response): Promise<void> {
    const adminResolution = await resolveAdminUserId(request);
    if (adminResolution.status === 'unauthenticated') {
      throw new ApiError(401, 'AUTHENTICATION_REQUIRED', 'Authentication required');
    }
    if (adminResolution.status === 'forbidden') {
      throw new ApiError(403, 'ADMIN_ACCESS_REQUIRED', 'Active admin access required');
    }

    if (adminResolution.role !== 'operations_manager') throw new ApiError(403, 'OPERATIONS_MANAGER_REQUIRED', 'Operations manager access required');
    response.setHeader('Cache-Control', 'no-store');
    if (request.path === '/admin/media/thumbnail') {
      const original = request.header('X-File-Name');
      if (!storage.uploadProductThumbnail) throw new ApiError(503, 'MEDIA_STORAGE_UNAVAILABLE', 'Thumbnail storage is unavailable');
      if (!original || !isProductOriginalPath(original) || request.header('Content-Type') !== 'image/webp' || !Buffer.isBuffer(request.body) || !request.body.length || request.body.length > MAX_THUMBNAIL_BYTES) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid product thumbnail');
      }
      response.status(201).json(await storage.uploadProductThumbnail(original, request.body));
      return;
    }
    const bucket = request.path.includes('event-gallery') ? 'zis-event-gallery' : PRODUCT_MEDIA_BUCKET;
    const contentType = request.header('Content-Type');
    const fileName = request.header('X-File-Name');
    const content = request.body;
    if (!contentType || (contentType !== 'application/octet-stream' && !isAllowedContentType(contentType)) || !fileName || !Buffer.isBuffer(content)) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Media bucket, file name, content type and binary body are required');
    }
    if (content.length > MAX_SOURCE_BYTES || content.length === 0) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Media file size is invalid');
    }

    const key = request.header('Idempotency-Key') ?? randomUUID();
    if (!/^[a-f0-9-]{36}$/i.test(key)) throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid upload key');
    const { large, small } = await imageVariants(content, contentType);
    const uploadId = createHash('sha256').update(adminResolution.adminUserId).update(key).update(content).digest('hex');
    const result = await storage.upload({
      bucket, fileName: 'display.webp', contentType: 'image/webp', byteLength: large.length,
      variants: { thumbnail: small, uploadId },
    }, large);
    response.status(201).json(result);
  };
}

function isAllowedContentType(value: string): value is (typeof ALLOWED_MEDIA_TYPES)[number] {
  return (ALLOWED_MEDIA_TYPES as readonly string[]).includes(value);
}
