import { IconAction } from '../shared/components/IconAction.js';
import { AdminChat } from '../features/admin-chat/AdminChat.js';
import { Alert, AppShell, Badge, Burger, Divider, Group, NavLink, Stack, Text, ThemeIcon, Title } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { useQueryClient } from '@tanstack/react-query';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { IconBell, IconBox, IconChecklist, IconHome, IconLogout, IconPhoto, IconSettings, IconTruck } from '@tabler/icons-react';
import { Link, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Routes, Route } from 'react-router-dom';
import { HomeDashboardPage } from '../features/home/HomeDashboardPage.js';
import { MissingOrderSupportAlert } from '../features/settings/MissingOrderSupportAlert.js';
import { LoginPage } from '../pages/LoginPage.js';
import { adminSessionStore } from '../stores/admin-session.store.js';
import { observer } from 'mobx-react-lite';
import { adminUiStore } from '../stores/admin-ui.store.js';
import { currentBusinessDate, shouldResetOrderDate } from '../shared/api/business-date.js';
import { useInventoryEnabled } from '../shared/api/inventory-policy.js';

const OrdersPage = lazy(() => import('../pages/OrdersPage.js').then(module => ({ default: module.OrdersPage })));
const DetailedOrderPage = lazy(() => import('../features/home/DetailedOrderPage.js').then(module => ({ default: module.DetailedOrderPage })));
const TasksPage = lazy(() => import('../pages/TasksPage.js').then(module => ({ default: module.TasksPage })));
const ProductionPage = lazy(() => import('../pages/ProductionPage.js').then(module => ({ default: module.ProductionPage })));
const PackingReportPage = lazy(() => import('../pages/OperationsReportPage.js').then(module => ({ default: module.PackingReportPage })));
const DeliveryReportPage = lazy(() => import('../pages/OperationsReportPage.js').then(module => ({ default: module.DeliveryReportPage })));
const ProductionPrintPage = lazy(() => import('../pages/ProductionPrintPage.js').then(module => ({ default: module.ProductionPrintPage })));
const SettingsPage = lazy(() => import('../pages/SettingsPage.js').then(module => ({ default: module.SettingsPage })));
const NotificationsPage = lazy(() => import('../pages/NotificationsPage.js').then(module => ({ default: module.NotificationsPage })));
const InventoryPage = lazy(() => import('../pages/InventoryPage.js').then(module => ({ default: module.InventoryPage })));
const CatalogPage = lazy(() => import('../pages/CatalogPage.js').then(module => ({ default: module.CatalogPage })));
const GalleryEditor = lazy(() => import('../features/catalog/GalleryEditor.js').then(module => ({ default: module.GalleryEditor })));
const FaqPage = lazy(() => import('../pages/FaqPage.js').then(module => ({ default: module.FaqPage })));

const DATE_NOTICE_MS = 6000;

const navigationGroups = [
  { label: 'תפעול שוטף', items: [
    { label: 'מסלול היום', to: '/', icon: IconHome },
    { label: 'הזמנות', to: '/orders', icon: IconChecklist },
    { label: 'משימות', to: '/tasks', icon: IconChecklist },
    { label: 'ייצור', to: '/production', icon: IconBox },
    { label: 'תוויות אריזה', to: '/packing', icon: IconBox },
    { label: 'רשימת אספקה', to: '/delivery', icon: IconTruck },
  ] },
  { label: 'ניהול והגדרות', items: [
    { label: 'מלאי', to: '/inventory', icon: IconBox },
    { label: 'מוצרים וקטגוריות', to: '/catalog', icon: IconBox },
    { label: 'שאלות ותשובות', to: '/faq', icon: IconChecklist },
    { label: 'גלריה כללית', to: '/gallery', icon: IconPhoto },
  ] },
];

