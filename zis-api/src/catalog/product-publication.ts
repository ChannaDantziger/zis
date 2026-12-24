import type { SqlClient } from '../inventory/postgres-inventory.repository.js';
import { ApiError } from '../http/api-error.js';
import type { ProductStatus } from './admin-catalog-management.types.js';

export async function assertProductPublishable(client: SqlClient, productId: string, status: ProductStatus, productName?: string, pendingPrice?: string) {
  if (status !== 'active') return;
  const result = await client.query<{ valid: boolean }>(`select
    exists(select 1 from public.product_images where product_id=$1 and product_variant_id is null and image_type='primary' and not is_deleted)
    and not exists(select 1 from public.product_variants v where v.product_id=$1 and not v.is_deleted
      and not exists(select 1 from public.product_images i where i.product_variant_id=v.product_variant_id and i.image_type='primary' and not i.is_deleted))
    and exists(select 1 from public.products p join public.categories c on c.category_id=p.category_id
      where p.product_id=$1 and c.status='active' and not c.is_deleted)
    and (exists(select 1 from public.product_variants where product_id=$1 and status='active' and not is_deleted)
      or (exists(select 1 from public.products where product_id=$1 and coalesce($2::numeric,price_per_item) is not null and available_items is not null))) as valid`, [productId, pendingPrice ?? null]);
  if (!result.rows[0]?.valid) throw new ApiError(422, 'PRODUCT_NOT_PUBLISHABLE', `${productName ? `${productName} — ` : ''}פרסום מחייב קטגוריה פעילה, תמונה ראשית ומחיר ומלאי תקינים`);
}
