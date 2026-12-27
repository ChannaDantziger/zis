import { Alert, Button, Card, Group, Image, NumberInput, Stack, Text } from '@mantine/core';
import { observer } from 'mobx-react-lite';
import { Link } from 'react-router-dom';
import { cartStore } from '../../stores/cart.store';
import { MAX_QUANTITY_SETS } from '../../stores/cart.persistence';
import { cartKey, OUT_OF_STOCK_MESSAGE, PRODUCT_UNAVAILABLE_MESSAGE } from '../../stores/cart.store';
import { formatPurchasePrice } from '../../entities/product/format';
import { MinimumOrderNotice } from './minimum-order';
import { BundleCartItems } from './BundleCartItems';

const currency = new Intl.NumberFormat('he-IL', { style: 'currency', currency: 'ILS' });

export const CartItems = observer(function CartItems() {
  if (!cartStore.items.length && !cartStore.bundles.length) {
    return <Stack align="center" py="xl"><Text>עדיין לא בחרת מוצרים לאירוע שלך</Text><Button component={Link} to="/catalog" onClick={cartStore.close}>לבחירת מוצרים נוספים</Button></Stack>;
  }
  return (
    <Stack>
      {cartStore.storageNotice && <Alert color="yellow" role="status">{cartStore.storageNotice}</Alert>}
      {cartStore.refreshError && <Alert color="red" role="alert">{cartStore.refreshError}</Alert>}
      {cartStore.bundles.length > 0 && <><BundleCartItems />
        <Button component={Link} to="/catalog" variant="light" onClick={cartStore.close}>להרכבת מארז נוסף</Button></>}
      {cartStore.items.map((item) => {
        const key = cartKey(item);
        const details = cartStore.details.get(key);
        const missing = cartStore.missing.has(key);
        const quantityInvalid = cartStore.inventoryEnabled && details && item.quantitySets > details.product.availableSets;
        const image = details?.product.primaryImage;
        const purchasePrice = details ? formatPurchasePrice(details.product.pricePerUnit, details.product.setSize, item.quantitySets) : null;
        return (
          <Card key={key} withBorder radius={0} p="md" className="cart-line">
            <Stack gap="sm">
              <Group wrap="nowrap" align="start">
                {image && <Image loading="lazy" decoding="async" src={image.thumbnailUrl ?? image.url} alt={image.altText} w={72} h={72} fit="contain" style={{ borderRadius: '0 0 0 var(--mantine-radius-sm)' }} />}
                <Stack gap={4} style={{ flex: 1 }}>
                  {details ? <>
                    <Text component={Link} to={`/products/${item.productId}`} fw={700} onClick={cartStore.close}>{details.product.name}</Text>
                    <Text size="sm" c="dimmed">{item.quantitySets} יחידות קנייה × {details.product.setSize} יח׳ בכל יחידה</Text>
                    <Text size="sm">{purchasePrice?.setDetail}</Text>
                    <Text fw={700}>{purchasePrice?.total ?? 'ממתין למחיר'} <Text span size="sm" fw={400}>({purchasePrice?.detail})</Text></Text>
                  </> : missing ? <Alert color="yellow" role="alert">{cartStore.inventoryEnabled ? OUT_OF_STOCK_MESSAGE : PRODUCT_UNAVAILABLE_MESSAGE}
                    <Button component={Link} to="/catalog" variant="subtle" onClick={cartStore.close}>לפתיחת הקטלוג</Button>
                  </Alert> : <Text>פרטי המוצר ממתינים לבדיקה</Text>}
                </Stack>
              </Group>
              {quantityInvalid && <Alert color="yellow" role="alert">{OUT_OF_STOCK_MESSAGE}
                <Button component={Link} to={`/catalog?categorySlug=${encodeURIComponent(details.product.category.slug)}`} variant="subtle" onClick={cartStore.close}>לצפייה במוצרים מאותה קטגוריה</Button>
              </Alert>}
              <Group justify="space-between" align="end">
                <NumberInput
                  label="מספר יחידות קנייה" aria-label={`כמות יחידות קנייה עבור ${details?.product.name ?? 'מוצר בעגלה'}`}
                  value={item.quantitySets} min={1} max={MAX_QUANTITY_SETS} allowDecimal={false} allowNegative={false}
                  w={130}
                  onChange={(value) => { if (typeof value === 'number') cartStore.setQuantity(key, value); }}
                />
                <Button variant="subtle" onClick={() => cartStore.removeItem(key)} aria-label={`הסרת ${details?.product.name ?? 'מוצר'} מהעגלה`}>הסרת המוצר</Button>
              </Group>
            </Stack>
          </Card>
        );
      })}
      {cartStore.refreshError && <Button variant="light" loading={cartStore.isRefreshing} onClick={() => void cartStore.refresh()}>לנסות שוב</Button>}
      <Group justify="space-between"><Text fw={700}>סך מוצרי העגלה</Text><Text fw={700}>{cartStore.subtotalAgorot === null ? 'ממתין לבדיקת מחיר' : currency.format(cartStore.subtotalAgorot / 100)}</Text></Group>
      <MinimumOrderNotice />
      <Text size="sm" c="dimmed">הסכום אינו כולל משלוח.</Text>
    </Stack>
  );
});
