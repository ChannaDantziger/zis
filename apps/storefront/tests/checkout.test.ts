import assert from 'node:assert/strict';
import test from 'node:test';
import { CheckoutStore } from '../src/features/checkout/checkout.store';
import type { CheckoutApi, Quote, OrderInput } from '../src/features/checkout/checkout.types';
import { ApiError } from '../src/shared/api/http-client';
import { cartStore } from '../src/stores/cart.store';

const items = [{ productId: 'product-a', quantitySets: 2 }];
const quote: Quote = { subtotal: '40.00', shippingTotal: '12.00', taxTotal: '0.00', total: '52.00',
  currency: 'ILS', availability: 'available', reservationCreated: false, warnings: [] };
const created = { orderId: 'order-a', orderNumber: 'QA-100', status: 'ordered' as const,
  paymentStatus: 'pending' as const, total: '52.00', currency: 'ILS' as const, confirmationToken: 'private-token' };
function setup(overrides: Partial<CheckoutApi> = {}) {
  const api: CheckoutApi = {
    status: async () => ({ storeOpen: true, lockMessage: null, timezone: 'Asia/Jerusalem', dispatchTime: '14:00', sameDayCutoffTime: '10:00' }),
    zones: async () => ({ data: [{ shippingZoneId: 'zone-a', name: 'אזור', city: 'ירושלים', neighborhood: 'מרכז' }] }),
    availability: async () => ({ available: true, items: [] }), quote: async () => quote,
    create: async () => created,
    confirmation: async () => ({ ...created, isTest: false, deliveryDate: '2026-10-12' }), ...overrides,
  };
  return new CheckoutStore(api, () => 'stable-key');
}
async function ready(store: CheckoutStore) {
  await store.load();
  store.setDelivery('shippingZoneId', 'zone-a');
  store.setDelivery('deliveryDate', '2026-10-12');
  for (const [field, value] of Object.entries({ customerName: 'לקוח QA', customerPhone: '0500000000', deliveryPhone: '02-1234567',
    customerEmail: 'qa@example.invalid', street: 'רחוב QA', houseNumber: '1' })) store.setCustomer(field as keyof typeof store.customer, value);
  await store.preview(items);
}

