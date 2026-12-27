// Usage: node scripts/screen-performance/baseline.mjs <full desktop> <full mobile>
// <desktop and mobile corrections> <desktop and mobile journeys> <slow desktop>
// Supply the seven JSONL paths printed by the regression runner, in that order.
import assert from 'node:assert/strict';
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs';
import {cases} from './screens.mjs';

const output = 'output/screen-performance';
const inputs=process.argv.slice(2);
assert.equal(inputs.length,7);
const read=path=>readFileSync(path,'utf8').trim().split(/\r?\n/).map(JSON.parse);
const data=new Map();
const views=['desktop','mobile'];
const target=['admin-catalog','admin-list','admin-orders','shop-checkout'];
const median=values=>values.slice().sort((a,b)=>a-b)[1];
const names=new Map(cases.map(c=>[c.key,c.label]));
const mobile=view=>view==='mobile'?'מובייל':'מחשב';
const label=key=>(key.startsWith('admin-')?'ניהול':'חנות')+' · '+names.get(key);
const keyFor=r=>[r.view,r.key,r.variant,r.cache,r.pass].join('/');
for(const [index,file] of inputs.slice(0,4).entries()){
  const rows=read(file);
  assert.equal(rows.length,index<2?cases.length*12:24);
  const seen=new Set();
  for(const row of rows){
    assert.equal(row.view,views[index%2]);
    const id=keyFor(row);
    assert.ok(!seen.has(id) && row.ready>0 && !row.issues.length && row.visibleReady && !row.broken,id);
    seen.add(id);
    if(index>=2)assert.ok(/^shop-(cart|checkout)$/.test(row.key)&&!row.alerts&&data.has(id),id);
    data.set(id,row);
  }
}

const report=['# זיס · מדידת טעינה חוזרת','',
'מדידות מקומיות ב־Chromium מול נתוני דוגמה. השהיה קבועה של 45 מ״ש לכל בקשת API. חציון של שלוש ריצות בכל מצב. תצוגת מובייל ברוחב 390 פיקסלים במחשב, ללא האטת מעבד או רשת סלולרית.','','## מתי אפשר להשתמש במסך','',
'זמן במילישניות עד שהפעולה זמינה. בפתיחה ראשונה המטמון ריק, בפתיחה מחדש המטמון שמור והיישום עולה מחדש. בחזרה מודדים מהלחיצה בתוך האפליקציה. מדידת הרשימה כוללת בחירת קטגוריה בפתיחה. החזרה מתחילה בסגירת עריכת מוצר ללא שמירה. בהזמנות חוזרים מפרטים, בקטגוריות מרשימת המוצרים ובקופה מהעגלה. זוהי בדיקה של זמינות הפעולה בדף. אין בה אישור הזמנה.','',
'| תצוגה | מסך | ראשונה | מחדש | חזרה | טווח בחזרה | קריאות API מחדש / חזרה | בתים בחזרה | חזרה בהשהיה של 195 מ״ש |',
'|---|---|---:|---:|---:|---:|---:|---:|---:|'];
const detail=[];
const runs=inputs.slice(4).flatMap(read);
assert.equal(runs.length,36);
for(const view of views)for(const key of target){
  const series=delay=>runs.filter(r=>r.view===view&&r.key===key&&(r.delayMs??45)===delay);
  const base=series(45);
  const slow=series(195);
  for(const group of [base,...(view==='desktop'?[slow]:[])]){
    assert.equal(new Set(group.map(r=>r.pass)).size,3);
    for(const run of group){
      assert.equal(run.variant,'after');
      for(const [i,mode] of ['cold','warm','return'].entries()){
        const entry=run[i];
        assert.ok(entry.mode===mode && entry.ready>0);
        detail.push([key,view,run.pass,run.delayMs??45,mode,entry.ready,entry.transfer,entry.images,
          entry.requests.length,entry.unique,entry.lastApi]);
      }
    }
  }
  const times=base.map(r=>r[2].ready);
  const mid=(index,fn)=>median(base.map(x=>fn(x[index])));
  const values=[mobile(view),label(key),...[0,1,2].map(i=>mid(i,o=>o.ready)),
    Math.min(...times)+'–'+Math.max(...times),[1,2].map(i=>mid(i,o=>o.requests.length)).join(' / '),
    mid(2,o=>o.transfer),slow.length?median(slow.map(x=>x[2].ready)):'—'];
  report.push('| '+values.join(' | ')+' |');
  console.log(key,view,values.slice(2).join(' '));
}
report.push('','## קו בסיס לכל המסכים','',
'זמן להצגת תוכן ותמונות נראות במילישניות ותעבורה בק״ב עשרוני לפי הדפדפן. בכל תא מופיעים תחילה גרסת הייחוס ואחריה הגרסה הנוכחית. מדד ההצגה נפרד ממדד זמינות הפעולה שלמעלה. פתיחת חלונות ובחירת קטגוריה כלולות בתרחישים המתאימים. הנתונים המקומיים אינם משקפים זמני מסד או רשת חיה.');
for(const view of views){
  report.push('','### '+mobile(view),'','| מסך | זמן ראשון | ק״ב ראשונה | זמן חוזר | ק״ב חוזרת |','|---|---:|---:|---:|---:|');
  for(const item of cases){
    const cells=[label(item.key)];
    for(const cache of ['cold','warm'])for(const field of ['ready','transfer']){
      const values=['before','after'].map(variant=>{
        const values=[1,2,3].map(pass=>data.get(keyFor({key:item.key,view,variant,cache,pass}))[field]);
        const value=median(values);
        return field==='ready'?value:(value/1000).toFixed(1);
      });
      cells.push(values.join(' / '));
    }
    report.push('| '+cells.join(' | ')+' |');
  }
}
mkdirSync(output,{recursive:true});
writeFileSync(output+'/baseline.md',report.join('\n')+'\n');
const csv=(name,header,lines)=>writeFileSync(output+'/'+name+'.csv','\uFEFF'+header+'\r\n'+lines.map(r=>r.join(',')).join('\r\n')+'\r\n');
csv('navigation','screen,view,pass,delayMs,mode,actionMs,resourceBytes,imageTransfer,api,distinctUrls,lastApiMs',detail);
const fields='key view variant pass cache ready transfer api cached imageBytes scriptBytes alerts'.split(' ');
csv('screens',fields.join(','),[...data.values()].map(r=>fields.map(f=>r[f])));
console.log(data.size,detail.length);

