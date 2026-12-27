import { useQueryClient } from '@tanstack/react-query';
import type { StoreStatus } from '../shared/store-status';
import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Container, Group, Loader, Stack, Stepper, Text, Textarea, Title } from '@mantine/core';
import { observer } from 'mobx-react-lite';
import { reaction } from 'mobx';
import { Link } from 'react-router-dom';
import { IconArrowDown, IconArrowLeft } from '@tabler/icons-react';
import { CartItems } from '../features/cart/CartItems';
import { useMinimumOrderStatus } from '../features/cart/minimum-order';
import { cartStore } from '../stores/cart.store';
import { checkoutStore } from '../features/checkout/checkout.store';
import { CheckoutForm } from '../features/checkout/CheckoutForm';
import { CheckoutDeliveryDate } from '../features/checkout/CheckoutDeliveryDate';
import { CheckoutConfirmation } from '../features/checkout/CheckoutConfirmation';
const QUOTE_DELAY_MS = 400;
const checkoutSteps = ['מוצרים', 'תאריך', 'משלוח', 'הקדשה', 'תשלום'];
const nextStepLabels = ['לבחירת מועד אספקה', 'להזנת פרטי המשלוח', 'להוספת הקדשה', 'לתשלום מאובטח'];
const FINAL_STEP = checkoutSteps.length - 1;

