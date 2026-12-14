import type { HomeOrder } from './home.types.js';

export interface ProductGroup {
  key: string; name: string; variantName: string; category: string; imageUrl: string | null;
  orderedUnits: number; remainingUnits: number;
  lines: Array<{ order: HomeOrder; quantityUnits: number }>;
}

export function summarizeProduction(orders: HomeOrder[]): ProductGroup[] {
  const groups = new Map<string, ProductGroup>();
  for (const order of orders) {
    if (order.paymentStatus !== 'paid' || order.status === 'cancelled') continue;
    for (const item of productionLines(order)) {
      const key = JSON.stringify([item.productId, item.productVariantId,
        item.productId || item.productVariantId ? null : item.sourceId]);
      let group = groups.get(key);
      if (!group) {
        group = { key, name: item.productName, variantName: item.variantName,
          category: item.categoryName, imageUrl: item.imageUrl, orderedUnits: 0, remainingUnits: 0, lines: [] };
        groups.set(key, group);
      }
      group.imageUrl ??= item.imageUrl;
      group.orderedUnits = addUnits(group.orderedUnits, item.quantityUnits);
      if (order.status === 'ordered' || order.status === 'in_preparation') group.remainingUnits = addUnits(group.remainingUnits, item.quantityUnits);
      const line = group.lines.find(line => line.order.orderId === order.orderId);
      if (line) line.quantityUnits = addUnits(line.quantityUnits, item.quantityUnits);
      else group.lines.push({ order, quantityUnits: item.quantityUnits });
    }
  }
  return [...groups.values()].sort((a, b) => a.category.localeCompare(b.category, 'he') || a.name.localeCompare(b.name, 'he') || a.key.localeCompare(b.key));
}

function productionLines(order: HomeOrder) {
  return [
    ...order.items.map(item => ({ ...item, sourceId: item.orderItemId,
      quantityUnits: physicalUnits(item.quantitySets, item.setSize) })),
    ...(order.bundles ?? []).flatMap(bundle => bundle.components.map(component => ({
      sourceId: `${bundle.orderBundleId}:${component.productId}`, productId: component.productId,
      productVariantId: null, productName: component.productName, variantName: '',
      categoryName: bundle.categoryName, imageUrl: component.imageUrl ?? null,
      quantityUnits: physicalUnits(component.quantity, bundle.quantity),
    }))),
  ];
}

function physicalUnits(quantity: number, multiplier: number | null): number {
  if (!Number.isSafeInteger(quantity) || quantity < 1 || !Number.isSafeInteger(multiplier) || Number(multiplier) < 1)
    throw new Error('לא ניתן לחשב כמויות ייצור: כמות או גודל סט שמורים אינם תקינים. נדרשת בדיקת ההזמנה.');
  return addUnits(0, quantity * Number(multiplier));
}

function addUnits(total: number, units: number): number {
  const result = total + units;
  if (!Number.isSafeInteger(result)) throw new Error('כמות הייצור חורגת מהטווח התקין. נדרשת בדיקת ההזמנה.');
  return result;
}

export function summarizeCities(orders: HomeOrder[]) {
  const cities = new Map<string, HomeOrder[]>();
  for (const order of orders) {
    if (order.status === 'cancelled') continue;
    const city = order.city || 'עיר לא צוינה';
    const group = cities.get(city) ?? [];
    group.push(order);
    cities.set(city, group);
  }
  return [...cities].map(([city, cityOrders]) => ({ city, orders: cityOrders, count: cityOrders.length }))
    .sort((a, b) => b.count - a.count || a.city.localeCompare(b.city, 'he'));
}
