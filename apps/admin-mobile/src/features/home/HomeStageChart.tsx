import { IconAction } from '../../shared/components/IconAction.js';
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Card, Group, SimpleGrid, Stack, Text, Title } from '@mantine/core';
import { request } from '../../shared/api/http-client.js';
import { OrderStatusBadge, statusColors, statusIcons, statusLabels } from '../../shared/components/OrderStatusBadge.js';
import type { OrderStatus } from '../../entities/admin.types.js';
import type { HomeOrder } from './home.types.js';
import { PackageCountDialog } from './PackageCountDialog.js';
import { IconEye, IconPrinter, IconSearch, IconTruckDelivery } from '@tabler/icons-react';
import { displayStage, type DisplayStage } from './order-stage.js';
import { ManualPaymentControl } from './ManualPaymentControl.js';
import { BundleCount } from './BundleCount.js';
import { minimumPackageCount, packageCountError } from './package-count.js';

const STAGES: DisplayStage[] = ['payment_pending', 'ordered', 'in_preparation', 'packed', 'in_transit', 'delivered', 'approved'];
const labels = { ...statusLabels, payment_pending: 'ממתינה לתשלום' };
const colors = { ...statusColors, payment_pending: '#b36b1f' };
const icons = { ...statusIcons, payment_pending: IconSearch };
const NEXT: Partial<Record<OrderStatus, [OrderStatus, string]>> = {
  ordered: ['in_preparation', 'התחלת הכנה'], in_preparation: ['packed', 'סיום אריזה'],
  packed: ['in_transit', 'יציאה למשלוח'], in_transit: ['delivered', 'סימון כנמסרה'],
  delivered: ['approved', 'סגירת הזמנה'],
};

