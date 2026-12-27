import { IconAction } from '../../shared/components/IconAction.js';
import { useEffect } from 'react';
import { observer } from 'mobx-react-lite';
import { Alert, Card, FileInput, Group, Image, NumberInput, Stack, Text, TextInput, Title } from '@mantine/core';
import { IconDeviceFloppy, IconPencil, IconPlus, IconRefresh, IconStar, IconTrash, IconX } from '@tabler/icons-react';
import { catalogStore } from './catalog.store.js';
import { catalogMediaStore as media } from './catalog-media.store.js';
export const CatalogMediaEditor = observer(function CatalogMediaEditor() {
  const product = catalogStore.product;
  useEffect(() => { media.reset(); return () => media.reset(); }, [product?.productId]);
  if (!product) return null;
  return <Card withBorder><Stack>
    <Group justify="space-between"><Title order={3}>תמונות מוצר</Title><IconAction icon={IconPlus} label="הוסף תמונה נוספת"  variant="light" disabled={!product.productId || media.saving || catalogStore.productHasChanges} onClick={() => { media.reset(); document.getElementById('product-image-file')?.focus(); }} /></Group>
    {catalogStore.productHasChanges && <Alert color="yellow">שמרי את השינויים בפרטי המוצר לפני עריכת התמונות.</Alert>}
    <fieldset disabled={catalogStore.saving || catalogStore.productHasChanges} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}><Stack>
    {!product.productId && <Alert color="blue" title="אפשר להוסיף תמונות אחרי שמירת המוצר">שמרי את המוצר. לאחר השמירה אפשר להוסיף תמונות למוצר.</Alert>}
    <Text size="sm" c="dimmed">JPEG, PNG או WebP עד 20 MiB. התצוגה המקדימה אינה חותכת את הקובץ.</Text>
    {media.error && <Alert color="zisBrown">{media.error}{media.metadataSaved ? <Text size="sm">התמונה נשמרה. ניסיון נוסף ירענן את הרשימה בלבד.</Text> : media.uploaded && <Text size="sm">הקובץ כבר הועלה. ניסיון שמירה נוסף ישתמש באותו קובץ.</Text>}</Alert>}
    {media.success && <Alert color="green">{media.success}</Alert>}
    {product.productId && product.images.filter((image) => !image.productVariantId).map((image) => <Card withBorder key={image.imageId}><Group justify="space-between"><Group wrap="nowrap">
      {image.url && <Image loading="lazy" decoding="async" src={image.url} alt={image.altText} w={72} h={72} fit="contain" radius="sm" />}
      <div><Text>{image.altText}</Text>{catalogStore.editorMode === 'advanced' && <Text size="sm" c="dimmed">סדר {image.sortOrder}</Text>}
      </div></Group><Group gap="xs"><IconAction icon={IconStar} label={image.imageType === 'primary' ? 'תמונה ראשית' : 'הגדרת תמונה ראשית'} variant={image.imageType === 'primary' ? 'filled' : 'light'} color="yellow" disabled={media.saving || image.imageType === 'primary'} onClick={() => void media.makePrimary(image)} />
        <IconAction icon={IconPencil} label="עריכת תמונה" variant="light" disabled={media.saving} onClick={() => media.edit(image)} />
        <IconAction icon={IconTrash} label="מחיקת תמונה" color="zisBrown" variant="light" disabled={media.saving} onClick={() => { if (window.confirm('למחוק לצמיתות את התמונה ואת הקובץ?')) { media.edit(image); void media.removeImage(); } }} /></Group></Group></Card>)}
    <form onSubmit={(event) => { event.preventDefault(); void media.save(); }}><Stack>
      <Group justify="space-between"><Title order={4}>{media.imageId ? 'עריכת תמונה' : 'העלאת תמונה'}</Title><IconAction icon={media.metadataSaved ? IconRefresh : IconDeviceFloppy} type="submit" loading={media.saving} disabled={!product.productId || (!media.imageId && !media.file && !media.uploaded)} variant="filled" label={(media.metadataSaved ? 'רענן תמונות' : 'שמור תמונה') + ' (בראש הטופס)'} tooltip={media.metadataSaved ? 'רענן תמונות' : 'שמור תמונה'} /></Group>
      {!media.imageId && <><FileInput id="product-image-file" label="קובץ תמונה" placeholder={product.productId ? 'בחרי קובץ תמונה' : 'שמרי קודם את המוצר'} accept="image/jpeg,image/png,image/webp" value={media.file} onChange={(file) => media.selectFile(file)} disabled={!product.productId || media.saving || media.metadataSaved} />
        {media.preview && <><Image src={media.preview} alt={media.altText || 'תצוגה מקדימה'} h={200} fit="contain" /><Text size="sm">{media.dimensions}</Text></>}
      </>}
      <TextInput label="תיאור התמונה" description="משמש גם כטקסט חלופי לקוראי מסך" maxLength={500} value={media.altText} onChange={(event) => { media.altText = event.currentTarget.value; }} disabled={media.saving || media.metadataSaved} />
      {product.productId && <>
      {catalogStore.editorMode === 'advanced' && <NumberInput disabled={media.metadataSaved} required min={0} step={10} allowDecimal={false} label="סדר תצוגה" value={media.sortOrder} onChange={(v) => { media.sortOrder = Number(v); }} />}
      </>}
      <Group><IconAction icon={media.metadataSaved ? IconRefresh : IconDeviceFloppy} label={media.metadataSaved ? 'רענן תמונות' : 'שמור תמונה'} type="submit" loading={media.saving} disabled={!product.productId || (!media.imageId && !media.file && !media.uploaded)} />
        {media.imageId && <IconAction icon={IconTrash} label="מחיקת תמונה" color="zisBrown" variant="light" disabled={media.saving || media.metadataSaved} onClick={() => { if (window.confirm('למחוק לצמיתות את התמונה ואת הקובץ?')) void media.removeImage(); }} />}
        <IconAction icon={IconX} label="נקה / העלאה חדשה"  variant="subtle" disabled={media.saving} onClick={() => media.reset()} />
      </Group>
    </Stack></form>
    </Stack></fieldset>
  </Stack></Card>;
});

