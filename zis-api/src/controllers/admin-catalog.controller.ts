import { galleryUrls } from '../event-gallery/gallery-urls.js';
import type { Request, Response } from 'express';
import { ApiError } from '../http/api-error.js';
import type { AdminUserResolver } from './admin-inventory.controller.js';
import type { AdminCatalogService } from '../catalog/admin-catalog.types.js';
import type { StorageService, AdminMediaScope } from '../storage/storage.service.js';
import { PRODUCT_MEDIA_BUCKET, pairedThumbnail, productThumbnailPath, isProductOriginalPath } from '../contracts/media.contracts.js';
import type { BulkProductUpdate, ManagedCatalog } from '../catalog/admin-catalog-management.types.js';

export function createAdminCatalogController(service: AdminCatalogService, resolveAdminUserId: AdminUserResolver, storage?: StorageService) {
  const guard = (handler: (request: Request, response: Response, actor: string) => Promise<void>) =>
    withAdmin(resolveAdminUserId, async (request, response, actor) => {
      try { await handler(request, response, actor); }
      finally { if (request.method && request.method !== 'GET') storage?.invalidateAdminMediaCache?.(); }
    });
  return {
    listDeleted: guard(async (_request, response) => { response.json(await service.listDeleted()); }),
    deletionImpact: guard(async (request, response) => {
      response.json(await service.deletionImpact(readEnum(request.params.kind, ['product', 'bundle'] as const, 'kind'), readUuid(request.params.itemId, 'itemId')));
    }),
    deleteCatalogItem: guard(async (request, response, actor) => {
      const body = asRecord(request.body);
      if (!Array.isArray(body.confirmedBundleIds)) throw new ApiError(400, 'VALIDATION_ERROR', 'נדרש אישור המארזים שייחסמו');
      response.json(await service.deleteCatalogItem(readEnum(request.params.kind, ['product', 'bundle'] as const, 'kind'), readUuid(request.params.itemId, 'itemId'),
        readText(body.version, 'version'), body.confirmedBundleIds.map(id => readUuid(id, 'bundleId').toLowerCase()), actor));
    }),
    restoreCatalogItem: guard(async (request, response, actor) => {
      await service.restoreCatalogItem(readEnum(request.params.kind, ['product', 'bundle'] as const, 'kind'), readUuid(request.params.itemId, 'itemId'), readText(asRecord(request.body).version, 'version'), actor);
      response.status(204).end();
    }),
    saveCategory: guard(async (request, response, actor) => {
      const body = asRecord(request.body);
      const result = await service.saveCategory({
        categoryId: request.params.categoryId === undefined ? undefined : readUuid(request.params.categoryId, 'categoryId'),
        name: readText(body.name, 'name'),
        sortOrder: body.sortOrder === undefined ? 0 : readNonNegativeInteger(body.sortOrder, 'sortOrder'),
        status: body.status === undefined ? 'active' : readEnum(body.status, ['active', 'hidden'] as const, 'status'),
      }, actor);
      response.status(request.params.categoryId ? 200 : 201).json(result);
    }),
    listProducts: guard(async (request, response, actor) => {
      const raw = request.query.page ?? '1';
      if (typeof raw !== 'string' || !/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(Number(raw)) || Number(raw) > 100000) throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid page');
      const categoryId = request.query.categoryId === undefined ? undefined : readUuid(request.query.categoryId, 'categoryId');
      const catalog = categoryId ? await service.listProducts(Number(raw), undefined, categoryId) : await service.listProducts(Number(raw));
      const fresh = request.query.freshImages === '1';
      if (fresh) storage?.invalidateAdminMediaCache?.();
      response.json(await withImageUrls(catalog, storage, fresh ? undefined : { policy: 'admin-product-catalog', adminUserId: actor }));
    }),
    listBulkProducts: guard(async (request, response) => {
      response.json(await service.listBulkProducts(readUuid(request.params.categoryId, 'categoryId')));
    }),
    updateBulkProducts: guard(async (request, response, actor) => {
      const categoryId = readUuid(request.params.categoryId, 'categoryId');
      const body = asRecord(request.body);
      if (!Array.isArray(body.updates) || !body.updates.length) throw new ApiError(400, 'VALIDATION_ERROR', 'יש לבחור לפחות מוצר אחד לעדכון');
      const updates = body.updates.map(readBulkUpdate);
      if (new Set(updates.map(update => update.productId)).size !== updates.length) throw new ApiError(400, 'VALIDATION_ERROR', 'מוצר מופיע יותר מפעם אחת');
      response.json(await service.updateBulkProducts(categoryId, updates, actor));
    }),
    productDetails: guard(async (request, response, actor) => {
      const catalog = await service.listProducts(1, readUuid(request.params.productId, 'productId'));
      if (!catalog.data[0]) throw new ApiError(404, 'CATALOG_ITEM_NOT_FOUND', 'Product not found');
      response.json((await withImageUrls(catalog, storage, { policy: 'admin-product-catalog', adminUserId: actor })).data[0]);
    }),
    updateProduct: guard(async (request, response, actor) => {
      const body = asRecord(request.body);
      response.json(await service.updateProduct({
        productId: readUuid(request.params.productId, 'productId'),
        categoryId: readUuid(body.categoryId, 'categoryId'), name: readText(body.name, 'name'),
        description: readNullableText(body.description, 'description'),
        setSize: readPositiveInteger(body.setSize, 'setSize'), pricePerUnit: body.pricePerUnit === null ? null : readMoney(body.pricePerUnit, 'pricePerUnit'),
        availableItems: readNonNegativeInteger(body.availableItems, 'availableItems'), displayOrder: readNonNegativeInteger(body.displayOrder, 'displayOrder'),
        status: readEnum(body.status, ['draft', 'active', 'hidden', 'sold_out', 'archived'] as const, 'status'),
        version: readText(body.version, 'version'),
      }, actor));
    }),
    updateVariant: guard(async (request, response, actor) => {
      const body = asRecord(request.body);
      response.json(await service.updateVariant({
        productVariantId: readUuid(request.params.productVariantId, 'productVariantId'),
        name: readText(body.name, 'name'), pricePerUnit: readMoney(body.pricePerUnit, 'pricePerUnit'),
        lowStockThresholdSets: readNonNegativeInteger(body.lowStockThresholdSets, 'lowStockThresholdSets'),
        defaultProductionQuantitySets: readPositiveInteger(body.defaultProductionQuantitySets, 'defaultProductionQuantitySets'),
        status: readEnum(body.status, ['active', 'hidden', 'sold_out', 'archived'] as const, 'status'),
        version: readText(body.version, 'version'),
      }, actor));
    }),
    createProduct: guard(async (request, response, adminUserId) => {
      const body = asRecord(request.body);
      const result = await service.createProduct({
        categoryId: readUuid(body.categoryId, 'categoryId'),
        name: readText(body.name, 'name'),
        description: readNullableText(body.description, 'description'),
        setSize: readPositiveInteger(body.setSize, 'setSize'), pricePerUnit: readMoney(body.pricePerUnit, 'pricePerUnit'),
        availableItems: readNonNegativeInteger(body.availableItems, 'availableItems'), displayOrder: readNonNegativeInteger(body.displayOrder, 'displayOrder'),
      }, adminUserId);
      response.status(201).json(result);
    }),
    createVariant: guard(async () => {
      throw new ApiError(422, 'VARIANTS_DISABLED', 'יצירת וריאציות חדשות אינה זמינה כעת; יש ליצור מוצר פשוט');
    }),
    createImage: guard(async (request, response, adminUserId) => {
      const body = asRecord(request.body);
      const original = readText(body.storagePath, 'storagePath');
      const thumbnail = body.thumbnailStoragePath === undefined ? undefined : readText(body.thumbnailStoragePath, 'thumbnailStoragePath');
      if (thumbnail && (!isProductOriginalPath(original) || thumbnail !== productThumbnailPath(original))) throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid product thumbnail path');
      if (thumbnail) {
        if (!storage) throw new ApiError(503, 'MEDIA_STORAGE_UNAVAILABLE', 'Media storage is unavailable');
        await storage.createSignedUrl(PRODUCT_MEDIA_BUCKET, thumbnail);
      }
      const result = await service.createImage({
        productId: readUuid(request.params.productId, 'productId'),
        productVariantId: body.productVariantId === null || body.productVariantId === undefined
          ? null : readUuid(body.productVariantId, 'productVariantId'),
        storagePath: original,
        ...(thumbnail ? { thumbnailStoragePath: thumbnail } : {}),
        altText: readText(body.altText, 'altText'),
        sortOrder: readNonNegativeInteger(body.sortOrder, 'sortOrder'),
        isPrimary: body.isPrimary === undefined ? undefined : readBoolean(body.isPrimary, 'isPrimary'),
      }, adminUserId);
      response.status(201).json(result);
    }),
    updateImage: guard(async (request, response, adminUserId) => {
      const body = asRecord(request.body);
      const thumbnail = body.thumbnailStoragePath === undefined ? undefined : readText(body.thumbnailStoragePath, 'thumbnailStoragePath');
      if (thumbnail) {
        const original = thumbnail.slice(0, -'.thumb.webp'.length);
        if (!isProductOriginalPath(original) || thumbnail !== productThumbnailPath(original)) throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid product thumbnail path');
        if (!storage) throw new ApiError(503, 'MEDIA_STORAGE_UNAVAILABLE', 'Media storage is unavailable');
        await storage.createSignedUrl(PRODUCT_MEDIA_BUCKET, thumbnail);
      }
      const result = await service.updateImage({
        imageId: readUuid(request.params.imageId, 'imageId'),
        version: readText(body.version, 'version'),
        altText: body.altText === undefined ? undefined : readText(body.altText, 'altText'),
        sortOrder: body.sortOrder === undefined ? undefined : readNonNegativeInteger(body.sortOrder, 'sortOrder'),
        isPrimary: body.isPrimary === undefined ? undefined : readBoolean(body.isPrimary, 'isPrimary'),
        ...(thumbnail ? { thumbnailStoragePath: thumbnail } : {}),
      }, adminUserId);
      response.status(200).json(result);
    }),
    listGallery: guard(async (_request, response) => {
      const images = await service.listGallery();
      const urls = storage ? await galleryUrls(images.map(image => image.storagePath), storage) : [];
      response.json(images.map((image, index) => ({ ...image, ...urls[index] })));
    }),
    reorderGallery: guard(async (request, response, actor) => {
      const body = asRecord(request.body);
      if (!Array.isArray(body.imageIds)) throw new ApiError(400, 'VALIDATION_ERROR', 'imageIds must be an array');
      await service.reorderGallery(body.imageIds.map((id) => readUuid(id, 'imageId')), actor);
      response.status(204).end();
    }),
    addGalleryImage: guard(async (request, response, actor) => {
      const body = asRecord(request.body);
      response.status(201).json(await service.addGalleryImage(readText(body.storagePath, 'storagePath'), readNonNegativeInteger(body.sortOrder, 'sortOrder'), actor));
    }),
    setGalleryActive: guard(async (request, response, actor) => {
      const body = asRecord(request.body);
      await service.setGalleryActive(readUuid(request.params.imageId, 'imageId'), readBoolean(body.isActive, 'isActive'), actor);
      response.status(204).end();
    }),
    setGalleryFeatured: guard(async (request, response, actor) => {
      await service.setGalleryFeatured(readUuid(request.params.imageId, 'imageId'), actor);
      response.status(204).end();
    }),
    deleteImage: guard(async (request, response, actor) => {
      if (!storage) throw new ApiError(503, 'MEDIA_STORAGE_UNAVAILABLE', 'Media storage is unavailable');
      const result = await service.deleteImage(readUuid(request.params.imageId, 'imageId'), actor);
      try {
        if (result.thumbnailStoragePath && !pairedThumbnail(result.storagePath)) await storage.remove(result.bucket, result.thumbnailStoragePath);
        await storage.remove(result.bucket, result.storagePath);
      }
      catch { throw new ApiError(503, 'MEDIA_DELETE_RETRY_REQUIRED', 'Image cleanup failed in storage'); }
      await service.completeImageDelete(readUuid(request.params.imageId, 'imageId'), actor);
      response.status(204).end();
    }),
  };
}

