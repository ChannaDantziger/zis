import { makeAutoObservable, runInAction } from 'mobx';
import { request } from '../../shared/api/http-client.js';
import type { ProductStatus } from './catalog.types.js';

export interface BulkCatalogProduct {
  productId: string; name: string; description: string | null; pricePerUnit: string | null;
  setSize: number; status: ProductStatus; version: string;
}
interface BulkCatalog { categoryId: string; products: BulkCatalogProduct[] }
interface ProductUpdate { productId: string; version: string; pricePerUnit?: string; description?: string | null; setSize?: number; status?: ProductStatus }
interface BulkResult { products: BulkCatalogProduct[]; updated: number }
export type DescriptionMode = 'prepend' | 'append' | 'replace' | 'replaceBase';
export const MAX_SET_SIZE = 2_147_483_647;
export function validSetSize(value: number | string) { return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= MAX_SET_SIZE; }

export function normalizedPrice(value: string | null): string | null | undefined {
  if (value === null || !value.trim()) return null;
  const text = value.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(text) || Number(text) > 9999999999.99) return undefined;
  return Number(text).toFixed(2);
}

function normalizedDescription(value: string | null): string | null { return value?.replaceAll('\r\n', '\n').trim() || null; }
function hasBase(description: string, base: string) { return description === base || description.startsWith(`${base}\n`) || description.startsWith(`${base} `); }

export class BulkCatalogStore {
  rows: BulkCatalogProduct[] = [];
  originals = new Map<string, BulkCatalogProduct>();
  selectedIds = new Set<string>();
  sharedPrice = '';
  sharedSetSize: number | string = '';
  sharedStatus: ProductStatus | null = null;
  sharedDescription = '';
  previousBase = '';
  descriptionMode: DescriptionMode = 'prepend';
  loading = false;
  saving = false;
  ready = false;
  error = '';
  actionError = '';
  notice = '';
  private generation = 0;
  constructor(readonly categoryId: string) { makeAutoObservable(this, {}, { autoBind: true }); }

  get selected() { return this.rows.filter(row => this.selectedIds.has(row.productId)); }
  get allSelected() { return this.rows.length > 0 && this.selectedIds.size === this.rows.length; }
  get updates(): ProductUpdate[] {
    return this.rows.flatMap(row => {
      const original = this.originals.get(row.productId)!;
      const price = normalizedPrice(row.pricePerUnit);
      const description = normalizedDescription(row.description);
      const fields = {
        ...(typeof price === 'string' && price !== original.pricePerUnit ? { pricePerUnit: price } : {}),
        ...(description !== original.description ? { description } : {}),
        ...(validSetSize(row.setSize) && row.setSize !== original.setSize ? { setSize: row.setSize } : {}),
        ...(row.status !== original.status ? { status: row.status } : {}),
      };
      return Object.keys(fields).length ? [{ productId: row.productId, version: original.version, ...fields }] : [];
    });
  }
  get hasInvalidPrices() { return this.rows.some(row => this.invalidPrice(row)); }
  get hasInvalidSetSizes() { return this.rows.some(row => !validSetSize(row.setSize)); }
  get hasChanges() { return this.updates.length > 0 || this.hasInvalidPrices || this.hasInvalidSetSizes; }
  get canSave() { return this.ready && !this.saving && !this.loading && this.updates.length > 0 && !this.hasInvalidPrices && !this.hasInvalidSetSizes; }
  invalidPrice(row: BulkCatalogProduct) {
    const price = normalizedPrice(row.pricePerUnit);
    return price === undefined || (price === null && this.originals.get(row.productId)?.pricePerUnit != null);
  }

  async load() {
    const generation = ++this.generation;
    this.loading = true; this.error = ''; this.actionError = ''; this.notice = '';
    try {
      const catalog = await request<BulkCatalog>(`/admin/categories/${this.categoryId}/products/bulk`);
      if (generation !== this.generation) return;
      runInAction(() => {
        this.rows = catalog.products.map(product => ({ ...product }));
        this.originals = new Map(this.rows.map(row => [row.productId, { ...row, description: normalizedDescription(row.description) }]));
        this.selectedIds = new Set(this.rows.map(row => row.productId));
        this.ready = true;
      });
    } catch (error) { runInAction(() => { if (generation === this.generation) this.error = errorMessage(error); }); }
    finally { runInAction(() => { if (generation === this.generation) this.loading = false; }); }
  }

