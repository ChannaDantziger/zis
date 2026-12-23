import { ApiError } from '../http/api-error.js';
import type { SqlClient, SqlClientFactory } from '../inventory/postgres-inventory.repository.js';
import { insertAudit, withTransaction } from './postgres-admin-catalog.repository.js';

export type CatalogItemKind = 'product' | 'bundle';
export interface AffectedBundle { bundleId: string; name: string; compositionMode: 'preset' | 'fixed' }
export interface CatalogDeletionImpact { id: string; name: string; version: string; affectedBundles: AffectedBundle[] }
export interface DeletedCatalogItem { id: string; kind: CatalogItemKind; name: string; categoryName: string; version: string; deletedAt: string | null }
interface LifecycleRow extends Record<string, unknown> { id: string; name: string; version: string; is_deleted: boolean; status: string }

export function createCatalogLifecycleRepository(factory: SqlClientFactory) {
  return {
    async listDeleted(): Promise<DeletedCatalogItem[]> {
      const client = await factory();
      try {
        const result = await client.query<DeletedCatalogItem & Record<string, unknown>>(`select p.product_id as id,'product' as kind,p.name,c.name as "categoryName",
          extract(epoch from p.updated_at)::text as version,p.deleted_at::text as "deletedAt" from public.products p
          join public.categories c on c.category_id=p.category_id where p.is_deleted
          union all select b.bundle_id,'bundle',b.name,c.name,extract(epoch from b.updated_at)::text,b.deleted_at::text
          from public.catalog_bundles b join public.categories c on c.category_id=b.category_id where b.is_deleted
          order by "deletedAt" desc nulls last,name,id`);
        return result.rows;
      } finally { client.release?.(); }
    },
    async deletionImpact(kind: CatalogItemKind, id: string): Promise<CatalogDeletionImpact> {
      const client = await factory();
      try {
        const row = await item(client, kind, id);
        if (row.is_deleted) throw new ApiError(404, 'CATALOG_ITEM_NOT_FOUND', 'הפריט כבר נמחק');
        return { id, name: row.name, version: row.version, affectedBundles: kind === 'product' ? await affectedBundles(client, id) : [] };
      } finally { client.release?.(); }
    },
    async deleteCatalogItem(kind: CatalogItemKind, id: string, version: string, confirmedBundleIds: string[], actor: string) {
      return withTransaction(factory, async client => {
        const before = await item(client, kind, id, true);
        if (before.is_deleted) return { affectedBundles: [] as AffectedBundle[] };
        checkVersion(before, version);
        const affected = kind === 'product' ? await affectedBundles(client, id) : [];
        const confirmed = new Set(confirmedBundleIds);
        if (affected.some(bundle => !confirmed.has(bundle.bundleId))) throw new ApiError(409, 'CATALOG_DEPENDENCIES_CHANGED', 'נוספו מארזים שייחסמו. יש לפתוח שוב את אישור המחיקה.');
        const { table, idColumn } = target(kind);
        const changed = await client.query<LifecycleRow>(`update public.${table} set is_deleted=true,deleted_at=clock_timestamp(),status='${kind === 'product' ? 'archived' : 'hidden'}',
          ${kind === 'product' ? 'archived_at=coalesce(archived_at,now()),' : ''}updated_at=clock_timestamp() where ${idColumn}=$1 returning *,${idColumn} as id,extract(epoch from updated_at)::text as version`, [id]);
        await insertAudit(client, actor, `${kind}.deleted`, table, id, before, { ...changed.rows[0], affectedBundles: affected });
        return { affectedBundles: affected };
      });
    },
    async restoreCatalogItem(kind: CatalogItemKind, id: string, version: string, actor: string) {
      return withTransaction(factory, async client => {
        const before = await item(client, kind, id, true);
        if (!before.is_deleted) return;
        checkVersion(before, version);
        const { table, idColumn } = target(kind);
        const changed = await client.query<LifecycleRow>(`update public.${table} set is_deleted=false,${kind === 'bundle' ? 'deleted_at=null,' : ''}status='hidden',
          ${kind === 'product' ? 'archived_at=null,' : ''}updated_at=clock_timestamp() where ${idColumn}=$1 returning *`, [id]);
        await insertAudit(client, actor, `${kind}.restored`, table, id, before, changed.rows[0]);
      });
    },
  };
}

function target(kind: CatalogItemKind) { return kind === 'product' ? { table: 'products', idColumn: 'product_id' } : { table: 'catalog_bundles', idColumn: 'bundle_id' }; }

async function item(client: SqlClient, kind: CatalogItemKind, id: string, lock = false) {
  const { table, idColumn } = target(kind);
  const result = await client.query<LifecycleRow>(`select *,${idColumn} as id,extract(epoch from updated_at)::text as version from public.${table} where ${idColumn}=$1${lock ? ' for update' : ''}`, [id]);
  if (!result.rows[0]) throw new ApiError(404, 'CATALOG_ITEM_NOT_FOUND', 'הפריט לא נמצא');
  return result.rows[0];
}

async function affectedBundles(client: SqlClient, productId: string) {
  const result = await client.query<AffectedBundle & Record<string, unknown>>(`select b.bundle_id as "bundleId",b.name,b.composition_mode as "compositionMode"
    from public.catalog_bundle_default_components d join public.catalog_bundles b on b.bundle_id=d.bundle_id
    where d.product_id=$1 and not b.is_deleted and b.composition_mode in ('preset','fixed') order by b.name,b.bundle_id`, [productId]);
  return result.rows;
}

function checkVersion(row: LifecycleRow, version: string) {
  if (row.version !== version) throw new ApiError(409, 'CATALOG_VERSION_CONFLICT', 'הפריט השתנה. רענני ונסי שוב.');
}
