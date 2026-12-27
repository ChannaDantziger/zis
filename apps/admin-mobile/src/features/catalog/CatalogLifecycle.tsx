import { useEffect, useState } from 'react';
import { Alert, Badge, Card, Group, Loader, Modal, Stack, Text, TextInput } from '@mantine/core';
import { IconRefresh, IconRestore, IconTrash, IconX } from '@tabler/icons-react';
import { IconAction } from '../../shared/components/IconAction.js';
import { request } from '../../shared/api/http-client.js';

type Kind = 'product' | 'bundle';
interface AffectedBundle { bundleId: string; name: string; compositionMode: 'preset' | 'fixed' }
interface Impact { id: string; name: string; version: string; affectedBundles: AffectedBundle[] }
interface DeletedItem { id: string; kind: Kind; name: string; categoryName: string; version: string; deletedAt: string | null }
const kindName = { product: 'מוצר', bundle: 'מארז' };

export function DeleteCatalogItemButton({ kind, id, disabled = false, onDeleted }: { kind: Kind; id: string; disabled?: boolean; onDeleted: (affected: AffectedBundle[]) => void }) {
  const [opened, setOpened] = useState(false);
  const [impact, setImpact] = useState<Impact | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const path = `/admin/catalog/${kind}/${id}`;
  async function open() {
    setOpened(true); setBusy(true); setError(''); setImpact(null);
    try { setImpact(await request<Impact>(`${path}/deletion-impact`)); }
    catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  }
  async function remove() {
    if (!impact || busy) return;
    setBusy(true); setError('');
    try {
      const result = await request<{ affectedBundles: AffectedBundle[] }>(`${path}/delete`, { method: 'POST', body: JSON.stringify({ version: impact.version, confirmedBundleIds: impact.affectedBundles.map(bundle => bundle.bundleId) }) });
      setOpened(false); onDeleted(result.affectedBundles);
    } catch (e) { setImpact(null); setError(message(e)); }
    finally { setBusy(false); }
  }
  return <>
    <IconAction icon={IconTrash} color="red" label={`מחיקת ${kindName[kind]}`} disabled={disabled || busy} onClick={() => void open()} />
    <Modal closeButtonProps={{ 'aria-label': 'סגירת החלון', title: 'סגירת החלון' }} opened={opened} onClose={() => { if (!busy) setOpened(false); }} title={`מחיקת ${kindName[kind]}`} centered closeOnClickOutside={false} closeOnEscape={!busy} withCloseButton={!busy}>
      <Stack>
        {error && <Alert color="red">{error}<IconAction icon={IconRefresh} label="בדיקה מחדש"  variant="subtle" mt="xs" onClick={() => void open()} /></Alert>}
        {busy && !impact && <Loader size="sm" />}
        {impact && <>
          <Text>האם למחוק את „{impact.name}”? הפריט ייעלם מהקטלוג, מהחנות ומהמלאי. ההזמנות והדוחות יישמרו.</Text>
          {!!impact.affectedBundles.length && <Alert color="orange" title="המארזים הבאים ייחסמו לרכישה"><Stack gap="xs">
            {impact.affectedBundles.map(bundle => <Text key={bundle.bundleId} size="sm">{bundle.name} · {bundle.compositionMode === 'fixed' ? 'הרכב קבוע' : 'ברירת מחדל'}</Text>)}
            <Text size="sm">ניתן יהיה לפתוח שוב את המארז לאחר תיקון ההרכב.</Text>
          </Stack></Alert>}
        </>}
        <Group justify="end"><IconAction icon={IconX} label="ביטול"  variant="default" disabled={busy} onClick={() => setOpened(false)} /><IconAction icon={IconTrash} label="אישור מחיקה" color="red" loading={busy && !!impact} disabled={!impact} onClick={() => void remove()} /></Group>
      </Stack>
    </Modal>
  </>;
}

export function DeletedCatalogDialog({ onClose, onRestored }: { onClose: () => void; onRestored: () => void }) {
  const [items, setItems] = useState<DeletedItem[]>([]);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  async function load() {
    setBusy(true); setError('');
    try { setItems(await request<DeletedItem[]>('/admin/catalog/deleted')); }
    catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  }
  useEffect(() => { void load(); }, []);
  async function restore(item: DeletedItem) {
    if (!window.confirm(`לשחזר את „${item.name}” לקטלוג במצב מוסתר?`)) return;
    setBusy(true); setError('');
    try {
      await request(`/admin/catalog/${item.kind}/${item.id}/restore`, { method: 'POST', body: JSON.stringify({ version: item.version }) });
      setItems(current => current.filter(row => row.id !== item.id || row.kind !== item.kind));
      onRestored();
    } catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  }
  const visible = items.filter(item => `${item.name} ${item.categoryName} ${kindName[item.kind]}`.includes(search.trim()));
  return <Modal closeButtonProps={{ 'aria-label': 'סגירת החלון', title: 'סגירת החלון' }} opened onClose={() => { if (!busy) onClose(); }} title="פריטים שנמחקו" size="lg" centered closeOnClickOutside={false} closeOnEscape={!busy} withCloseButton={!busy}>
    <Stack>
      <TextInput label="חיפוש פריטים שנמחקו" value={search} onChange={event => setSearch(event.currentTarget.value)} />
      {busy && <Loader size="sm" />}
      {error && <Alert color="red">{error}<IconAction icon={IconRefresh} label="רענון רשימת הפריטים שנמחקו" disabled={busy} onClick={() => void load()} /></Alert>}
      {!busy && !error && !visible.length && <Text c="dimmed">אין פריטים מתאימים.</Text>}
      {visible.map(item => <Card key={`${item.kind}:${item.id}`} withBorder><Group justify="space-between"><Stack gap={2}><Text fw={600}>{item.name}</Text><Text size="sm" c="dimmed">{item.categoryName}</Text><Badge variant="light" color="gray">{kindName[item.kind]}</Badge></Stack>
        <IconAction icon={IconRestore} label={`שחזור ${kindName[item.kind]} ${item.name}`} disabled={busy} onClick={() => void restore(item)} /></Group></Card>)}
      <IconAction icon={IconX} label="סגירה"  variant="default" disabled={busy} onClick={onClose} />
    </Stack>
  </Modal>;
}

function message(error: unknown) { return error instanceof Error ? error.message : 'הפעולה נכשלה'; }
