import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Badge, Card, Group, NumberInput, Select, Stack, Text, Textarea, TextInput, Title } from '@mantine/core';
import { IconDeviceFloppy, IconPencil, IconPlus, IconX } from '@tabler/icons-react';
import { IconAction } from '../shared/components/IconAction.js';
import { request } from '../shared/api/http-client.js';
import { ErrorState, LoadingState } from '../shared/components/StateMessage.js';

type FaqEntry = { faqEntryId: string; question: string; answer: string; status: 'draft' | 'published' | 'archived'; sortOrder: number };
const EMPTY: FaqEntry = { faqEntryId: '', question: '', answer: '', status: 'draft', sortOrder: 0 };
const STATUSES = [{ value: 'draft', label: 'טיוטה' }, { value: 'published', label: 'מפורסמת' }, { value: 'archived', label: 'ארכיון' }];

export function FaqPage() {
  const client = useQueryClient();
  const [draft, setDraft] = useState<FaqEntry | null>(null);
  const query = useQuery({ queryKey: ['admin-faq'], queryFn: ({ signal }) => request<{ items: FaqEntry[] }>('/admin/faq', { signal }) });
  const mutation = useMutation({
    mutationFn: (entry: FaqEntry) => request(entry.faqEntryId ? `/admin/faq/${encodeURIComponent(entry.faqEntryId)}` : '/admin/faq', {
      method: entry.faqEntryId ? 'PATCH' : 'POST', body: JSON.stringify({ question: entry.question.trim(), answer: entry.answer.trim(), status: entry.status, sortOrder: entry.sortOrder }),
    }),
    onSuccess: async (_, entry) => {
      setDraft(null);
      if (entry.faqEntryId) {
        client.setQueryData<{ items: FaqEntry[] }>(['admin-faq'], current => current && {
          ...current, items: current.items.map(item => item.faqEntryId === entry.faqEntryId ? { ...entry, question: entry.question.trim(), answer: entry.answer.trim() } : item),
        });
      } else {
        await client.invalidateQueries({ queryKey: ['admin-faq'] });
      }
    },
  });
  const edit = (entry: FaqEntry) => { mutation.reset(); setDraft({ ...entry }); };
  return <Stack maw={900} mx="auto">
    <Group justify="space-between"><Title order={1}>שאלות ותשובות</Title><IconAction icon={IconPlus} label="הוספת שאלה" disabled={mutation.isPending} onClick={() => edit({ ...EMPTY, sortOrder: (query.data?.items.length ?? 0) * 10 })} /></Group>
    <Text c="dimmed">רק שאלות במצב מפורסמת מוצגות בחנות, לפי סדר התצוגה.</Text>
    {mutation.isError && <Alert color="zisBrown" title="השמירה נכשלה">{mutation.error.message}</Alert>}
    {draft && !draft.faqEntryId && <FaqForm draft={draft} pending={mutation.isPending} onChange={setDraft} onSave={() => mutation.mutate(draft)} onCancel={() => setDraft(null)} />}
    {query.isPending ? <LoadingState /> : query.isError ? <ErrorState message={query.error.message} /> : <>
      {!query.data.items.length && <Text>עדיין אין שאלות ותשובות.</Text>}
      {query.data.items.map((entry) => draft?.faqEntryId === entry.faqEntryId
        ? <FaqForm key={entry.faqEntryId} draft={draft} pending={mutation.isPending} onChange={setDraft} onSave={() => mutation.mutate(draft)} onCancel={() => setDraft(null)} />
        : <Card key={entry.faqEntryId} withBorder><Stack gap="xs">
          <Group justify="space-between"><Title order={2} size="h4">{entry.question}</Title><Badge>{STATUSES.find((status) => status.value === entry.status)?.label}</Badge></Group>
          <Text style={{ whiteSpace: 'pre-wrap' }}>{entry.answer}</Text><Text size="sm" c="dimmed">סדר תצוגה: {entry.sortOrder}</Text>
          <Group justify="end"><IconAction icon={IconPencil} label={`עריכת שאלה ושינוי פרסום: ${entry.question}`} disabled={mutation.isPending} onClick={() => edit(entry)} /></Group>
        </Stack></Card>)}
    </>}
  </Stack>;
}

function FaqForm({ draft, pending, onChange, onSave, onCancel }: {
  draft: FaqEntry; pending: boolean; onChange: (entry: FaqEntry) => void; onSave: () => void; onCancel: () => void;
}) {
  return <Card withBorder component="form" onSubmit={(event) => { event.preventDefault(); if (draft.question.trim() && draft.answer.trim() && !pending) onSave(); }}><Stack>
    <Group justify="space-between"><Title order={2}>{draft.faqEntryId ? 'עריכת שאלה' : 'שאלה חדשה'}</Title><IconAction icon={IconDeviceFloppy} type="submit" loading={pending} variant="filled" label={("שמירת שאלה") + ' (בראש הטופס)'} tooltip="שמירת שאלה" /></Group>
    <TextInput required maxLength={500} label="שאלה" disabled={pending} value={draft.question} onChange={(event) => onChange({ ...draft, question: event.currentTarget.value })} />
    <Textarea required autosize minRows={3} maxLength={10000} label="תשובה" disabled={pending} value={draft.answer} onChange={(event) => onChange({ ...draft, answer: event.currentTarget.value })} />
    <Group grow><Select label="פרסום" allowDeselect={false} disabled={pending} data={STATUSES} value={draft.status} onChange={(status) => status && onChange({ ...draft, status: status as FaqEntry['status'] })} />
      <NumberInput label="סדר תצוגה" min={0} allowDecimal={false} required disabled={pending} value={draft.sortOrder} onChange={(value) => onChange({ ...draft, sortOrder: Number(value) })} /></Group>
    <Group><IconAction icon={IconDeviceFloppy} label="שמירת שאלה" variant="filled" type="submit" loading={pending} /><IconAction icon={IconX} label="ביטול"  variant="subtle" disabled={pending} onClick={onCancel} /></Group>
  </Stack></Card>;
}
