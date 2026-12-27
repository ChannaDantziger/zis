export type ProductStatus = 'draft' | 'active' | 'hidden' | 'sold_out' | 'archived';
export type VariantStatus = Exclude<ProductStatus, 'draft'>;
export interface ManagedVariant {
  productVariantId: string; name: string; productCode: string; pricePerUnit: string;
  availableSets: number; lowStockThresholdSets: number; defaultProductionQuantitySets: number;
  isDefault: boolean; status: VariantStatus; version: string;
}
export interface ManagedProduct {
  productId: string; categoryId: string; name: string; description: string | null;
  setSize: number; pricePerUnit: string | null; availableItems: number; displayOrder: number; status: ProductStatus; version: string;
  isVisible: boolean; visibilityReasons: string[]; variants: ManagedVariant[]; images: ManagedImage[];
}
export interface ManagedImage { imageId: string; productVariantId: string | null; storagePath: string; thumbnailStoragePath?: string | null; url?: string; altText: string; imageType: 'primary' | 'gallery'; sortOrder: number; version: string; }
export interface ManagedGalleryImage { imageId: string; storagePath: string; isActive: boolean; isFeatured: boolean; sortOrder: number; }
export interface ManagedCatalog {
  data: ManagedProduct[]; categories: Array<{ categoryId: string; name: string; sortOrder: number; status: 'active' | 'hidden'; productCount?:number; previewImages?: Array<{productId:string;productName:string;storagePath:string;thumbnailStoragePath?:string|null;url?:string}> }>;
  thumbnailSupported?: boolean;
  page: number; pageSize: number; totalItems: number;
}
export interface UpdateProductInput {
  productId: string; categoryId: string; name: string; description: string | null;
  setSize: number; pricePerUnit: string | null; availableItems: number; displayOrder: number; status: ProductStatus; version: string;
}
export interface UpdateVariantInput {
  productVariantId: string; name: string; pricePerUnit: string; lowStockThresholdSets: number;
  defaultProductionQuantitySets: number; status: VariantStatus; version: string;
}
export interface BulkCatalogProduct {
  productId: string; name: string; description: string | null; pricePerUnit: string | null;
  setSize: number; status: ProductStatus; version: string;
}
export interface BulkCatalog {
  categoryId: string; categoryName: string; products: BulkCatalogProduct[];
}
export interface BulkProductUpdate {
  productId: string; version: string; description?: string | null; pricePerUnit?: string; setSize?: number; status?: ProductStatus;
}
export interface AdminCatalogManagement extends ReturnType<typeof import('./catalog-lifecycle.repository.js').createCatalogLifecycleRepository> {
  listBulkProducts(categoryId: string): Promise<BulkCatalog>;
  updateBulkProducts(categoryId: string, updates: BulkProductUpdate[], actor: string): Promise<{ products: BulkCatalogProduct[]; updated: number }>;
  listProducts(page: number, productId?: string, categoryId?: string): Promise<ManagedCatalog>;
  updateProduct(input: UpdateProductInput, actor: string): Promise<{ productId: string }>;
  updateVariant(input: UpdateVariantInput, actor: string): Promise<{ productVariantId: string }>;
}
