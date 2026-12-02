import type { OrderStatus } from '../../entities/admin.types.js';

export interface HomeItem {
  orderItemId: string; productName: string; variantName: string; quantitySets: number; setSize: number | null;
  categoryName: string; productId: string | null; productVariantId: string | null;
  imageUrl: string | null;
}
export interface HomeOrder {
  orderId: string; orderNumber: string; status: OrderStatus; paymentStatus: string; isTest?: boolean;
  deliveryDate: string; city: string; address: string; zoneName: string | null; version: string; packageCount: number | null;
  items: HomeItem[];
  bundles?: Array<{ orderBundleId: string; bundleName: string; categoryName: string; quantity: number; imageUrl?: string | null;
    components: Array<{ productId: string; productName: string; quantity: number; imageUrl?: string | null }> }>;
}
export interface HomeOrdersResponse { from: string; to: string; orders: HomeOrder[]; }
export type TaskStage = 'open' | 'in_progress' | 'closed';
export interface HomeTaskEvent { status: TaskStage; note: string | null; createdAt: string; }
export interface HomeTask {
  taskId: string; source: 'manual' | 'system'; title: string; description: string | null;
  status: TaskStage; orderId: string | null; version: string; createdAt: string;
  history: HomeTaskEvent[];
}