test('saved order can open the official hosted page when confirmation returns 404', async () => {
  let calls = 0;
  const store = setup({ startPayment: async (token) => {
    calls++; assert.equal(token, 'private-token');
    return { status: 'pending', url: 'https://testicredit.rivhit.co.il/payment/PaymentItems.aspx?Token=synthetic' };
  }, confirmation: async () => { throw new ApiError('Unavailable', 404, 'NOT_FOUND'); } });
  try {
    assert.equal(store.canStartPayment, false);
    await store.startPayment(); assert.equal(calls, 0);
    await ready(store); await store.submit(items);
    assert.equal(store.confirmation, null);
    assert.equal(store.canStartPayment, true);
    await store.startPayment();
    assert.equal(calls, 1);
    assert.match(store.paymentUrl, /^https:\/\/testicredit\.rivhit\.co\.il\//);
    assert.equal(store.showPendingEditor, false);
    await store.refreshConfirmation();
    assert.equal(store.paymentAccessUnavailable, true);
    await store.startPayment();
    assert.equal(calls, 1);
  } finally { store.dispose(); }
});

test('store rejects an unexpected hosted payment domain', async () => {
  const store = setup({ startPayment: async () => ({ status: 'pending', url: 'https://evil.example.invalid/pay' }) });
  try {
    await ready(store); await store.submit(items); await store.startPayment();
    assert.equal(store.paymentUrl, '');
    assert.match(store.paymentError, /לא ניתן לפתוח/);
  } finally { store.dispose(); }
});

test('an already paid response reloads the verified confirmation before showing order details', async () => {
  let confirmationCalls = 0;
  const store = setup({
    startPayment: async () => ({ status: 'paid' }),
    confirmation: async () => ({ ...created, paymentStatus: ++confirmationCalls > 1 ? 'paid' : 'pending',
      isTest: false, deliveryDate: '2026-10-12' }),
  });
  try {
    await ready(store); await store.submit(items);
    assert.equal(store.confirmation?.paymentStatus, 'pending');
    await store.startPayment();
    assert.equal(store.confirmation?.paymentStatus, 'paid');
    assert.equal(store.paymentUrl, '');
  } finally { store.dispose(); }
});

test('nearest available delivery date is selected before a shipping zone is chosen', async () => {
  const store = setup({ dates: async () => ({ timezone: 'Asia/Jerusalem', today: '2026-10-12', maxDate: '2026-10-14', availableDates: ['2026-10-13', '2026-10-14'] }) });
  try {
    await store.load();
    assert.equal(store.deliveryDate, '2026-10-13');
    assert.equal(store.hasValidDeliveryDate, true);
    assert.equal(Boolean(store.canQuote), false);
    store.setDelivery('deliveryDate', '2026-10-12');
    assert.equal(store.hasValidDeliveryDate, false);
    await store.loadDates();
    assert.equal(store.deliveryDate, '2026-10-13');
  } finally { store.dispose(); }
});
test('cart remains until verified payment and is cleared only once', async () => {
  cartStore.items = items.map(item => ({ ...item }));
  let paid = false;
  const store = setup({ confirmation: async () => ({ ...created, paymentStatus: paid ? 'paid' : 'pending', isTest: false, deliveryDate: '2026-10-12' }) });
  try {
    await ready(store); await store.submit(items);
    assert.deepEqual(cartStore.items, items);
    paid = true; await store.refreshConfirmation();
    assert.deepEqual(cartStore.items, []);
    cartStore.items = [{ productId: 'new-product', quantitySets: 1 }];
    await store.refreshConfirmation();
    assert.deepEqual(cartStore.items, [{ productId: 'new-product', quantitySets: 1 }]);
  } finally { cartStore.clear(); store.dispose(); }
});

test('confirmation keeps address and shipping breakdown in memory without copying them to recovery storage', async () => {
  const originalStorage = globalThis.sessionStorage;
  const storage = new Map<string, string>();
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: {
    getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key),
  } });
  const customer = { name: 'שם פרטי לבדיקה', phone: '0500000000', deliveryPhone: '0500000001', email: 'private@example.invalid' };
  const deliveryAddress = { city: 'ירושלים', street: 'כתובת פרטית לבדיקה', houseNumber: '1' };
  const store = setup({ confirmation: async () => ({ ...created, isTest: false, deliveryDate: '2026-10-12', subtotal: '40.00', shippingTotal: '12.00', customer, deliveryAddress }) });
  try {
    await ready(store); await store.submit(items);
    assert.deepEqual(store.confirmation?.deliveryAddress, deliveryAddress);
    assert.equal(store.confirmation?.shippingTotal, '12.00');
    assert.equal([...storage.values()].some(value => value.includes(customer.email) || value.includes(deliveryAddress.street)), false);
  } finally { store.dispose(); Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: originalStorage }); }
});

test('confirmation restores bundle snapshots for pending edits', async () => {
  const bundle = { orderBundleId: 'line', bundleId: 'bundle', bundleName: 'מארז', unitCount: 2, quantity: 1, lineTotal: '20.00',
    components: [{ productId: 'a', productName: 'קינוח', quantity: 2, unitPrice: '10.00' }] };
  const store = setup({ confirmation: async () => ({ ...created, version: '1', isTest: false, deliveryDate: '2026-10-12', bundles: [bundle] }) });
  try {
    await ready(store); await store.submit(items);
    assert.deepEqual(store.pendingBundles, [bundle]);
    assert.equal(store.pendingItemsChanged, false);
    assert.equal(store.canEditPending, true);
  } finally { store.dispose(); }
});

