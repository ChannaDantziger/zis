import { lazy, Suspense, useEffect, useState } from 'react';
import { Button, Stack, Text, Title } from '@mantine/core';
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { HomePage } from '../pages/HomePage';
import { CartDrawer } from '../features/cart/CartDrawer';
import { SiteHeader } from '../shared/components/SiteHeader';
import { SiteFooter } from '../shared/components/SiteFooter';
import { StoreClosedNotice, StoreStatusBanner, useStoreStatus } from '../shared/store-status';
import { cartStore } from '../stores/cart.store';

const ProductPage = lazy(() => import('../pages/ProductPage').then(module => ({ default: module.ProductPage })));
const CheckoutPage = lazy(() => import('../pages/CheckoutPage').then(module => ({ default: module.CheckoutPage })));
const PaymentReturnPage = lazy(() => import('../pages/PaymentReturnPage').then(module => ({ default: module.PaymentReturnPage })));

// Capture entry before the async checkout chunk loads. Only a response that
// completed on this visit can satisfy checkout's fresh status check.
function CheckoutEntry() {
  const [enteredAt] = useState(Date.now);
  const status = useStoreStatus();
  if (status.data?.storeOpen !== true) return <Stack className="content-width" py="xl"><Title order={1}>ההזמנות אינן זמינות כרגע</Title><Text>אפשר להמשיך להתרשם מהמוצרים ומהמארזים שלנו.</Text><Button component={Link} to="/">להמשך גלישה</Button></Stack>;
  return <Suspense fallback={<Text role="status">טוען…</Text>}>
    <CheckoutPage enteredAt={enteredAt} />
  </Suspense>;
}

export function App() {
  const location = useLocation();
  const { data: storeStatus } = useStoreStatus();
  useEffect(() => { if (storeStatus) cartStore.setInventoryEnabled(storeStatus.inventoryEnabled !== false); }, [storeStatus]);
  useEffect(() => {
    if (location.hash) {
      const section = document.getElementById(location.hash.slice(1));
      section?.scrollIntoView();
      section?.querySelector<HTMLElement>('h1, h2')?.focus({ preventScroll: true });
    }
    else window.scrollTo({ top: 0 });
  }, [location.pathname, location.hash]);
  return <>
    <a className="skip-link" href="#main">דלגו לתוכן</a>
    <SiteHeader />
    <StoreClosedNotice />
    <main id="main" tabIndex={-1}>
      {location.pathname !== '/checkout/payment-preview' && <div className="content-width status-banner"><StoreStatusBanner /></div>}
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/catalog" element={<Navigate to={{ pathname: '/', search: location.search, hash: '#catalog' }} replace />} />
        <Route path="/products/:productId" element={<><HomePage /><Suspense fallback={<Text role="status">טוען…</Text>}><ProductPage /></Suspense></>} />
        <Route path="/cart" element={<Navigate to="/checkout" replace />} />
        <Route path="/checkout" element={<CheckoutEntry />} />
        <Route path="/payment/return" element={<Suspense fallback={<Text role="status">טוען…</Text>}><PaymentReturnPage /></Suspense>} />
        <Route path="*" element={<Stack className="content-width" py="xl"><Title>העמוד לא נמצא</Title><Text>אפשר לחזור לקטלוג ולהמשיך משם.</Text><Button component={Link} to="/#catalog">לצפייה בקטלוג</Button></Stack>} />
      </Routes>
    </main>
    <SiteFooter />
    {storeStatus?.storeOpen === true && <CartDrawer />}
  </>;
}
