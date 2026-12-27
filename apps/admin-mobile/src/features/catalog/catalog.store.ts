import { makeAutoObservable, runInAction } from 'mobx';
import { request } from '../../shared/api/http-client.js';
import type { ManagedCatalog, ManagedProduct } from './catalog.types.js';
import type { ManagedCategory } from './catalog.types.js';

const EMPTY_PRODUCT = { productId: '', categoryId: '', name: '', description: null as string | null, setSize: 1, pricePerUnit: '0.00', availableItems: 0, displayOrder: 10, status: 'active' as const, version: '', isVisible: false, visibilityReasons: ['המוצר טרם נשמר'], images: [] };
const IMAGE_RETRY_COOLDOWN_MS = 60_000;

export class CatalogStore {
  private generation = 0;
  private loadSequence = 0;
  private activeLoad?: AbortController;
  private listMayHaveChanged = false;
  private savedProductId = '';
  private productSnapshot = '';
  private lastImageRefresh = 0;
  catalog: ManagedCatalog | null = null;
  product: ManagedProduct | null = null;
  page = 1;
  loading = false;
  saving = false;
  error = '';
  success = '';
  category: ManagedCategory | null = null;
  selectedCategoryId = '';
  editorMode: 'basic' | 'advanced' = 'basic';
  constructor() { makeAutoObservable(this); }
  get selectedCategory() { return this.catalog?.categories.find((category) => category.categoryId === this.selectedCategoryId); }
  get productHasChanges() { return !!this.product && snapshot(this.product) !== this.productSnapshot; }
  acceptProduct(product: ManagedProduct) { this.product = product; this.productSnapshot = snapshot(product); }
  setEditorMode(mode: 'basic' | 'advanced') { if (!this.saving) this.editorMode = mode; }
  selectCategory(categoryId: string) { if (this.saving || !this.close()) return; this.selectedCategoryId = categoryId; this.page = 1; this.success = ''; void this.load(1); }
  get productNeedsRefresh() { return !!this.savedProductId; }
  refreshFailedImages() {
    const now = Date.now();
    if (this.loading || now - this.lastImageRefresh < IMAGE_RETRY_COOLDOWN_MS) return;
    this.lastImageRefresh = now;
    void this.load(this.page, true);
  }
  // A partially successful write may need a retry even if the editor never received its response.
  invalidateList() {
    this.listMayHaveChanged = true;
    this.activeLoad?.abort();
    this.loadSequence++;
    this.activeLoad = undefined;
    this.loading = false;
  }
  refreshListIfChanged() {
    if (this.listMayHaveChanged && this.selectedCategoryId && !this.loading) void this.load();
  }
  reset() { this.listMayHaveChanged = false; this.activeLoad?.abort(); this.savedProductId = ''; this.generation++; this.loadSequence++; this.catalog = null; this.product = null; this.category = null; this.selectedCategoryId = ''; this.editorMode = 'basic'; this.page = 1; this.loading = false; this.saving = false; this.error = this.success = ''; }
  async load(page = this.page, freshImages = false) {
    this.activeLoad?.abort();
    const controller = new AbortController();
    this.activeLoad = controller;
    const generation = this.generation, sequence = ++this.loadSequence;
    this.loading = true; this.error = ''; this.page = page;
    const params = new URLSearchParams({ page: String(page) });
    if (this.selectedCategoryId) params.set('categoryId', this.selectedCategoryId);
    if (freshImages) params.set('freshImages', '1');
    try {
      const data = await request<ManagedCatalog>(`/admin/products?${params}`, { signal: controller.signal });
      runInAction(() => {
        if (generation !== this.generation || sequence !== this.loadSequence) return;
        this.catalog = data;
        this.listMayHaveChanged = false;
      });
    }
    catch (error) { runInAction(() => { if (generation === this.generation && sequence === this.loadSequence) this.error = message(error); }); }
    finally { runInAction(() => { if (generation === this.generation && sequence === this.loadSequence) { this.loading = false; this.activeLoad = undefined; } }); }
  }
  newProduct() { if (this.saving) return; this.savedProductId = ''; this.acceptProduct({ ...EMPTY_PRODUCT, categoryId: this.selectedCategoryId, images: [] }); this.editorMode = 'basic'; this.success = ''; }
  editProduct(value: ManagedProduct) { if (this.saving) return; this.savedProductId = ''; this.acceptProduct({ ...value }); this.editorMode = 'basic'; this.success = ''; }
  selectProduct(value: ManagedProduct) {
    if (this.saving || this.productNeedsRefresh || !this.product || value.categoryId !== this.selectedCategoryId || value.productId === this.product.productId) return;
    if (!this.confirmProductNavigation()) return;
    this.error = '';
    this.editProduct(value);
  }
  editCategory(value?: ManagedCategory) { if (this.saving) return; this.category = value ? { ...value } : { categoryId: '', name: '', sortOrder: this.catalog?.categories.length ?? 0, status: 'active' }; this.error = ''; this.success = ''; }
  close(confirmUnsaved = true) {
    if (this.saving) return false;
    if (confirmUnsaved && !this.confirmProductNavigation()) return false;
    const refresh = this.product && confirmUnsaved;
    this.product = null; this.category = null;
    if (refresh) this.refreshListIfChanged();
    return true;
  }
  private confirmProductNavigation() {
    return !this.productHasChanges || typeof window === 'undefined' || window.confirm('יש שינויים שלא נשמרו במוצר. לצאת בלי לשמור?');
  }
  closeCategory() { if (!this.saving) this.category = null; }
  async saveCategory() {
    if (!this.category || this.saving) return;
    const generation = this.generation, form = { ...this.category }, isEdit = !!form.categoryId;
    this.saving = true; this.error = ''; this.success = '';
    try {
      const result = await request<{ categoryId: string }>(isEdit ? `/admin/categories/${form.categoryId}` : '/admin/categories', { method: isEdit ? 'PATCH' : 'POST', body: JSON.stringify({ name: form.name, sortOrder: form.sortOrder, status: form.status }) });
      if (generation !== this.generation) return;
      this.category = null;
      if (!isEdit && !this.product && !this.selectedCategoryId) { this.selectedCategoryId = result.categoryId; this.page = 1; }
      await this.load();
      if (generation === this.generation) this.success = isEdit ? 'הקטגוריה עודכנה' : 'הקטגוריה נוצרה';
    } catch (error) { runInAction(() => { if (generation === this.generation) this.error = message(error); }); }
    finally { runInAction(() => { if (generation === this.generation) this.saving = false; }); }
  }
  setProduct<K extends keyof ManagedProduct>(key: K, value: ManagedProduct[K]) { if (this.product && !this.productNeedsRefresh) this.product[key] = value; }
  async saveProduct(addAnother = false) {
    if (!this.product || this.saving) return;
    const generation = this.generation;
    this.invalidateList();
    const form = { ...this.product }; this.saving = true; this.error = ''; this.success = '';
    try {
      const result = this.savedProductId ? { productId: this.savedProductId } : await request<{ productId: string }>(form.productId ? `/admin/products/${form.productId}` : '/admin/products', { method: form.productId ? 'PATCH' : 'POST', body: JSON.stringify(form) });
      if (generation !== this.generation) return;
      runInAction(() => { this.savedProductId = result.productId; });
      const saved = await request<ManagedProduct>("/admin/products/" + result.productId);
      if (generation !== this.generation) return;
      runInAction(() => { if (this.selectedCategoryId !== saved.categoryId) this.page = 1; this.selectedCategoryId = saved.categoryId; });
      await this.load();
      if (generation !== this.generation) return;
      runInAction(() => {
        this.savedProductId = '';
        this.success = 'המוצר נשמר';
        if (addAnother) {
          this.acceptProduct({ ...EMPTY_PRODUCT, categoryId: saved.categoryId, images: [] });
          this.editorMode = 'basic';
        } else this.acceptProduct(saved);
      });
    } catch (error) { runInAction(() => { if (generation === this.generation) this.error = (this.savedProductId ? 'הנתונים נשמרו; יש לנסות שוב לרענון בלבד. ' : '') + message(error); }); }
    finally { runInAction(() => { if (generation === this.generation) this.saving = false; }); }
  }
}
function snapshot(product: ManagedProduct) { return JSON.stringify([product.name, product.categoryId, product.description, product.pricePerUnit, product.availableItems, product.setSize, product.displayOrder, product.status]); }
function message(error: unknown) { return error instanceof Error ? error.message : 'הפעולה נכשלה'; }
export const catalogStore = new CatalogStore();
