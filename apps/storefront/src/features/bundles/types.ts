export interface BundleImage { imageId: string; url: string; thumbnailUrl?: string; altText: string; isPrimary: boolean; sortOrder: number }
export interface BundleProduct { productId: string; categoryId: string; name: string; pricePerUnit: string; availableItems: number; image: { url: string; altText: string } | null }
export type BundleCompositionMode = 'automatic' | 'preset' | 'fixed';
export interface BundleComponent { productId: string; quantity: number }
export interface Bundle { bundleId: string; categoryId: string; categoryName: string; categorySlug: string; name: string; description: string | null; unitCount: number; images: BundleImage[]; compositionMode?: BundleCompositionMode; defaultComponents?: BundleComponent[]; compositionReady?: boolean }
export interface BundleResponse { bundles: Bundle[]; products: BundleProduct[] }
export type Selection = Record<string, number>;
