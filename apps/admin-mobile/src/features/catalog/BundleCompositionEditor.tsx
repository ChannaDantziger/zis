import { IconAction } from '../../shared/components/IconAction.js';
import { IconEqual, IconTrash } from '@tabler/icons-react';
import { Alert, Badge, Checkbox, Group, Image, NumberInput, Select, Stack, Text, Title } from '@mantine/core';
import { observer } from 'mobx-react-lite';
import { bundlesStore as bundles, type Bundle, type BundleCompositionMode } from './bundles.store.js';
import type { ManagedProduct } from './catalog.types.js';

const modes = [{ value: 'automatic', label: 'אוטומטי' }, { value: 'preset', label: 'ברירת מחדל – ניתנת לשינוי' }, { value: 'fixed', label: 'הרכב קבוע – ללא שינוי' }];
const candidates = (products: ManagedProduct[], categoryId: string) => products.filter(product => product.categoryId === categoryId && !product.variants?.length && !product.visibilityReasons.includes('המוצר נמחק'));
const eligible = (product: ManagedProduct | undefined) => Boolean(product?.isVisible && product.pricePerUnit !== null);

export function compositionComplete(bundle: Bundle, products: ManagedProduct[], ready: boolean) {
  if (!bundle.compositionMode || bundle.compositionMode === 'automatic') return true;
  const list = candidates(products, bundle.categoryId);
  const components = bundle.defaultComponents ?? [];
  return ready && components.length > 0 && components.length <= 100 && components.reduce((sum, component) => sum + component.quantity, 0) === bundle.unitCount
    && components.every(component => Number.isSafeInteger(component.quantity) && component.quantity > 0 && eligible(list.find(product => product.productId === component.productId)));
}

export const BundleCompositionEditor = observer(function BundleCompositionEditor({ products, ready, error }: { products: ManagedProduct[]; ready: boolean; error: string }) {
  const form = bundles.form;
  if (!form) return null;
  const mode = form.compositionMode ?? 'automatic';
  const components = form.defaultComponents ?? [];
  const list = candidates(products, form.categoryId);
  const quantities = new Map(components.map(component => [component.productId, component.quantity]));
  const total = components.reduce((sum, component) => sum + component.quantity, 0);
  const complete = compositionComplete(form, products, ready);
  const price = components.reduce((sum, component) => sum + Number(list.find(product => product.productId === component.productId)?.pricePerUnit ?? 0) * component.quantity, 0);
  const missing = components.filter(component => !list.some(product => product.productId === component.productId));
  const disabled = bundles.saving || !ready;
  function distribute() {
    const selected = list.filter(product => quantities.has(product.productId));
    if (!selected.length || selected.length > form!.unitCount || missing.length) return;
    const base = Math.floor(form!.unitCount / selected.length), remainder = form!.unitCount % selected.length;
    bundles.set('defaultComponents', selected.map((product, index) => ({ productId: product.productId, quantity: base + (index < remainder ? 1 : 0) })));
  }
  return <Stack gap="sm">
    <Title order={3} size="h4">הרכב המארז</Title>
    <Select label="סוג הרכב" data={modes} value={mode} allowDeselect={false} disabled={bundles.saving} onChange={value => value && bundles.setCompositionMode(value as BundleCompositionMode)} />
    {mode !== 'automatic' && <>
      <Text size="sm" c="dimmed">בחרי מוצרים וכמות מכל מוצר במארז אחד.</Text>
      {!ready && <Alert color={error ? 'red' : 'blue'}>{error || 'טוענים את כל מוצרי הקטגוריה…'}</Alert>}
      {list.map(product => <Group key={product.productId} justify="space-between" wrap="wrap" align="center">
        <Group gap="xs" wrap="nowrap"><Checkbox aria-label={`בחירת ${product.name}`} checked={quantities.has(product.productId)} disabled={disabled}
          onChange={event => bundles.setComponentQuantity(product.productId, event.currentTarget.checked ? 1 : 0)} />
          {product.images.find(image => image.imageType === 'primary')?.url && <Image loading="lazy" decoding="async" w={48} h={48} fit="contain" radius="sm" src={product.images.find(image => image.imageType === 'primary')?.url} alt="" />}
          <Stack gap={2}><Text fw={600}>{product.name}</Text><Text size="xs" c="dimmed">{product.pricePerUnit === null ? 'מחיר טרם הוגדר' : `₪${product.pricePerUnit} ליחידה`}</Text>
            {!eligible(product) && <Badge color="gray" size="xs">נדרש פרסום מוצר</Badge>}</Stack></Group>
        <NumberInput aria-label={`כמות ${product.name} במארז אחד`} w={105} min={0} max={1_000_000} allowDecimal={false} disabled={disabled}
          value={quantities.get(product.productId) ?? 0} onChange={value => bundles.setComponentQuantity(product.productId, typeof value === 'number' ? value : 0)} />
      </Group>)}
      {missing.map(component => <Group key={component.productId} justify="space-between"><Text size="sm" c="red">רכיב שהוגדר בעבר אינו זמין בקטגוריה ({component.quantity} יחידות)</Text><IconAction icon={IconTrash} label="הסרת רכיב"  color="red" variant="light" disabled={disabled} onClick={() => bundles.setComponentQuantity(component.productId, 0)} /></Group>)}
      <Group justify="space-between"><Text fw={600} c={complete ? 'teal' : 'dimmed'}>{total} מתוך {form.unitCount} יחידות{total < form.unitCount ? ` – חסרות ${form.unitCount - total}` : total > form.unitCount ? ` – עודפות ${total - form.unitCount}` : ''}</Text>
        <Text fw={600}>{complete ? `₪${price.toFixed(2)} למארז` : 'מחיר מלא לאחר השלמת הרכב'}</Text></Group>
      <IconAction icon={IconEqual} label="חלוקה שווה בין הנבחרים"  variant="light" disabled={disabled || !components.length || components.length > form.unitCount || !!missing.length} onClick={distribute} />
      {!complete && <Text size="sm" c="orange">אפשר לשמור כטיוטה. פרסום מחייב הרכב מלא ומוצרים פעילים.</Text>}
    </>}
  </Stack>;
});