async function withImageUrls(catalog: ManagedCatalog, storage?: StorageService, scope?: AdminMediaScope): Promise<ManagedCatalog> {
  if (!storage) return catalog;
  const images = [...catalog.categories.flatMap(category => category.previewImages ?? []), ...catalog.data.flatMap(product => product.images)];
  const sign = (paths: string[]) => storage.createSignedUrls
    ? storage.createSignedUrls(PRODUCT_MEDIA_BUCKET, [...new Set(paths)], scope)
    : Promise.all([...new Set(paths)].map(async path => [path, await storage.createSignedUrl(PRODUCT_MEDIA_BUCKET, path, scope)] as const)).then(entries => new Map(entries));
  const preferred = (image: { storagePath: string; thumbnailStoragePath?: string | null }) => image.thumbnailStoragePath || pairedThumbnail(image.storagePath) || image.storagePath;
  let urls;
  try { urls = await sign(images.map(preferred)); }
  catch (error) {
    if (!images.some(image => preferred(image) !== image.storagePath)) throw error;
    urls = await sign(images.map(image => image.storagePath));
  }
  const withUrl = <T extends { storagePath: string; thumbnailStoragePath?: string | null }>(image: T) => {
    const signed = urls.get(preferred(image)) ?? urls.get(image.storagePath);
    if (!signed) throw new Error('Media URL generation failed');
    return { ...image, url: signed.url };
  };
  return { ...catalog,
    categories: catalog.categories.map(category => ({ ...category, previewImages: (category.previewImages ?? []).map(withUrl) })),
    data: catalog.data.map(product => ({ ...product, images: product.images.map(withUrl) })),
  };
}

