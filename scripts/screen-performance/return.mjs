import assert from 'node:assert/strict';

// Local test data only. Only record synthetic API routes and timings.
function observe() {
  performance.clearResourceTimings();
  window.returnStarted = null;
  addEventListener('click', () => {
    window.returnStarted = performance.now();
  }, { capture:true, once:true });
}

function summarize(click) {
  const start = click ? window.returnStarted : 0;
  if (start === null) throw Error('Missing navigation action');
  const rows = performance.getEntriesByType('resource').filter(r=>r.startTime >= start);
  const api = rows.filter(r=>new URL(r.name).pathname.startsWith('/api/'));
  const ms = t => Math.max(0,Math.round(t-start));
  const requests = api.map(r=>({
    path:r.name.slice(location.origin.length),from:ms(r.startTime),to:ms(r.responseEnd)
  }));
  const transfer = rows.reduce((sum,r)=>sum+r.transferSize,0);
  return {ready:ms(window.actionable),requests,transfer,
    images:rows.filter(r=>r.initiatorType==='img').reduce((sum,r)=>sum+r.transferSize,0),
    lastApi:Math.max(0,...requests.map(r=>r.to)),unique:new Set(requests.map(r=>r.path)).size};
}

async function actionReady(target) {
  await target.first().evaluate(async el=>{
    const limit=performance.now()+5000;
    const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
    while(performance.now()<limit){
      if(el.isConnected && el.getBoundingClientRect().width && !el.matches(':disabled,[aria-disabled=true]')){
        await frame();
        if(el.isConnected && el.getBoundingClientRect().width && !el.matches(':disabled,[aria-disabled=true]')){
          window.actionable=performance.now();
          return;
        }
      }
      await frame();
    }
    throw Error('Action not enabled '+document.body.innerText.slice(-210));
  });
}

export async function measureReturn(doc,server,item,errors){
  const btn = name=>doc.getByRole('button',{name,exact:true}).first();
  const link = name=>doc.getByRole('link',{name,exact:true}).first();
  const category=doc.getByRole('button',{name:/קטגוריית בדיקה 1|QA קטגוריה/}).first();
  const rootCategory=doc.getByRole('button',{name:/קטגוריית בדיקה 1|QA קטגוריה/}).and(doc.locator('button:not([aria-haspopup])')).first();
  const edit=btn('עריכת מוצר');
  const routes={
    catalog:[rootCategory,rootCategory,btn('קטגוריות')],
    list:[edit,edit,doc.getByRole('button',{name:/קטגוריית בדיקה 1|QA קטגוריה/}).first()],
    orders:[link('פתח פרטים'),link('פתח פרטים'),link('חזרה להזמנות')],
    checkout:[btn('לבחירת מועד אספקה'),link('להוספת מוצרים'),doc.getByRole('dialog').getByRole('link',{name:'להשלמת ההזמנה'})]
  };
  const [target,away,back]=routes[item.id];
  const results=[];
  for(const mode of ['cold','warm','return']){
    const internal=mode==='return';
    if(internal){
      await away.click();
      if(item.id==='checkout')await doc.getByRole('button',{name:/פתיחת עגלה/}).first().click();
      await back.waitFor();
      await target.waitFor({state:'hidden'});
      await doc.waitForLoadState('networkidle');
      await doc.evaluate(observe);
      await back.click();
    } else {
      if(mode==='warm')await doc.goto('about:blank');
      await doc.goto(server.origin+item.path,{waitUntil:'commit'});
      if(item.id==='list')await category.click();
    }
    await actionReady(target);
    await doc.waitForLoadState('networkidle');
    assert.ok(await target.isEnabled());
    assert.equal(new URL(doc.url()).pathname,item.path);
    if(server.misses.length||errors.length)throw Error([item.key,mode,...server.misses,...errors].join(' '));
    results.push({mode,...await doc.evaluate(summarize,internal)});
  }
  return results;
}
