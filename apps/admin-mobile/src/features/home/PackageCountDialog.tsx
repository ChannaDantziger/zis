import { IconAction } from '../../shared/components/IconAction.js';
import { IconArrowRight, IconCheck } from '@tabler/icons-react';
import { useState } from 'react';
import { Alert, Group, Modal, NumberInput, Stack, Text } from '@mantine/core';

export function PackageCountDialog({ initialCount, minimumCount, targetLabel, pending, error, onClose, onConfirm }: {
  initialCount: number | null | undefined; minimumCount: number; targetLabel: string; pending: boolean; error?: string;
  onClose: () => void; onConfirm: (count: number) => void;
}) {
  const [count, setCount] = useState<number | string>(Math.max(initialCount ?? 0, minimumCount));
  const valid = typeof count === 'number' && Number.isInteger(count) && count >= minimumCount && count <= 9999;
  return <Modal closeButtonProps={{ 'aria-label': 'סגירת החלון', title: 'סגירת החלון' }} opened onClose={onClose} title="מספר מארזים">
    <Stack><Text>כמה מארזים יש בהזמנה? המספר יישמר בפרטי ההזמנה ויופיע במשלוח.</Text>
      <NumberInput label="מספר אריזות" description={`נדרשות לפחות ${minimumCount} אריזות לפי תכולת ההזמנה.`} value={count} onChange={setCount} min={minimumCount} max={9999} allowDecimal={false} allowNegative={false} required />
      {error && <Alert color="zisBrown">{error}</Alert>}
      <Group justify="end"><IconAction icon={IconArrowRight} label="חזרה"  variant="subtle" onClick={onClose} />
        <IconAction icon={IconCheck} variant="filled" label={targetLabel} disabled={!valid} loading={pending} onClick={() => { if (valid) onConfirm(count as number); }} /></Group>
    </Stack>
  </Modal>;
}
