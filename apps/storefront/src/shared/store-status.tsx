import { useState } from 'react';
import { Alert, Button, Modal, Stack, Text } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { readStoreStatus } from './api/store-status';

export interface StoreStatus {
  inventoryEnabled?: boolean;
  orderSupportPhone?: string | null;
  orderSupportEmail?: string | null;
  orderSupportWhatsapp?: string | null;
  storeOpen: boolean;
  minimumProductSubtotal?: string;
  lockMessage: string | null;
  dispatchTime: string | null;
  sameDayCutoffTime: string;
  timezone: string;
}

export function useStoreStatus() {
  return useQuery({ queryKey: ['store-status'], queryFn: readStoreStatus });
}

export function StoreStatusBanner() {
  const status = useStoreStatus();
  if (status.isError) return <Alert color="orange" title="לא ניתן לבדוק כרגע אם החנות פתוחה" role="alert">
    אפשר לעיין בקטלוג. הוספה לעגלה תתאפשר לאחר אימות זמינות החנות.
    <Button variant="subtle" onClick={() => void status.refetch()}>לנסות שוב</Button>
  </Alert>;
  if (!status.data || status.data.storeOpen) return null;
  return <Alert color="orange" title="החנות סגורה להזמנות כרגע" role="status">
    {status.data.lockMessage || 'אפשר להמשיך לעיין בקטלוג.'}
  </Alert>;
}

export function StoreClosedNotice() {
  const status = useStoreStatus();
  const [dismissed, setDismissed] = useState(false);
  return <Modal opened={status.data?.storeOpen === false && !dismissed} onClose={() => setDismissed(true)}
    title="החנות סגורה כרגע להזמנות" centered closeOnClickOutside={false} closeOnEscape={false} withCloseButton={false}>
    <Stack><Text>כרגע אנחנו לא מקבלים הזמנות, אבל מזמינים אתכם להתרשם מהמוצרים שלנו. נשמח לראותכם שוב בקרוב 💛</Text>
      <Text>לא ניתן להוסיף מוצרים ומארזים לסל או לבצע הזמנה. עמכם הסליחה.</Text>
      {status.data?.lockMessage && <Text>{status.data.lockMessage}</Text>}
      <Button onClick={() => setDismissed(true)}>אישור והמשך גלישה</Button></Stack>
  </Modal>;
}