  dispose() { this.generation++; }
  toggleAll(checked: boolean) { this.selectedIds = new Set(checked ? this.rows.map(row => row.productId) : []); }
  toggleProduct(productId: string, checked: boolean) { if (checked) this.selectedIds.add(productId); else this.selectedIds.delete(productId); }
  clearActionFeedback() { this.actionError = ''; this.notice = ''; }
  setSharedPrice(value: string) { this.sharedPrice = value; }
  setSharedSetSize(value: number | string) { this.sharedSetSize = value; }
  setSharedStatus(value: ProductStatus | null) { this.sharedStatus = value; }
  setSharedDescription(value: string) { this.sharedDescription = value; }
  setPreviousBase(value: string) { this.previousBase = value; }
  setDescriptionMode(value: DescriptionMode) { this.descriptionMode = value; }
  setPrice(row: BulkCatalogProduct, value: string) { row.pricePerUnit = value; this.notice = ''; }
  setSetSize(row: BulkCatalogProduct, value: number | string) { row.setSize = typeof value === 'number' ? value : Number(value); this.notice = ''; }
  setStatus(row: BulkCatalogProduct, value: ProductStatus) { row.status = value; this.notice = ''; }
  setDescription(row: BulkCatalogProduct, value: string) { row.description = value; this.notice = ''; }

  applyPrice() {
    const price = normalizedPrice(this.sharedPrice);
    if (typeof price !== 'string') { this.actionError = 'יש להזין מחיר ליחידה עם עד שתי ספרות אחרי הנקודה.'; return; }
    if (!this.selected.length) return;
    this.selected.forEach(row => { row.pricePerUnit = price; });
    this.actionError = ''; this.notice = `המחיר הוחל על ${this.selected.length} מוצרים בטיוטת העריכה.`;
  }

  applySetSize() {
    if (!validSetSize(this.sharedSetSize)) { this.actionError = 'יש להזין מספר שלם וחיובי של יחידות לסט.'; return; }
    if (!this.selected.length) return;
    for (const row of this.selected) row.setSize = Number(this.sharedSetSize);
    this.actionError = ''; this.notice = `כמות לסט הוחלה על ${this.selected.length} מוצרים בטיוטת העריכה.`;
  }

  applyStatus() {
    if (!this.sharedStatus || !this.selected.length) return;
    for (const row of this.selected) row.status = this.sharedStatus;
    this.actionError = ''; this.notice = `מצב הפרסום הוחל על ${this.selected.length} מוצרים בטיוטת העריכה.`;
  }

  applyDescription() {
    const text = normalizedDescription(this.sharedDescription);
    const previous = normalizedDescription(this.previousBase);
    if (!text) { this.actionError = 'יש להזין תיאור משותף.'; return; }
    const selected = this.selected;
    if (!selected.length) return;
    if (this.descriptionMode === 'replaceBase') {
      if (!previous) { this.actionError = 'יש להזין את הטקסט המשותף הקודם.'; return; }
      const missing = selected.find(row => !hasBase(normalizedDescription(row.description) ?? '', previous));
      if (missing) { this.actionError = `הטקסט הקודם אינו מופיע בתחילת התיאור של ${missing.name}. בחרי רק מוצרים מתאימים או שינוי אחר.`; return; }
    }
    selected.forEach(row => {
      const current = normalizedDescription(row.description) ?? '';
      if (this.descriptionMode === 'replace') row.description = text;
      else if (this.descriptionMode === 'replaceBase' && previous) row.description = [text, current.slice(previous.length).trimStart()].filter(Boolean).join('\n\n');
      else if (this.descriptionMode === 'prepend') row.description = hasBase(current, text) ? current : [text, current].filter(Boolean).join('\n\n');
      else row.description = current === text || current.endsWith(`\n${text}`) ? current : [current, text].filter(Boolean).join('\n\n');
    });
    this.actionError = ''; this.notice = `התיאור הוחל על ${selected.length} מוצרים בטיוטת העריכה.`;
  }

  async save() {
    if (!this.canSave) return false;
    const generation = this.generation;
    const updates = this.updates;
    this.saving = true; this.error = ''; this.notice = '';
    try {
      const result = await request<BulkResult>(`/admin/categories/${this.categoryId}/products/bulk`, {
        method: 'PATCH', body: JSON.stringify({ updates }),
      });
      if (generation !== this.generation) return false;
      const saved = new Map(result.products.map(product => [product.productId, product]));
      if (saved.size !== updates.length || updates.some(update => !saved.has(update.productId))) throw new Error('לא ניתן לאמת את תוצאת השמירה. רענני את הרשימה או נסי שוב.');
      runInAction(() => {
        this.rows = this.rows.map(row => ({ ...(saved.get(row.productId) ?? row) }));
        for (const product of result.products) this.originals.set(product.productId, { ...product, description: normalizedDescription(product.description) });
        this.notice = `השמירה הושלמה עבור ${result.products.length} מוצרים.`;
      });
      return true;
    } catch (error) { runInAction(() => { if (generation === this.generation) this.error = errorMessage(error); }); return false; }
    finally { runInAction(() => { if (generation === this.generation) this.saving = false; }); }
  }
}

function errorMessage(error: unknown) { return error instanceof Error ? error.message : 'הפעולה נכשלה. נסי שוב.'; }
