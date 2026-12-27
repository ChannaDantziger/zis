import { IconAction } from '../../shared/components/IconAction.js';
import { IconCalendar, IconPrinter } from '@tabler/icons-react';
import { useState } from 'react';
import { Alert, Button, Card, Group, SegmentedControl, SimpleGrid, Stack, Text, TextInput, Title } from '@mantine/core';
import { OrderStatusBadge } from '../../shared/components/OrderStatusBadge.js';
import type { HomeOrder } from './home.types.js';
import { summarizeProduction, type ProductGroup } from './home-analytics.js';

export function HomeProductionChart({ orders, date, mode, from, to, onDate, onMode, onToday, onOpen }: {
  orders: HomeOrder[]; date: string; mode: 'day' | 'week'; from: string; to: string;
  onDate: (value: string) => void; onMode: (value: 'day' | 'week') => void; onToday: () => void; onOpen: (id: string) => void;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  let groups: ProductGroup[] = [], error: string | null = null;
  try { groups = summarizeProduction(orders); }
  catch (cause) { error = cause instanceof Error ? cause.message : 'לא ניתן לחשב כמויות ייצור.'; }
  const selectedGroup = groups.find(group => group.key === selected);
  const categories = [...new Set(groups.map(group => group.category))];
  return <Card withBorder radius="lg" className="home-panel" id="home-production">
    <Group justify="space-between" mb="sm"><div><Title order={2}>כמויות לייצור</Title><Text size="sm" c="dimmed">כמה הוזמן וכמה עוד צריך להכין</Text></div><Group>
      {!error && <Text fw={700}>{groups.reduce((sum, group) => sum + group.remainingUnits, 0)} יחידות להכנה</Text>}
      <IconAction icon={IconPrinter} label="דוח ייצור להדפסה"  to={`/production/print?${new URLSearchParams({ date })}`} variant="default" />
    </Group></Group>
    <Group align="end" mb="md"><SegmentedControl aria-label="טווח ייצור" value={mode} onChange={value => { setSelected(null); onMode(value as 'day' | 'week'); }} data={[{ value: 'day', label: 'יומי' }, { value: 'week', label: 'שבועי' }]} />
      <TextInput label="תאריך" type="date" value={date} onChange={event => { if (event.currentTarget.value) { setSelected(null); onDate(event.currentTarget.value); } }} />
      <IconAction icon={IconCalendar} label="היום"  variant="subtle" onClick={() => { setSelected(null); onToday(); }} /></Group>
    <Text size="xs" c="dimmed" mb="md">{from === to ? from : `מהיום הנבחר ועד שבעה ימים אחריו · ${from}–${to}`}</Text>
    {error ? <Alert color="zisBrown" title="כמויות הייצור אינן זמינות">{error}</Alert> : !groups.length ? <Text c="dimmed" py="md">אין יחידות שהוזמנו בטווח שנבחר.</Text> : categories.map(category => <section key={category} className="home-category"><Title order={3} mb="sm">{category}</Title><SimpleGrid cols={{ base: 2, sm: 3, md: 4 }}>
      {groups.filter(group => group.category === category).map(group => <button key={group.key} className="home-product-tile" type="button" aria-pressed={selected === group.key} onClick={() => setSelected(selected === group.key ? null : group.key)}>
        {group.imageUrl ? <img loading="lazy" decoding="async" src={group.imageUrl} alt={group.name} /> : <div className="home-image-empty" aria-hidden="true">תמונה חסרה</div>}
        <b>{group.name}</b>{group.variantName && <small>{group.variantName}</small>}<strong>הוזמנו {group.orderedUnits} יחידות</strong><small>נותרו להכנה {group.remainingUnits} · {group.lines.length} הזמנות · לחצי לפירוט</small>
      </button>)}</SimpleGrid></section>)}
    {selectedGroup && <div className="home-breakdown"><Title order={3}>{selectedGroup.name} · הוזמנו {selectedGroup.orderedUnits} יחידות · נותרו להכנה {selectedGroup.remainingUnits}</Title><Stack gap="xs" mt="sm">{selectedGroup.lines.map(({ order, quantityUnits }) => <Group key={order.orderId} justify="space-between" className="home-break-row"><div><Button variant="subtle" size="compact-sm" onClick={() => onOpen(order.orderId)}>{order.orderNumber}</Button><Text size="xs" c="dimmed">אספקה {order.deliveryDate}</Text></div><Group gap="xs"><Text fw={700}>{quantityUnits} יחידות</Text><OrderStatusBadge order={order} /></Group></Group>)}</Stack></div>}
  </Card>;
}
