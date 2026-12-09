import { useEffect } from 'react';
import { Alert, Button, Container, Stack, Title } from '@mantine/core';
import { PAYMENT_RETURN_MESSAGE } from '../features/checkout/IcreditPayment';

export function PaymentReturnPage() {
  useEffect(() => {
    if (window.parent !== window) window.parent.postMessage({ type: PAYMENT_RETURN_MESSAGE }, window.location.origin);
  }, []);
  return <Container size="sm" py="xl"><Stack gap="md">
    <Title order={1}>בודקים את התשלום</Title>
    <Alert color="blue">ממתינים לאישור התשלום מהשרת. פרטי ההזמנה יופיעו לאחר האימות.</Alert>
    <Button component="a" href="/checkout" target="_top">חזרה להזמנה</Button>
  </Stack></Container>;
}