test('paid confirmation hides editing and rejects all pending item and bundle changes', async () => {
  let paid = false;
  const bundle = { orderBundleId: 'line', bundleId: 'bundle', bundleName: 'מארז', unitCount: 2, quantity: 1, lineTotal: '20.00',
    components: [{ productId: 'a', productName: 'קינוח', quantity: 2, unitPrice: '10.00' }] };
  const store = setup({ confirmation: async () => ({ ...created, version: '1', paymentStatus: paid ? 'paid' : 'pending',
    isTest: false, deliveryDate: '2026-10-12', items, bundles: [bundle] }) });
  try {
    await ready(store); await store.submit(items);
    assert.equal(store.showPendingEditor, true);
    paid = true; await store.refreshConfirmation();
    assert.equal(store.showPendingEditor, false);
    assert.equal(store.canEditPending, false);
    store.setPendingQuantity('product-a', 5);
    store.setPendingBundle({ ...bundle, quantity: 3 });
    store.removePendingBundle('line');
    assert.deepEqual(store.pendingItems, items);
    assert.deepEqual(store.pendingBundles, [bundle]);
  } finally { store.dispose(); }
});

test('successful order does not clear a bundle added while creation is in flight', async () => {
  let finish!: (value: typeof created) => void;
  const store = setup({ create: () => new Promise(resolve => { finish = resolve; }) });
  cartStore.items = items.map(item => ({ ...item }));
  try {
    await ready(store);
    const request = store.submit(items);
    cartStore.bundles = [{ bundleId: 'bundle', quantity: 1, components: [{ productId: 'a', quantity: 2 }] }];
    finish(created); await request;
    assert.equal(cartStore.bundles.length, 1);
    assert.deepEqual(cartStore.items, items);
  } finally { cartStore.clear(); store.dispose(); }
});

test('returning from the cart restores a pending order after a browser reload', async () => {
  const originalStorage = globalThis.sessionStorage;
  const storage = new Map<string, string>();
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  } });
  const old = setup(); const fresh = setup();
  try {
    await ready(old); await old.submit(items);
    assert.ok(storage.size);
    fresh.startNewCheckout();
    await fresh.load();
    assert.equal(fresh.created?.orderId, created.orderId);
    assert.equal(fresh.created?.paymentStatus, 'pending');
    assert.ok(storage.size);
  } finally {
    old.dispose(); fresh.dispose();
    Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: originalStorage });
  }
});

test('payment after reload clears only an unchanged cart', async () => {
  const originalStorage = globalThis.sessionStorage;
  const storage = new Map<string, string>();
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: {
    getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key),
  } });
  let paid = false;
  const options: Partial<CheckoutApi> = { confirmation: async () => ({ ...created, paymentStatus: paid ? 'paid' : 'pending', isTest: false, deliveryDate: '2026-10-12' }) };
  const original = setup(options); const reloaded = setup(options);
  cartStore.items = items.map(item => ({ ...item }));
  try {
    await ready(original); await original.submit(items);
    await reloaded.load();
    assert.deepEqual(cartStore.items, items);
    paid = true; await reloaded.refreshConfirmation();
    assert.deepEqual(cartStore.items, []);
    cartStore.items = items.map(item => ({ ...item }));
    await reloaded.refreshConfirmation();
    assert.deepEqual(cartStore.items, items);
  } finally {
    cartStore.clear(); original.dispose(); reloaded.dispose();
    Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: originalStorage });
  }
});

test('starting a checkout preserves an unresolved creation attempt for safe retry', async () => {
  const store = setup({ create: async () => { throw new Error('unknown result'); } });
  try {
    await ready(store); await store.submit(items);
    assert.equal(store.retryPending, true);
    store.startNewCheckout();
    assert.equal(store.retryPending, true);
    assert.equal(store.resetForNewOrder(), false);
    assert.equal(store.retryPending, true);
  } finally { store.dispose(); }
});

