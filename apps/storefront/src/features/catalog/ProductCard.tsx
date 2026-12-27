import { useState } from 'react';
import { Alert, AspectRatio, Badge, Button, Card, Group, NumberInput, Stack, Text, Title } from '@mantine/core';
import { useNavigate } from 'react-router-dom';
import type { CatalogProduct } from '../../entities/product/types';
import { formatPurchasePrice } from '../../entities/product/format';
import { useStoreStatus } from '../../shared/store-status';
import { cartStore } from '../../stores/cart.store';
import { MAX_QUANTITY_SETS } from '../../stores/cart.persistence';
import { SafeImage } from '../product-gallery/SafeImage';

export function ProductCard({ product }: { product: CatalogProduct }) {
  const navigate = useNavigate();
  const [quantitySets, setQuantitySets] = useState(1);
  const [notice, setNotice] = useState('');
  const storeStatus = useStoreStatus();
  const simpleProduct = product.variants.length === 0;
  const inventoryEnabled = storeStatus.data?.inventoryEnabled !== false;
  const availableSets = inventoryEnabled ? Math.min(product.availableSets, MAX_QUANTITY_SETS) : MAX_QUANTITY_SETS;
  const purchasePrice = simpleProduct ? formatPurchasePrice(product.pricePerUnit, product.setSize, quantitySets) : null;
  const validQuantity = simpleProduct && Number.isInteger(quantitySets) && quantitySets >= 1 && quantitySets <= availableSets;

  const addToCart = () => {
    if (!validQuantity || storeStatus.data?.storeOpen !== true) return;
    cartStore.setInventoryEnabled(inventoryEnabled);
    if (!cartStore.addItem(product, quantitySets)) {
      setNotice('לא ניתן להוסיף את מספר יחידות הקנייה המבוקש. בדקו את הכמות שכבר נמצאת בעגלה.');
      return;
    }
    setNotice('');
    cartStore.open();
  };

  return <Card className="product-card" withBorder p="md" h="100%" role="link" tabIndex={0} aria-label={`פתיחת פרטי ${product.name}`}
    style={{ cursor: 'pointer' }} onClick={() => navigate(`/products/${product.productId}`)}
    onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); navigate(`/products/${product.productId}`); } }}>
      <AspectRatio ratio={4 / 3}>
        {product.primaryImage ? <SafeImage loading="lazy" decoding="async" src={product.primaryImage.thumbnailUrl ?? product.primaryImage.url} alt={product.primaryImage.altText || product.name} fit="contain" />
          : <Text c="dimmed" ta="center">תמונה תתווסף בהמשך</Text>}
      </AspectRatio>
    <Stack gap="xs" mt="md" flex={1}>
      <Title order={3} size="h4">{product.name}</Title>
      {storeStatus.data?.storeOpen === false && <Text size="sm" c="dimmed">החנות סגורה כרגע להזמנות.</Text>}
      {simpleProduct && <Text size="sm" c="dimmed">מגיע {product.setSize} יחידות בסט</Text>}
      {simpleProduct ? <>
      {availableSets < 1 && <Badge color="gray" variant="light">לא זמין כרגע</Badge>}
      <Group align="end" justify="space-between" wrap="nowrap" mt="auto" onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
      <NumberInput w={110} label="כמות סטים" aria-label={`מספר סטים עבור ${product.name}`} min={1} max={Math.max(1, availableSets)}
        allowDecimal={false} allowNegative={false} value={quantitySets}
        disabled={availableSets < 1} onChange={(value) => setQuantitySets(typeof value === 'number' ? value : 0)} />
      <Stack gap={4} style={{ flex: 1, minWidth: 0 }}>
        <Text fw={700} aria-live="polite">סה״כ: {purchasePrice?.total}</Text><Text size="xs" c="dimmed">{purchasePrice?.detail}</Text>
        <Button size="sm" disabled={!validQuantity || storeStatus.data?.storeOpen !== true} onClick={addToCart}>הוסף להזמנה</Button>
      </Stack>
      </Group>
      </> : <Text size="sm" c="dimmed">המוצר אינו זמין כרגע לרכישה.</Text>}
      {notice && <Alert color="orange" role="alert">{notice}</Alert>}
    </Stack>
  </Card>;
}
