import { useEffect, useState } from 'react';
import { observer } from 'mobx-react-lite';
import { Alert, Badge, Card, FileInput, Group, Image, NumberInput, Select, Stack, Text, Textarea, TextInput, Title } from '@mantine/core';
import { IconArrowRight, IconChevronDown, IconChevronUp, IconDeviceFloppy, IconPencil, IconPlus, IconRefresh, IconStar, IconTrash } from '@tabler/icons-react';
import { IconAction } from '../../shared/components/IconAction.js';
import { bundlesStore as bundles } from './bundles.store.js';
import type { BundleImage } from './bundles.store.js';
import { BundleCompositionEditor, compositionComplete } from './BundleCompositionEditor.js';
import type { ManagedProduct } from './catalog.types.js';
import { DeleteCatalogItemButton } from './CatalogLifecycle.js';

const INITIAL_ITEMS = 3;
export const BundleSection = observer(function BundleSection({ categoryId }: { categoryId: string }) {
  const [expanded, setExpanded] = useState(false);
  useEffect(() => { setExpanded(false); void bundles.load(categoryId); }, [categoryId]);
  return <Stack>
    <Group justify="space-between"><Group><Title order={2} size="h3">מארזים</Title>
      {bundles.items.length > INITIAL_ITEMS && <IconAction icon={expanded ? IconChevronUp : IconChevronDown} label={expanded ? 'הצג פחות' : 'הצג הכול'}  variant="subtle" onClick={() => setExpanded(!expanded)} />}
    </Group><IconAction icon={IconPlus} label="הוספת מארז חדש" radius="xl" disabled={bundles.saving} onClick={() => bundles.create(categoryId)} /></Group>
    {bundles.error && <Alert color="zisBrown">{bundles.error}</Alert>}
    {bundles.loading ? <Text>טוען מארזים...</Text> : !bundles.items.length ? <Text c="dimmed">עדיין אין מארזים בקטגוריה.</Text> :
      (expanded ? bundles.items : bundles.items.slice(0, INITIAL_ITEMS)).map(item => <Card withBorder radius="lg" key={item.bundleId}>
        <Group justify="space-between"><Group>{item.images.find(image => image.isPrimary && !image.isDeleted)?.url && <Image loading="lazy" decoding="async" src={item.images.find(image => image.isPrimary && !image.isDeleted)?.url} w={64} h={64} fit="contain" alt={item.name} />}
          <Stack gap={4}><Text fw={700}>{item.name}</Text><Text size="sm">{item.unitCount} יחידות במארז</Text>
            {item.effectiveStatus === 'blocked' || item.blockedComponentNames?.length ? <><Badge color="red">חסום לרכישה</Badge><Text size="sm" c="red">רכיבים שנמחקו או ממתינים לפרסום מחדש: {item.blockedComponentNames?.join(', ')}</Text></> : <Badge color={item.status === 'active' && publicationReady(item) ? 'green' : 'gray'}>{item.status === 'active' ? publicationReady(item) ? 'מוצג באתר' : 'לא מוצג באתר' : item.status === 'hidden' ? 'מוסתר' : 'טיוטה'}</Badge>}
          </Stack>
        </Group><IconAction icon={IconPencil} label="עריכת מארז" onClick={() => bundles.edit(item)} /></Group>
      </Card>)}
  </Stack>;
});

