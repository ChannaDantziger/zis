import { IconAction } from '../../shared/components/IconAction.js';
import { useEffect, useRef, useState } from 'react';
import { Button, Drawer, TextInput } from '@mantine/core';
import { IconSend, IconSparkles } from '@tabler/icons-react';
import { useNavigate } from 'react-router-dom';
import { ChatBubble } from './ChatBubble.js';
import { VoiceInput } from './VoiceInput.js';
import { currentBusinessDate, request } from '../../shared/api/http-client.js';
import { adminUiStore } from '../../stores/admin-ui.store.js';
import type { OrderStatus } from '../../entities/admin.types.js';
import './chat.css';

type Reply = {action:'today'}|{action:'order';orderId:string}|{action:'transition';orderId:string;target:OrderStatus;count?:number}|{action:'category';name:string;hidden:boolean;sortOrder?:number}|{action:'clarify';question:string};
type Message = {author:'user'|'assistant'; text:string};
const GREETING = 'שלום, אני העוזר האישי של זיס; כרגע אפשר לאתר הזמנה לפי מספרה, למשל: „פתח הזמנה 1234”, ויכולות נוספות יתווספו בהמשך.';

export function AdminChat() {
  const navigate = useNavigate();
  const [open,setOpen] = useState(false);
  const [text,setText] = useState('');
  const [messages,setMessages] = useState<Message[]>([]);
  const [busy,setBusy] = useState(false);
  const [voiceBusy,setVoiceBusy] = useState(false);
  const [partial,setPartial] = useState<Extract<Reply,{action:'category'}>|null>(null);
  const current = useRef(0);
  const log = useRef<HTMLDivElement>(null);
  const add = (author:Message['author'], value:string) => setMessages(items=>[...items,{author,text:value}]);

  useEffect(()=>{ if (log.current) log.current.scrollTop=log.current.scrollHeight; },[open,messages,busy]);
  useEffect(()=>()=>{current.current++;},[]);

  function close() {
    current.current++;
    setOpen(false); setBusy(false); setVoiceBusy(false);
  }

  function openChat() {
    setMessages(items=>items.length?items:[{author:'assistant',text:GREETING}]);
    setOpen(true);
  }

  function show(reply:Reply) {
    if (reply.action==='clarify') {add('assistant',reply.question);return;}
    if (reply.action==='category') {
      add('assistant',reply.name ? 'פותח טיוטת קטגוריה בשם '+reply.name : 'פותח טופס ליצירת קטגוריה.');
      navigate('/catalog',{state:{categoryDraft:reply}});
    } else if (reply.action==='today') {
      adminUiStore.clearAdditionalFilters();
      adminUiStore.setStatusFilter(null);
      adminUiStore.setDeliveryDate(currentBusinessDate());
      add('assistant','פותח את ההזמנות לאספקה היום.');
      navigate('/orders');
    } else {
      add('assistant',reply.action==='transition'?'פותח את ההזמנה לעיון במעבר הסטטוס.':'פותח את פרטי ההזמנה.');
      navigate('/orders/'+encodeURIComponent(reply.orderId),{state:reply.action==='transition'?{transition:reply}:null});
    }
    setPartial(null); close();
  }

  async function submit(value:string) {
    const input=value.trim();
    if (!input || busy) return;
    add('user',input); setText('');
    if (input.length>1200) {add('assistant','יש לקצר את הבקשה ל־1,200 תווים.');setText(input);return;}
    if (partial) {
      if (input.length>100) {add('assistant','שם הקטגוריה מוגבל ל־100 תווים.');return;}
      show({...partial,name:input});return;
    }
    const id=++current.current;
    setBusy(true);
    try {
      const reply=await request<Reply>('/admin/chat/interpret',{method:'POST',body:JSON.stringify({text:input})});
      if (id!==current.current) return;
      if (reply.action==='category'&&!reply.name) {setPartial(reply);add('assistant','איזה שם לתת לקטגוריה?');}
      else show(reply);
    } catch(error) {if (id===current.current) add('assistant',(error as Error).message);}
    finally {if (id===current.current) setBusy(false);}
  }

  return <>
    <Button size="compact-md" radius="xl" leftSection={<IconSparkles size={19} aria-hidden="true" />} aria-label="עוזר AI – פתיחת צ׳אט ניהול" aria-haspopup="dialog" onClick={openChat}>עוזר AI</Button>
    <Drawer closeButtonProps={{ 'aria-label': 'סגירת החלון', title: 'סגירת החלון' }} opened={open} onClose={close} title="צ׳אט ניהול" classNames={{content:'admin-chat-content',body:'admin-chat-body'}}>
      {open && <>
        <div ref={log} className="admin-chat-log" dir="rtl" role="log" aria-label="הודעות השיחה" aria-live="polite">
          {messages.map((m,i)=><ChatBubble key={i} author={m.author} text={m.text}/>)}
          {busy && <ChatBubble author="assistant" text="רגע…"/>}
        </div>
        <footer className="admin-chat-footer">
          {partial && <Button variant="subtle" onClick={()=>show(partial)}>אמשיך במסך</Button>}
          <form className="admin-chat-compose" onSubmit={e=>{e.preventDefault();if(!voiceBusy)void submit(text);}}>
            <VoiceInput disabled={busy} onBusy={setVoiceBusy} onText={spoken=>void submit([text.trim(),spoken].filter(Boolean).join(' '))} onError={m=>add('assistant',m)}/>
            <TextInput dir="rtl" aria-label={partial?'שם הקטגוריה':'הודעה'} radius="xl" placeholder={partial?'שם הקטגוריה':'כתבי הודעה…'} value={text} readOnly={voiceBusy} maxLength={1200} onChange={e=>setText(e.currentTarget.value)}/>
            <IconAction icon={IconSend} type="submit" radius="xl" label="שליחת הודעה" disabled={busy||voiceBusy||!text.trim()} />
          </form>
        </footer>
      </>}
    </Drawer>
  </>;
}
