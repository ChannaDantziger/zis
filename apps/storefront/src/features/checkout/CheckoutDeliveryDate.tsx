import { Button, Paper, SimpleGrid, Stack, Text } from '@mantine/core';
import { observer } from 'mobx-react-lite';
import { checkoutStore } from './checkout.store';

const DAY_MS = 86_400_000;
const MINIMUM_WEEKS = 2;
const DAYS_PER_WEEK = 7;
const shortWeekdays = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'];
const hebrewDays = ['', 'א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ז׳', 'ח׳', 'ט׳', 'י׳', 'י״א', 'י״ב', 'י״ג', 'י״ד',
  'ט״ו', 'ט״ז', 'י״ז', 'י״ח', 'י״ט', 'כ׳', 'כ״א', 'כ״ב', 'כ״ג', 'כ״ד', 'כ״ה', 'כ״ו', 'כ״ז', 'כ״ח', 'כ״ט', 'ל׳'];
const weekdayFormat = new Intl.DateTimeFormat('he-IL', { weekday: 'long', timeZone: 'UTC' });
const gregorianMonthFormat = new Intl.DateTimeFormat('he-IL', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const hebrewFormat = new Intl.DateTimeFormat('he-IL-u-ca-hebrew', { day: 'numeric', month: 'long', timeZone: 'UTC' });

export const CheckoutDeliveryDate = observer(function CheckoutDeliveryDate() {
  const store = checkoutStore;
  const dates = calendarDates(store.firstDeliveryDate, store.lastDeliveryDate);
  const available = new Set(store.availableDates);
  const selected = store.deliveryDate && dates.find(({ value }) => value === store.deliveryDate);
  const gregorianMonths = [...new Set(dates.map(({ date }) => gregorianMonthFormat.format(date)))];
  const hebrewMonths = [...new Set(dates.map(({ date }) => hebrewParts(date).month))];

  return <Paper withBorder p="md" radius="lg" className="delivery-calendar">
    <Stack gap="sm">
      <Text fw={700} size="lg" id="delivery-date-label">תאריך אספקה</Text>
      {selected ? <Text className="delivery-calendar-summary" role="status">תאריך האספקה: {deliveryDescription(selected.value, store.firstDeliveryDate)} · {hebrewDate(selected.date)}</Text>
        : <Text c="dimmed" role="status">בחרו תאריך אספקה כדי להמשיך.</Text>}
      {store.datesLoading && <Text role="status">טוען תאריכים…</Text>}
      {store.datesError && <Text c="red" role="alert">{store.datesError}</Text>}
      {!store.datesLoading && !store.datesError && !available.size && <Text c="red" role="alert">אין כרגע תאריכי אספקה זמינים. אי אפשר להמשיך בהזמנה.</Text>}
      {dates.length > 0 && <>
        <Stack gap={0} className="delivery-calendar-months">
          <Text fw={700}>{hebrewMonths.join(' · ')}</Text>
          <Text size="sm" c="dimmed">{gregorianMonths.join(' · ')}</Text>
        </Stack>
        <SimpleGrid cols={DAYS_PER_WEEK} spacing="xs" verticalSpacing="xs" role="group" aria-labelledby="delivery-date-label">
          {dates.map(({ value, date }) => {
            const enabled = available.has(value);
            const chosen = store.deliveryDate === value;
            const { day, month } = hebrewParts(date);
            return <Stack key={value} gap={3} align="stretch" className="delivery-calendar-cell">
              <Text size="xs" c="dimmed" ta="center" className="delivery-calendar-gregorian">{value.slice(8)}.{value.slice(5, 7)}</Text>
              <Button className="delivery-calendar-day" variant={chosen ? 'filled' : 'outline'} h="auto" p="xs"
                disabled={store.locked || store.datesLoading || !enabled} aria-pressed={chosen}
                aria-label={`${weekdayFormat.format(date)}, ${formatGregorian(value)}, ${hebrewDays[day]} ${month}${enabled ? '' : ', לא זמין'}`}
                onClick={() => store.setDelivery('deliveryDate', value)}>
                <Stack gap={2} align="center">
                  <Text size="xs" c="inherit" className="delivery-calendar-weekday-full">{weekdayFormat.format(date)}</Text>
                  <Text size="xs" c="inherit" className="delivery-calendar-weekday-short">{shortWeekdays[date.getUTCDay()]}</Text>
                  <Text fw={700} c="inherit">{hebrewDays[day]}</Text>
                </Stack>
              </Button>
            </Stack>;
          })}
        </SimpleGrid>
      </>}
    </Stack>
  </Paper>;
});

function calendarDates(today: string, maxDate: string) {
  const first = Date.parse(`${today}T00:00:00Z`);
  const last = Date.parse(`${maxDate}T00:00:00Z`);
  if (!Number.isFinite(first) || !Number.isFinite(last) || last < first) return [];
  const start = first - new Date(first).getUTCDay() * DAY_MS;
  const minimumLast = start + (MINIMUM_WEEKS * DAYS_PER_WEEK - 1) * DAY_MS;
  const finalDay = Math.max(last, minimumLast);
  const end = finalDay + (DAYS_PER_WEEK - 1 - new Date(finalDay).getUTCDay()) * DAY_MS;
  return Array.from({ length: Math.round((end - start) / DAY_MS) + 1 }, (_, index) => {
    const date = new Date(start + index * DAY_MS);
    return { date, value: date.toISOString().slice(0, 10) };
  });
}

function hebrewParts(date: Date) {
  const parts = hebrewFormat.formatToParts(date);
  return { day: Number(parts.find(part => part.type === 'day')?.value), month: parts.find(part => part.type === 'month')?.value ?? '' };
}

function hebrewDate(date: Date) {
  const { day, month } = hebrewParts(date);
  return `${hebrewDays[day]} ${month}`;
}

function formatGregorian(value: string) {
  return value.split('-').reverse().join('.');
}

function deliveryDescription(value: string, today: string) {
  const date = new Date(`${value}T00:00:00Z`);
  const weekday = weekdayFormat.format(date);
  const offset = Math.round((Date.parse(`${value}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY_MS);
  const relative = offset === 0 ? `היום, ${weekday}` : offset === 1 ? `מחר, ${weekday}` : offset < DAYS_PER_WEEK ? `${weekday} הקרוב` : weekday;
  return `${relative}, ${formatGregorian(value)}`;
}
