import { useEffect, useState } from 'react';
import { Alert, Button, Drawer, Group, Modal, Stack, Text } from '@mantine/core';
import { observer } from 'mobx-react-lite';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { cartStore } from '../../stores/cart.store';
import { CartItems } from './CartItems';
import { checkoutStore } from '../checkout/checkout.store';

export const CartDrawer = observer(function CartDrawer() {
  const location = useLocation();
  const navigate = useNavigate();
  const [resetMode, setResetMode] = useState<'clear' | 'new' | null>(null);
  useEffect(() => { if (cartStore.isOpen) void cartStore.refresh(); }, [cartStore.isOpen]);
  return (
    <Drawer opened={cartStore.isOpen} onClose={cartStore.close} title="המוצרים לאירוע שלך" position="left" size="md" className="cart-drawer">
      <Stack>
        {checkoutStore.hasPendingOrder && <Alert color="blue">יש הזמנה שממתינה לתשלום. אפשר לחזור אליה; שינויים בעגלה אינם משנים את ההזמנה שכבר נשמרה.</Alert>}
        <CartItems />
        {(cartStore.totalSets > 0 || checkoutStore.hasPendingOrder) && <Button component={Link} to="/checkout" onClick={() => {
          if (location.pathname !== '/checkout') checkoutStore.startNewCheckout();
          cartStore.close();
        }}>{checkoutStore.hasPendingOrder ? 'להמשך תשלום' : 'להשלמת ההזמנה'}</Button>}
        {checkoutStore.hasPendingOrder && <Button variant="light" disabled={checkoutStore.busy || checkoutStore.paymentLoading || checkoutStore.retryPending || checkoutStore.pendingUpdatePending} onClick={() => setResetMode('new')}>להתחלה מחדש</Button>}
        {cartStore.totalSets > 0 && <Button variant="subtle" disabled={checkoutStore.busy || checkoutStore.paymentLoading || checkoutStore.retryPending || checkoutStore.pendingUpdatePending} onClick={() => setResetMode('clear')}>להסרת כל הפריטים</Button>}
      </Stack>
      <Modal opened={resetMode !== null} onClose={() => setResetMode(null)} title={resetMode === 'new' ? 'התחלת הזמנה חדשה' : 'הסרת כל הפריטים'} centered>
        <Stack>
          <Text>הפריטים יוסרו מהסל ותוכלו להתחיל מחדש.</Text>
          {checkoutStore.hasPendingOrder && <Text>לא ניתן יהיה לחזור להזמנה הממתינה.</Text>}
          <Group justify="end">
            <Button variant="subtle" onClick={() => setResetMode(null)}>ביטול</Button>
            <Button onClick={() => {
              const mode = resetMode;
              if (!checkoutStore.resetForNewOrder()) return;
              setResetMode(null);
              if (mode === 'new' || location.pathname === '/checkout') { cartStore.close(); navigate('/catalog'); }
            }}>{resetMode === 'new' ? 'להתחלה מחדש' : 'להסרת כל הפריטים'}</Button>
          </Group>
        </Stack>
      </Modal>
    </Drawer>
  );
});