function withAdmin(resolveAdminUserId: AdminUserResolver, handler: (request: Request, response: Response, adminUserId: string) => Promise<void>) {
  return async (request: Request, response: Response): Promise<void> => {
    const resolution = await resolveAdminUserId(request);
    if (resolution.status === 'unauthenticated') throw new ApiError(401, 'AUTHENTICATION_REQUIRED', 'Authentication required');
    if (resolution.status === 'forbidden') throw new ApiError(403, 'ADMIN_ACCESS_REQUIRED', 'Active admin access required');
    if (resolution.role !== 'operations_manager') throw new ApiError(403, 'OPERATIONS_MANAGER_REQUIRED', 'Operations manager access required');
    response.setHeader('Cache-Control', 'no-store');
    await handler(request, response, resolution.adminUserId);
  };
}

function asRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ApiError(400, 'VALIDATION_ERROR', 'JSON object body is required');
  return value as Record<string, unknown>;
}

function readText(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new ApiError(400, 'VALIDATION_ERROR', `${field} is required`, { [field]: 'required' });
  return value.trim();
}

function readNullableText(value: unknown, field: string): string | null {
  if (value === null || value === undefined) return null;
  return readText(value, field);
}

function readBulkUpdate(value: unknown): BulkProductUpdate {
  const row = asRecord(value);
  const fields = ['pricePerUnit', 'description', 'setSize', 'status'];
  if (Object.keys(row).some(key => !['productId', 'version', ...fields].includes(key)) || !fields.some(key => key in row)) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'ניתן לעדכן מחיר, תיאור, כמות לסט ומצב פרסום');
  }
  const version = readText(row.version, 'version');
  if (!/^\d+(\.\d+)?$/.test(version)) throw new ApiError(400, 'VALIDATION_ERROR', 'גרסת המוצר אינה תקינה');
  return { productId: readUuid(row.productId, 'productId').toLowerCase(), version,
    ...('pricePerUnit' in row ? { pricePerUnit: readMoney(row.pricePerUnit, 'pricePerUnit') } : {}),
    ...('description' in row ? { description: readNullableText(row.description, 'description') } : {}),
    ...('setSize' in row ? { setSize: readPositiveInteger(row.setSize, 'setSize') } : {}),
    ...('status' in row ? { status: readEnum(row.status, ['draft', 'active', 'hidden', 'sold_out', 'archived'] as const, 'status') } : {}) };
}

