import { IconAction } from '../../shared/components/IconAction.js';
import { useEffect, useState } from 'react';
import { Alert, Box, Button, Card, Checkbox, Divider, Grid, Group, Modal, NumberInput, Select, SimpleGrid, Stack, Text, Textarea, TextInput, Title } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconArrowRight, IconCheck, IconCurrencyShekel, IconDeviceFloppy, IconEye, IconFileText, IconListNumbers, IconRefresh } from '@tabler/icons-react';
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
const editChoices = [
  { id: 'description', label: 'עריכת תיאור', icon: IconFileText },
  { id: 'pricePerUnit', label: 'עריכת מחיר', icon: IconCurrencyShekel },
  { id: 'setSize', label: 'עריכת כמות לסט', icon: IconListNumbers },
  { id: 'status', label: 'עריכת מצב פרסום', icon: IconEye },
] as const;
type EditField = typeof editChoices[number]['id'];

export const BulkCatalogEditor = observer(function BulkCatalogEditor({ categoryId, categoryName, onClose }: { categoryId: string; categoryName: string; onClose: () => void }) {
  const [editor] = useState(() => new BulkCatalogStore(categoryId));
  const [review, setReview] = useState(false);
  const [field, setField] = useState<EditField | null>(null);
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

  return <Modal opened onClose={close} fullScreen={mobile} size="60rem" centered closeOnClickOutside={false} closeOnEscape={!editor.saving}
    withCloseButton={!editor.saving} title={`עריכה מרוכזת – ${categoryName}`} closeButtonProps={{ 'aria-label': 'סגירת עריכה מרוכזת', title: 'סגירת עריכה מרוכזת' }}>
    <Stack gap="lg">
      {editor.loading && !editor.ready && <LoadingState />}
      {editor.error && <Alert color="red" role="alert">{editor.error}<IconAction icon={IconRefresh} label="רענון רשימת המוצרים"  mt="xs" variant="subtle" disabled={editor.loading || editor.saving} onClick={reload} /></Alert>}
      {editor.ready && (editor.rows.length ? <>
        <Stack gap="xs">
          <Group justify="space-between"><Title order={2} size="h4">מה תרצי לעדכן?</Title><IconAction icon={IconDeviceFloppy} label="שמירת שינויים (בראש הטופס)" tooltip="שמירת שינויים" variant="filled" disabled={!editor.canSave} onClick={() => setReview(true)} /></Group>
          <SimpleGrid cols={{ base: 2, sm: 4 }} spacing="xs">
            {editChoices.map(({ id, label, icon: Icon }) => {
              const changed = editor.updates.some(update => update[id] !== undefined);
              const invalid = (id === 'pricePerUnit' && editor.hasInvalidPrices) || (id === 'setSize' && editor.hasInvalidSetSizes);
              return <Button key={id} h="auto" mih={76} py="sm" px="xs" variant={field === id ? 'filled' : 'default'}
                aria-pressed={field === id} disabled={disabled} onClick={() => { setField(id); editor.clearActionFeedback(); }}>
                <Stack gap={4} align="center"><Icon size={24} aria-hidden="true" /><Text size="sm" fw={600} style={{ whiteSpace: 'normal' }}>{label}</Text>
                  {invalid ? <Text size="xs" c={field === id ? undefined : 'red'}>דורש תיקון</Text> : changed ? <Text size="xs"><IconCheck size={12} /> שונה</Text> : null}
                </Stack>
              </Button>;
            })}
          </SimpleGrid>
        </Stack>
        {field && <>
          <Card withBorder><SharedEdit editor={editor} field={field} disabled={disabled} /></Card>
          <Card withBorder p={0}><Stack gap={0}>
            <Group p="md" justify="space-between"><Stack gap={2}><Title order={2} size="h4">על אילו מוצרים להחיל?</Title><Text size="sm" c="dimmed">{editor.selected.length} מתוך {editor.rows.length} נבחרו</Text></Stack>
              <Checkbox label="בחירת כולם" checked={editor.allSelected} indeterminate={editor.selected.length > 0 && !editor.allSelected} disabled={disabled}
                onChange={event => editor.toggleAll(event.currentTarget.checked)} /></Group>
            {editor.rows.map(row => <Box key={row.productId}><Divider /><Box p="md"><ProductEditRow row={row} field={field} editor={editor} onPreview={() => setPreviewId(row.productId)} /></Box></Box>)}
            <Divider /><Stack p="md" gap="xs">
              <Group justify="end"><IconAction icon={IconCheck} variant="filled" label={`החלה על ${editor.selected.length} מוצרים נבחרים`} disabled={disabled || !editor.selected.length || !canApply(editor, field)} onClick={() => applyField(editor, field)} /></Group>
              {editor.actionError && <Alert color="red" role="alert">{editor.actionError}</Alert>}
            </Stack>
          </Stack></Card>
        </>}
        {editor.notice && <Alert color="teal" role="status">{editor.notice}</Alert>}
        {(editor.hasInvalidPrices || editor.hasInvalidSetSizes) && <Alert color="red" role="alert">יש לתקן {[
          editor.hasInvalidPrices && 'מחירים לא תקינים', editor.hasInvalidSetSizes && 'כמויות לא תקינות',
        ].filter(Boolean).join(' ו')} בכרטיסיות המתאימות לפני השמירה.</Alert>}
        {field && <Group justify="space-between" align="center"><Text fw={600} role="status">{editor.updates.length ? `${editor.updates.length} מוצרים עם שינויים לשמירה` : 'אין שינויים לשמירה'}</Text>
          <IconAction icon={IconDeviceFloppy} label="שמירת שינויים" variant="filled" disabled={!editor.canSave} onClick={() => setReview(true)} /></Group>}
      </> : <Alert color="blue">אין מוצרים פשוטים לעריכה בקטגוריה זו.</Alert>)}
    </Stack>
    <Modal closeButtonProps={{ 'aria-label': 'סגירת החלון', title: 'סגירת החלון' }} opened={!!preview} onClose={() => setPreviewId(null)} title="תצוגה מקדימה של המוצר" centered>
      {preview && <Stack><Title order={3}>{preview.name}</Title><Text style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{preview.description?.trim() || 'למוצר זה אין תיאור.'}</Text>
        <Text fw={600}>{formatPrice(preview.pricePerUnit)} ליחידה · {formatSetPrice(preview)} לסט</Text><IconAction icon={IconArrowRight} label="חזרה לעריכה"  variant="light" onClick={() => setPreviewId(null)} /></Stack>}
    </Modal>
    <Modal closeButtonProps={{ 'aria-label': 'סגירת החלון', title: 'סגירת החלון' }} opened={review} onClose={() => { if (!editor.saving) setReview(false); }} title={`אישור עדכון ${editor.updates.length} מוצרים`} centered fullScreen={mobile}
      closeOnClickOutside={false} closeOnEscape={!editor.saving} withCloseButton={!editor.saving}>
      <Stack><Text size="sm">בדקי את הערכים החדשים לפני השמירה בקטגוריית {categoryName}.</Text>
        {editor.updates.map(update => { const before = editor.originals.get(update.productId)!; return <Card key={update.productId} withBorder><Stack gap="xs">
          <Text fw={700}>{before.name}</Text>
          {update.pricePerUnit !== undefined && <Text size="sm">מחיר ליחידה: {formatPrice(before.pricePerUnit)} ← {formatPrice(update.pricePerUnit)}</Text>}
          {update.setSize !== undefined && <Text size="sm">יחידות לסט: {before.setSize} ← {update.setSize}</Text>}
          {update.status !== undefined && <Text size="sm">מצב פרסום: {statusLabels[before.status]} ← {statusLabels[update.status]}</Text>}
          {update.description !== undefined && <><Text size="xs" c="dimmed">תיאור לאחר העדכון</Text><Text size="sm" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{update.description ?? 'התיאור יוסר'}</Text></>}
        </Stack></Card>; })}
        <Group justify="end"><IconAction icon={IconArrowRight} label="חזרה לעריכה"  variant="default" disabled={editor.saving} onClick={() => setReview(false)} /><IconAction icon={IconCheck} label="אישור ושמירה" loading={editor.saving} disabled={!editor.canSave} onClick={() => void save()} /></Group>
      </Stack>
    </Modal>
  </Modal>;
});

