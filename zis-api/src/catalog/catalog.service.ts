import type { StorageService } from '../storage/storage.service.js';
import { displayUrls, requestSigner } from '../storage/display-urls.js';
import { PRODUCT_MEDIA_BUCKET } from '../contracts/media.contracts.js';
import type { CatalogImage, CatalogProduct, CatalogVariant, CatalogQuery } from '../contracts/catalog.contracts.js';
import type { CatalogProductRecord, CatalogRepository, CatalogService } from './catalog.types.js';

export type CatalogMediaUrlResolver = (bucket: typeof PRODUCT_MEDIA_BUCKET, storagePath: string) => Promise<string>;

export function createCatalogService(repository: CatalogRepository, source: CatalogMediaUrlResolver | StorageService): CatalogService {
  return {
    async listCategories() {
      return repository.listCategories();
    },
    async listProducts(query: CatalogQuery) {
      const page = await repository.listProducts(query);
      const resolveMediaUrl = requestSigner(PRODUCT_MEDIA_BUCKET, source);
      return { data: await Promise.all(page.products.map((product) => mapProduct(product, resolveMediaUrl))), totalItems: page.totalItems };
    },
    async getProduct(productId: string) {
      const product = await repository.getProduct(productId);
      return product ? mapProduct(product, requestSigner(PRODUCT_MEDIA_BUCKET, source)) : null;
    },
  };
}

async function mapProduct(record: CatalogProductRecord, resolveMediaUrl: (path: string) => Promise<string>): Promise<CatalogProduct> {
  const [productImages, variants] = await Promise.all([
    mapImages(record.images, resolveMediaUrl),
    Promise.all(record.variants.map(async (variant) => {
      const images = await mapImages(variant.images, resolveMediaUrl);
      return {
        productVariantId: variant.productVariantId,
        name: variant.name,
        productCode: variant.productCode,
        pricePerUnit: variant.pricePerUnit,
        availableSets: variant.availableSets,
        isDefault: variant.isDefault,
        attributes: variant.attributes,
        primaryImage: images.find((image) => image.imageType === 'primary') ?? null,
        gallery: images,
      } satisfies CatalogVariant;
    })),
  ] as const);
  return {
    productId: record.productId,
    category: record.category,
    name: record.name,
    description: record.description,
    setSize: record.setSize,
    pricePerUnit: record.pricePerUnit,
    availableSets: record.availableSets,
    displayOrder: record.displayOrder,
    primaryImage: productImages.find((image) => image.imageType === 'primary') ?? null,
    gallery: productImages,
    variants,
  };
}

async function mapImages(images: CatalogProductRecord['images'], resolveMediaUrl: (path: string) => Promise<string>): Promise<CatalogImage[]> {
  return Promise.all(images.map(async (image) => ({
    imageId: image.imageId,
    ...await displayUrls(image.storagePath, resolveMediaUrl, image.thumbnailStoragePath),
    altText: image.altText,
    imageType: image.imageType,
    sortOrder: image.sortOrder,
  })));
}