test('starting a new order clears the cart and detaches the pending order', async () => {
  const originalStorage = globalThis.sessionStorage;
  const storage = new Map<string, string>();
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: {
    getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key),
  } });
  const store = setup(); const fresh = setup();
  cartStore.items = items.map(item => ({ ...item }));
  try {
    await ready(store); await store.submit(items);
    assert.equal(store.hasPendingOrder, true);
    assert.equal(store.resetForNewOrder(), true);
    assert.deepEqual(cartStore.items, []);
    assert.equal(store.created, null);
    await fresh.load();
    assert.equal(fresh.created, null);
    assert.equal(storage.size, 0);
  } finally {
    cartStore.clear(); store.dispose(); fresh.dispose();
    Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: originalStorage });
  }
});
test('closed store never quotes or creates', async () => {
  let calls = 0;
  const store = setup({ status: async () => ({ storeOpen: false, lockMessage: 'closed', timezone: 'Asia/Jerusalem', dispatchTime: null, sameDayCutoffTime: '10:00' }),
    quote: async () => { calls++; return quote; }, create: async () => { calls++; return created; } });
  await ready(store); await store.submit(items);
  assert.equal(calls, 0); assert.equal(store.created, null);
});
test('failed configuration read blocks checkout', async () => {
  const store = setup({ zones: async () => { throw new Error('offline'); } });
  await ready(store); assert.equal(store.status, null); assert.equal(store.canCreate, false);
});
test('server unavailable response blocks quote', async () => {
  let calls = 0;
  const store = setup({ availability: async () => ({ available: false, items: [] }), quote: async () => { calls++; return quote; } });
  await ready(store); assert.equal(calls, 0); assert.equal(store.quote, null); assert.ok(store.error);
});
test('origin rejection explains the configuration problem and exposes its request reference', async () => {
  const store = setup({ availability: async () => {
    throw new ApiError('forbidden', 403, 'ORIGIN_NOT_ALLOWED', 'request-reference');
  } });
  await ready(store);
  assert.equal(store.quote, null);
  assert.match(store.error, /CORS/);
  assert.match(store.error, /request-reference/);
});
test('cart change rejects previously calculated quote before creating', async () => {
  let calls = 0;
  const store = setup({ create: async () => { calls++; return created; } });
  await ready(store); await store.submit([{ ...items[0], quantitySets: 3 }]);
  assert.equal(calls, 0); assert.equal(store.quote, null);
});
test('unknown create result retries exact payload and key, not changed form or cart', async () => {
  const requests: Array<{ input: OrderInput; key: string }> = [];
  const store = setup({ create: async (input, key) => {
    requests.push({ input: JSON.parse(JSON.stringify(input)), key });
    if (requests.length === 1) throw new ApiError('offline', 0, 'NETWORK_ERROR');
    return created;
  } });
  await ready(store); await store.submit(items);
  assert.equal(store.retryPending, true);
  store.setCustomer('customerName', 'different');
  await store.submit([{ ...items[0], quantitySets: 4 }]);
  assert.deepEqual(requests[0], requests[1]);
  assert.equal(requests[0].input.deliveryAddress.city, 'ירושלים');
  assert.equal(requests[0].input.deliveryAddress.neighborhood, 'מרכז');
  assert.equal(store.created?.paymentStatus, 'pending'); assert.equal(store.customer.customerName, '');
  assert.deepEqual(items, [{ productId: 'product-a', quantitySets: 2 }]);
});
test('confirmation failure never re-POSTs committed order; retry uses private token', async () => {
  let creates = 0; let confirms = 0;
  cartStore.items = items.map(item => ({ ...item }));
  const store = setup({ create: async () => { creates++; return created; }, confirmation: async (token) => {
    assert.equal(token, 'private-token'); confirms++;
    if (confirms === 1) throw new Error('offline');
    return { ...created, deliveryDate: '2026-10-12' };
  } });
  await ready(store); await store.submit(items);
  assert.deepEqual(cartStore.items, items);
  await store.submit(items); await store.refreshConfirmation();
  assert.equal(creates, 1); assert.equal(confirms, 2); assert.equal(store.created && 'confirmationToken' in store.created, false);
  assert.equal(store.confirmation?.orderNumber, 'QA-100');
  cartStore.clear(); store.dispose();
});
test('definitive validation failure unlocks form and requires new quote', async () => {
  const store = setup({ create: async () => { throw new ApiError('rules', 422, 'BUSINESS_RULE_VIOLATION'); } });
  await ready(store); await store.submit(items);
  assert.equal(store.retryPending, false); assert.equal(store.quote, null); assert.equal(store.locked, false);
});
test('disposed page cannot restore stale quote or private confirmation', async () => {
  let resolve!: (value: Quote) => void;
  const store = setup({ quote: () => new Promise((done) => { resolve = done; }) });
  await store.load(); store.setDelivery('shippingZoneId', 'zone-a'); store.setDelivery('deliveryDate', '2026-10-12');
  const pending = store.preview(items); await Promise.resolve(); store.dispose(); resolve(quote); await pending;
  assert.equal(store.quote, null); assert.equal(store.created, null); assert.equal(store.busy, false);
});

