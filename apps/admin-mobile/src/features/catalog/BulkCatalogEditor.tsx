import { useEffect, useState } from 'react';
import { Alert, Badge, Box, Button, Card, Checkbox, Divider, Grid, Group, Modal, NumberInput, Select, Stack, Text, Textarea, TextInput, Title } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { observer } from 'mobx-react-lite';
import { BulkCatalogStore, MAX_SET_SIZE, normalizedPrice, validSetSize, type BulkCatalogProduct, type DescriptionMode } from './bulk-catalog.store.js';
import type { ProductStatus } from './catalog.types.js';
import { LoadingState } from '../../shared/components/StateMessage.js';

const descriptionModes = [
  { value: 'prepend', label: 'הוספה לפני התיאור הקיים' },
  { value: 'append', label: 'הוספה אחרי התיאור הקיים' },
  { value: 'replace', label: 'החלפת התיאור המלא' },
  { value: 'replaceBase', label: 'החלפת בסיס קודם ושמירת ההמשך' },
];
const statusLabels = { draft: 'טיוטה', active: 'פעיל', hidden: 'מוסתר', sold_out: 'לא זמין', archived: 'בארכיון' };
const statusOptions = Object.entries(statusLabels).map(([value, label]) => ({ value, label }));

export const BulkCatalogEditor = observer(function BulkCatalogEditor({ categoryId, categoryName, onClose }: { categoryId: string; categoryName: string; onClose: () => void }) {
  const [editor] = useState(() => new BulkCatalogStore(categoryId));
  const [review, setReview] = useState(false);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const mobile = useMediaQuery('(max-width: 48em)', false);
  useEffect(() => { void editor.load(); return () => editor.dispose(); }, [editor]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (editor.hasChanges || editor.saving) { event.preventDefault(); event.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [editor]);
  const disabled = editor.loading || editor.saving || !editor.ready;
  const preview = editor.rows.find(row => row.productId === previewId);
  function close() {
    if (editor.saving) return;
    if (editor.hasChanges && !window.confirm('יש שינויים שלא נשמרו. לצאת מהעריכה המרוכזת?')) return;
    onClose();
  }
  function reload() {
    if (editor.hasChanges && !window.confirm('רענון יחליף את השינויים שטרם נשמרו. להמשיך?')) return;
    void editor.load();
  }
  async function save() { await editor.save(); setReview(false); }

  return <Modal opened onClose={close} fullScreen={mobile} size="90rem" centered closeOnClickOutside={false} closeOnEscape={!editor.saving}
    withCloseButton={!editor.saving} title={`עריכה מרוכזת – ${categoryName}`} closeButtonProps={{ 'aria-label': 'סגירת עריכה מרוכזת' }}>
    <Stack gap="lg">
      {editor.loading && !editor.ready && <LoadingState />}
      {editor.error && <Alert color="red" role="alert">{editor.error}<Button mt="xs" variant="subtle" disabled={editor.loading || editor.saving} onClick={reload}>רענון רשימת המוצרים</Button></Alert>}
      {editor.ready && (editor.rows.length ? <>
        <Card withBorder><Stack>
          <Group justify="space-between"><Title order={2} size="h4">עדכון מוצרים נבחרים</Title><Badge variant="light">{editor.selected.length} מתוך {editor.rows.length} נבחרו</Badge></Group>
          <Group align="end" wrap="nowrap">
            <TextInput flex={1} label="מחיר אחיד ליחידה (₪)" inputMode="decimal" value={editor.sharedPrice} disabled={disabled}
              onChange={event => editor.setSharedPrice(event.currentTarget.value)} />
            <Button disabled={disabled || !editor.selected.length} onClick={editor.applyPrice}>החלת מחיר</Button>
          </Group>
          <Group align="end" wrap="nowrap">
            <NumberInput flex={1} label="כמות אחידה לסט" min={1} max={MAX_SET_SIZE} allowDecimal={false} allowNegative={false} clampBehavior="none" value={editor.sharedSetSize} disabled={disabled}
              onChange={editor.setSharedSetSize} />
            <Button disabled={disabled || !editor.selected.length || !validSetSize(editor.sharedSetSize)} onClick={editor.applySetSize}>החלת כמות לסט</Button>
          </Group>
          <Group align="end" wrap="nowrap">
            <Select flex={1} label="מצב פרסום אחיד" placeholder="בחירת מצב" data={statusOptions} value={editor.sharedStatus} disabled={disabled}
              onChange={value => editor.setSharedStatus(value as ProductStatus | null)} />
            <Button disabled={disabled || !editor.selected.length || !editor.sharedStatus} onClick={editor.applyStatus}>החלת סטטוס</Button>
          </Group>
          <Divider />
          <Textarea label="תיאור משותף" autosize minRows={3} value={editor.sharedDescription} disabled={disabled}
            onChange={event => editor.setSharedDescription(event.currentTarget.value)} />
          <Select label="אופן החלת התיאור" data={descriptionModes} allowDeselect={false} value={editor.descriptionMode} disabled={disabled}
            onChange={value => value && editor.setDescriptionMode(value as DescriptionMode)} />
          {editor.descriptionMode === 'replaceBase' && <Textarea label="הטקסט המשותף הקודם" autosize minRows={2} value={editor.previousBase} disabled={disabled}
            onChange={event => editor.setPreviousBase(event.currentTarget.value)} />}
          <Group justify="space-between"><Text size="xs" c="dimmed">לאחר ההחלה ניתן לערוך את התיאור המלא של כל מוצר ולהוסיף טעם, צבע ופרטים אישיים.</Text>
            <Button disabled={disabled || !editor.selected.length} onClick={editor.applyDescription}>החלת תיאור</Button></Group>
          {editor.actionError && <Alert color="red" role="alert">{editor.actionError}</Alert>}
          {editor.notice && <Text c="teal" size="sm" role="status">{editor.notice}</Text>}
        </Stack></Card>
        <Card withBorder p={0}><Stack gap={0}>
          <Group p="md" justify="space-between"><Title order={2} size="h4">מוצרים בקטגוריה</Title>
            <Checkbox label="בחירת כולם" checked={editor.allSelected} indeterminate={editor.selected.length > 0 && !editor.allSelected} disabled={disabled}
              onChange={event => editor.toggleAll(event.currentTarget.checked)} /></Group>
          <Box visibleFrom="sm" px="md" pb="xs"><Grid align="center"><Grid.Col span={3}><Text fw={600} size="sm">מוצר ומצב פרסום</Text></Grid.Col><Grid.Col span={3}><Text fw={600} size="sm">מחיר וכמות לסט</Text></Grid.Col><Grid.Col span={4}><Text fw={600} size="sm">תיאור מלא ועריכה אישית</Text></Grid.Col><Grid.Col span={2}><Text fw={600} size="sm">תצוגה מקדימה</Text></Grid.Col></Grid></Box>
          {editor.rows.map(row => <Box key={row.productId}><Divider /><Box p="md"><ProductEditRow row={row} editor={editor} onPreview={() => setPreviewId(row.productId)} /></Box></Box>)}
        </Stack></Card>
        <Group justify="space-between" align="center"><Text fw={600} role="status">{editor.updates.length ? `${editor.updates.length} מוצרים עם שינויים לשמירה` : 'אין שינויים לשמירה'}</Text>
          <Group><Button variant="subtle" disabled={editor.saving} onClick={close}>חזרה לקטגוריה</Button><Button disabled={!editor.canSave} onClick={() => setReview(true)}>שמירת שינויים</Button></Group></Group>
      </> : <Alert color="blue">אין מוצרים פשוטים לעריכה בקטגוריה זו.</Alert>)}
    </Stack>
    <Modal opened={!!preview} onClose={() => setPreviewId(null)} title="תצוגה מקדימה של המוצר" centered>
      {preview && <Stack><Title order={3}>{preview.name}</Title><Text style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{preview.description?.trim() || 'למוצר זה אין תיאור.'}</Text>
        <Text fw={600}>{formatPrice(preview.pricePerUnit)} ליחידה · {formatSetPrice(preview)} לסט</Text><Button variant="light" onClick={() => setPreviewId(null)}>חזרה לעריכה</Button></Stack>}
    </Modal>
    <Modal opened={review} onClose={() => { if (!editor.saving) setReview(false); }} title={`אישור עדכון ${editor.updates.length} מוצרים`} centered fullScreen={mobile}
      closeOnClickOutside={false} closeOnEscape={!editor.saving} withCloseButton={!editor.saving}>
      <Stack><Text size="sm">בדקי את הערכים החדשים לפני השמירה בקטגוריית {categoryName}.</Text>
        {editor.updates.map(update => { const before = editor.originals.get(update.productId)!; return <Card key={update.productId} withBorder><Stack gap="xs">
          <Text fw={700}>{before.name}</Text>
          {update.pricePerUnit !== undefined && <Text size="sm">מחיר ליחידה: {formatPrice(before.pricePerUnit)} ← {formatPrice(update.pricePerUnit)}</Text>}
          {update.setSize !== undefined && <Text size="sm">יחידות לסט: {before.setSize} ← {update.setSize}</Text>}
          {update.status !== undefined && <Text size="sm">מצב פרסום: {statusLabels[before.status]} ← {statusLabels[update.status]}</Text>}
          {update.description !== undefined && <><Text size="xs" c="dimmed">תיאור לאחר העדכון</Text><Text size="sm" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{update.description ?? 'התיאור יוסר'}</Text></>}
        </Stack></Card>; })}
        <Group justify="end"><Button variant="default" disabled={editor.saving} onClick={() => setReview(false)}>חזרה לעריכה</Button><Button loading={editor.saving} disabled={!editor.canSave} onClick={() => void save()}>אישור ושמירה</Button></Group>
      </Stack>
    </Modal>
  </Modal>;
});

const ProductEditRow = observer(function ProductEditRow({ row, editor, onPreview }: { row: BulkCatalogProduct; editor: BulkCatalogStore; onPreview: () => void }) {
  const disabled = editor.loading || editor.saving;
  return <Grid align="start" gutter="md">
    <Grid.Col span={{ base: 12, sm: 3 }}><Group align="start" wrap="nowrap">
      <Checkbox aria-label={`בחירת ${row.name}`} checked={editor.selectedIds.has(row.productId)} disabled={disabled} onChange={event => editor.toggleProduct(row.productId, event.currentTarget.checked)} />
      <Stack gap={4} flex={1}><Text fw={600}>{row.name}</Text><Select size="sm" aria-label={`מצב פרסום עבור ${row.name}`} data={statusOptions} value={row.status} allowDeselect={false} disabled={disabled}
        onChange={value => value && editor.setStatus(row, value as ProductStatus)} /></Stack>
    </Group></Grid.Col>
    <Grid.Col span={{ base: 12, sm: 3 }}><TextInput aria-label={`מחיר ליחידה עבור ${row.name}`} placeholder="מחיר (₪)" inputMode="decimal" value={row.pricePerUnit ?? ''} disabled={disabled}
      error={editor.invalidPrice(row) ? 'מחיר לא תקין' : undefined} onChange={event => editor.setPrice(row, event.currentTarget.value)} />
      <NumberInput mt="xs" label="יחידות לסט" aria-label={`כמות לסט עבור ${row.name}`} min={1} max={MAX_SET_SIZE} allowDecimal={false} allowNegative={false} clampBehavior="none" value={row.setSize || ''} disabled={disabled}
        error={!validSetSize(row.setSize) ? 'כמות לא תקינה' : undefined} onChange={value => editor.setSetSize(row, value)} />
      <Text size="xs" c="dimmed" mt={4}>{formatSetPrice(row)} לסט</Text></Grid.Col>
    <Grid.Col span={{ base: 12, sm: 4 }}><Textarea aria-label={`תיאור ${row.name}`} placeholder="תיאור המוצר" autosize minRows={2} value={row.description ?? ''} disabled={disabled}
      onChange={event => editor.setDescription(row, event.currentTarget.value)} /></Grid.Col>
    <Grid.Col span={{ base: 12, sm: 2 }}><Button variant="light" fullWidth size="sm" onClick={onPreview}>תיאור מלא</Button></Grid.Col>
  </Grid>;
});

function formatPrice(price: string | null): string {
  const value = normalizedPrice(price);
  return typeof value === 'string' ? `₪${value}` : 'טרם הוגדר';
}
function formatSetPrice(row: BulkCatalogProduct): string {
  const price = normalizedPrice(row.pricePerUnit);
  return typeof price === 'string' && validSetSize(row.setSize) ? `₪${(Number(price) * row.setSize).toFixed(2)}` : '—';
}
