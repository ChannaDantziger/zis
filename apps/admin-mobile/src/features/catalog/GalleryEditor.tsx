import { useEffect, useState } from 'react';
import { observer } from 'mobx-react-lite';
import { Alert, Badge, Card, Checkbox, FileButton, Group, Image, Modal, NumberInput, SimpleGrid, Stack, Text, Title, UnstyledButton } from '@mantine/core';
import { IconArrowDown, IconArrowUp, IconPhotoPlus, IconPlus, IconRefresh, IconStar, IconStarFilled, IconTrash, IconUpload, IconX } from '@tabler/icons-react';
import { IconAction } from '../../shared/components/IconAction.js';
import { galleryStore as store } from './gallery.store.js';

export const GalleryEditor = observer(function GalleryEditor() {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = store.images.find(image => image.imageId === selectedId);
  const [dragged, setDragged] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const [uploadOpened, setUploadOpened] = useState(false);
  useEffect(() => { void store.load(); return () => store.clearPending(); }, []);
  const busy = store.saving || store.loading;
  return <Stack maw={1200} mx="auto">
    <Group justify="space-between"><div><Title order={1}>גלריה כללית</Title><Text c="dimmed">כל תמונה חדשה מוצגת באתר. אפשר להסתיר אותה זמנית ולבחור בכוכב תמונה אחת לתמונה הגדולה בראש הדף.</Text></div><IconAction icon={IconRefresh} label="רענון הגלריה" disabled={busy} onClick={() => void store.load()} /></Group>
    {store.error && <Alert color="zisBrown" role="alert">{store.error}</Alert>}
    <Group><IconAction icon={uploadOpened ? IconX : IconPlus} label={uploadOpened ? 'סגירת אזור העלאה' : 'הוספת תמונה'}  onClick={() => setUploadOpened((opened) => !opened)} disabled={busy} aria-expanded={uploadOpened} aria-controls="gallery-upload" /></Group>
    {uploadOpened && <Card id="gallery-upload" withBorder p="xl" bg={over ? 'blue.0' : undefined} style={{ borderStyle: 'dashed' }}
      onDragOver={(event) => { event.preventDefault(); if (!busy) setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(event) => { event.preventDefault(); setOver(false); if (!busy) store.selectFiles(Array.from(event.dataTransfer.files)); }}>
      <Stack align="center" justify="center" mih={210}>
        <Title order={3}>גררי לכאן כמה תמונות יחד</Title>
        <Text c="dimmed" ta="center">או בחרי כמה תמונות מהמחשב · JPEG, PNG, WebP · עד 20 MiB לתמונה</Text>
        <FileButton multiple accept="image/jpeg,image/png,image/webp" onChange={(files) => store.selectFiles(files)}>{(props) => <IconAction icon={IconPhotoPlus} label="בחירת תמונות"  {...props} disabled={busy} />}</FileButton>
      </Stack>
    </Card>}
    {store.pending.length > 0 && <Stack>
      <Group><Text>{store.pending.length} תמונות ממתינות להעלאה</Text><IconAction icon={IconUpload} label="העלאת התמונות"  loading={store.saving} disabled={store.loading} onClick={() => void store.add()} /><IconAction icon={IconX} label="נקה בחירה"  variant="subtle" disabled={busy} onClick={() => store.clearPending()} /></Group>
      <SimpleGrid cols={{ base: 2, sm: 4, lg: 6 }}>{store.pending.map((item, index) => <Card withBorder key={item.preview} p="xs"><Stack gap="xs">
        <Image src={item.preview} alt={`תמונה שנבחרה להעלאה ${index + 1}`} h={120} fit="contain" radius="sm" />
        <IconAction icon={IconX} label={`הסרת תמונה ${index + 1} מהבחירה`} disabled={busy} onClick={() => store.removePending(item.preview)} />
      </Stack></Card>)}</SimpleGrid>
      <Text size="sm" c="dimmed">לאחר ההעלאה התמונות יוצגו באתר כברירת מחדל.</Text>
    </Stack>}
    {!store.loading && !store.images.length && <Text ta="center" c="dimmed">עדיין אין תמונות בגלריה</Text>}
    <SimpleGrid cols={{ base: 1, xs: 2, md: 3, lg: 4 }}>
      {store.images.map((image, index) => <Card withBorder key={image.imageId} draggable={!busy}
        onDragStart={(event) => { setDragged(image.imageId); event.dataTransfer.setData('text/plain', image.imageId); }}
        onDragEnd={() => setDragged(null)} onDragOver={(event) => { if (dragged) event.preventDefault(); }}
        onDrop={(event) => { event.preventDefault(); if (dragged) void store.move(dragged, index + 1); setDragged(null); }}>
        <Stack gap="sm">
          <Group justify="space-between"><Badge variant="light">{index + 1}</Badge><Text size="xs" c="dimmed">גררי לשינוי מיקום</Text></Group>
          <UnstyledButton disabled={!image.url} onClick={() => setSelectedId(image.imageId)}
            aria-label={`הגדלת תמונת גלריה ${index + 1}`}>
            <Image loading="lazy" decoding="async" src={image.thumbnailUrl || image.url} alt={`תמונת גלריה ${index + 1}`}
              h={180} fit="contain" draggable={false} onError={(event) => {
                if (image.url && event.currentTarget.getAttribute('src') !== image.url) event.currentTarget.src = image.url;
              }} />
          </UnstyledButton>
          <Checkbox size="xs" label="מוצגת באתר" checked={image.isActive} disabled={busy} onChange={(event) => void store.setActive(image, event.currentTarget.checked)} />
          <IconAction icon={image.isFeatured ? IconStarFilled : IconStar} label={image.isFeatured ? `תמונה ${index + 1} היא התמונה הגדולה` : `בחירת תמונה ${index + 1} לתמונה הגדולה`}  variant={image.isFeatured ? 'filled' : 'light'} color="yellow" disabled={busy || image.isFeatured || !image.isActive} onClick={() => void store.setFeatured(image)} />
          <Group justify="space-between" align="end">
            <NumberInput label="מיקום" aria-label={`מיקום תמונה ${index + 1}`} w={90} min={1} max={store.images.length} allowDecimal={false} key={`${image.imageId}-${index}`} defaultValue={index + 1} disabled={busy}
              onBlur={(event) => { const value = Number(event.currentTarget.value); if (Number.isInteger(value) && value > 0) void store.move(image.imageId, value); }} />
            <IconAction icon={IconTrash} color="red" label={`מחיקת תמונת גלריה ${index + 1}`} disabled={busy} onClick={() => { if (window.confirm('למחוק לצמיתות את תמונת הגלריה ואת הקובץ?')) void store.remove(image); }} />
          </Group>
          <Group grow><IconAction icon={IconArrowUp} label={`הקדמת תמונה ${index + 1}`} disabled={busy || index === 0} onClick={() => void store.move(image.imageId, index)} />
            <IconAction icon={IconArrowDown} label={`העברת תמונה ${index + 1} אחורה`} disabled={busy || index === store.images.length - 1} onClick={() => void store.move(image.imageId, index + 2)} /></Group>
        </Stack>
      </Card>)}
    </SimpleGrid>
    <Modal opened={Boolean(selected)} onClose={() => setSelectedId(null)} title="תמונת גלריה" size="xl" centered
      closeButtonProps={{ 'aria-label': 'סגירת התמונה' }}>
      {selected?.url && <Image src={selected.url} alt="תמונת גלריה מוגדלת" fit="contain" mah="75vh" />}
    </Modal>
  </Stack>;
});