export function HomeStageChart({ orders, date, selected, onSelect, onOpen }: {
  orders: HomeOrder[]; date: string; selected: DisplayStage; onSelect: (status: DisplayStage) => void; onOpen: (id: string) => void;
}) {
  const client = useQueryClient();
  const [packageOrder, setPackageOrder] = useState<HomeOrder | null>(null);
  const mutation = useMutation({
    mutationFn: ({ order, packageCount }: { order: HomeOrder; packageCount?: number }) => request<{ results: Array<{ ok: boolean; reason?: string }> }>('/admin/orders/bulk-status', {
      method: 'POST', body: JSON.stringify({ targetStatus: NEXT[order.status]?.[0], items: [{ orderId: order.orderId, version: order.version, ...(packageCount ? { packageCount } : {}) }] }),
    }),
    onSuccess: async data => { if (data.results.every(result => result.ok)) setPackageOrder(null);
      await Promise.all(['home-orders', 'dashboard', 'orders', 'production', 'order-details'].map(key => client.invalidateQueries({ queryKey: [key] }))); },
  });
  const counts = Object.fromEntries([...STAGES, 'cancelled'].map(status => [status, orders.filter(order => displayStage(order) === status).length])) as Record<DisplayStage, number>;
  const visible = orders.filter(order => displayStage(order) === selected);
  const total = orders.filter(order => order.status !== 'cancelled').length;
  const failure = mutation.data?.results.find(result => !result.ok);
  return <Card withBorder radius="lg" className="home-panel" id="home-stages">
    <Group justify="space-between" mb="md"><div><Title order={2}>הזמנות לפי שלב</Title><Text size="sm" c="dimmed">היום · בחרי שלב כדי לראות את ההזמנות</Text></div><Group><Text fw={700}>{total} פעילות</Text>
      <IconAction icon={IconPrinter} label="תוויות אריזה" to={`/packing?${new URLSearchParams({ date })}`} />
      <IconAction icon={IconTruckDelivery} label="דוח יציאות להיום" to={`/delivery?${new URLSearchParams({ date })}`} />
    </Group></Group>
    <div className="home-stage-bar" aria-label="חלוקת הזמנות לפי שלב">{STAGES.filter(status => counts[status]).map(status =>
      <button key={status} type="button" style={{ flexGrow: counts[status], background: colors[status] }}
        aria-label={`${labels[status]}: ${counts[status]} הזמנות`} aria-pressed={selected === status} onClick={() => onSelect(status)}>{counts[status]}</button>)}</div>
    <div className="home-stage-legend">{[...STAGES, ...(counts.cancelled ? ['cancelled' as const] : [])].map(status => {
      const Icon = icons[status];
      return <button key={status} type="button" className="home-stage-choice" style={{ color: colors[status] }}
        aria-pressed={selected === status} onClick={() => onSelect(status)}><Icon size={18} />{labels[status]} <b>{counts[status]}</b></button>;
    })}</div>
    <div className="home-stage-results"><Title order={3}>{labels[selected]} · {visible.length} הזמנות</Title>
      {mutation.isError && <Alert color="zisBrown" mt="sm">{mutation.error.message}</Alert>}
      {failure && <Alert color="zisBrown" mt="sm">המעבר לא בוצע: {packageCountError(failure.reason) ?? 'יש לרענן ולנסות שוב'}</Alert>}
      {!visible.length ? <Text c="dimmed" py="md">אין הזמנות בשלב זה היום.</Text> :
        <SimpleGrid cols={{ base: 1, sm: 2 }} mt="md">{visible.map(order => <Card key={order.orderId} withBorder radius="md" className="home-order-card" style={{ borderInlineStart: `4px solid ${statusColors[order.status]}` }}>
          <Group justify="space-between"><Text fw={700}>{order.orderNumber}</Text><OrderStatusBadge order={order} /></Group>
          <Stack gap="xs" mt="sm" className="home-order-products">{order.bundles?.map(bundle => <Group key={bundle.orderBundleId} wrap="nowrap" gap="sm">
            {bundle.imageUrl ? <img loading="lazy" decoding="async" className="home-thumb" src={bundle.imageUrl} alt={bundle.bundleName} /> : <div className="home-thumb home-thumb-empty" role="img" aria-label={`אין תמונה ל${bundle.bundleName}`}>אין תמונה</div>}
            <div><Text fw={700} size="sm">{bundle.bundleName}</Text><BundleCount quantity={bundle.quantity} /></div>
          </Group>)}
          {Boolean(order.items.length && order.bundles?.length) && <Text size="xs" fw={700}>מוצרים</Text>}
          {order.items.length ? groupOrderItems(order.items).map(item => <Group key={item.name} wrap="nowrap" gap="sm" className="home-order-product">
            {item.imageUrl ? <img loading="lazy" decoding="async" className="home-thumb" src={item.imageUrl} alt={item.name} /> : <div className="home-thumb home-thumb-empty" role="img" aria-label={`אין תמונה ל${item.name}`}>אין תמונה</div>}
            <div><Text size="sm" fw={600}>{item.name}</Text><Text size="xs" c="dimmed">{item.quantitySets} סטים</Text></div>
          </Group>) : !order.bundles?.length && <Text size="sm" c="dimmed">אין פריטי מוצר בהזמנה</Text>}
            <Text size="xs" c="dimmed">{summary(order)}</Text><Text size="xs" c="dimmed">{order.city} · {order.address}</Text></Stack>
          <Group justify="space-between" mt="sm"><IconAction icon={IconEye} label="פרטים"  variant="subtle" onClick={() => onOpen(order.orderId)} />
            {NEXT[order.status] && (order.status !== 'ordered' || order.paymentStatus === 'paid') &&
              <Button size="sm" color={statusColors[NEXT[order.status]![0]]} loading={mutation.isPending}
                onClick={() => order.status === 'packed' ? (setPackageOrder(order), mutation.reset()) : window.confirm(`לאשר העברה של הזמנה ${order.orderNumber} לסטטוס "${statusLabels[NEXT[order.status]![0]]}"?`) && mutation.mutate({ order })}>{NEXT[order.status]![1]}</Button>}
            {order.status === 'ordered' && order.paymentStatus !== 'paid' && <Text size="xs" c="dimmed">הכנה לאחר תשלום</Text>}</Group>
          <ManualPaymentControl order={order} />
        </Card>)}</SimpleGrid>}
    </div>
    {packageOrder && <PackageCountDialog key={packageOrder.orderId} initialCount={packageOrder.packageCount} minimumCount={minimumPackageCount(packageOrder)}
      targetLabel={NEXT[packageOrder.status]?.[1] ?? 'שמירה'} pending={mutation.isPending}
      error={mutation.isError ? mutation.error.message : packageCountError(mutation.data?.results.find(result => !result.ok)?.reason)}
      onClose={() => setPackageOrder(null)} onConfirm={packageCount => mutation.mutate({ order: packageOrder, packageCount })} />}
  </Card>;
}

function summary(order: HomeOrder): string {
  if (order.status === 'ordered') return order.paymentStatus === 'paid' ? 'שולמה · ממתינה להכנה' : 'ממתינה לתשלום';
  if (order.status === 'in_preparation') return groupOrderItems(order.items).map(item => `${item.name} · ${item.quantitySets} סטים`).join(', ');
  if (order.status === 'packed') return `${order.packageCount ?? 'לא צוין מספר'} מארזים · ליציאה`;
  if (order.status === 'in_transit') return `${order.packageCount ?? 'לא צוין מספר'} מארזים · בדרך אל ${order.address}`;
  return groupOrderItems(order.items).map(item => item.name).join(', ');
}

function groupOrderItems(items: HomeOrder['items']) {
  const grouped = new Map<string, { name: string; imageUrl: string | null; quantitySets: number }>();
  for (const item of items) {
    const key = item.productId ?? item.productName;
    const current = grouped.get(key);
    if (current) current.quantitySets += item.quantitySets;
    else grouped.set(key, { name: item.productName, imageUrl: item.imageUrl, quantitySets: item.quantitySets });
  }
  return [...grouped.values()];
}
