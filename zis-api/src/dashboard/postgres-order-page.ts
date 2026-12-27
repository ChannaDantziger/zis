import type { SqlClientFactory } from '../inventory/postgres-inventory.repository.js';
import type { AdminOrderPage, AdminOrderPageQuery } from './dashboard.types.js';
import { ORDER_STATUSES, type OrderStatus } from '../domain/order-status.js';
import { hasOrderBundles, listOrdersWithClient, orderFilters } from './postgres-order-list.js';

export async function readOrderPage(factory: SqlClientFactory, query: AdminOrderPageQuery): Promise<AdminOrderPage> {
  const client = await factory();
  try {
    await client.query('begin isolation level repeatable read read only');
    const { values, filters, scope, stage } = orderFilters(query);
    const hasBundles = await hasOrderBundles(client);
    const hasItems = hasBundles ? `(exists (select 1 from public.order_items item where item.order_id = o.order_id)
      or exists (select 1 from public.order_bundles b where b.order_id = o.order_id))`
      : `exists (select 1 from public.order_items item where item.order_id = o.order_id)`;
    let totalItems: number;
    let statusCounts: AdminOrderPage['statusCounts'];
    if (query.includeStatusCounts) {
      // The tabs share the day, city and product. Only the page total uses the active stage.
      const filtered = stage.length ? ' filter (where ' + stage.join(' and ') + ')' : '';
      const counts = await client.query<{ stage: OrderStatus | 'payment_pending'; count: number; selected: number }>(
        `select case when o.status = 'ordered' and o.payment_status = 'pending'
                    then 'payment_pending' else o.status::text end as stage,
                count(*)::int as count, (count(*)${filtered})::int as selected
           from public.orders o
          where ${scope.join(' and ')} and ${hasItems}
          group by 1`, values,
      );
      statusCounts = Object.fromEntries([...ORDER_STATUSES, 'payment_pending'].map(key => [key, 0])) as NonNullable<AdminOrderPage['statusCounts']>;
      totalItems = 0;
      for (const row of counts.rows) {
        statusCounts[row.stage] = Number(row.count);
        totalItems += Number(row.selected);
      }
    } else {
      const count = await client.query<{ count: number }>(`select count(*)::int as count from public.orders o
        where ${filters.join(' and ')} and ${hasItems}`, values);
      totalItems = Number(count.rows[0]?.count ?? 0);
    }
    const data = await listOrdersWithClient(client, query, query.pageSize, (query.page - 1) * query.pageSize, hasBundles);
    const variants = await client.query<{ value: string; label: string }>(`select oi.product_variant_id::text as value,
      min(oi.product_name_snapshot || ' · ' || oi.variant_name_snapshot) as label
      from public.order_items oi join public.orders o on o.order_id = oi.order_id
      where o.delivery_date = $1 and oi.product_variant_id is not null
      group by oi.product_variant_id order by label, value`, [query.deliveryDate]);
    await client.query('commit');
    return { data, ...(statusCounts && { statusCounts }), variants: variants.rows, page: { page: query.page, pageSize: query.pageSize, totalItems, totalPages: Math.ceil(totalItems / query.pageSize) } };
  } catch (error) { await client.query('rollback'); throw error; }
  finally { client.release?.(); }
}
