import { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, Center, Loader, Stack, Text } from '@mantine/core';
import { observer } from 'mobx-react-lite';
import { checkoutStore } from './checkout.store';
import { OrderSupportContacts } from './OrderSupportContacts';

const STATUS_POLL_MS = 3000;
export const PAYMENT_RETURN_MESSAGE = 'zis:icredit-payment-return';

export const IcreditPayment = observer(function IcreditPayment() {
  const store = checkoutStore;
  const { canStartPayment, paymentUrl, paymentAccessUnavailable } = store;
  const orderId = store.created?.orderId;
  const openedOrder = useRef('');
  const paymentFrame = useRef<HTMLIFrameElement>(null);
  const [frameLoaded, setFrameLoaded] = useState(false);
  useEffect(() => {
    if (!orderId || !canStartPayment || paymentUrl || openedOrder.current === orderId) return;
    openedOrder.current = orderId;
    void store.startPayment();
  }, [store, orderId, canStartPayment, paymentUrl]);
  useEffect(() => {
    if (!paymentUrl || paymentAccessUnavailable || store.confirmation?.paymentStatus === 'paid') return;
    const timer = window.setInterval(() => { void store.refreshConfirmation(); }, STATUS_POLL_MS);
    return () => window.clearInterval(timer);
  }, [store, paymentUrl, paymentAccessUnavailable, store.confirmation?.paymentStatus]);
  useEffect(() => {
    const onReturn = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== paymentFrame.current?.contentWindow
        || event.data?.type !== PAYMENT_RETURN_MESSAGE) return;
      void store.refreshConfirmation();
    };
    window.addEventListener('message', onReturn);
    return () => window.removeEventListener('message', onReturn);
  }, [store]);
  if (paymentAccessUnavailable || store.confirmation?.paymentStatus === 'paid') return null;
  return <Stack gap="sm">
    <Alert color="yellow" role="status">סביבת בדיקה: השתמשו בכרטיס בדיקה בלבד. לא יתבצע חיוב אמיתי.</Alert>
    <Text>ההזמנה נשמרה. פרטי הכרטיס יוזנו בדף המאובטח של iCredit.</Text>
    {!paymentUrl && !store.paymentError && (store.paymentLoading || canStartPayment) && <Stack align="center" gap="sm" role="status">
      <Loader aria-label="מתחברים לדף התשלום" />
      <Text>מתחברים לדף התשלום המאובטח…</Text>
    </Stack>}
    {!paymentUrl && store.paymentError && <Button onClick={() => void store.startPayment()}>לנסות לפתוח את התשלום שוב</Button>}
    {store.paymentError && <Alert color="red" role="alert">{store.paymentError}<OrderSupportContacts /></Alert>}
    {paymentUrl && <>
      <Box pos="relative" mih={700}>
        {!frameLoaded && <Center pos="absolute" top={0} bottom={0} left={0} right={0} role="status">
          <Stack align="center" gap="sm"><Loader aria-label="טוענים את דף התשלום" /><Text>דף התשלום נטען…</Text></Stack>
        </Center>}
        <iframe ref={paymentFrame} title="תשלום מאובטח באמצעות iCredit" src={paymentUrl} allow="payment"
          onLoad={() => setFrameLoaded(true)} referrerPolicy="strict-origin-when-cross-origin"
          style={{ width: '100%', minHeight: 700, border: 0, opacity: frameLoaded ? 1 : 0 }} />
      </Box>
      <Text size="sm">לאחר השלמת התשלום נוודא את התוצאה מול iCredit. אם הדף אינו נטען, רעננו את העמוד ופתחו שוב את התשלום.</Text>
    </>}
  </Stack>;
});
