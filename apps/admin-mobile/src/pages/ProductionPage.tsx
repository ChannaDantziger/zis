import { IconAction } from '../shared/components/IconAction.js';
import { useQuery } from '@tanstack/react-query';
import { Badge, Button, Card, Group, Stack, Text, TextInput, Title } from '@mantine/core';
import { IconAlertTriangle, IconCalendar, IconChefHat, IconPrinter, IconRefresh } from '@tabler/icons-react';
import { observer } from 'mobx-react-lite';
import { Link } from 'react-router-dom';
import { currentBusinessDate, request } from '../shared/api/http-client.js';
import type { ProductionItem } from '../entities/admin.types.js';
import { EmptyState, ErrorState, LoadingState } from '../shared/components/StateMessage.js';
import { adminUiStore } from '../stores/admin-ui.store.js';

export const ProductionPage = observer(function ProductionPage() {
  const date = adminUiStore.productionDate;
  const query = useQuery({
    queryKey: ['production', date],
    queryFn: ({ signal }) => request<ProductionItem[]>(`/admin/production?date=${date}`, { signal }),
  });
  const products = query.data;
  return <Stack gap="lg" maw={900} mx="auto">
    <Group justify="space-between">
      <Group><IconChefHat size={28} color="var(--mantine-color-zisBrown-7)" /><div>
        <Text c="dimmed" size="sm">ייצור לפי יום · {date}</Text>
        <Title order={1}>מה צריך להכין</Title>
      </div></Group>
      <Group>
        <IconAction icon={IconPrinter} label="רשימה להדפסה / PDF"  to={`/production/print?${new URLSearchParams({ date })}`} variant="default" />
        <IconAction icon={IconRefresh} label="רענון"  variant="subtle" loading={query.isFetching} onClick={() => query.refetch()} />
      </Group>
    </Group>
    <Group align="end">
      <TextInput type="date" label="תאריך ייצור / אספקה" value={date} onChange={(event) => {
        if (event.currentTarget.value) adminUiStore.setProductionDate(event.currentTarget.value);
      }} />
      <IconAction icon={IconCalendar} label="חזרה להיום"  variant="subtle" onClick={() => adminUiStore.setProductionDate(currentBusinessDate())} />
    </Group>
    {query.isPending ? <LoadingState /> : query.isError ? <ErrorState message={query.error.message} /> :
      products?.length ? <Stack>{products.map((item) => <Card key={item.key} withBorder radius="lg">
        <Group justify="space-between">
          <div><Text fw={700}>{item.productName}</Text>{item.variantName && <Text size="sm" c="dimmed">{item.variantName}</Text>}<Text size="sm" c="dimmed">{item.orderCount} הזמנות</Text></div>
          <Group><Text size="xl" fw={700}>{item.requiredUnits}</Text><Text size="sm" c="dimmed">יחידות להכנה</Text>
            {item.hasOpenTask && <Badge color="zisBrown" leftSection={<IconAlertTriangle size={14} />}>שים לב</Badge>}
          </Group>
        </Group>
        <Button component={Link} to="/orders" variant="subtle" mt="sm">מעבר לרשימת ההזמנות</Button>
      </Card>)}</Stack> : <EmptyState>אין ייצור נדרש לתאריך זה</EmptyState>}
  </Stack>;
});
