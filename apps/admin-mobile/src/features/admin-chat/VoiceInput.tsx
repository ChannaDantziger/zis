import { useEffect, useRef, useState } from 'react';
import { ActionIcon, Loader } from '@mantine/core';
import { IconMicrophone, IconPlayerStopFilled } from '@tabler/icons-react';
import { request } from '../../shared/api/http-client.js';

type Phase = 'idle' | 'starting' | 'recording' | 'transcribing';
type Props = {
  disabled: boolean;
  onBusy: (busy: boolean) => void;
  onText: (text: string) => void;
  onError: (message: string) => void;
};
const MAX_DURATION_MS = 20_000;

export function VoiceInput({ disabled, onBusy, onText, onError }: Props) {
  const [phase, setPhase] = useState<Phase>('idle');
  const session = useRef(0);
  const recorder = useRef<MediaRecorder | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const held = useRef<number | null>(null);
  const touch = useRef(false);

  function release() {
    clearTimeout(timer.current);
    const current = recorder.current;
    if (current?.state === 'recording') current.stop();
    current?.stream.getTracks().forEach(track => track.stop());
    recorder.current = null;
  }
  useEffect(() => () => { session.current++; release(); }, []);

  function end(cancel = false) {
    if (cancel || !recorder.current) {
      session.current++;
      setPhase('idle');
      onBusy(false);
    }
    release();
  }

  async function start() {
    if (disabled || phase !== 'idle') return;
    const id = ++session.current;
    setPhase('starting');
    onBusy(true);
    let stream: MediaStream | undefined;
    try {
      const mime = ['audio/webm', 'audio/mp4', 'audio/ogg'].find(t => MediaRecorder.isTypeSupported(t));
      if (!mime) throw new Error();
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (session.current !== id) { stream.getTracks().forEach(track => track.stop()); return; }
      const active = new MediaRecorder(stream, { mimeType: mime });
      recorder.current = active;
      const chunks: Blob[] = [];
      active.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      active.onstop = async () => {
        active.stream.getTracks().forEach(track => track.stop());
        if (session.current !== id) return;
        clearTimeout(timer.current);
        recorder.current = null;
        setPhase('transcribing');
        try {
          const result = await request<{ text: string }>('/admin/chat/transcribe', {
            method: 'POST', headers: { 'Content-Type': mime }, body: new Blob(chunks, { type: mime })
          });
          if (session.current === id) onText(result.text);
        } catch (error) {
          if (session.current === id) onError((error as Error).message);
        } finally {
          if (session.current === id) { setPhase('idle'); onBusy(false); }
        }
      };
      active.start();
      setPhase('recording');
      timer.current = setTimeout(release, MAX_DURATION_MS);
    } catch {
      stream?.getTracks().forEach(track => track.stop());
      if (session.current === id) {
        recorder.current = null;
        setPhase('idle'); onBusy(false); onError('המיקרופון אינו זמין. אפשר להקליד את הבקשה.');
      }
    }
  }

  const label = phase === 'recording' ? 'סיום הקלטה' : phase === 'transcribing' ? 'מתמלל…' : 'הקלטת הודעה';
  return <ActionIcon type="button" radius="xl" size={44} aria-label={label} title={label}
    color={phase === 'recording' ? 'red' : undefined} disabled={disabled || phase === 'transcribing'}
    style={{ touchAction: 'none', userSelect: 'none' }}
    onPointerDown={e => {
      if (!e.isPrimary) return;
      touch.current = e.pointerType !== 'mouse';
      if (!touch.current || phase !== 'idle') return;
      e.currentTarget.setPointerCapture(e.pointerId);
      held.current = e.pointerId;
      void start();
    }}
    onPointerUp={e => { if (held.current === e.pointerId) { held.current = null; if (phase === 'recording' || phase === 'starting') end(); } }}
    onPointerCancel={e => { if (held.current === e.pointerId) { held.current = null; end(true); } }}
    onContextMenu={e => e.preventDefault()}
    onClick={e => {
      if (touch.current && e.detail !== 0) return;
      if (phase === 'recording') end(); else if (phase === 'idle') void start();
    }}>
    {phase === 'transcribing' || phase === 'starting' ? <Loader size={18} color="currentColor"/> :
      phase === 'recording' ? <IconPlayerStopFilled size={19}/> : <IconMicrophone size={21}/>}
  </ActionIcon>;
}
