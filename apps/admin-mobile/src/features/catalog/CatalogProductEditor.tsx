import { IconAction } from '../../shared/components/IconAction.js';
import { IconArrowRight, IconDeviceFloppy, IconPlus, IconRefresh } from '@tabler/icons-react';
import { observer } from 'mobx-react-lite';
import { Badge, Card, Group, NumberInput, SegmentedControl, Select, SimpleGrid, Stack, Text, Textarea, TextInput, Title } from '@mantine/core';
import { catalogStore as store } from './catalog.store.js';
import { CatalogMediaEditor } from './CatalogMediaEditor.js';
import type { ProductStatus } from './catalog.types.js';
import { useInventoryEnabled } from '../../shared/api/inventory-policy.js';
import { DeleteCatalogItemButton } from './CatalogLifecycle.js';
import { bundlesStore } from './bundles.store.js';

export const productStatuses = [
  { value: 'draft', label: 'טיוטה' }, { value: 'active', label: 'פעיל' }, { value: 'hidden', label: 'מוסתר' },
  { value: 'sold_out', label: 'אזל' }, { value: 'archived', label: 'בארכיון' },
];

export const CatalogProductEditor = observer(function CatalogProductEditor() {
  const inventoryEnabled = useInventoryEnabled();
  const form = store.product;
  if (!form) return null;
  const advanced = store.editorMode === 'advanced';
  const disabled = store.saving || store.productNeedsRefresh;
  return <Stack gap="lg">
    <Group justify="space-between">
      <SegmentedControl aria-label="סוג עריכת מוצר" disabled={store.saving} value={store.editorMode}
        data={[{ value: 'basic', label: 'עריכה רגילה' }, { value: 'advanced', label: 'עריכה מתקדמת' }]}
        onChange={(value) => store.setEditorMode(value as 'basic' | 'advanced')} />
      <Group><IconAction icon={IconArrowRight} label="חזרה למוצרים"  variant="subtle" disabled={store.saving} onClick={() => store.close()} />
        {form.productId && <DeleteCatalogItemButton kind="product" id={form.productId} disabled={disabled || store.productHasChanges} onDeleted={affected => {
          if (store.product?.productId !== form.productId) return;
          store.close(false); void store.load(); void bundlesStore.load(form.categoryId);
          store.success = affected.length ? `המוצר נמחק. המארזים שנחסמו: ${affected.map(bundle => bundle.name).join(', ')}` : 'המוצר נמחק';
        }} />}</Group>
    </Group>
    {form.productId && <Group><Badge color={form.isVisible ? 'green' : 'gray'}>{form.isVisible ? 'מוצג באתר' : 'לא מוצג באתר'}</Badge>
      {!form.isVisible && <Text size="sm" c="dimmed">{form.visibilityReasons.join(' · ')}</Text>}</Group>}
    <Card withBorder radius="lg" component="form" onSubmit={(event) => { event.preventDefault(); void store.saveProduct(); }}><Stack>
      <Group justify="space-between"><Title order={2} size="h3">פרטי המוצר</Title><IconAction icon={store.productNeedsRefresh ? IconRefresh : IconDeviceFloppy} type="submit" loading={store.saving} disabled={!form.categoryId || !form.name.trim()} variant="filled" label={(store.productNeedsRefresh ? 'רענון המוצר שנשמר' : form.productId ? 'שמירת שינויים' : 'שמירה והוספת תמונה') + ' (בראש הטופס)'} tooltip={store.productNeedsRefresh ? 'רענון המוצר שנשמר' : form.productId ? 'שמירת שינויים' : 'שמירה והוספת תמונה'} /></Group>
      <TextInput disabled={disabled} label="שם המוצר" required maxLength={200} value={form.name} onChange={(event) => store.setProduct('name', event.currentTarget.value)} />
      <Textarea disabled={disabled} label="תיאור המוצר" autosize minRows={2} value={form.description ?? ''} onChange={(event) => store.setProduct('description', event.currentTarget.value || null)} />
      <SimpleGrid cols={{ base: 1, sm: 2 }}>
        <TextInput disabled={disabled} label="מחיר ליחידה (₪)" description={`מחיר הסט מחושב לפי ${form.setSize} יחידות מוצר`} required inputMode="decimal" pattern="[0-9]+(\.[0-9]{1,2})?" value={form.pricePerUnit ?? ''} onChange={(event) => store.setProduct('pricePerUnit', event.currentTarget.value)} />
        {inventoryEnabled && <NumberInput disabled={disabled} label="מלאי ביחידות פיזיות" description={`זמינים למכירה ${form.setSize > 0 ? Math.floor(form.availableItems / form.setSize) : 0} סטים שלמים`} min={0} allowDecimal={false} required value={form.availableItems} onChange={(value) => store.setProduct('availableItems', Number(value))} />}
      </SimpleGrid>
      {advanced && <Stack gap="sm">
        <Title order={3} size="h4">הגדרות נוספות</Title>
        <SimpleGrid cols={{ base: 1, sm: 2 }}>
          <NumberInput disabled={disabled} label="יחידות בכל סט" min={1} allowDecimal={false} required value={form.setSize} onChange={(value) => store.setProduct('setSize', Number(value))} />
          <NumberInput disabled={disabled} label="סדר הצגה" min={0} step={10} allowDecimal={false} required value={form.displayOrder} onChange={(value) => store.setProduct('displayOrder', Number(value))} />
          {form.productId && <Select disabled={disabled} label="מצב פרסום" allowDeselect={false} data={inventoryEnabled ? productStatuses : productStatuses.map(status => status.value === 'sold_out' ? { ...status, label: 'לא זמין' } : status)} value={form.status} onChange={(value) => value && store.setProduct('status', value as ProductStatus)} />}
        </SimpleGrid>
      </Stack>}
      {!form.productId && <Text size="sm" c="dimmed">לאחר השמירה הוסיפי תמונה. המוצר יוצג באתר כשהפרטים והתמונות יהיו מוכנים.</Text>}
      <Group><IconAction icon={store.productNeedsRefresh ? IconRefresh : IconDeviceFloppy} label={store.productNeedsRefresh ? 'רענון המוצר שנשמר' : form.productId ? 'שמירת שינויים' : 'שמירה והוספת תמונה'} type="submit" loading={store.saving} disabled={!form.categoryId || !form.name.trim()} /></Group>
      <IconAction icon={IconPlus} label="שמירה והוספת מוצר נוסף"  type="button" variant="light" loading={store.saving} disabled={store.productNeedsRefresh || !form.categoryId || !form.name.trim()} onClick={() => void store.saveProduct(true)} />
    </Stack></Card>
    {form.productId && <CatalogMediaEditor />}
  </Stack>;
});
