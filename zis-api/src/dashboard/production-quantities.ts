import { ApiError } from '../http/api-error.js';
import type { ProductionSummary } from './dashboard.types.js';

export interface ProductionLine extends Record<string, unknown> {
  orderId: string; sourceId: string; productId: string | null; productVariantId: string | null;
  productName: string; variantName: string; quantity: number; multiplier: number | null; hasOpenTask: boolean;
}

export function summarizeProductionLines(lines: ProductionLine[]): ProductionSummary[] {
  const groups = new Map<string, { summary: ProductionSummary; orders: Set<string> }>();
  for (const line of lines) {
    const key = JSON.stringify([line.productId, line.productVariantId, line.productId || line.productVariantId ? null : line.sourceId]);
    let group = groups.get(key);
    if (!group) {
      group = { summary: { key, productId: line.productId, productVariantId: line.productVariantId,
        productName: line.productName, variantName: line.variantName, imagePath: null,
        requiredUnits: 0, orderCount: 0, hasOpenTask: false }, orders: new Set() };
      groups.set(key, group);
    }
    const total = group.summary.requiredUnits + physicalUnits(line.quantity, line.multiplier);
    if (!Number.isSafeInteger(total)) invalidQuantity();
    group.summary.requiredUnits = total;
    group.summary.hasOpenTask ||= line.hasOpenTask;
    group.orders.add(line.orderId);
    group.summary.orderCount = group.orders.size;
  }
  return [...groups.values()].map(group => group.summary).sort((a, b) =>
    a.productName.localeCompare(b.productName, 'he') || a.variantName.localeCompare(b.variantName, 'he') || a.key.localeCompare(b.key));
}

export function physicalUnits(quantity: number, multiplier: number | null): number {
  if (!Number.isSafeInteger(quantity) || quantity < 1 || !Number.isSafeInteger(multiplier) || Number(multiplier) < 1) invalidQuantity();
  const units = quantity * Number(multiplier);
  if (!Number.isSafeInteger(units)) invalidQuantity();
  return units;
}

function invalidQuantity(): never {
  throw new ApiError(503, 'PRODUCTION_DATA_INVALID', 'לא ניתן לחשב כמויות ייצור: כמות או גודל סט שמורים אינם תקינים. נדרשת בדיקת ההזמנה.');
}
