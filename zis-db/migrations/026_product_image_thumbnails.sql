-- Prepare only. Apply manually after confirming 025 and backing up the database.
begin;

alter table public.product_images add column thumbnail_storage_path text;
alter table public.product_images add constraint product_image_thumbnail_path_check
  check (thumbnail_storage_path is null or (thumbnail_storage_path = storage_path || '.thumb.webp'));

comment on column public.product_images.thumbnail_storage_path is
  'Optional pre-generated display derivative; the original storage_path is retained.';

commit;
