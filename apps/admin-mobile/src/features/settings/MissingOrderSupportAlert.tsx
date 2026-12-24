import { Alert, Anchor } from '@mantine/core';
import { Link, useLocation } from 'react-router-dom';
import { useShellSettings } from '../../shared/api/inventory-policy.js';

export function MissingOrderSupportAlert() {
  const { pathname } = useLocation();
  const { data } = useShellSettings();
  if (!data || data.orderSupportConfigured) return null;

  return <Alert color="orange" title="חסרים פרטי קשר אחרי הזמנה" role="status" mb="md">
    ללקוחות אין דרך לפנות לתמיכה ממסך ההזמנה. הגדירו לפחות טלפון, וואטסאפ או מייל.
    {pathname !== '/settings' && <> <Anchor component={Link} to="/settings">פתיחת הגדרות החנות</Anchor></>}
  </Alert>;
}
