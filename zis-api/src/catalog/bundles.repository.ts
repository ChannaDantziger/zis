import { ApiError } from '../http/api-error.js';
import type { SqlClientFactory } from '../inventory/postgres-inventory.repository.js';
import { insertAudit, withTransaction } from './postgres-admin-catalog.repository.js';
import { bundleComponentsSql, bundleBlockedComponentNamesSql, readBundleComposition, saveBundleComposition, validateBundleComposition, type BundleComposition } from './bundle-composition.repository.js';

export interface BundleInput { categoryId: string; name: string; description: string | null; unitCount: number; status: 'draft' | 'hidden' | 'active'; version?: string; composition?: BundleComposition }
export type BundlesRepository = ReturnType<typeof createBundlesRepository>;
export function createBundlesRepository(factory: SqlClientFactory) {
  return {
    async list(categoryId: string) {
      const client = await factory();
      try {
        const result = await client.query<{ bundle: Record<string, unknown> }>(`select jsonb_build_object(
          'bundleId',b.bundle_id,'categoryId',b.category_id,'name',b.name,'description',b.description,
          'unitCount',b.unit_count,'status',b.status,'version',extract(epoch from b.updated_at)::text,
          'compositionMode',b.composition_mode,'defaultComponents',${bundleComponentsSql},
          'blockedComponentNames',${bundleBlockedComponentNamesSql},
          'categoryActive', exists(select 1 from public.categories c where c.category_id=b.category_id and c.status='active' and not c.is_deleted),
          'images',coalesce((select jsonb_agg(jsonb_build_object(
            'imageId',i.image_id,'storagePath',i.storage_path,'altText',i.alt_text,
            'sortOrder',i.sort_order,'isPrimary',i.is_primary,'isDeleted',i.is_deleted,'version',extract(epoch from i.updated_at)::text)
            order by i.sort_order,i.created_at,i.image_id)
            from public.catalog_bundle_images i where i.bundle_id=b.bundle_id),'[]'::jsonb))
          as bundle from public.catalog_bundles b where b.category_id=$1 and not b.is_deleted order by b.created_at,b.bundle_id`, [categoryId]);
        return result.rows.map(({ bundle }): Record<string, unknown> => ({ ...bundle, effectiveStatus: Array.isArray(bundle.blockedComponentNames) && bundle.blockedComponentNames.length ? 'blocked' : bundle.status }));
      } finally { client.release?.(); }
    },
    async save(id: string | undefined, input: BundleInput, actor: string) {
      return withTransaction(factory, async client => {
        const category = await client.query<{ status: string }>('select category_id,status from public.categories where category_id=$1 and not is_deleted for share', [input.categoryId]);
        if (!category.rows[0]) throw new ApiError(404, 'CATEGORY_NOT_FOUND', 'הקטגוריה לא נמצאה');
        if (!id) {
          if (input.status !== 'draft') throw new ApiError(422, 'BUNDLE_DRAFT_REQUIRED', 'יש ליצור מארז כטיוטה ולהוסיף תמונה לפני הפרסום');
          const composition: BundleComposition = input.composition ?? { compositionMode: 'automatic', defaultComponents: [] };
          await validateBundleComposition(client, composition, input.categoryId, input.unitCount, false);
          const created = await client.query<{ bundle_id: string }>(`insert into public.catalog_bundles(category_id,name,description,unit_count,status,composition_mode)
            values($1,$2,$3,$4,'draft',$5) returning bundle_id`, [input.categoryId,input.name,input.description,input.unitCount,composition.compositionMode]);
          const bundleId = created.rows[0]!.bundle_id;
          if (composition.defaultComponents.length) await saveBundleComposition(client, bundleId, composition);
          await insertAudit(client, actor, 'bundle.created', 'catalog_bundles', bundleId, null, { ...input, ...composition });
          return { bundleId };
        }
        const before = await client.query<Record<string, unknown>>('select *,extract(epoch from updated_at)::text as version from public.catalog_bundles where bundle_id=$1 for update', [id]);
        if (!before.rows[0] || before.rows[0].is_deleted) throw new ApiError(404, 'BUNDLE_NOT_FOUND', 'המארז לא נמצא');
        if (before.rows[0].version !== input.version) throw new ApiError(409, 'CATALOG_VERSION_CONFLICT', 'המארז השתנה. יש לרענן ולנסות שוב');
        if (before.rows[0].category_id !== input.categoryId) throw new ApiError(409, 'CATEGORY_CHANGE_NOT_ALLOWED', 'לא ניתן להעביר מארז לקטגוריה אחרת');
        const previous = await readBundleComposition(client, id, (before.rows[0].composition_mode ?? 'automatic') as BundleComposition['compositionMode']);
        const composition = input.composition ?? previous;
        await validateBundleComposition(client, composition, input.categoryId, input.unitCount, input.status === 'active');
        if (input.status === 'active') {
          if (category.rows[0].status !== 'active') throw new ApiError(422, 'BUNDLE_CATEGORY_INACTIVE', 'לא ניתן לפרסם מארז בקטגוריה מוסתרת');
          const primary = await client.query('select image_id from public.catalog_bundle_images where bundle_id=$1 and is_primary and not is_deleted for share', [id]);
          if (!primary.rows[0]) throw new ApiError(422, 'BUNDLE_IMAGE_REQUIRED', 'יש להוסיף תמונה ראשית לפני פרסום המארז');
        }
        await client.query('update public.catalog_bundles set category_id=$2,name=$3,description=$4,unit_count=$5,status=$6,composition_mode=$7 where bundle_id=$1', [id,input.categoryId,input.name,input.description,input.unitCount,input.status,composition.compositionMode]);
        if (input.composition) await saveBundleComposition(client, id, composition);
        await insertAudit(client, actor, 'bundle.updated', 'catalog_bundles', id, { ...before.rows[0], ...previous }, { ...input, ...composition });
        return { bundleId: id };
      });
    },
    async addImage(bundleId: string, storagePath: string, altText: string, actor: string) {
      return withTransaction(factory, async client => {
        const bundle = await client.query('select bundle_id from public.catalog_bundles where bundle_id=$1 and not is_deleted for update', [bundleId]);
        if (!bundle.rows[0]) throw new ApiError(404, 'BUNDLE_NOT_FOUND', 'המארז לא נמצא');
        const existingBundleImage = await client.query<{ image_id: string; bundle_id: string; is_deleted: boolean }>('select image_id,bundle_id,is_deleted from public.catalog_bundle_images where storage_path=$1', [storagePath]);
        if (existingBundleImage.rows[0]) {
          const image = existingBundleImage.rows[0];
          if (image.bundle_id === bundleId && !image.is_deleted) return { imageId: image.image_id };
          throw new ApiError(409, 'MEDIA_SHARED', 'התמונה כבר משויכת למארז');
        }
        const existing = await client.query('select product_image_id from public.product_images where storage_path=$1 and not is_deleted limit 1', [storagePath]);
        if (existing.rows[0]) throw new ApiError(409, 'MEDIA_SHARED', 'התמונה כבר משויכת למוצר');
        const image = await client.query<{ image_id: string }>(`insert into public.catalog_bundle_images(bundle_id,storage_path,alt_text,sort_order,is_primary)
          values($1,$2,$3,coalesce((select max(sort_order)+10 from public.catalog_bundle_images where bundle_id=$1 and not is_deleted),0),
            not exists(select 1 from public.catalog_bundle_images where bundle_id=$1 and not is_deleted and is_primary)) returning image_id`, [bundleId,storagePath,altText]);
        const imageId = image.rows[0]!.image_id;
        await insertAudit(client, actor, 'bundle_image.created', 'catalog_bundle_images', imageId, null, { bundleId, storagePath });
        return { imageId };
      });
    },
    async updateImage(id: string, version: string, altText: string | undefined, sortOrder: number | undefined, isPrimary: boolean | undefined, actor: string) {
      return withTransaction(factory, async client => {
        const owner = await client.query<{ bundle_id: string }>('select bundle_id from public.catalog_bundle_images where image_id=$1 and not is_deleted', [id]);
        if (!owner.rows[0]) throw new ApiError(404, 'IMAGE_NOT_FOUND', 'התמונה לא נמצאה');
        const bundle = await client.query('select bundle_id,is_deleted from public.catalog_bundles where bundle_id=$1 for update', [owner.rows[0].bundle_id]);
        if (!bundle.rows[0] || bundle.rows[0].is_deleted) throw new ApiError(404, 'BUNDLE_NOT_FOUND', 'המארז לא נמצא');
        const before = await client.query<Record<string, unknown> & { bundle_id: string; is_primary: boolean }>('select *,extract(epoch from updated_at)::text as version from public.catalog_bundle_images where image_id=$1 and not is_deleted for update', [id]);
        if (!before.rows[0]) throw new ApiError(404, 'IMAGE_NOT_FOUND', 'התמונה לא נמצאה');
        if (before.rows[0].version !== version) throw new ApiError(409, 'CATALOG_VERSION_CONFLICT', 'התמונה השתנתה. יש לרענן');
        if (isPrimary === true && !before.rows[0].is_primary) {
          await client.query('update public.catalog_bundle_images set is_primary=false where bundle_id=$1 and is_primary and not is_deleted', [before.rows[0].bundle_id]);
        }
        await client.query(`update public.catalog_bundle_images set alt_text=coalesce($2,alt_text),sort_order=coalesce($3,sort_order),
          is_primary=case when $4::boolean then true else is_primary end where image_id=$1`, [id,altText ?? null,sortOrder ?? null,isPrimary === true]);
        await insertAudit(client, actor, 'bundle_image.updated', 'catalog_bundle_images', id, before.rows[0], { altText, sortOrder, isPrimary });
      });
    },
    async markImageDeleted(id: string, actor: string) {
      return withTransaction(factory, async client => {
        const owner = await client.query<{ bundle_id: string }>('select bundle_id from public.catalog_bundle_images where image_id=$1', [id]);
        if (!owner.rows[0]) throw new ApiError(404, 'IMAGE_NOT_FOUND', 'התמונה לא נמצאה');
        const bundle = await client.query('select bundle_id,is_deleted from public.catalog_bundles where bundle_id=$1 for update', [owner.rows[0].bundle_id]);
        if (!bundle.rows[0] || bundle.rows[0].is_deleted) throw new ApiError(404, 'BUNDLE_NOT_FOUND', 'המארז לא נמצא');
        const result = await client.query<{ storage_path: string; bundle_id: string; is_deleted: boolean }>('select storage_path,bundle_id,is_deleted from public.catalog_bundle_images where image_id=$1 for update', [id]);
        const row = result.rows[0];
        if (!row) throw new ApiError(404, 'IMAGE_NOT_FOUND', 'התמונה לא נמצאה');
        const refs = await client.query<{ count: string }>('select count(*)::text as count from public.product_images where storage_path=$1 and not is_deleted', [row.storage_path]);
        if (Number(refs.rows[0]?.count) > 0) throw new ApiError(409, 'MEDIA_SHARED', 'התמונה משותפת ולא ניתן למחוק אותה');
        await client.query('update public.catalog_bundle_images set is_deleted=true where image_id=$1', [id]);
        await client.query(`update public.catalog_bundle_images set is_primary=true where image_id=(
          select image_id from public.catalog_bundle_images where bundle_id=$1 and not is_deleted
          and not exists(select 1 from public.catalog_bundle_images where bundle_id=$1 and not is_deleted and is_primary)
          order by sort_order,created_at,image_id limit 1)`, [row.bundle_id]);
        await insertAudit(client, actor, 'bundle_image.delete_requested', 'catalog_bundle_images', id, row, null);
        return row.storage_path;
      });
    },
    async finishImageDelete(id: string, actor: string) {
      return withTransaction(factory, async client => {
        const row = await client.query('delete from public.catalog_bundle_images where image_id=$1 and is_deleted returning storage_path', [id]);
        if (!row.rows[0]) throw new ApiError(404, 'IMAGE_NOT_FOUND', 'התמונה לא נמצאה');
        await insertAudit(client, actor, 'bundle_image.deleted', 'catalog_bundle_images', id, row.rows[0], null);
      });
    },
  };
}