test('cart invalidation during delayed quote clears busy and ignores stale result', async () => {
  let resolve!: (value: Quote) => void;
  const store = setup({ quote: () => new Promise((done) => { resolve = done; }) });
  await store.load(); store.setDelivery('shippingZoneId', 'zone-a'); store.setDelivery('deliveryDate', '2026-10-12');
  const pending = store.preview(items); await Promise.resolve(); store.invalidateQuote();
  assert.equal(store.busy, false); resolve(quote); await pending; assert.equal(store.quote, null);
});
test('cart invalidation does not strand initial configuration loading', async () => {
  let resolve!: (value: Awaited<ReturnType<CheckoutApi['zones']>>) => void;
  const store = setup({ zones: () => new Promise((done) => { resolve = done; }) });
  const pending = store.load(); store.invalidateQuote();
  resolve({ data: [{ shippingZoneId: 'zone-a', name: 'אזור', city: 'ירושלים', neighborhood: 'מרכז' }] });
  await pending; assert.equal(store.loading, false); assert.equal(store.status?.storeOpen, true);
});
test('leaving pending attempt preserves retry and a created pending order keeps its private continuation token', async () => {
  let count = 0; const tokens: string[] = [];
  const store = setup({ create: async () => { count++; if (count === 1) throw new Error('offline'); return created; },
    confirmation: async (token) => { tokens.push(token); return { ...created, deliveryDate: '2026-10-12' }; } });
  await ready(store); await store.submit(items); store.leave(); assert.equal(store.retryPending, true);
  await store.submit(items); store.leave(); await store.refreshConfirmation();
  assert.equal(tokens.length, 2); assert.equal(store.hasPrivateConfirmation, true);
  assert.equal(store.created?.orderNumber, 'QA-100'); assert.equal(store.customer.customerEmail, '');
});
test('separator-only phone and oversized name do not enable submission', async () => {
  const store = setup(); await ready(store); store.setCustomer('customerPhone', '-------'); assert.equal(store.canCreate, false);
  store.setCustomer('customerPhone', '0500000000'); store.setCustomer('customerName', 'a'.repeat(151)); assert.equal(store.canCreate, false);
});

