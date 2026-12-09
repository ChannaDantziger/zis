import { useEffect } from 'react';
import { Alert, Button, Stack, Text } from '@mantine/core';
import { observer } from 'mobx-react-lite';
import { checkoutStore } from './checkout.store';

const STATUS_POLL_MS = 3000;

export const IcreditPayment = observer(function IcreditPayment() {
  const store = checkoutStore;
  useEffect(() => {
    if (!store.paymentUrl || store.confirmation?.paymentStatus === 'paid') return;
    const timer = window.setInterval(() => { void store.refreshConfirmation(); }, STATUS_POLL_MS);
    return () => window.clearInterval(timer);
  }, [store, store.paymentUrl, store.confirmation?.paymentStatus]);
  if (store.confirmation?.paymentStatus === 'paid') return null;
  return <Stack gap="sm">
    <Alert color="yellow" role="status">סביבת בדיקה: השתמשו בכרטיס בדיקה בלבד. לא יתבצע חיוב אמיתי.</Alert>
    <Text>ההזמנה נשמרה. לאחר פתיחת התשלום, פרטי הכרטיס יוזנו בדף המאובטח של iCredit.</Text>
    {!store.paymentUrl && <Button loading={store.paymentLoading} onClick={() => void store.startPayment()}>
      פתיחת תשלום מאובטח
    </Button>}
    {store.paymentError && <Alert color="red" role="alert">{store.paymentError}</Alert>}
    {store.paymentUrl && <>
      <iframe title="תשלום מאובטח באמצעות iCredit" src={store.paymentUrl} allow="payment"
        referrerPolicy="strict-origin-when-cross-origin" style={{ width: '100%', minHeight: 700, border: 0 }} />
      <Text size="sm">לאחר השלמת התשלום נוודא את התוצאה מול iCredit. אם הדף אינו נטען, רעננו את העמוד ופתחו שוב את התשלום.</Text>
    </>}
  </Stack>;
});
