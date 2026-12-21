import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateBundleOrder } from './bundle-calculation.js';
import type { BundleOrderInput } from '../contracts/commerce.contracts.js';
import { ApiError } from '../http/api-error.js';

const bundles = [{ bundleId: 'bundle', categoryId: 'category', name: 'מארז', unitCount: 3, active: true }];
const products = [
  { productId: 'a', categoryId: 'category', name: 'שוקולד', pricePerUnit: '10.25', availableItems: 10, active: true },
  { productId: 'b', categoryId: 'category', name: 'וניל', pricePerUnit: '7.50', availableItems: 12, active: true },
];
const selection: BundleOrderInput = { bundleId: 'bundle', quantity: 2,
  components: [{ productId: 'a', quantity: 2 }, { productId: 'b', quantity: 1 }] };

test('bundle totals use per-unit agorot and quantity while combining physical stock with loose sets', () => {
  const result = calculateBundleOrder([selection], bundles, products, [{ productId: 'a', quantitySets: 3, setSize: 2 }]);
  assert.equal(result.bundles[0].unitPriceAgorot, 2800);
  assert.equal(result.subtotalAgorot, 5600);
});
test('shared physical stock is checked across different bundles and loose products', () => {
  assert.throws(() => calculateBundleOrder([selection, selection], bundles, products, [{ productId: 'a', quantitySets: 2, setSize: 2 }]),
    error => error instanceof ApiError && error.code === 'STOCK_UNAVAILABLE' && error.fields?.a.includes('שוקולד'));
});
test('incomplete, duplicate and cross-category component selections are rejected', () => {
  assert.throws(() => calculateBundleOrder([{ ...selection, components: [{ productId: 'a', quantity: 1 }] }], bundles, products, []));
  assert.throws(() => calculateBundleOrder([{ ...selection, components: [{ productId: 'a', quantity: 1 }, { productId: 'a', quantity: 2 }] }], bundles, products, []));
  assert.throws(() => calculateBundleOrder([selection], bundles, products.map(product => ({ ...product, categoryId: 'other' })), []));
});
test('unpublished bundles and quantities exceeding supported limits are rejected', () => {
  assert.throws(() => calculateBundleOrder([selection], bundles.map(bundle => ({ ...bundle, active: false })), products, []));
  assert.throws(() => calculateBundleOrder([{ ...selection, quantity: Number.MAX_SAFE_INTEGER }], bundles, products, []));
});

test('fixed composition rejects changed quantities even when the total matches; preset remains editable', () => {
  const fixed = [{ ...bundles[0], compositionMode: 'fixed' as const, defaultComponents: selection.components }];
  const changed = { ...selection, components: [{ productId: 'a', quantity: 1 }, { productId: 'b', quantity: 2 }] };
  assert.equal(calculateBundleOrder([selection], fixed, products, [], [], false).subtotalAgorot, 5600);
  assert.throws(() => calculateBundleOrder([changed], fixed, products, [], [], false), { code: 'BUNDLE_COMPOSITION_CHANGED' });
  assert.equal(calculateBundleOrder([changed], fixed.map(bundle => ({ ...bundle, compositionMode: 'preset' as const })), products, [], [], false).subtotalAgorot, 5050);
});

test('a saved fixed bundle keeps its historical contents even after the catalog changes mode and recipe', () => {
  const snapshot = { orderBundleId: 'old', bundleId: 'bundle', categoryId: 'category', bundleName: 'מארז', categoryName: 'קינוחים',
    compositionMode: 'fixed' as const, unitCount: 3, quantity: 1, unitPrice: '28.00', lineTotal: '28.00', components: selection.components.map(component => ({ ...component, productName: component.productId, unitPrice: component.productId === 'a' ? '10.25' : '7.50' })) };
  const current = [{ ...bundles[0], compositionMode: 'fixed' as const, defaultComponents: [{ productId: 'b', quantity: 3 }] }];
  const input = { ...selection, orderBundleId: 'old' };
  assert.equal(calculateBundleOrder([input], current, products, [], [snapshot], false).subtotalAgorot, 5600);
  assert.throws(() => calculateBundleOrder([{ ...input, components: current[0].defaultComponents }], current, products, [], [snapshot], false), { code: 'BUNDLE_COMPOSITION_CHANGED' });
  assert.equal(calculateBundleOrder([{ ...input, components: current[0].defaultComponents }], current, products, [], [{ ...snapshot, compositionMode:'automatic' }], false).subtotalAgorot, 4500);
});

test('suspended inventory prices zero-stock products and bundles but rejects inactive or malformed components', () => {
  const zeroStock = products.map(product => ({ ...product, availableItems: 0 }));
  const loose = [{ productId: 'a', quantitySets: 3, setSize: 2 }];
  assert.equal(calculateBundleOrder([selection], bundles, zeroStock, loose, [], false).subtotalAgorot, 5600);
  assert.throws(() => calculateBundleOrder([selection], bundles, zeroStock, loose, [], true), { code: 'STOCK_UNAVAILABLE' });
  assert.throws(() => calculateBundleOrder([selection], bundles, zeroStock.map(product => ({ ...product, active: false })), loose, [], false), { code: 'BUNDLE_PRODUCT_UNAVAILABLE' });
  assert.throws(() => calculateBundleOrder([{ ...selection, components: [{ productId: 'a', quantity: 1 }] }], bundles, zeroStock, [], [], false), { code: 'VALIDATION_ERROR' });
});

test('pending bundle edits preserve existing component prices while pricing newly added components at current price', () => {
  const snapshot = { orderBundleId: 'line', bundleId: 'bundle', categoryId: 'category', bundleName: 'מארז', categoryName: 'קינוחים',
    unitCount: 3, quantity: 1, unitPrice: '24.00', lineTotal: '24.00', components: [{ productId: 'a', productName: 'שוקולד', quantity: 3, unitPrice: '8.00' }] };
  const updated = { ...selection, orderBundleId: 'line' };
  const result = calculateBundleOrder([updated], bundles, products, [], [snapshot]);
  assert.equal(result.bundles[0].unitPriceAgorot, 2350);
  assert.equal(result.subtotalAgorot, 4700);
  assert.throws(() => calculateBundleOrder([{ ...updated, orderBundleId: 'other' }], bundles, products, [], [snapshot]));
});