const SharedEdit = observer(function SharedEdit({ editor, field, disabled }: { editor: BulkCatalogStore; field: EditField; disabled: boolean }) {
  return <Stack gap="sm">
    {field === 'pricePerUnit' && <TextInput label="מחיר אחיד ליחידה (₪)" inputMode="decimal" value={editor.sharedPrice} disabled={disabled}
      onChange={event => editor.setSharedPrice(event.currentTarget.value)} />}
    {field === 'setSize' && <NumberInput label="כמות אחידה לסט" min={1} max={MAX_SET_SIZE} allowDecimal={false} allowNegative={false} clampBehavior="none" value={editor.sharedSetSize} disabled={disabled} onChange={editor.setSharedSetSize} />}
    {field === 'status' && <Select label="מצב פרסום אחיד" placeholder="בחירת מצב" data={statusOptions} value={editor.sharedStatus} disabled={disabled}
      onChange={value => editor.setSharedStatus(value as ProductStatus | null)} />}
    {field === 'description' && <>
      <Textarea label="תיאור משותף" autosize minRows={3} value={editor.sharedDescription} disabled={disabled} onChange={event => editor.setSharedDescription(event.currentTarget.value)} />
      <Select label="אופן החלת התיאור" data={descriptionModes} allowDeselect={false} value={editor.descriptionMode} disabled={disabled}
        onChange={value => value && editor.setDescriptionMode(value as DescriptionMode)} />
      {editor.descriptionMode === 'replaceBase' && <Textarea label="הטקסט המשותף הקודם" autosize minRows={2} value={editor.previousBase} disabled={disabled}
        onChange={event => editor.setPreviousBase(event.currentTarget.value)} />}
    </>}
    <Text size="sm" c="dimmed">אפשר להחיל ערך משותף על המוצרים הנבחרים או לערוך כל מוצר בנפרד ברשימה למטה.</Text>
  </Stack>;
});

