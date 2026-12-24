import { ApiError } from '../http/api-error.js';
import type { SqlClient, SqlClientFactory } from '../inventory/postgres-inventory.repository.js';
import type { BulkCatalog, BulkCatalogProduct, BulkProductUpdate } from './admin-catalog-management.types.js';
import { insertAudit, withTransaction } from './postgres-admin-catalog.repository.js';
import { assertProductPublishable } from './product-publication.js';

type ProductRow = BulkCatalogProduct & Record<string, unknown>;
const PRODUCT_FIELDS = `p.product_id as "productId",p.name,p.description,p.price_per_item::text as "pricePerUnit",
  p.set_size as "setSize",p.status,extract(epoch from p.updated_at)::text as version`;
const SIMPLE_PRODUCTS = `p.category_id=$1 and not p.is_deleted
  and not exists(select 1 from public.product_variants v where v.product_id=p.product_id and not v.is_deleted)`;

export async function listBulkProducts(factory: SqlClientFactory, categoryId: string): Promise<BulkCatalog> {
  const client = await factory();
  try {
    const category = await readCategory(client, categoryId);
    const result = await client.query<ProductRow>(`select ${PRODUCT_FIELDS} from public.products p
      where ${SIMPLE_PRODUCTS} order by p.display_order,p.name,p.product_id`, [categoryId]);
    return { categoryId, categoryName: category.name, products: result.rows };
  } finally { client.release?.(); }
}

export async function updateBulkProducts(factory: SqlClientFactory, categoryId: string, updates: BulkProductUpdate[], actor: string) {
  return withTransaction(factory, async client => {
    await readCategory(client, categoryId, true);
    const ids = updates.map(update => update.productId);
    if (!ids.length || new Set(ids).size !== ids.length) throw new ApiError(400, 'VALIDATION_ERROR', 'יש לבחור מוצרים שונים לעדכון');
    const locked = await client.query<ProductRow>(`select ${PRODUCT_FIELDS} from public.products p
      where ${SIMPLE_PRODUCTS} and p.product_id=any($2::uuid[]) order by p.product_id for update of p`, [categoryId, ids]);
    const originals = new Map(locked.rows.map(product => [product.productId, product]));
    if (originals.size !== ids.length) throw new ApiError(409, 'CATALOG_ITEMS_CHANGED', 'אחד המוצרים הוסר או אינו שייך עוד לקטגוריה. רענני את הרשימה ונסי שוב.');
    const changes = updates.map(update => {
      const before = originals.get(update.productId)!;
      const priceChanged = update.pricePerUnit !== undefined && update.pricePerUnit !== before.pricePerUnit;
      const descriptionChanged = update.description !== undefined && update.description !== before.description;
      const setSizeChanged = update.setSize !== undefined && update.setSize !== before.setSize;
      const statusChanged = update.status !== undefined && update.status !== before.status;
      if (before.version !== update.version && (priceChanged || descriptionChanged || setSizeChanged || statusChanged)) {
        throw new ApiError(409, 'CATALOG_VERSION_CONFLICT', `המוצר ${before.name} השתנה. רענני ובדקי את הנתונים לפני שמירה חוזרת.`);
      }
      return { update, before, priceChanged, descriptionChanged, setSizeChanged, statusChanged };
    });
    for (const { update, before, statusChanged } of changes) {
      if (statusChanged && update.status === 'active') await assertProductPublishable(client, before.productId, update.status, before.name, update.pricePerUnit);
    }
    const products: BulkCatalogProduct[] = [];
    let updated = 0;
    for (const { update, before, priceChanged, descriptionChanged, setSizeChanged, statusChanged } of changes) {
      if (!priceChanged && !descriptionChanged && !setSizeChanged && !statusChanged) { products.push(before); continue; }
      const fields: string[] = [];
      const values: unknown[] = [before.productId];
      if (priceChanged) { values.push(update.pricePerUnit); fields.push(`price_per_item=$${values.length}::numeric`); }
      if (descriptionChanged) { values.push(update.description); fields.push(`description=$${values.length}::text`); }
      if (setSizeChanged) { values.push(update.setSize); fields.push(`set_size=$${values.length}::integer`); }
      if (statusChanged) {
        values.push(update.status);
        fields.push(`status=$${values.length}`, `archived_at=case when $${values.length}='archived' then coalesce(archived_at, now()) else null end`);
        if (update.status === 'active') fields.push('deleted_at=null');
      }
      const result = await client.query<ProductRow>(`update public.products p set ${fields.join(',')},updated_at=clock_timestamp()
        where p.product_id=$1 returning ${PRODUCT_FIELDS}`, values);
      const after = result.rows[0];
      if (!after) throw new ApiError(409, 'CATALOG_ITEMS_CHANGED', 'המוצר השתנה בזמן השמירה');
      await insertAudit(client, actor, 'product.bulk_updated', 'products', before.productId,
        { pricePerUnit: before.pricePerUnit, description: before.description, setSize: before.setSize, status: before.status },
        { pricePerUnit: after.pricePerUnit, description: after.description, setSize: after.setSize, status: after.status });
      products.push(after);
      updated++;
    }
    return { products, updated };
  });
}

async function readCategory(client: SqlClient, categoryId: string, lock = false) {
  const category = await client.query<{ name: string }>(`select name from public.categories where category_id=$1 and not is_deleted${lock ? ' for share' : ''}`, [categoryId]);
  if (!category.rows[0]) throw new ApiError(404, 'CATEGORY_NOT_FOUND', 'הקטגוריה לא נמצאה');
  return category.rows[0];
}
