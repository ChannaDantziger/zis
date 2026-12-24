-- Prepare only. Apply manually after verifying the migration ledger and migration 022.
begin;

alter table public.catalog_bundles
  add column composition_mode text not null default 'automatic'
    check (composition_mode in ('automatic', 'preset', 'fixed'));

create table public.catalog_bundle_default_components (
  bundle_id uuid not null references public.catalog_bundles(bundle_id) on delete cascade,
  product_id uuid not null references public.products(product_id) on delete restrict,
  quantity_per_bundle integer not null check (quantity_per_bundle > 0),
  primary key (bundle_id, product_id)
);
alter table public.catalog_bundle_default_components enable row level security;

alter table public.order_bundles
  add column composition_mode_snapshot text not null default 'automatic'
    check (composition_mode_snapshot in ('automatic', 'preset', 'fixed'));

commit;