export const BundleEditor = observer(function BundleEditor({ products, productsReady, productsError }: { products: ManagedProduct[]; productsReady: boolean; productsError: string }) {
  const form = bundles.form;
  const [file, setFile] = useState<File | null>(null);
  useEffect(() => { setFile(null); }, [form?.bundleId]);
  if (!form) return null;
  const compositionValid = compositionComplete(form, products, productsReady);
  const readyToPublish = publicationReady(form) && compositionValid;
  return <Stack>
    <Group justify="space-between"><Title order={2}>{form.bundleId ? form.name : 'מארז חדש'}</Title><Group><IconAction icon={IconArrowRight} label="חזרה לקטגוריה"  variant="subtle" onClick={() => bundles.close()} />
      {form.bundleId && <DeleteCatalogItemButton kind="bundle" id={form.bundleId} disabled={bundles.saving || bundles.changed} onDeleted={() => { if (bundles.form?.bundleId === form.bundleId) { bundles.close(); void bundles.load(form.categoryId); } }} />}</Group></Group>
    {!!form.blockedComponentNames?.length && <Alert color="red" title="המארז חסום לרכישה">רכיבים שנמחקו או ממתינים לפרסום מחדש: {form.blockedComponentNames.join(', ')}. יש לתקן את הרכב המארז ולשמור או לפרסם מחדש את המוצרים ששוחזרו.</Alert>}
    {bundles.error && <Alert color="zisBrown">{bundles.error}</Alert>}
    <Card withBorder radius="lg" component="form" onSubmit={e => { e.preventDefault(); void bundles.save(); }}><Stack>
      <Group justify="space-between"><Title order={3}>פרטי המארז</Title><IconAction icon={IconDeviceFloppy} type="submit" loading={bundles.saving} disabled={!form.name.trim() || !form.categoryId || !Number.isSafeInteger(form.unitCount) || form.unitCount < 1 || (form.status === 'active' && !compositionValid)} variant="filled" label={(form.bundleId ? 'שמירת שינויים' : 'שמירה והוספת תמונה') + ' (בראש הטופס)'} tooltip={form.bundleId ? 'שמירת שינויים' : 'שמירה והוספת תמונה'} /></Group>
      <TextInput label="שם המארז" required maxLength={200} value={form.name} onChange={e => bundles.set('name', e.currentTarget.value)} />
      <Textarea label="תיאור המארז" value={form.description ?? ''} onChange={e => bundles.set('description', e.currentTarget.value || null)} />
      <NumberInput label="מספר יחידות במארז" required min={1} allowDecimal={false} value={form.unitCount} onChange={value => bundles.set('unitCount', Number(value))} />
      <BundleCompositionEditor products={products} ready={productsReady} error={productsError} />
      {form.bundleId && <><Select label="מצב פרסום" allowDeselect={false} value={form.status} data={[
        {value:'draft',label:'טיוטה'}, {value:'hidden',label:'מוסתר'},
        {value:'active',label:form.blockedComponentNames?.length && !compositionValid ? 'חסום לרכישה' : 'פורסם באתר', disabled: !readyToPublish && form.status !== 'active'},
      ]} onChange={value => value && bundles.set('status', value as BundleStatus)} />
      {!publicationReady(form) && <Text size="sm" c="dimmed">כדי לפרסם יש לוודא שהקטגוריה פעילה ושקיימת תמונה ראשית שמורה.</Text>}</>}
      <IconAction icon={IconDeviceFloppy} label={form.bundleId ? 'שמירת שינויים' : 'שמירה והוספת תמונה'} variant="filled" type="submit" loading={bundles.saving} disabled={!form.name.trim() || !form.categoryId || !Number.isSafeInteger(form.unitCount) || form.unitCount < 1 || (form.status === 'active' && !compositionValid)} />
    </Stack></Card>
    {form.bundleId && <Card withBorder><Stack><Group justify="space-between"><Title order={3}>תמונות מארז</Title><IconAction icon={bundles.pendingUpload ? IconRefresh : IconDeviceFloppy} label="שמירת תמונה (בראש הטופס)" tooltip={bundles.pendingUpload ? "ניסיון חוזר לשמירת תמונה" : "שמירת תמונה"} variant="filled" loading={bundles.saving} disabled={bundles.changed || (!bundles.pendingUpload && !file)} onClick={() => { void bundles.upload(bundles.pendingUpload ? undefined : file ?? undefined).then(() => { if (!bundles.pendingUpload && !bundles.error) setFile(null); }); }} /></Group>
      {bundles.changed && <Alert color="yellow">שמרי את השינויים לפני עריכת התמונות.</Alert>}
      {form.images.map(image => <BundleImageRow key={image.imageId} image={image} />)}
      {bundles.pendingUpload ? <IconAction icon={IconRefresh} label="נסי שוב לשמור את התמונה"  variant="light" disabled={bundles.saving} onClick={() => { void bundles.upload().then(() => { if (!bundles.pendingUpload && !bundles.error) setFile(null); }); }} /> :
        <><FileInput label="בחירת תמונה" placeholder="בחרי קובץ" accept="image/jpeg,image/png,image/webp" value={file} disabled={bundles.changed || bundles.saving} onChange={setFile} />
          {file && <Text size="sm" c="dimmed">התמונה נבחרה וטרם נשמרה. לחצי על שמירת תמונה.</Text>}
          <IconAction icon={IconDeviceFloppy} label="שמירת תמונה" variant="filled" disabled={!file || bundles.changed || bundles.saving} loading={bundles.saving} onClick={() => { if (file) void bundles.upload(file).then(() => { if (!bundles.pendingUpload && !bundles.error) setFile(null); }); }} /></>}
      <Text size="sm" c="dimmed">JPEG, PNG או WebP עד 20 MiB. התמונה הראשונה היא התמונה הראשית.</Text>
    </Stack></Card>}
  </Stack>;
});
type BundleStatus = 'draft' | 'hidden' | 'active';
function publicationReady(bundle: { categoryActive?: boolean; images: BundleImage[] }) {
  return bundle.categoryActive === true && bundle.images.some(image => image.isPrimary && !image.isDeleted);
}

