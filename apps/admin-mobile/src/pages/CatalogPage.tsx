import { useEffect, useRef, useState } from 'react';
import { observer } from 'mobx-react-lite';
import { Alert, Card, Group, Image, SimpleGrid, Stack, Text, Title } from '@mantine/core';
import { catalogStore as store } from '../features/catalog/catalog.store.js';
import { CatalogProductEditor } from '../features/catalog/CatalogProductEditor.js';
import { CatalogBreadcrumbs, CatalogCategoryEditor } from '../features/catalog/CatalogCategoryEditor.js';
import { CatalogProductCard } from '../features/catalog/CatalogProductCard.js';
import { BulkCatalogEditor } from '../features/catalog/BulkCatalogEditor.js';
import { DeletedCatalogDialog } from '../features/catalog/CatalogLifecycle.js';
import { LoadingState } from '../shared/components/StateMessage.js';
import { BundleEditor, BundleSection } from '../features/catalog/CatalogBundles.js';
import { bundlesStore } from '../features/catalog/bundles.store.js';
import { IconCategoryPlus, IconEdit, IconPencil, IconPlus, IconRefresh, IconTrash } from '@tabler/icons-react';
import { IconAction } from '../shared/components/IconAction.js';
import { request } from '../shared/api/http-client.js';
import type { ManagedCatalog, ManagedCategory, ManagedProduct } from '../features/catalog/catalog.types.js';