export const CheckoutPage = observer(function CheckoutPage({ enteredAt }: { enteredAt: number }) {
  const client = useQueryClient();
  const store = checkoutStore;
  const minimumOrder = useMinimumOrderStatus();
  const [step, setStep] = useState(0);
  const scrollEnd = useRef<HTMLDivElement>(null);
  const [hasMoreContent, setHasMoreContent] = useState(false);
  useEffect(() => {
    const marker = scrollEnd.current;
    if (!marker) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry) setHasMoreContent(entry.boundingClientRect.top > (entry.rootBounds?.bottom ?? window.innerHeight));
    }, { rootMargin: '0px 0px -90px 0px', threshold: 0 });
    observer.observe(marker);
    return () => observer.disconnect();
  }, [step, store.created]);
  useEffect(() => {
    void cartStore.refresh();
    if (!store.retryPending && !store.created) {
      const status = client.getQueryState<StoreStatus>(['store-status']);
      const current = status?.status === 'success' && !status.isInvalidated && status.fetchStatus === 'idle'
        && status.dataUpdatedAt >= enteredAt;
      void store.load(current ? status.data : undefined);
    }
    let quoteTimer: ReturnType<typeof setTimeout>;
    const stopQuote = reaction(() => JSON.stringify([store.shippingZoneId, store.deliveryDate, store.status?.storeOpen, cartStore.items, cartStore.bundles, cartStore.canContinue]), () => {
      clearTimeout(quoteTimer);
      if (!store.retryPending && !store.created) {
        store.invalidateQuote();
        quoteTimer = setTimeout(() => { if (cartStore.canContinue) void store.preview(cartStore.items); }, QUOTE_DELAY_MS);
      }
    }, { fireImmediately: true });
    const stop = reaction(() => JSON.stringify([cartStore.items, cartStore.bundles]), () => {
      if (!store.retryPending && !store.created) store.invalidateQuote();
    });
    const warn = (event: BeforeUnloadEvent) => { if (store.retryPending || store.pendingUpdatePending) { event.preventDefault(); event.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    return () => { clearTimeout(quoteTimer); stopQuote(); stop(); window.removeEventListener('beforeunload', warn); store.leave(); };
  }, [client, enteredAt, store]);
  if (store.created) return <CheckoutConfirmation />;
  return <Container size="sm" py="xl"><Stack gap="lg">
    <Title order={1}>פרטי ההזמנה</Title>
    <Alert color="yellow" role="status">סביבת בדיקה של iCredit: התשלום מיועד לכרטיסי בדיקה בלבד, ולא יתבצע חיוב אמיתי. ההזמנה תישמר במערכת.</Alert>
 
    {store.loading && <Loader aria-label="טוען אפשרויות משלוח" />}
    {store.error && <Alert color="red" role="alert">{store.error}</Alert>}
    {!store.status && !store.loading && <Button onClick={() => void store.load()}>לטעון אפשרויות משלוח</Button>}
    {store.status && !store.status.storeOpen && <Alert color="orange" title="החנות סגורה להזמנות">
      {store.status.lockMessage || 'לא ניתן ליצור הזמנה כרגע.'}
    </Alert>}
    {store.status?.storeOpen && !store.zones.length &&
      <Alert color="orange">לא הוגדרו אפשרויות משלוח זמינות. יצירת הזמנה חסומה.</Alert>}
    <Stepper active={step} onStepClick={(value) => { if (!store.locked && value < step) setStep(value); }} size="xs" aria-label="שלבי ההזמנה">
      {checkoutSteps.map((label) => <Stepper.Step key={label} label={label} />)}
    </Stepper>
    {step === 0 && <CartItems />}
    {!cartStore.items.length && !cartStore.bundles.length && <Text>העגלה ריקה. בחרו מוצרים מהקטלוג.</Text>}
    {step === 1 && <CheckoutDeliveryDate />}
    {step === 2 && <CheckoutForm store={store} />}
    {step === 3 && <Textarea label="הקדשה (רשות)" maxLength={1000} value={store.customer.dedicationText}
      onChange={(event) => store.setCustomer('dedicationText', event.currentTarget.value)} />}
    {step === FINAL_STEP && (store.busy ? <Stack align="center" gap="sm" role="status">
      <Loader aria-label="שומרים את ההזמנה ומתחברים לתשלום" />
      <Text>שומרים את ההזמנה ומתחברים לדף התשלום המאובטח…</Text>
    </Stack> : store.error ? <Button onClick={() => {
      if (store.retryPending) void store.submit(cartStore.items);
      else { setStep(FINAL_STEP - 1); void store.preview(cartStore.items); }
    }}>{store.retryPending ? 'ניסיון אישור נוסף' : 'חזרה לשלב ההקדשה'}</Button> : null)}
    {store.status?.dispatchTime && <Text size="sm">שעת יציאה למשלוחים: {store.status.dispatchTime}</Text>}
    <Text size="sm" c="dimmed">השרת בודק תאריך, ימי עבודה, שעת חיתוך, סגירות ומינימום סכום מוצרים (ללא דמי משלוח).</Text>
    {store.quote && <Stack gap="xs">
      <Text>מוצרים: {store.quote.subtotal} ₪</Text><Text>משלוח: {store.quote.shippingTotal} ₪</Text>
      <Text fw={700}>סך הכול לפי החישוב הנוכחי: {store.quote.total} ₪</Text>
      {store.quote.warnings.map((warning, index) => <Text key={index}>{warning}</Text>)}
      {store.status?.inventoryEnabled !== false && <Text size="sm">המלאי נבדק לפני התשלום. הזמנה ממתינה אינה שומרת מלאי.</Text>}
    </Stack>}
    {store.retryPending && <Alert color="orange">בקשת ההזמנה נעולה לניסיון חוזר עם אותם פרטים.
      הישארו בדף עד קבלת תשובה; רענון או יציאה יבטלו את האפשרות לניסיון חוזר בטוח כאן.</Alert>}
    {step !== FINAL_STEP && <><div ref={scrollEnd} aria-hidden="true" className="checkout-scroll-end" /><div className="checkout-actions">
      {hasMoreContent && <button type="button" className="checkout-scroll-hint" onClick={() => scrollEnd.current?.scrollIntoView({ block: 'end' })}><IconArrowDown size={16} aria-hidden="true" /> להמשך הטופס</button>}
      <Group grow>
      <Button component={Link} to="/catalog" variant="light" disabled={store.locked}>להוספת מוצרים</Button>
      <Button rightSection={<IconArrowLeft size={18} aria-hidden="true" />} disabled={!minimumOrder.isMet || (step === 0 ? !cartStore.canContinue : step === 1 ? !store.hasValidDeliveryDate || !cartStore.canContinue : !store.canContinueDelivery(cartStore.items) || !cartStore.canContinue)}
        loading={store.busy && store.retryPending} onClick={() => {
          if (step === FINAL_STEP - 1) { setStep(FINAL_STEP); void store.submit(cartStore.items); }
          else setStep((value) => value + 1);
        }}>
        {store.retryPending ? 'ניסיון אישור נוסף' : step === FINAL_STEP ? 'לתשלום מאובטח' : nextStepLabels[step]}
      </Button>
      </Group>
    </div></>}
  </Stack></Container>;
});
export default CheckoutPage;