const BundleImageRow = observer(function BundleImageRow({ image }: { image: BundleImage }) {
  const [editing, setEditing] = useState(false), [altText, setAltText] = useState(image.altText), [order, setOrder] = useState(image.sortOrder);
  return <Card withBorder><Stack><Group justify="space-between"><Group>{image.url && <Image loading="lazy" decoding="async" src={image.url} w={72} h={72} fit="contain" alt={image.altText} />}<Text>{image.isDeleted ? 'מחיקת התמונה ממתינה לניסיון חוזר' : image.isPrimary ? 'תמונה ראשית' : 'תמונת גלריה'}</Text></Group>
    <Group>{!image.isDeleted && <><IconAction icon={IconStar} label={image.isPrimary ? 'התמונה הראשית' : 'בחירת תמונה ראשית'} color="yellow" variant={image.isPrimary ? 'filled' : 'light'} disabled={image.isPrimary || bundles.changed || bundles.saving} onClick={() => void bundles.makePrimary(image)} />
      <IconAction icon={IconPencil} label="עריכת תמונה" variant="light" disabled={bundles.changed || bundles.saving} onClick={() => setEditing(!editing)} /></>}
      <IconAction icon={IconTrash} label={image.isDeleted ? 'ניסיון מחיקה חוזר' : 'מחיקת תמונה'} variant="light" color="zisBrown" disabled={bundles.changed || bundles.saving} onClick={() => void bundles.removeImage(image)} /></Group></Group>
    {editing && <><Group justify="end"><IconAction icon={IconDeviceFloppy} label="שמור תמונה (בראש הטופס)" tooltip="שמירת פרטי תמונה" variant="filled" disabled={!altText.trim() || bundles.changed || bundles.saving} onClick={() => { void bundles.updateImage(image, altText, order); setEditing(false); }} /></Group><TextInput label="תיאור התמונה" value={altText} onChange={e => setAltText(e.currentTarget.value)} />
      <NumberInput label="סדר תצוגה" min={0} allowDecimal={false} value={order} onChange={v => setOrder(Number(v))} />
      <IconAction icon={IconDeviceFloppy} label="שמור תמונה" variant="filled" disabled={!altText.trim() || bundles.changed || bundles.saving} onClick={() => { void bundles.updateImage(image, altText, order); setEditing(false); }} /></>}
  </Stack></Card>;
});
