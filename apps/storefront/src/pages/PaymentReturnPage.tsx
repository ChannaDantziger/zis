import { useEffect } from 'react';
import { Alert, Button, Container, Stack, Title } from '@mantine/core';
import { PAYMENT_RETURN_MESSAGE } from '../features/checkout/IcreditPayment';
import { OrderSupportContacts } from '../features/checkout/OrderSupportContacts';

export function PaymentReturnPage() {
  useEffect(() => {
    if (window.parent !== window) window.parent.postMessage({ type: PAYMENT_RETURN_MESSAGE }, window.location.origin);
  }, []);
  return <Container size="sm" py="xl"><Stack gap="md">
    <Title order={1}>בודקים את התשלום</Title>
    <Alert color="blue">ממתינים לאישור התשלום מהשרת. פרטי ההזמנה יופיעו לאחר האימות.
      אם האישור מתעכב, אפשר לחזור להזמנה ולבדוק את מצבה. אם כבר לחצתם על חיוב, פנו אלינו לבירור לפני ניסיון נוסף.
      <OrderSupportContacts />
    </Alert>
    <Button component="a" href="/checkout" target="_top">למעבר להזמנה</Button>
  </Stack></Container>;
}
