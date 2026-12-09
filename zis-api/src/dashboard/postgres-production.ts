import type { SqlClient } from '../inventory/postgres-inventory.repository.js';
import { summarizeProductionLines, type ProductionLine } from './production-quantities.js';
import type { ProductionSummary } from './dashboard.types.js';

export async function readProduction(client: SqlClient, date: string): Promise<ProductionSummary[]> {
  const schema = await client.query<{ present: boolean }>(`select to_regclass('public.order_bundles') is not null as present`);
  const bundleLines = schema.rows[0]?.present ? `union all
    select o.order_id, concat(b.order_bundle_id, ':', c.product_id), c.product_id, null::uuid,
           c.product_name_snapshot, ''::text, c.quantity_per_bundle, b.quantity, o.has_open_task
      from eligible_orders o join public.order_bundles b on b.order_id = o.order_id
      join public.order_bundle_components c on c.order_bundle_id = b.order_bundle_id` : '';
  const result = await client.query<ProductionLine>(`
    with eligible_orders as (
      select o.order_id, exists(select 1 from public.admin_tasks task
        where task.order_id = o.order_id and task.status = 'open') as has_open_task
        from public.orders o
       where o.delivery_date = $1 and o.payment_status = 'paid' and o.status in ('ordered', 'in_preparation')
    )
    select o.order_id as "orderId", oi.order_item_id::text as "sourceId", oi.product_id as "productId",
           oi.product_variant_id as "productVariantId", oi.product_name_snapshot as "productName",
           oi.variant_name_snapshot as "variantName", oi.quantity_sets as quantity,
           oi.set_size_snapshot as multiplier, o.has_open_task as "hasOpenTask"
      from eligible_orders o join public.order_items oi on oi.order_id = o.order_id
    ${bundleLines}
    order by "orderId", "sourceId"`, [date]);
  return summarizeProductionLines(result.rows);
}