function canApply(editor: BulkCatalogStore, field: EditField) {
  switch (field) {
    case 'pricePerUnit': return typeof normalizedPrice(editor.sharedPrice) === 'string';
    case 'setSize': return validSetSize(editor.sharedSetSize);
    case 'status': return !!editor.sharedStatus;
    case 'description': return !!editor.sharedDescription.trim() && (editor.descriptionMode !== 'replaceBase' || !!editor.previousBase.trim());
  }
}
function applyField(editor: BulkCatalogStore, field: EditField) {
  switch (field) {
    case 'pricePerUnit': return editor.applyPrice();
    case 'setSize': return editor.applySetSize();
    case 'status': return editor.applyStatus();
    case 'description': return editor.applyDescription();
  }
}

const ProductEditRow = observer(function ProductEditRow({ row, field, editor, onPreview }: { row: BulkCatalogProduct; field: EditField; editor: BulkCatalogStore; onPreview: () => void }) {
  const disabled = editor.loading || editor.saving;
  return <Grid align="center" gutter="sm">
    <Grid.Col span={{ base: 12, sm: 4 }}><Group wrap="nowrap">
      <Checkbox aria-label={`בחירת ${row.name}`} checked={editor.selectedIds.has(row.productId)} disabled={disabled} onChange={event => editor.toggleProduct(row.productId, event.currentTarget.checked)} />
      <Text fw={600} flex={1}>{row.name}</Text>
      <IconAction icon={IconEye} variant="subtle" label={`תצוגה מקדימה של ${row.name}`} onClick={onPreview} />
    </Group></Grid.Col>
    <Grid.Col span={{ base: 12, sm: 8 }}>
      {field === 'pricePerUnit' && <TextInput aria-label={`מחיר ליחידה עבור ${row.name}`} label="מחיר ליחידה (₪)" inputMode="decimal" value={row.pricePerUnit ?? ''} disabled={disabled}
        error={editor.invalidPrice(row) ? 'מחיר לא תקין' : undefined} onChange={event => editor.setPrice(row, event.currentTarget.value)} />}
      {field === 'setSize' && <NumberInput label="יחידות לסט" aria-label={`כמות לסט עבור ${row.name}`} min={1} max={MAX_SET_SIZE} allowDecimal={false} allowNegative={false} clampBehavior="none" value={row.setSize || ''} disabled={disabled}
        error={!validSetSize(row.setSize) ? 'כמות לא תקינה' : undefined} onChange={value => editor.setSetSize(row, value)} />}
      {field === 'status' && <Select label="מצב פרסום" size="sm" aria-label={`מצב פרסום עבור ${row.name}`} data={statusOptions} value={row.status} allowDeselect={false} disabled={disabled}
        onChange={value => value && editor.setStatus(row, value as ProductStatus)} />}
      {field === 'description' && <Textarea aria-label={`תיאור ${row.name}`} placeholder="תיאור המוצר" autosize minRows={2} value={row.description ?? ''} disabled={disabled}
        onChange={event => editor.setDescription(row, event.currentTarget.value)} />}
      {(field === 'pricePerUnit' || field === 'setSize') && <Text size="xs" c="dimmed" mt={4}>{formatSetPrice(row)} לסט</Text>}
    </Grid.Col>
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
