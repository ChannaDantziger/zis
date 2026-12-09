import { useEffect } from 'react';
import { Alert, Button, Drawer, Stack } from '@mantine/core';
import { observer } from 'mobx-react-lite';
import { Link, useLocation } from 'react-router-dom';
import { cartStore } from '../../stores/cart.store';
import { CartItems } from './CartItems';
import { checkoutStore } from '../checkout/checkout.store';

export const CartDrawer = observer(function CartDrawer() {
  const location = useLocation();
  useEffect(() => { if (cartStore.isOpen) void cartStore.refresh(); }, [cartStore.isOpen]);
  return (
    <Drawer opened={cartStore.isOpen} onClose={cartStore.close} title="העגלה שלך" position="left" size="md" className="cart-drawer">
      <Stack>
        {checkoutStore.hasPendingOrder && <Alert color="blue">יש הזמנה שממתינה לתשלום. אפשר לחזור אליה; שינויים בעגלה אינם משנים את ההזמנה שכבר נשמרה.</Alert>}
        <CartItems />
        {(cartStore.totalSets > 0 || checkoutStore.hasPendingOrder) && <Button component={Link} to="/checkout" onClick={() => {
          if (location.pathname !== '/checkout') checkoutStore.startNewCheckout();
          cartStore.close();
        }}>{checkoutStore.hasPendingOrder ? 'חזרה להזמנה הממתינה' : 'מעבר להזמנה'}</Button>}
      </Stack>
    </Drawer>
  );
});