test('contact validation accepts requested separators and rejects malformed numbers and email', async () => {
  const store = setup(); await ready(store);
  for (const phone of ['02-1234567', '050 1234567', '050.1234567']) {
    store.setCustomer('customerPhone', phone); store.setCustomer('deliveryPhone', phone);
    assert.equal(store.validCustomer, true);
  }
  for (const phone of ['12345678', '12345678901', '+972501234567', '050abc1234']) {
    store.setCustomer('deliveryPhone', phone); assert.equal(store.validCustomer, false);
  }
  store.setCustomer('deliveryPhone', '0501234567');
  store.setCustomer('customerEmail', 'dgfd@dsf.sd'); assert.equal(store.validCustomer, true);
  store.setCustomer('customerEmail', 'bad@email'); assert.equal(store.validCustomer, false);
});

test('delivery phone follows customer phone until edited and resets for a new checkout', () => {
  const store = setup();
  try {
    store.setCustomer('customerPhone', '0501234567');
    assert.equal(store.customer.deliveryPhone, '0501234567');
    store.setCustomer('customerPhone', '0501234568');
    assert.equal(store.customer.deliveryPhone, '0501234568');
    store.setCustomer('deliveryPhone', '021234567');
    store.setCustomer('customerPhone', '0501234569');
    assert.equal(store.customer.deliveryPhone, '021234567');
    store.dispose();
    store.setCustomer('customerPhone', '0501234560');
    assert.equal(store.customer.deliveryPhone, '0501234560');
  } finally { store.dispose(); }
});

test('delivery fields remain editable while a quote is pending and stale quotes are ignored', async () => {
  let finish!: (value: Quote) => void;
  const store = setup({ quote: () => new Promise<Quote>(resolve => { finish = resolve; }) });
  try {
    await store.load();
    store.setDelivery('deliveryDate', '2026-10-12');
    store.setDelivery('shippingZoneId', 'zone-a');
    const pending = store.preview(items);
    await Promise.resolve();
    assert.equal(store.quoteLoading, true);
    assert.equal(store.locked, false);
    store.setCustomer('street', 'רחוב חדש');
    assert.equal(store.customer.street, 'רחוב חדש');
    store.setDelivery('shippingZoneId', '');
    finish(quote);
    await pending;
    assert.equal(store.quote, null);
    assert.equal(store.quoteLoading, false);
  } finally { store.dispose(); }
});

test('house number is optional in the customer form', async () => {
  const store = setup();
  try { await ready(store); store.setCustomer('houseNumber', ''); assert.equal(store.validCustomer, true); }
  finally { store.dispose(); }
});

test('public banner and checkout share only the concurrent store status read and recover after errors', async () => {
  const { readStoreStatus } = await import('../src/shared/api/store-status');
  const { checkoutApi } = await import('../src/features/checkout/checkout.api');
  const original = globalThis.fetch;
  let calls = 0;
  try {
    globalThis.fetch = async (url, init) => {
      assert.match(String(url),/\/store-status$/);
      assert.equal(init?.cache,'no-store');
      calls++;
      if (calls === 2) throw new Error('offline');
      return Response.json({storeOpen:calls===1});
    };
    const banner = readStoreStatus();
    assert.equal(checkoutApi.status(),banner);
    assert.equal((await banner).storeOpen,true);
    await assert.rejects(checkoutApi.status());
    assert.equal((await checkoutApi.status()).storeOpen,false);
    assert.equal(calls,3);
  } finally { globalThis.fetch = original; }
});

test('checkout uses the supplied entry response once and rechecks open state on retry', async () => {
  let checks = 0;
  const store = setup({ status: async () => {
    checks++;
    return { storeOpen: false, lockMessage: 'סגור', timezone: 'Asia/Jerusalem', dispatchTime: '14:00', sameDayCutoffTime: '10:00' };
  } });
  await store.load({ storeOpen: true, lockMessage: null, timezone: 'Asia/Jerusalem', dispatchTime: '14:00', sameDayCutoffTime: '10:00' });
  assert.equal(checks, 0);
  assert.equal(store.status?.storeOpen, true);
  await store.load();
  assert.equal(checks, 1);
  assert.equal(store.status?.storeOpen, false);
  store.leave();
});
