import { makeAutoObservable, runInAction } from 'mobx';
import { ApiError } from '../../shared/api/http-client';
import { checkoutApi } from './checkout.api';
import { customerErrors } from './customer-validation';
import { emptyCustomer, type CheckoutApi, type CheckoutBundle, type CheckoutItem, type Confirmation, type ConfirmationBundle, type CustomerForm,
  type OrderCreated, type OrderInput, type Quote, type QuoteInput, type ShippingZone } from './checkout.types';
import type { StoreStatus } from '../../shared/store-status';
import { cartKey, cartStore, OUT_OF_STOCK_MESSAGE, PRODUCT_UNAVAILABLE_MESSAGE } from '../../stores/cart.store';
import { isQuantity, MAX_CART_LINES } from '../../stores/cart.persistence';
import { checkoutErrorMessage } from './checkout.errors';
import { sameComposition } from '../bundles/composition';
import { clearCheckoutRecovery, readCheckoutRecovery, writeCheckoutRecovery } from './checkout.recovery';

export class CheckoutStore {
  status: StoreStatus | null = null;
  zones: ShippingZone[] = [];
  customer = emptyCustomer();
  deliveryDate = '';
  shippingZoneId = '';
  availableDates: string[] = [];
  firstDeliveryDate = '';
  lastDeliveryDate = '';
  datesLoading = false;
  datesError = '';
  private datesVersion = 0;
  quote: Quote | null = null;
  created: Omit<OrderCreated, 'confirmationToken'> | null = null;
  confirmation: Confirmation | null = null;
  busy = false;
  quoteLoading = false;
  private deliveryPhoneEdited = false;
  loading = false;
  error = '';
  confirmationError = '';
  paymentAccessUnavailable = false;
  paymentUrl = '';
  paymentLoading = false;
  paymentError = '';
  private version = 0;
  private loadVersion = 0;
  private confirmationVersion = 0;
  private quotedInput = '';
  private cartSnapshot: string | null = null;
  private attempt: { input: OrderInput; key: string } | null = null;
  private token = '';
  pendingItems: CheckoutItem[] = [];
  pendingBundles: ConfirmationBundle[] = [];
  pendingCartKeys = new Set<string>();
  removedPendingItems: CheckoutItem[] = [];
  pendingConflict = false;
  private savedPendingItems = '';
  private savedPendingBundles = '[]';
  private pendingBundlesLoaded = false;
  private pendingUpdate: { input: { items: CheckoutItem[]; bundles?: CheckoutBundle[]; expectedVersion: string }; key: string } | null = null;
  get pendingUpdatePending() { return Boolean(this.pendingUpdate); }
  startNewCheckout() {
    if (this.retryPending || this.pendingUpdatePending) return;
    if (this.created?.paymentStatus === 'pending' || readCheckoutRecovery()?.order.paymentStatus === 'pending') return;
    this.dispose();
    this.deliveryDate = ''; this.shippingZoneId = '';
  }
  resetForNewOrder() {
    if (this.busy || this.retryPending || this.pendingUpdatePending || this.paymentLoading) return false;
    this.dispose();
    this.deliveryDate = ''; this.shippingZoneId = '';
    cartStore.clear();
    return true;
  }
  get pendingItemsChanged() { return JSON.stringify(this.pendingItems) !== this.savedPendingItems || JSON.stringify(this.pendingBundles) !== this.savedPendingBundles; }
  get showPendingEditor() { return Boolean(this.created?.status === 'ordered' && this.created.paymentStatus === 'pending' && !this.paymentUrl && (!this.confirmation || this.confirmation.paymentStatus === 'pending')); }
  get canEditPending() { return this.showPendingEditor && Boolean(this.token && this.created?.version) && !this.busy && !this.pendingUpdate && !this.pendingConflict; }
  setPendingQuantity(key: string, quantitySets: number) {
    if (!this.canEditPending || !isQuantity(quantitySets)) return;
    const item = this.pendingItems.find(item => cartKey(item) === key);
    if (item) item.quantitySets = quantitySets;
  }
  addPendingItem(item: CheckoutItem) {
    if (!this.canEditPending || !isQuantity(item.quantitySets) || this.pendingItems.length >= MAX_CART_LINES
      || this.pendingItems.some(existing => cartKey(existing) === cartKey(item))) return;
    this.pendingItems.push({ ...item });
    this.pendingCartKeys.add(cartKey(item));
    this.removedPendingItems = this.removedPendingItems.filter(removed => cartKey(removed) !== cartKey(item));
  }
  removePendingItem(key: string) {
    if (!this.canEditPending || this.pendingItems.length + this.pendingBundles.length <= 1) return;
    const removed = this.pendingItems.find(item => cartKey(item) === key);
    if (removed && !this.removedPendingItems.some(item => cartKey(item) === key)) this.removedPendingItems.push({ ...removed });
    this.pendingItems = this.pendingItems.filter(item => cartKey(item) !== key);
  }
  setPendingBundle(bundle: ConfirmationBundle) {
    if (!this.canEditPending || !isQuantity(bundle.quantity)) return;
    const index = this.pendingBundles.findIndex(item => item.orderBundleId === bundle.orderBundleId);
    if (index < 0) return;
    const previous = this.pendingBundles[index];
    if (previous.compositionMode === 'fixed' && !sameComposition(bundle.components, previous.components)) return;
    this.pendingBundles[index] = { ...bundle, compositionMode: previous.compositionMode };
  }
  removePendingBundle(id: string) {
    if (!this.canEditPending || this.pendingItems.length + this.pendingBundles.length <= 1) return;
    this.pendingBundles = this.pendingBundles.filter(item => item.orderBundleId !== id);
  }
  async savePendingItems() {
    if (!this.api.updatePending || !this.token || !this.created?.version || this.created.status !== 'ordered'
      || this.created.paymentStatus !== 'pending' || (!this.pendingItems.length && !this.pendingBundles.length) || this.busy || this.pendingConflict) return;
    if (!this.pendingUpdate) {
      if (!this.pendingItemsChanged) return;
      const bundles = this.pendingBundles.map(bundle => ({ orderBundleId: bundle.orderBundleId, bundleId: bundle.bundleId, quantity: bundle.quantity,
        components: bundle.components.map(({ productId, quantity }) => ({ productId, quantity })) }));
      this.pendingUpdate = { key: this.makeKey(), input: { expectedVersion: this.created.version, items: this.pendingItems.map(item => ({ ...item })),
        ...(bundles.length || this.savedPendingBundles !== '[]' ? { bundles } : {}) } };
    }
    this.busy = true; this.confirmationError = '';
    const version = ++this.version;
    this.confirmationVersion++;
    try {
      const response = await this.api.updatePending(this.token, this.pendingUpdate.input, this.pendingUpdate.key);
      runInAction(() => {
        if (version !== this.version) return;
        const { confirmationToken, ...created } = response;
        this.created = created; this.token = confirmationToken;
        this.savedPendingItems = JSON.stringify(this.pendingUpdate!.input.items);
        this.savedPendingBundles = JSON.stringify(this.pendingBundles); this.pendingUpdate = null;
        this.confirmation = null;
      });
      if (version === this.version) await this.refreshConfirmation();
    } catch (error) {
      runInAction(() => {
        if (version !== this.version) return;
        const definitive = error instanceof ApiError && ([400, 401, 403, 404, 409, 422].includes(error.status)
          || (error.status === 503 && ['PENDING_ORDER_EDIT_NOT_CONFIGURED', 'BUNDLE_ORDER_NOT_AVAILABLE'].includes(error.code)));
        if (definitive) this.pendingUpdate = null;
        if (error instanceof ApiError && error.code === 'ORDER_CHANGED') this.pendingConflict = true;
        this.confirmationError = error instanceof ApiError && error.code === 'MINIMUM_ORDER_NOT_MET'
          ? 'סכום המוצרים נמוך ממינימום ההזמנה. הגדילו כמות או הוסיפו מוצרים להזמנה כדי לשמור את השינוי; דמי המשלוח אינם נכללים במינימום.'
        : definitive ? checkoutErrorMessage(error, false, cartStore.inventoryEnabled) : 'לא ניתן לאמת אם שינוי ההזמנה נשמר. נסו שוב כאן עם אותה בקשה לפני תשלום.';
      });
    } finally { runInAction(() => { if (version === this.version) this.busy = false; }); }
  }
  async reloadPendingItems() {
    if (!this.pendingConflict || !this.token || this.busy || this.pendingUpdate) return;
    const version = this.version; const request = ++this.confirmationVersion;
    this.busy = true;
    try {
      const confirmation = await this.api.confirmation(this.token);
      if (!confirmation.version || (!confirmation.items?.length && !confirmation.bundles?.length)) throw new Error('Pending items are unavailable');
      runInAction(() => {
        if (version !== this.version || request !== this.confirmationVersion || !this.created) return;
        this.pendingItems = (confirmation.items ?? []).map(item => ({ productId: item.productId, quantitySets: item.quantitySets }));
        this.pendingBundles = confirmation.bundles ?? [];
        this.savedPendingBundles = JSON.stringify(this.pendingBundles);
        this.pendingBundlesLoaded = true;
        this.savedPendingItems = JSON.stringify(this.pendingItems);
        this.pendingItems.forEach(item => this.pendingCartKeys.add(cartKey(item))); this.removedPendingItems = [];
        this.created = { ...this.created, version: confirmation.version, total: confirmation.total, status: confirmation.status, paymentStatus: confirmation.paymentStatus };
        this.confirmation = confirmation; this.pendingConflict = false; this.confirmationError = '';
      });
    } catch { runInAction(() => { if (version === this.version && request === this.confirmationVersion) this.confirmationError = 'לא ניתן לטעון את פרטי ההזמנה העדכניים. העריכה והתשלום חסומים; נסו שוב כאן.'; }); }
    finally { runInAction(() => { if (version === this.version) this.busy = false; }); }
  }
  constructor(private api: CheckoutApi = checkoutApi, private makeKey = () => crypto.randomUUID()) {
    makeAutoObservable<this, 'api' | 'makeKey'>(this, {
      api: false, makeKey: false,
    }, { autoBind: true });
  }
  get hasPrivateConfirmation() { return Boolean(this.token); }
  get hasPendingOrder() { return this.created?.paymentStatus === 'pending' || readCheckoutRecovery()?.order.paymentStatus === 'pending'; }
  get locked() { return this.busy || Boolean(this.attempt) || Boolean(this.created); }
  get hasValidDeliveryDate() { return Boolean(!this.datesLoading && !this.datesError && this.deliveryDate && (!this.api.dates || this.availableDates.includes(this.deliveryDate))); }
  get canQuote() { return !this.locked && !this.loading && this.status?.storeOpen
    && this.zones.some(zone => zone.shippingZoneId === this.shippingZoneId) && this.hasValidDeliveryDate; }
  get canCreate() { return Boolean(this.canQuote && this.quote && this.validCustomer); }
  canContinueDelivery(items: CheckoutItem[]) { return this.canCreate && JSON.stringify(this.quoteInput(items)) === this.quotedInput; }
  get retryPending() { return Boolean(this.attempt) && !this.created; }
  get validationErrors() { return customerErrors(this.customer); }
  get validCustomer() { return Object.values(this.validationErrors).every((error) => !error); }
  setCustomer(field: keyof CustomerForm, value: string) {
    if (this.locked) return;
    this.customer[field] = value;
    if (field === 'deliveryPhone') this.deliveryPhoneEdited = true;
    if (field === 'customerPhone' && !this.deliveryPhoneEdited) this.customer.deliveryPhone = value;
  }
  setDelivery(field: 'deliveryDate' | 'shippingZoneId', value: string) {
    if (this.locked) return;
    this[field] = value;
    this.invalidateQuote();
  }
  async loadDates() {
    const version = ++this.datesVersion;
    this.availableDates = []; this.firstDeliveryDate = ''; this.lastDeliveryDate = ''; this.datesError = ''; this.datesLoading = false;
    if (!this.api.dates) return;
    this.datesLoading = true;
    try {
      const result = await this.api.dates();
      runInAction(() => { if (version === this.datesVersion) {
        this.availableDates = result.availableDates;
        this.firstDeliveryDate = result.today;
        this.lastDeliveryDate = result.maxDate;
        if (!result.availableDates.includes(this.deliveryDate)) this.deliveryDate = result.availableDates[0] ?? '';
      } });
    } catch { runInAction(() => { if (version === this.datesVersion) this.datesError = 'לא ניתן לטעון תאריכי משלוח. נסו שוב.'; }); }
    finally { runInAction(() => { if (version === this.datesVersion) this.datesLoading = false; }); }
  }
  invalidateQuote() { this.version++; this.quoteLoading = false; this.quote = null; this.quotedInput = ''; this.error = ''; }
  async load(entryStatus?: StoreStatus) {
    const version = ++this.loadVersion;
    this.loading = true; this.error = ''; this.quote = null;
    if (!this.created) {
      const recovery = readCheckoutRecovery();
      if (recovery) {
        this.token = recovery.token;
        this.created = recovery.order;
        this.cartSnapshot = recovery.cartSnapshot ?? null;
        this.pendingItems = []; this.savedPendingItems = '[]';
        this.pendingBundles = []; this.savedPendingBundles = '[]'; this.pendingBundlesLoaded = false;
        this.pendingCartKeys.clear();
      }
    }
    void this.loadDates();
    try {
      const [status, zones] = await Promise.all([entryStatus ?? this.api.status(), this.api.zones()]);
      runInAction(() => {
        if (version !== this.loadVersion) return;
        this.status = status; this.zones = zones.data;
        cartStore.setInventoryEnabled(status.inventoryEnabled !== false);
      });
    } catch { runInAction(() => { if (version === this.loadVersion) { this.status = null; this.error = 'לא ניתן לטעון את אפשרויות ההזמנה. נסו שוב.'; } }); }
    finally { runInAction(() => { if (version === this.loadVersion) this.loading = false; }); }
    if (version === this.loadVersion && this.token) await this.refreshConfirmation();
  }
  async preview(items: CheckoutItem[]) {
    if (!this.canQuote || (!items.length && !cartStore.bundles.length)) return;
    const version = ++this.version;
    const input = this.quoteInput(items);
    this.quoteLoading = true; this.quote = null; this.error = '';
    try {
      const availability = await this.api.availability({ deliveryDate: input.deliveryDate, items: input.items, ...(input.bundles?.length ? { bundles: input.bundles } : {}) });
      if (!availability.available) {
        runInAction(() => { if (version === this.version) this.error = cartStore.inventoryEnabled ? (availability.shortages?.length ? `אין מספיק מלאי: ${availability.shortages.join('; ')}` : OUT_OF_STOCK_MESSAGE) : PRODUCT_UNAVAILABLE_MESSAGE; });
        return;
      }
      const quote = await this.api.quote(input);
      runInAction(() => {
        if (version !== this.version) return;
        if (quote.availability !== 'available') { this.error = cartStore.inventoryEnabled ? OUT_OF_STOCK_MESSAGE : PRODUCT_UNAVAILABLE_MESSAGE; return; }
        this.quote = quote; this.quotedInput = JSON.stringify(input);
      });
    } catch (error) { runInAction(() => { if (version === this.version) this.error = checkoutErrorMessage(error, false, cartStore.inventoryEnabled); }); }
    finally { runInAction(() => { if (version === this.version) this.quoteLoading = false; }); }
  }
  async submit(items: CheckoutItem[]) {
    if (this.busy || this.created) return;
    if (!this.attempt) {
      if (!this.canCreate || JSON.stringify(this.quoteInput(items)) !== this.quotedInput) {
        this.invalidateQuote(); this.error = 'פרטי ההזמנה השתנו. המתינו לחישוב הסכום המעודכן לפני ההמשך.'; return;
      }
      const zone = this.zones.find((entry) => entry.shippingZoneId === this.shippingZoneId);
      if (!zone) return;
      const customer = Object.fromEntries(Object.entries(this.customer).map(([key, value]) => [key, value.trim()])) as unknown as CustomerForm;
      this.attempt = { key: this.makeKey(), input: { ...this.quoteInput(items),
        customerName: customer.customerName, customerPhone: customer.customerPhone, deliveryPhone: customer.deliveryPhone, customerEmail: customer.customerEmail,
        deliveryAddress: { city: zone.city, neighborhood: zone.neighborhood, street: customer.street,
          houseNumber: customer.houseNumber, apartment: customer.apartment, postalCode: customer.postalCode, venueName: customer.venueName },
        dedicationText: customer.dedicationText, customerNotes: customer.customerNotes } };
    }
    const version = this.version;
    this.busy = true; this.error = '';
    try {
      const response = await this.api.create(this.attempt.input, this.attempt.key);
      runInAction(() => {
        if (version !== this.version) return;
        const { confirmationToken, ...created } = response;
        this.pendingItems = this.attempt!.input.items.map(item => ({ ...item }));
        this.pendingBundles = []; this.savedPendingBundles = '[]'; this.pendingBundlesLoaded = false;
        this.pendingCartKeys = new Set(this.pendingItems.map(cartKey)); this.removedPendingItems = [];
        this.savedPendingItems = JSON.stringify(this.pendingItems);
        this.created = created; this.token = confirmationToken;
        this.cartSnapshot = JSON.stringify({ items: this.attempt!.input.items, bundles: this.attempt!.input.bundles ?? [] });
        writeCheckoutRecovery(confirmationToken, created, this.cartSnapshot);
        this.customer = emptyCustomer();
        this.attempt = null; this.quote = null;
      });
      if (version === this.version) await this.refreshConfirmation();
    } catch (error) {
      runInAction(() => {
        if (version !== this.version) return;
        const definitive = error instanceof ApiError && ([400, 401, 403, 404, 422].includes(error.status)
          || (error.status === 503 && error.code === 'ORDER_CREATION_NOT_CONFIGURED'));
        if (definitive) { this.attempt = null; this.quote = null; }
        this.error = checkoutErrorMessage(error, !definitive, cartStore.inventoryEnabled);
      });
    } finally { runInAction(() => { if (version === this.version) this.busy = false; }); }
  }
  async refreshConfirmation(): Promise<boolean> {
    if (!this.token) return false;
    const version = this.version;
    const request = ++this.confirmationVersion;
    let refreshed = false;
    this.confirmationError = '';
    try {
      const confirmation = await this.api.confirmation(this.token);
      runInAction(() => {
        if (version !== this.version || request !== this.confirmationVersion) return;
        this.paymentAccessUnavailable = false;
        this.confirmation = confirmation;
        if (this.created?.paymentStatus === 'pending' && !this.pendingBundlesLoaded) {
          this.pendingBundles = confirmation.bundles ?? []; this.savedPendingBundles = JSON.stringify(this.pendingBundles); this.pendingBundlesLoaded = true;
          if (!this.pendingItems.length && !confirmation.items?.length) this.savedPendingItems = '[]';
        }
        if (this.created?.paymentStatus === 'pending' && !this.pendingItems.length && confirmation.items?.length) {
          this.pendingItems = confirmation.items.map(item => ({ productId: item.productId, quantitySets: item.quantitySets }));
          this.savedPendingItems = JSON.stringify(this.pendingItems);
          this.pendingItems.forEach(item => this.pendingCartKeys.add(cartKey(item)));
        }
        if (this.created) this.created.status = confirmation.status;
        if (this.created?.paymentStatus === 'pending' && confirmation.paymentStatus === 'pending'
          && this.created.version && confirmation.version && confirmation.version !== this.created.version) {
          this.pendingConflict = true; this.confirmationError = 'ההזמנה השתנתה במקביל. טענו את פרטי ההזמנה העדכניים לפני עריכה או תשלום.'; return;
        }
        if (this.created && confirmation.version) this.created.version = confirmation.version;
        if (this.created && confirmation.paymentStatus === 'paid') {
          this.created.paymentStatus = 'paid';
          const matches = this.cartSnapshot !== null && this.cartSnapshot === JSON.stringify({ items: cartStore.items, bundles: cartStore.bundles });
          this.cartSnapshot = null;
          writeCheckoutRecovery(this.token, this.created, null);
          if (matches) cartStore.clear();
        }
        if (this.created) writeCheckoutRecovery(this.token, this.created, this.cartSnapshot);
        refreshed = true;
      });
      return refreshed;
    } catch (error) {
      runInAction(() => {
        if (version !== this.version || request !== this.confirmationVersion) return;
        if (error instanceof ApiError && error.code === 'NOT_FOUND'
          && (this.paymentUrl || this.created?.paymentStatus === 'paid')) this.paymentAccessUnavailable = true;
        this.confirmationError = 'ההזמנה נשמרה, אך לא ניתן לרענן את האישור הפרטי כרגע.';
      });
      return false;
    }
  }
  get canStartPayment() {
    return this.created?.paymentStatus === 'pending' && Boolean(this.token && this.api.startPayment)
      && !this.paymentLoading && !this.pendingItemsChanged && !this.pendingUpdate
      && !this.pendingConflict && !this.paymentAccessUnavailable && this.confirmation?.paymentStatus !== 'paid';
  }
  async startPayment() {
    if (!this.canStartPayment || !this.api.startPayment) return;
    this.paymentLoading = true; this.paymentError = '';
    try {
      const result = await this.api.startPayment(this.token);
      runInAction(() => {
        if (result.status === 'paid') {
          this.created!.paymentStatus = 'paid';
          this.paymentUrl = '';
          return;
        }
        const url = result.url && new URL(result.url);
        if (!url || url.protocol !== 'https:' || url.port || url.username || url.password
          || !url.pathname.startsWith('/payment/')
          || !['testicredit.rivhit.co.il', 'icredit.rivhit.co.il'].includes(url.hostname)) {
          throw new Error('Invalid payment URL');
        }
        this.paymentUrl = url.href;
      });
      if (result.status === 'paid') await this.refreshConfirmation();
    } catch (error) {
      runInAction(() => {
        if (error instanceof ApiError && error.code === 'NOT_FOUND') this.paymentAccessUnavailable = true;
        else this.paymentError = 'לא ניתן לפתוח כרגע את דף התשלום. נסו שוב בעוד כמה דקות.';
      });
    } finally { runInAction(() => { this.paymentLoading = false; }); }
  }
  leave() { if (this.retryPending || this.pendingUpdate || this.created?.paymentStatus === 'pending') return; this.token = ''; clearCheckoutRecovery(); this.customer = emptyCustomer(); if (!this.created) this.dispose(); }
  dispose() {
    clearCheckoutRecovery();
    this.version++; this.loadVersion++; this.confirmationVersion++; this.datesVersion++; this.availableDates = []; this.firstDeliveryDate = ''; this.lastDeliveryDate = ''; this.datesLoading = false; this.customer = emptyCustomer(); this.deliveryPhoneEdited = false; this.quoteLoading = false; this.attempt = null; this.token = '';
    this.created = null; this.confirmation = null; this.quote = null; this.busy = false; this.loading = false; this.cartSnapshot = null;
    this.paymentUrl = ''; this.paymentLoading = false; this.paymentError = '';
    this.paymentAccessUnavailable = false;
    this.pendingItems = []; this.savedPendingItems = ''; this.pendingBundles = []; this.savedPendingBundles = '[]'; this.pendingBundlesLoaded = false; this.pendingUpdate = null;
    this.pendingCartKeys.clear(); this.removedPendingItems = [];
    this.pendingConflict = false;
  }
  private quoteInput(items: CheckoutItem[]): QuoteInput {
    return { deliveryDate: this.deliveryDate, shippingZoneId: this.shippingZoneId,
      items: items.map(({ productId, quantitySets }) => ({ productId, quantitySets })),
      ...(cartStore.bundles.length ? { bundles: cartStore.bundles.map(bundle => ({ bundleId: bundle.bundleId, quantity: bundle.quantity,
        components: bundle.components.map(component => ({ ...component })) })) } : {}) };
  }
}
export const checkoutStore = new CheckoutStore();
