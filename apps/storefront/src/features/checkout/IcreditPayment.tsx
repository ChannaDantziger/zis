import { useEffect, useRef } from 'react';
import { Alert, Button, Loader, Stack, Text } from '@mantine/core';
import { observer } from 'mobx-react-lite';
import { checkoutStore } from './checkout.store';

const STATUS_POLL_MS = 3000;
export const PAYMENT_RETURN_MESSAGE = 'zis:icredit-payment-return';

export const IcreditPayment = observer(function IcreditPayment() {
  const store = checkoutStore;
  const openedOrder = useRef('');
  const paymentFrame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    const orderId = store.created?.orderId;
    if (!orderId || !store.confirmation || openedOrder.current === orderId || store.paymentUrl
      || store.created?.paymentStatus === 'paid' || store.confirmation.paymentStatus === 'paid') return;
    openedOrder.current = orderId;
    void store.startPayment();
  }, [store, store.created?.orderId, store.created?.paymentStatus, store.confirmation, store.paymentUrl]);
  useEffect(() => {
    if (!store.paymentUrl || store.confirmation?.paymentStatus === 'paid') return;
    const timer = window.setInterval(() => { void store.refreshConfirmation(); }, STATUS_POLL_MS);
    return () => window.clearInterval(timer);
  }, [store, store.paymentUrl, store.confirmation?.paymentStatus]);
  useEffect(() => {
    const onReturn = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== paymentFrame.current?.contentWindow
        || event.data?.type !== PAYMENT_RETURN_MESSAGE) return;
      void store.refreshConfirmation();
    };
    window.addEventListener('message', onReturn);
    return () => window.removeEventListener('message', onReturn);
  }, [store]);
  if (store.confirmation?.paymentStatus === 'paid') return null;
  return <Stack gap="sm">
    <Alert color="yellow" role="status">סביבת בדיקה: השתמשו בכרטיס בדיקה בלבד. לא יתבצע חיוב אמיתי.</Alert>
    <Text>ההזמנה נשמרה. פרטי הכרטיס יוזנו בדף המאובטח של iCredit.</Text>
    {!store.paymentUrl && !store.paymentError && <Loader aria-label="פותח תשלום מאובטח" />}
    {!store.paymentUrl && store.paymentError && <Button onClick={() => void store.startPayment()}>
      ניסיון נוסף לפתיחת התשלום
    </Button>}
    {store.paymentError && <Alert color="red" role="alert">{store.paymentError}</Alert>}
    {store.paymentUrl && <>
      <iframe ref={paymentFrame} title="תשלום מאובטח באמצעות iCredit" src={store.paymentUrl} allow="payment"
        referrerPolicy="strict-origin-when-cross-origin" style={{ width: '100%', minHeight: 700, border: 0 }} />
      <Text size="sm">לאחר השלמת התשלום נוודא את התוצאה מול iCredit. אם הדף אינו נטען, רעננו את העמוד ופתחו שוב את התשלום.</Text>
    </>}
  </Stack>;
});
