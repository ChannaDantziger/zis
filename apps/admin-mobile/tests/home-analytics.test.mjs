import assert from 'node:assert/strict';
import test from 'node:test';
import { loadSource } from './load-source.mjs';

const sourceUrl = await loadSource('../src/features/home/home-analytics.ts');
const { summarizeProduction, summarizeCities } = await import(sourceUrl);

function order(orderId, status, paymentStatus, city, quantitySets) {
  return { orderId, orderNumber: orderId, status, paymentStatus, city, deliveryDate: '2026-11-10',
    address: 'רחוב 1', zoneName: city, version: '1', packageCount: null,
    items: [{ orderItemId: `${orderId}-item`, productName: 'עוגה', variantName: '', quantitySets, setSize: 4,
      categoryName: 'עוגות', productId: 'product-1', productVariantId: null, imageUrl: '/photo' }] };
}

const orders = [
  order('paid-open', 'ordered', 'paid', 'ירושלים', 2),
  order('paid-packed', 'packed', 'paid', 'ירושלים', 3),
  order('unpaid-open', 'ordered', 'pending', 'ירושלים', 5),
  order('cancelled', 'cancelled', 'paid', 'ירושלים', 4),
  order('paid-preparing', 'in_preparation', 'paid', 'בית שמש', 1),
];

test('production shows physical units in paid orders, with a separate remaining count', () => {
  const groups = summarizeProduction(orders);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].orderedUnits, 24);
  assert.equal(groups[0].remainingUnits, 12);
  assert.deepEqual(groups[0].lines.map(line => line.order.orderId), ['paid-open', 'paid-packed', 'paid-preparing']);
});

function mixedOrder() {
  return { ...order('mixed', 'in_preparation', 'paid', 'ירושלים', 2), bundles: [
    { orderBundleId: 'bundle-1', bundleName: 'מארז ראשון', categoryName: 'עוגות', quantity: 2,
      components: [{ productId: 'product-1', productName: 'עוגה', quantity: 3, imageUrl: '/component' }] },
    { orderBundleId: 'bundle-2', bundleName: 'מארז שני', categoryName: 'עוגות', quantity: 1,
      components: [{ productId: 'product-1', productName: 'עוגה', quantity: 2 }] },
  ] };
}

test('mixed acceptance case is 16 physical units and one unique order across all compositions', () => {
  const groups = summarizeProduction([mixedOrder()]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].orderedUnits, 16);
  assert.equal(groups[0].remainingUnits, 16);
  assert.equal(groups[0].lines.length, 1);
  assert.equal(groups[0].lines[0].quantityUnits, 16);
});

test('bundle-only orders appear and status changes reduce remaining without losing ordered units', () => {
  const mixed = mixedOrder();
  mixed.items = [];
  const open = summarizeProduction([mixed])[0];
  assert.equal(open.orderedUnits, 8);
  assert.equal(open.remainingUnits, 8);
  assert.equal(open.imageUrl, '/component');
  const packed = summarizeProduction([{ ...mixed, status: 'packed' }])[0];
  assert.equal(packed.orderedUnits, 8);
  assert.equal(packed.remainingUnits, 0);
  assert.deepEqual(summarizeProduction([{ ...mixed, status: 'cancelled' }, { ...mixed, paymentStatus: 'pending' }]), []);
});

test('same names cannot merge different IDs or variants; snapshot name changes do not split the same ID', () => {
  const a = order('a', 'ordered', 'paid', 'ירושלים', 1);
  const b = order('b', 'ordered', 'paid', 'ירושלים', 1);
  b.items[0].productId = 'other-id';
  const renamed = order('c', 'ordered', 'paid', 'ירושלים', 1);
  renamed.items[0].productName = 'שם חדש';
  const variant = order('d', 'ordered', 'paid', 'ירושלים', 1);
  variant.items[0].productVariantId = 'variant-1';
  const groups = summarizeProduction([a, b, renamed, variant]);
  assert.equal(groups.length, 3);
  const shared = groups.find(group => group.lines.length === 2);
  assert.equal(shared.name, 'עוגה');
  assert.equal(shared.orderedUnits, 8);
});

test('invalid snapshots fail visibly rather than silently using catalog size or skipping bundle units', () => {
  for (const size of [null, undefined, 0, -1, 1.5, Number.MAX_SAFE_INTEGER]) {
    const invalid = mixedOrder();
    invalid.items[0].setSize = size;
    assert.throws(() => summarizeProduction([invalid]));
  }
  const invalid = mixedOrder();
  invalid.bundles[0].quantity = 0;
  assert.throws(() => summarizeProduction([invalid]));
});

test('city drilldown count equals its order list and excludes cancelled orders', () => {
  const cities = summarizeCities(orders);
  assert.equal(cities[0].city, 'ירושלים');
  assert.equal(cities[0].count, 3);
  assert.deepEqual(cities[0].orders.map(order => order.orderId), ['paid-open', 'paid-packed', 'unpaid-open']);
  assert.equal(cities.reduce((sum, city) => sum + city.count, 0), 4);
  assert.deepEqual(summarizeCities([]), []);
});
