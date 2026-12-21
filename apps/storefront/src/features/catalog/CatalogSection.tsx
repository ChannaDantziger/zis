import { ActionIcon, Alert, Button, Collapse, Group, Pagination, Select, SimpleGrid, Skeleton, Stack, Text, TextInput, Title } from '@mantine/core';
import { IconSearch } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useCategoriesQuery, useProductsQuery } from '../../entities/product/api';
import type { CatalogCategory } from '../../entities/product/types';
import { apiRequest } from '../../shared/api/http-client';
import { BundleCard } from '../bundles/BundleCard';
import { BundleModal } from '../bundles/BundleModal';
import { priceAgorot } from '../bundles/allocation';
import { configuredSelection, completeSelection } from '../bundles/composition';
import type { BundleResponse } from '../bundles/types';
import { ProductCard } from './ProductCard';
import { useStoreStatus } from '../../shared/store-status';
import { cartStore } from '../../stores/cart.store';
import { readCatalogQuery, updateCatalogQuery } from './query';

export function CatalogSection() {
  const [parameters] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const setParameters = (next: URLSearchParams) => navigate({ pathname: location.pathname, search: next.toString() ? `?${next}` : ``, hash: location.hash }, { preventScrollReset: true });
  const query = readCatalogQuery(parameters);
  const bundleCategorySlug = parameters.get('bundleCategorySlug')?.trim() || undefined;
  const requestedBundlePage = Number(parameters.get('bundlePage') ?? 1);
  const bundlePage = Number.isSafeInteger(requestedBundlePage) && requestedBundlePage > 0 ? requestedBundlePage : 1;
  const [search, setSearch] = useState(query.search ?? '');
  const [filtersOpen, setFiltersOpen] = useState(Boolean(query.search));
  const products = useProductsQuery(query);
  const categories = useCategoriesQuery();
  const storeStatus = useStoreStatus();
  const inventoryEnabled = storeStatus.data?.inventoryEnabled !== false;
  const bundles = useQuery({ queryKey: ['bundle-preview'], queryFn: ({ signal }) => apiRequest<BundleResponse>('/bundle-preview', { signal }) });
  const compositions = useMemo(() => (bundles.data?.bundles ?? []).map(bundle => {
    const items = (bundles.data?.products ?? []).filter(item => item.categoryId === bundle.categoryId);
    return { bundle, items, initial: configuredSelection(bundle, items, inventoryEnabled) };
  }), [bundles.data, inventoryEnabled]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = compositions.find(item => item.bundle.bundleId === selectedId);
  const filtered = useMemo(() => {
    const searchTerm = (query.search ?? '').toLocaleLowerCase('he-IL');
    const result = compositions.filter(item => (!bundleCategorySlug || item.bundle.categorySlug === bundleCategorySlug)
      && (!searchTerm || `${item.bundle.name} ${item.bundle.description ?? ''}`.toLocaleLowerCase('he-IL').includes(searchTerm)));
    if (query.sort === 'name') result.sort((a, b) => a.bundle.name.localeCompare(b.bundle.name, 'he') * (query.direction === 'asc' ? 1 : -1));
    if (query.sort === 'price') result.sort((a, b) => {
      if (!a.initial || !completeSelection(a.bundle, a.initial)) return completeSelection(b.bundle, b.initial) ? 1 : 0;
      if (!b.initial || !completeSelection(b.bundle, b.initial)) return -1;
      const aPrice = priceAgorot(a.items, a.initial), bPrice = priceAgorot(b.items, b.initial);
      return (aPrice === bPrice ? 0 : aPrice < bPrice ? -1 : 1) * (query.direction === 'asc' ? 1 : -1);
    });
    return result;
  }, [compositions, bundleCategorySlug, query.search, query.sort, query.direction]);
  const bundleItems = filtered.slice((bundlePage - 1) * query.pageSize, bundlePage * query.pageSize);
  const bundlePages = Math.ceil(filtered.length / query.pageSize);
  const productItems = products.data?.data ?? [];
  useEffect(() => { setSearch(query.search ?? ''); }, [query.search]);
  const update = (changes: Record<string, string | undefined>) => setParameters(updateCatalogQuery(parameters, changes));
  const updateBundle = (key: 'bundleCategorySlug' | 'bundlePage', value?: string) => {
    const next = new URLSearchParams(parameters);
    if (value) next.set(key, value); else next.delete(key);
    if (key === 'bundleCategorySlug') next.delete('bundlePage');
    setParameters(next);
  };
  return (
    <Stack id="catalog" gap="xl" py="xl" component="section" aria-labelledby="catalog-title">
      <Group justify="space-between"><div><Text size="sm" c="dimmed">לבחור, לשלב, לשמח</Text><Title id="catalog-title" tabIndex={-1} order={2}>הקטלוג שלנו</Title></div>
        <ActionIcon size="xl" variant="outline" aria-label="חיפוש ומיון מוצרים" aria-expanded={filtersOpen} aria-controls="catalog-filters" onClick={() => setFiltersOpen((open) => !open)}><IconSearch /></ActionIcon></Group>
      <Collapse in={filtersOpen} id="catalog-filters">
      <form onSubmit={(event) => { event.preventDefault(); update({ search: search.trim() || undefined, bundlePage: undefined }); }}>
        <Group align="end" grow>
          <TextInput label="חיפוש מוצרים" placeholder="מה תרצו למצוא?" value={search} maxLength={100}
            onChange={(event) => setSearch(event.currentTarget.value)} />
          <Select label="מיון" value={`${query.sort}:${query.direction}`} allowDeselect={false}
            data={[{ value: 'display:asc', label: 'סדר הקטלוג' }, { value: 'name:asc', label: 'שם א–ת' },
              { value: 'name:desc', label: 'שם ת–א' }, { value: 'price:asc', label: 'מחיר מהנמוך לגבוה' },
              { value: 'price:desc', label: 'מחיר מהגבוה לנמוך' }]}
            onChange={(value) => { if (value) { const [sort, direction] = value.split(':'); update({ sort, direction, bundlePage: undefined }); } }} />
          <Button type="submit">חיפוש</Button>
        </Group>
      </form>
      <Button mt="sm" variant="subtle" onClick={() => { setSearch(''); update({ search: undefined, sort: undefined, direction: undefined, bundlePage: undefined }); }}>ניקוי חיפוש ומיון</Button>
      </Collapse>
      {categories.isError && <Alert color="orange" title="הקטגוריות לא נטענו">אפשר לחפש מוצרים או <Button variant="subtle" onClick={() => void categories.refetch()}>לנסות שוב</Button></Alert>}
      {(products.isPending || bundles.isPending) && <SimpleGrid cols={{ base: 1, xs: 2, md: 3, lg: 4 }} aria-label="טעינת מוצרים">
        {Array.from({ length: 4 }, (_, index) => <Skeleton key={index} h={320} />)}
      </SimpleGrid>}
      {products.isError && <Alert color="red" title="לא ניתן לטעון את הקטלוג" role="alert">
        <Text>בדקו את החיבור ונסו שוב.</Text><Button mt="sm" onClick={() => void products.refetch()}>לנסות שוב</Button>
      </Alert>}
      {bundles.isError && <Alert color="orange" title="לא ניתן לטעון את המארזים"><Button variant="subtle" onClick={() => void bundles.refetch()}>לנסות שוב</Button></Alert>}
      {products.data && !bundles.isPending && <>
          <Stack gap="xl">
            <Stack component="section" aria-labelledby="catalog-bundles-title" gap="xs">
              <Title id="catalog-bundles-title" order={3} size="h4">מארזים</Title>
              <CategoryFilter label="מארזים" categories={categories.data?.data ?? []} selected={bundleCategorySlug}
                onSelect={(categorySlug) => updateBundle('bundleCategorySlug', categorySlug)} />
              {bundleItems.length > 0
                ? <SimpleGrid cols={{ base: 1, xs: 2, md: 3, lg: 4 }} spacing="lg">
                  {bundleItems.map(item => <BundleCard key={item.bundle.bundleId} bundle={item.bundle} products={item.items} initial={item.initial} onOpen={() => setSelectedId(item.bundle.bundleId)} />)}
                </SimpleGrid>
                : <Text c="dimmed">{bundles.isError ? 'המארזים לא נטענו.' : 'אין מארזים להצגה בעמוד זה.'}</Text>}
              {bundlePages > 1 && <Pagination total={bundlePages} value={bundlePage}
                onChange={(page) => updateBundle('bundlePage', page > 1 ? String(page) : undefined)} aria-label="עמודי מארזים" />}
            </Stack>
            <Stack component="section" aria-labelledby="catalog-products-title" gap="xs">
              <Title id="catalog-products-title" order={3} size="h4">מוצרים</Title>
              <CategoryFilter label="מוצרים" categories={categories.data?.data ?? []} selected={query.categorySlug}
                onSelect={(categorySlug) => update({ categorySlug })} />
              {productItems.length > 0
                ? <SimpleGrid cols={{ base: 1, xs: 2, md: 3, lg: 4 }} spacing="lg">
                  {productItems.map(product => <ProductCard key={product.productId} product={product} />)}
                </SimpleGrid>
                : <Text c="dimmed">אין מוצרים להצגה בעמוד זה.</Text>}
              {products.data.page.totalPages > 1 && <Pagination total={products.data.page.totalPages} value={query.page}
                onChange={(page) => update({ page: String(page) })} aria-label="עמודי מוצרים" />}
            </Stack>
          </Stack>
      </>}
      {selected && <BundleModal key={`${selected.bundle.bundleId}:${inventoryEnabled}`} bundle={selected.bundle} products={selected.items} initial={selected.initial} inventoryEnabled={inventoryEnabled} onClose={() => setSelectedId(null)}
        saveLabel="הוסף להזמנה" onSave={(selection: Record<string, number>, quantity: number) => {
          if (storeStatus.data?.storeOpen !== true || !bundles.data) return 'החנות סגורה להזמנות או שפרטי המארז אינם זמינים.';
          cartStore.setInventoryEnabled(inventoryEnabled);
          const components = Object.entries(selection).filter(([, amount]) => amount > 0).map(([productId, amount]) => ({ productId, quantity: amount }));
          if (!cartStore.addBundle({ bundleId: selected.bundle.bundleId, quantity, components }, bundles.data)) return cartStore.bundleError || 'לא ניתן להוסיף את המארז לסל.';
          cartStore.open(); return null;
        }} />}
    </Stack>
  );
}

function CategoryFilter({ label, categories, selected, onSelect }: {
  label: string; categories: CatalogCategory[]; selected?: string; onSelect: (categorySlug?: string) => void;
}) {
  return <Group component="div" role="group" aria-label={`סינון ${label} לפי קטגוריה`} gap="sm" className="catalog-category-filter">
    <Button type="button" className="catalog-category-button" variant="outline" aria-pressed={!selected}
      onClick={() => onSelect(undefined)}>{label === 'מארזים' ? 'כל המארזים' : 'כל המוצרים'}</Button>
    {categories.map((category) => <Button key={category.categoryId} type="button" className="catalog-category-button"
      variant="outline" aria-pressed={selected === category.slug} onClick={() => onSelect(category.slug)}>{category.name}</Button>)}
  </Group>;
}
