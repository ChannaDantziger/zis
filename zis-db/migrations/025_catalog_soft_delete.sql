-- Prepare only. Apply manually after verifying 020–024 and backing up the database.
begin;

alter table public.products add column deleted_at timestamptz;
update public.products set deleted_at=updated_at where is_deleted and deleted_at is null;

alter table public.catalog_bundles
  add column is_deleted boolean not null default false,
  add column deleted_at timestamptz;

create index ix_catalog_bundle_default_component_product
  on public.catalog_bundle_default_components(product_id, bundle_id);

commit;
