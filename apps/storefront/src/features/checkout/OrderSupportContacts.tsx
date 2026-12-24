import { Anchor, Group } from '@mantine/core';
import { useStoreStatus } from '../../shared/store-status';

export function OrderSupportContacts() {
  const { data } = useStoreStatus();
  const phone = data?.orderSupportPhone;
  const email = data?.orderSupportEmail;
  const whatsapp = data?.orderSupportWhatsapp?.replace(/\D/g, '');
  if (!phone && !email && !whatsapp) return null;

  return <Group gap="sm" mt="xs" aria-label="יצירת קשר בקשר להזמנה">
    {phone && <Anchor href={`tel:${phone.replace(/[^+\d]/g, '')}`}><bdi>{phone}</bdi></Anchor>}
    {email && <Anchor href={`mailto:${encodeURIComponent(email).replace('%40', '@')}`}><bdi>{email}</bdi></Anchor>}
    {whatsapp && <Anchor href={`https://wa.me/${whatsapp}`} target="_blank" rel="noopener noreferrer">וואטסאפ</Anchor>}
  </Group>;
}