export function App() {
  const location = useLocation();
  const inventoryEnabled = useInventoryEnabled();
  const [navigationOpened, { toggle, close }] = useDisclosure(false);
  const previousPath = useRef(location.pathname);
  const [dateNotice, setDateNotice] = useState(false);
  useEffect(() => {
    const today = currentBusinessDate();
    const leavingOrders = shouldResetOrderDate(previousPath.current, location.pathname, adminUiStore.deliveryDate, today);
    previousPath.current = location.pathname;
    if (leavingOrders) {
      adminUiStore.setDeliveryDate(today);
      setDateNotice(true);
    }
  }, [location.pathname]);
  useEffect(() => {
    if (!dateNotice) return;
    const timer = setTimeout(() => setDateNotice(false), DATE_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [dateNotice]);
  return (
    <AppShell header={{ height: 72 }} navbar={{ width: 220, breakpoint: 'sm', collapsed: { mobile: !navigationOpened } }} padding="md">
      <AppShell.Header className="app-header">
        <Group justify="space-between" h="100%" px="md">
          <Group gap="xs"><Burger hiddenFrom="sm" opened={navigationOpened} onClick={toggle} aria-label="תפריט ניווט" /><ThemeIcon color="zisBrown" variant="light" radius="xl"><IconTruck size={18} /></ThemeIcon><Title order={3}>ZIS תפעול</Title></Group>
          <Group gap="xs" wrap="nowrap"><Badge visibleFrom="sm" color="teal" variant="light">ניהול</Badge><AdminChat /><LogoutButton /></Group>
        </Group>
      </AppShell.Header>
      <AppShell.Navbar p="sm"><Stack gap="sm">{navigationGroups.map((group, index) => <Stack key={group.label} gap={4}>{index > 0 && <Divider my="xs" />}<Text px="sm" pt="xs" size="xs" fw={700} c="dimmed">{group.label}</Text>{group.items.filter(item => inventoryEnabled || item.to !== '/inventory').map(({ label, to, icon: Icon }) => <NavLink key={to} component={Link} to={to} onClick={close} label={label} leftSection={<Icon size={18} />} active={to === '/' ? location.pathname === '/' : location.pathname === to || location.pathname.startsWith(`${to}/`)} variant="light" />)}{index > 0 && <NavLink label="ניהול החנות" leftSection={<IconSettings size={18} />} defaultOpened={["/notifications", "/settings"].includes(location.pathname)}><NavLink component={Link} to="/settings" onClick={close} label="הגדרות חנות ומשלוח" leftSection={<IconSettings size={18} />} active={location.pathname === "/settings"} /><NavLink component={Link} to="/notifications" onClick={close} label="ניהול התראות" leftSection={<IconBell size={18} />} active={location.pathname === "/notifications"} /></NavLink>}</Stack>)}</Stack></AppShell.Navbar>
      <AppShell.Main>{dateNotice && <Alert color="blue" role="status" mb="md" withCloseButton onClose={() => setDateNotice(false)}>יצאת מאזור ההזמנות; תאריך ההזמנות חזר לתאריך הנוכחי.</Alert>}
        {['/', '/notifications', '/settings'].includes(location.pathname) && <MissingOrderSupportAlert />}
        <Suspense fallback={<Text role="status">טוען…</Text>}><Outlet /></Suspense>
      </AppShell.Main>
    </AppShell>
  );
}

function LogoutButton() {
  const navigate = useNavigate();
  const client = useQueryClient();
  return <IconAction icon={IconLogout} label="יציאה"  variant="subtle" color="gray" onClick={() => { adminSessionStore.clearSession(); client.clear(); navigate('/login', { replace: true }); }} />;
}

const ProtectedApp = observer(function ProtectedApp() {
  const client = useQueryClient();
  const authenticated = adminSessionStore.isAuthenticated;
  useEffect(() => { if (!authenticated) client.clear(); }, [authenticated, client]);
  return adminSessionStore.isAuthenticated ? <App /> : <Navigate to="/login" replace />;
});

const ImageReview = import.meta.hot ? lazy(() => import('../features/catalog/ImageReview.js')) : null;

const ReviewRoute = observer(function ReviewRoute() {
  if (!adminSessionStore.isAuthenticated) return <LoginPage destination="/image-review" />;
  return <Suspense fallback={<div role="status">טוען…</div>}>{ImageReview && <ImageReview />}</Suspense>;
});

export function AppRoutes() {
  return <Routes>
    {ImageReview && <Route path="/image-review" element={<ReviewRoute />} />}
    <Route path="/login" element={<LoginPage />} />
    <Route element={<ProtectedApp />}>
      <Route path="/" element={<HomeDashboardPage />} />
      <Route path="/tasks" element={<TasksPage />} />
      <Route path="/notifications" element={<NotificationsPage />} />
      <Route path="/inventory" element={<InventoryPage />} />
      <Route path="/catalog" element={<CatalogPage />} />
      <Route path="/faq" element={<FaqPage />} />
      <Route path="/gallery" element={<GalleryEditor />} />
      <Route path="/orders" element={<OrdersPage />} />
      <Route path="/orders/:orderId" element={<DetailedOrderPage />} />
      <Route path="/production" element={<ProductionPage />} />
      <Route path="/production/print" element={<ProductionPrintPage />} />
      <Route path="/packing" element={<PackingReportPage />} />
      <Route path="/delivery" element={<DeliveryReportPage />} />
      <Route path="/settings" element={<SettingsPage />} />
    </Route>
  </Routes>;
}
