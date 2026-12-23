import type { BundleComponentInput, BundleCompositionMode } from '../contracts/commerce.contracts.js';
import { ApiError } from '../http/api-error.js';
import type { SqlClient } from '../inventory/postgres-inventory.repository.js';

export interface BundleComposition { compositionMode: BundleCompositionMode; defaultComponents: BundleComponentInput[] }

export const bundleComponentsSql = `coalesce((select jsonb_agg(jsonb_build_object('productId',d.product_id,'quantity',d.quantity_per_bundle) order by d.product_id)
  from public.catalog_bundle_default_components d where d.bundle_id=b.bundle_id),'[]'::jsonb)`;

const blockedProduct = `(p.is_deleted or (p.deleted_at is not null and p.status<>'active'))`;
export const bundleBlockedComponentsSql = `exists(select 1 from public.catalog_bundle_default_components d
  join public.products p on p.product_id=d.product_id where d.bundle_id=b.bundle_id and ${blockedProduct})`;
export const bundleBlockedComponentNamesSql = `coalesce((select jsonb_agg(p.name order by p.name,p.product_id)
  from public.catalog_bundle_default_components d join public.products p on p.product_id=d.product_id where d.bundle_id=b.bundle_id and ${blockedProduct}),'[]'::jsonb)`;

export async function readBundleComposition(client: SqlClient, bundleId: string, mode: BundleCompositionMode): Promise<BundleComposition> {
  if (mode === 'automatic') return { compositionMode: mode, defaultComponents: [] };
  const result = await client.query<BundleComponentInput & Record<string, unknown>>(`select product_id as "productId",quantity_per_bundle as quantity
    from public.catalog_bundle_default_components where bundle_id=$1 order by product_id`, [bundleId]);
  return { compositionMode: mode, defaultComponents: result.rows };
}

export async function validateBundleComposition(client: SqlClient, composition: BundleComposition, categoryId: string, unitCount: number, active: boolean) {
  const components = composition.defaultComponents;
  if (!['automatic', 'preset', 'fixed'].includes(composition.compositionMode)) invalid('סוג הרכב אינו תקין');
  if (composition.compositionMode === 'automatic') {
    if (components.length) invalid('הרכב אוטומטי אינו כולל רכיבים מוגדרים מראש');
    return;
  }
  const ids = components.map(component => component.productId);
  if (ids.length > 100 || new Set(ids).size !== ids.length || components.some(component => !Number.isSafeInteger(component.quantity) || component.quantity < 1 || component.quantity > 1_000_000)) invalid('הרכב המארז אינו תקין');
  const total = components.reduce((sum, component) => sum + component.quantity, 0);
  if (total > unitCount || (active && total !== unitCount)) invalid('סכום הרכיבים חייב להתאים למספר היחידות במארז לפני הפרסום');
  if (!ids.length) return;
  const result = await client.query<{ product_id: string; eligible: boolean }>(`select p.product_id,
    (p.status='active' and p.price_per_item is not null and exists(select 1 from public.product_images i
      where i.product_id=p.product_id and i.product_variant_id is null and i.image_type='primary' and not i.is_deleted)) as eligible
    from public.products p where p.product_id=any($1::uuid[]) and p.category_id=$2 and not p.is_deleted
      and not exists(select 1 from public.product_variants v where v.product_id=p.product_id and not v.is_deleted)
    order by p.product_id for share of p`, [ids, categoryId]);
  if (result.rows.length !== ids.length) invalid('יש לבחור מוצרים פשוטים מאותה קטגוריה');
  if (active && result.rows.some(row => !row.eligible)) invalid('יש לבחור רק מוצרים פעילים עם מחיר ותמונה ראשית לפני הפרסום');
}

export async function saveBundleComposition(client: SqlClient, bundleId: string, composition: BundleComposition) {
  await client.query('delete from public.catalog_bundle_default_components where bundle_id=$1', [bundleId]);
  for (const component of composition.defaultComponents) {
    await client.query('insert into public.catalog_bundle_default_components(bundle_id,product_id,quantity_per_bundle) values($1,$2,$3)', [bundleId, component.productId, component.quantity]);
  }
}

function invalid(message: string): never { throw new ApiError(422, 'BUNDLE_COMPOSITION_INVALID', message); }
