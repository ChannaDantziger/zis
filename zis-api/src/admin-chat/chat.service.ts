import { env } from 'node:process';
import { ApiError } from '../http/api-error.js';
const fallback = {action:'clarify', question:'אפשר לבקש ״פתחי הזמנה 1223״ או ״צרי קטגוריה בשם מארזי חג״. מה תרצי לפתוח?'};
const unavailable = () => new ApiError(503,'CHAT_UNAVAILABLE','שירות השיחה אינו זמין כרגע');
async function provider(path:string,body:string | FormData) {
  if (!env.ADMIN_CHAT_API_KEY) throw unavailable();
  const headers: Record<string,string> = {Authorization:'Bearer '+env.ADMIN_CHAT_API_KEY};
  if (typeof body === 'string') headers['Content-Type']='application/json';
  try {
    const r=await fetch('https://api.openai.com/v1/'+path,{method:'POST',headers,body,signal:AbortSignal.timeout(25000)});
    if(!r.ok) throw unavailable();
    return await r.json();
  } catch {throw unavailable();}
}
const states: Record<string,string>={'בהכנה':'in_preparation','הכנה':'in_preparation','נארזה':'packed','יצאה למשלוח':'in_transit','נמסרה':'delivered','אושרה':'approved'};
export function parseCommand(text:string) {
  if (/^(?:(?:פתחי?|הצגי?) (?:לי )?(?:את )?)?(?:כל )?ה?זמנות (?:לאספקה )?ל?היום$/u.test(text.replace('ההזמנות','הזמנות'))) return {action:'today'} as const;
  const order=/^(?:פתחי?|הצגי?) (?:לי )?(?:את )?ה?הזמנה (?:מספר )?([\da-z-]{1,80})$/iu.exec(text);
  if(order) return {action:'order',number:order[1]} as const;
  const move=/^(?:העבירי|העבר|תעביר) (?:את )?(?:ה?הזמנה )?(?:מספר )?([\da-z-]{1,80}) ל(?:סטטוס )?(.+?)(?:, (\d{1,4}) מארזים)?$/iu.exec(text);
  if(move && Object.hasOwn(states,move[2])) return {action:'transition',number:move[1],target:states[move[2]],count:move[3]?Number(move[3]):undefined} as const;
  const cat=/^(?:צרי|צור|תיצור|הוסיפי) קטגוריה(?: חדשה)?(?: בשם ([^,]{1,100}))?(?:, (מוסתרת|מוצגת))?(?:, סדר (\d{1,6}))?$/u.exec(text);
  if(cat) return {action:'category',name:cat[1]?.trim()??'',hidden:cat[2]==='מוסתרת',sortOrder:cat[3]?Number(cat[3]):undefined} as const;
}
export async function interpret(text:string) {
  const local=parseCommand(text);
  if(local) return local;
  if(!env.ADMIN_CHAT_MODEL || !env.ADMIN_CHAT_API_KEY) return fallback;
  const r=await provider('responses',JSON.stringify({model:env.ADMIN_CHAT_MODEL,store:false,input:text,instructions:'Normalize exactly one Hebrew navigation request to one of: פתחי הזמנות לאספקה היום, פתחי הזמנה NUMBER, העבירי הזמנה NUMBER לסטטוס STATUS optionally followed by ", N מארזים", צרי קטגוריה בשם NAME optionally followed by ", מוסתרת" and ", סדר N". Valid statuses: בהכנה, נארזה, יצאה למשלוח, נמסרה, אושרה. Preserve names, numbers and requested constraints. If ambiguous, unsupported or negated return ?. Return only the command.'}));
  const result=r.output?.find((x:{type:string})=>x.type==='message')?.content?.find((x:{type:string})=>x.type==='output_text')?.text;
  return (typeof result==='string' && parseCommand(result.trim())) || fallback;
}
export async function transcribe(bytes:Buffer,mime:string) {
  if(!env.ADMIN_CHAT_TRANSCRIPTION_MODEL) throw unavailable();
  const form=new FormData();
  form.set('model',env.ADMIN_CHAT_TRANSCRIPTION_MODEL);
  form.set('language','he');
  form.set('file',new Blob([new Uint8Array(bytes)],{type:mime}),'voice.'+mime.split('/')[1]);
  const r=await provider('audio/transcriptions',form);
  if(typeof r.text!=='string'||!r.text.trim()) throw unavailable();
  return {text:r.text};
}
