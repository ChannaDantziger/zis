import { observer } from 'mobx-react-lite';
import { Badge, Card, Group, Image, Stack, Text } from '@mantine/core';
import { IconPencil } from '@tabler/icons-react';
import { IconAction } from '../../shared/components/IconAction.js';
import type { ManagedProduct } from './catalog.types.js';
import { catalogStore as store } from './catalog.store.js';
import { useInventoryEnabled } from '../../shared/api/inventory-policy.js';

export const CatalogProductCard = observer(function CatalogProductCard({ product }: { product: ManagedProduct }) {
  const inventoryEnabled = useInventoryEnabled();
  const primary = product.images.find((image) => !image.productVariantId && image.imageType === 'primary');
  return <Card withBorder radius="lg"><Group justify="space-between" align="start">
    <Group wrap="nowrap" align="start">
      {primary?.url && <Image loading="lazy" decoding="async" src={primary.url} alt={primary.altText} w={64} h={64} fit="contain" radius="sm" onError={() => store.refreshFailedImages()} />}
      <Stack gap={4}><Text fw={700}>{product.name}</Text>
        <Badge color={product.isVisible ? 'green' : 'gray'} variant="light">{product.isVisible ? 'מוצג באתר' : 'לא מוצג באתר'}</Badge>
        <Text size="sm" c="dimmed">{product.pricePerUnit === null ? 'מחיר טרם הוגדר' : `₪${product.pricePerUnit} ליחידה`} · {product.setSize} יחידות בסט{inventoryEnabled && ` · ${product.availableItems} יחידות פיזיות (${product.setSize > 0 ? Math.floor(product.availableItems / product.setSize) : 0} סטים שלמים)`}</Text>
        {!product.isVisible && <Text size="sm" c="dimmed">{product.visibilityReasons.join(' · ') || 'פתחי את המוצר לבדיקת הפרטים'}</Text>}
      </Stack>
    </Group><IconAction icon={IconPencil} label="עריכת מוצר" disabled={store.saving} onClick={() => store.editProduct(product)} />
  </Group></Card>;
});