export const CatalogPage = observer(function CatalogPage() {
  const [remainingProducts, setRemainingProducts] = useState<ManagedProduct[]>([]);
  const [bulkCategory, setBulkCategory] = useState<ManagedCategory | null>(null);
  const [showDeleted, setShowDeleted] = useState(false);
  const [moreError, setMoreError] = useState('');
  const wasEditingBundle = useRef(false);
  useEffect(() => { void store.load(); return () => { store.close(false); }; }, []);
  const category = store.selectedCategory;
  const editingBundle = !!bundlesStore.form;
  useEffect(() => {
    if (wasEditingBundle.current && !editingBundle) store.refreshListIfChanged();
    wasEditingBundle.current = editingBundle;
  }, [editingBundle]);
  useEffect(() => {
    const controller = new AbortController();
    setRemainingProducts([]); setMoreError('');
    const catalog = store.catalog;
    if (!catalog || !store.selectedCategoryId || store.loading) return;
    const pages = Math.ceil(catalog.totalItems / catalog.pageSize);
    const categoryId = store.selectedCategoryId;
    if (pages <= 1) return;
    const { signal } = controller;
    const pending = Array.from({ length: pages }, (_, index) => index + 1).filter(page => page !== catalog.page);
    const results: ManagedProduct[][] = [];
    async function loadPages() {
      while (!signal.aborted) {
        const page = pending.shift();
        if (!page) return;
        const params = new URLSearchParams({ page: String(page), categoryId });
        const result = await request<ManagedCatalog>(`/admin/products?${params}`, { signal });
        results[page - 1] = result.data;
      }
    }
    void Promise.all(Array.from({ length: Math.min(3, pending.length) }, loadPages))
      .then(() => { if (!signal.aborted) setRemainingProducts(results.flat()); })
      .catch(() => {
        if (signal.aborted) return;
        controller.abort();
        setMoreError('טעינת יתר המוצרים נכשלה.');
      });
    return () => controller.abort();
  }, [store.selectedCategoryId, store.catalog, store.loading]);
  const categoryProducts = [...(store.catalog?.data ?? []), ...remainingProducts].filter(product => product.categoryId === store.selectedCategoryId);
  const productsReady = !!store.catalog && !store.loading && !moreError && categoryProducts.length === store.catalog.totalItems;
  if (bundlesStore.form) return <Stack maw={1100} mx="auto" gap="lg"><CatalogBreadcrumbs products={categoryProducts} productsReady={productsReady} productsError={moreError} /><Group justify="space-between"><Title order={1}>{bundlesStore.form.name || 'מארז חדש'}</Title><Group>{category && <IconAction icon={IconPencil} label="עריכת הקטגוריה" disabled={store.saving || bundlesStore.saving} onClick={() => store.editCategory(category)} />}<IconAction icon={IconCategoryPlus} label="הוספת קטגוריה" disabled={store.loading || store.saving || bundlesStore.saving || !store.catalog} onClick={() => store.editCategory()} /></Group></Group><CatalogCategoryEditor /><BundleEditor products={categoryProducts} productsReady={productsReady} productsError={moreError} /></Stack>;
  return <Stack maw={1100} mx="auto" gap="lg">
    <CatalogBreadcrumbs products={categoryProducts} productsReady={productsReady} productsError={moreError} />
    <Group justify="space-between"><div>
      <Title order={1}>{store.product ? (store.product.productId ? store.product.name : 'מוצר חדש') : category?.name ?? 'קטגוריות'}</Title>
      <Text c="dimmed">{store.product ? 'פרטי המוצר והתמונות שלו' : category ? 'המוצרים בקטגוריה זו' : 'בחרי קטגוריה כדי לראות ולהוסיף מוצרים'}</Text>
    </div><Group>
      {!store.product && <IconAction icon={IconTrash} label="פריטים שנמחקו" disabled={store.saving} onClick={() => setShowDeleted(true)} />}
      {!store.product && category && <IconAction icon={IconPencil} label="עריכת הקטגוריה" disabled={store.saving} onClick={() => store.editCategory(category)} />}
      {store.product && category && <IconAction icon={IconPlus} label="הוספת מוצר" disabled={store.saving} onClick={() => { if (store.close()) store.newProduct(); }} />}
      <IconAction icon={IconCategoryPlus} label="הוספת קטגוריה" disabled={store.loading || store.saving || bundlesStore.saving || !store.catalog} onClick={() => store.editCategory()} />
    </Group></Group>
    {store.error && <Alert color="zisBrown" title="הפעולה נכשלה">{store.error}</Alert>}
    {store.success && <Alert color="green">{store.success}</Alert>}
    <CatalogCategoryEditor />
    {store.product ? <CatalogProductEditor /> : <>
      {store.loading ? <LoadingState /> : !store.selectedCategoryId ? <>
        <SimpleGrid cols={{ base: 1, sm: 2, md: 3 }}>
          {store.catalog?.categories.map((item) => <Card key={item.categoryId} withBorder radius="lg" component="button" type="button" ta="right"
            disabled={store.saving} style={{ cursor: store.saving ? 'not-allowed' : 'pointer' }} onClick={() => store.selectCategory(item.categoryId)}>
            <Stack gap="xs"><Text fw={700} size="lg">{item.name}{item.productCount !== undefined && ` (${item.productCount})`}</Text>
              {!!item.previewImages?.length && <SimpleGrid cols={4}>{item.previewImages.map((image) => <Image loading="lazy" decoding="async" key={image.productId} src={image.url} alt={image.productName} title={image.productName} h={64} fit="contain" onError={() => store.refreshFailedImages()} />)}</SimpleGrid>}
              <Text size="sm" c="dimmed">{item.status === 'hidden' ? 'מוסתרת באתר · כניסה למוצרים' : 'לצפייה במוצרים ולהוספת מוצר'}</Text>
            </Stack>
          </Card>)}
        </SimpleGrid>
        {store.catalog?.categories.length === 0 && <Text c="dimmed">מתחילים בהוספת קטגוריה. אחר כך אפשר להוסיף אליה מוצרים.</Text>}
      </> : <>
        {category?.status === 'hidden' && <Alert color="yellow">הקטגוריה מוסתרת ולכן המוצרים שלה אינם מוצגים באתר.</Alert>}
        <BundleSection categoryId={store.selectedCategoryId} />
        <Group justify="space-between"><Title order={2} size="h3">מוצרים</Title>
        <Group gap="xs"><IconAction icon={IconEdit} label="עריכה מרוכזת"  variant="light" disabled={store.loading || store.saving || !category} onClick={() => category && setBulkCategory(category)} /><IconAction icon={IconPlus} label="הוספת מוצר חדש" radius="xl" disabled={store.loading || store.saving} onClick={() => store.newProduct()} /></Group></Group>
        {[...(store.catalog?.data ?? []), ...remainingProducts].map((product) => <CatalogProductCard key={product.productId} product={product} />)}
        {moreError && <Alert color="zisBrown">{moreError}<IconAction icon={IconRefresh} label="ניסיון נוסף"  variant="subtle" onClick={() => void store.load()} /></Alert>}
        {store.catalog?.data.length === 0 && <Card withBorder><Text>עדיין אין מוצרים בקטגוריה. לחצי על הוספת מוצר כדי להתחיל.</Text></Card>}
        {store.catalog && <Text size="sm" c="dimmed">{store.catalog.totalItems} מוצרים בקטגוריה</Text>}
      </>}
    </>}
    {bulkCategory && <BulkCatalogEditor categoryId={bulkCategory.categoryId} categoryName={bulkCategory.name} onClose={() => { setBulkCategory(null); void store.load(); }} />}
    {showDeleted && <DeletedCatalogDialog onClose={() => setShowDeleted(false)} onRestored={() => { void store.load(); if (store.selectedCategoryId) void bundlesStore.load(store.selectedCategoryId); }} />}
  </Stack>;
});
