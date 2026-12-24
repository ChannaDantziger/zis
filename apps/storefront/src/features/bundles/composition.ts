import { initialSelection, selectionTotal } from './allocation';
import type { Bundle, BundleComponent, BundleProduct, Selection } from './types';

export function configuredSelection(bundle: Bundle, products: BundleProduct[], inventoryEnabled: boolean): Selection | null {
  if (!bundle.compositionMode || bundle.compositionMode === 'automatic') return initialSelection(products, bundle.unitCount, Math.random, 1, inventoryEnabled);
  return Object.fromEntries((bundle.defaultComponents ?? []).filter(component => products.some(product => product.productId === component.productId))
    .map(component => [component.productId, component.quantity]));
}

export function completeSelection(bundle: Bundle, selection: Selection | null) {
  return !!selection && bundle.compositionReady !== false && selectionTotal(selection) === bundle.unitCount;
}

export function sameComposition(actual: BundleComponent[], expected: BundleComponent[]) {
  const quantities = new Map(expected.map(component => [component.productId, component.quantity]));
  return actual.length === expected.length && new Set(actual.map(component => component.productId)).size === actual.length
    && actual.every(component => quantities.get(component.productId) === component.quantity);
}