function readUuid(value: unknown, field: string): string {
  const text = readText(value, field);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(text)) {
    throw new ApiError(400, 'VALIDATION_ERROR', `${field} must be a UUID`, { [field]: 'invalid UUID' });
  }
  return text;
}

function readPositiveInteger(value: unknown, field: string): number {
  const number = readNumber(value, field);
  if (!Number.isSafeInteger(number) || number < 1 || number > 2147483647) throw new ApiError(400, 'VALIDATION_ERROR', `${field} must be a positive integer`);
  return number;
}

function readNonNegativeInteger(value: unknown, field: string): number {
  const number = readNumber(value, field);
  if (!Number.isSafeInteger(number) || number < 0 || number > 2147483647) throw new ApiError(400, 'VALIDATION_ERROR', `${field} must be a non-negative integer`);
  return number;
}

function readNumber(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new ApiError(400, 'VALIDATION_ERROR', `${field} must be a number`);
  return value;
}

function readMoney(value: unknown, field: string): string {
  if ((typeof value !== 'string' && typeof value !== 'number') || !/^\d+(\.\d{1,2})?$/.test(String(value))) {
    throw new ApiError(400, 'VALIDATION_ERROR', `${field} must be a non-negative amount with up to two decimals`);
  }
  if (!Number.isFinite(Number(value)) || Number(value) > 9999999999.99) throw new ApiError(400, 'VALIDATION_ERROR', 'Amount is too large');
  return Number(value).toFixed(2);
}

function readBoolean(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') throw new ApiError(400, 'VALIDATION_ERROR', `${field} must be boolean`);
  return value;
}

function readAttributes(value: unknown): Record<string, unknown> | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'object' || Array.isArray(value)) throw new ApiError(400, 'VALIDATION_ERROR', 'attributes must be an object');
  return value as Record<string, unknown>;
}

function readEnum<T extends string>(value: unknown, allowed: readonly T[], field: string): T {
  if (typeof value !== 'string' || !allowed.includes(value as T)) throw new ApiError(400, 'VALIDATION_ERROR', `${field} is invalid`);
  return value as T;
}
