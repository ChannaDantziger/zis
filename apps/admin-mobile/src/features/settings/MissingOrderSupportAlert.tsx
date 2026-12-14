import { Alert, Anchor } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { Link, useLocation } from 'react-router-dom';
import type { AdminCommerceSettings } from '../../entities/admin.types.js';
import { request } from '../../shared/api/http-client.js';

export function MissingOrderSupportAlert() {
  const { pathname } = useLocation();
  const { data } = useQuery({ queryKey: ['commerce-settings'], queryFn: () => request<AdminCommerceSettings>('/admin/commerce/settings') });
  const business = data?.business;
  if (!business || business.orderSupportPhone || business.orderSupportEmail || business.orderSupportWhatsapp) return null;

  return <Alert color="orange" title="חסרים פרטי קשר אחרי הזמנה" role="status" mb="md">
    ללקוחות אין דרך לפנות לתמיכה ממסך ההזמנה. הגדירו לפחות טלפון, וואטסאפ או מייל.
    {pathname !== '/settings' && <> <Anchor component={Link} to="/settings">פתיחת הגדרות החנות</Anchor></>}
  </Alert>;
}
