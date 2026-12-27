// Isolated regression test in the style of apps/*/tests/*-browser.mjs.
// No real endpoints, credentials, checkout submission or requests outside loopback.
import {test} from 'node:test';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {writeFileSync, readFileSync, appendFileSync,existsSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {folder} from './build.mjs';
import {measureReturn} from './return.mjs';
import {cases} from './screens.mjs';
import {makeMedia,serve} from './server.mjs';
import {productId} from './fixtures.mjs';
import {timing,startTiming} from './metrics.mjs';

const [runtime,archive,which='smoke',pattern='.',repeats='1'] = process.argv.slice(2);
const {chromium}=createRequire(resolve(runtime,'playwright/package.json'))('playwright');
const chrome=process.argv[7]||'C:/Program Files/Google/Chrome/Application/chrome.exe';
const delayMs=Number(process.argv[8]??45);
const selected=cases.filter(item=>new RegExp(pattern).test(item.key));
if(!selected.length) throw Error('No matching screens');
const profiles={
  desktop:{width:1440,height:900,deviceScaleFactor:1},
  mobile:{width:390,height:844,deviceScaleFactor:2}
};
const isDebug=which.startsWith('smoke');
const suffix=which+'-'+Date.now();
const file=resolve(folder,suffix+'.jsonl');
async function prepareImages(browser,media){
  const {default:ts}=await import(pathToFileURL(resolve('apps/admin-mobile/node_modules/typescript/lib/typescript.js')));
  const source=readFileSync('apps/admin-mobile/src/features/catalog/product-thumbnail.ts','utf8');
  const module=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText
    .replace(/^import .*$/gm,'').split('export async function uploadImage')[0];
  const helper=Buffer.from(module).toString('base64');
  const fixture=await browser.newPage();
  try {
    for(let i=0;i<24;i++){
      const png=media.get('/media/'+i+'.png');
      const webp=await fixture.evaluate(async ({helper,encoded})=>{
        const {createImageVariants}=await import('data:text/javascript;base64,'+helper);
        const file=new File([Uint8Array.from(atob(encoded),c=>c.charCodeAt(0))],'sample.png',{type:'image/png'});
        const pair=await createImageVariants(file);
        if(!pair||pair.thumbnail.type!=='image/webp'||pair.thumbnail.size>80000) throw Error('Unexpected media');
        return btoa(String.fromCharCode(...new Uint8Array(await pair.thumbnail.arrayBuffer())));
      },{helper,encoded:png.toString('base64')});
      media.set('/media/'+i+'.webp',Buffer.from(webp,'base64'));
    }
  } finally {await fixture.close()}
  console.log('asset bytes', ...['png','webp'].map(ext=>[...media].filter(([path])=>path.endsWith(ext)).reduce((n,[,b])=>n+b.length,0)));
}

async function measure(browser,server,item,view,pass,variant) {
  const profile=profiles[view];
  const ctx=await browser.newContext({viewport:{width:profile.width,height:profile.height},deviceScaleFactor:profile.deviceScaleFactor,
    isMobile:view==='mobile', hasTouch:view==='mobile',locale:'he-IL',timezoneId:'Asia/Jerusalem',serviceWorkers:'block'});
  const errors=[];
  try {
    const doc=await ctx.newPage();
    doc.setDefaultTimeout(isDebug?2600:6500);
    doc.on('pageerror',error=>errors.push(error.name+': '+error.message.slice(0,90)));
    doc.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+new URL(r.url()).pathname)});
    await doc.addInitScript(startTiming);
    await doc.addInitScript(({site,screen,productId})=>{
      if (location.protocol !== 'http:') return;
      if(site==='admin' && screen!=='login')localStorage.setItem('zis_admin_access_token','synthetic-only-token');
      if(site==='shop' && (screen==='checkout'||screen==='cart')){
        localStorage.setItem('zis.storefront.cart',JSON.stringify({version:2,items:[{productId,quantitySets:2}]}));
      }
      performance.setResourceTimingBufferSize(1500);
    },{site:item.site,screen:item.id,productId});
    if(which.startsWith('return-')){
      const result=await measureReturn(doc,server,item,errors);
      appendFileSync(file,JSON.stringify({key:item.key,view,pass,variant,delayMs,...result})+'\n');
      return;
    }
    const visits=isDebug?['cold']:['cold','warm'];
    for(const cache of visits){
      if(cache==='warm')await doc.goto('about:blank');
      server.calls.length=0;
      server.misses.length=0;
      errors.length=0;
      let failure;
      try {
        await doc.goto(server.origin+item.path,{waitUntil:'load',timeout:18000});
        await doc.waitForFunction(()=>document.body.innerText.trim().length>6,null,{timeout:4100});
        if(['category','product','bulk','advanced','category-edit','admin-bundle'].includes(item.view) && item.site==='admin'){
          await doc.getByRole('button',{name:/קטגוריית בדיקה 1/}).first().click();
          await doc.getByRole('button',{name:'עריכת מוצר',exact:true}).first().waitFor();
          if(['product','advanced'].includes(item.view))await doc.getByRole('button',{name:'עריכת מוצר',exact:true}).first().click();
          if(item.view==='advanced')await doc.getByText('עריכה מתקדמת',{exact:true}).first().click();
          if(item.view==='admin-bundle')await doc.getByRole('button',{name:'הוספת מארז חדש',exact:true}).first().click();
          if(item.view==='category-edit')await doc.getByRole('button',{name:'עריכת הקטגוריה',exact:true}).first().click();
          if(item.view==='bulk')await doc.getByRole('button',{name:'עריכה מרוכזת',exact:true}).first().click();
        }
        if(item.view==='shipping')await doc.getByRole('tab',{name:/משלוחים/}).first().click();
        if(item.site==='shop'&&['catalog','gallery','faq','bundle'].includes(item.view)){
          const hash=item.view==='bundle'?'catalog':item.view;
          await doc.locator('#'+hash).scrollIntoViewIfNeeded();
          if(item.view==='bundle')await doc.getByRole('button',{name:/פרטי מארז/}).first().click();
        }
        if(item.view==='cart')await doc.getByRole('button',{name:/פתיחת עגלה/}).first().click();
        // Observe readiness on animation frames; polling is not counted as page time.
        await doc.waitForFunction(()=>{
          if(!document.body.innerText.trim()||document.querySelector('[aria-busy=true],.mantine-Loader-root'))return false;
          const visible=[...document.images].filter(img=>{
            const rect=img.getBoundingClientRect();return rect.top<innerHeight&&rect.bottom>0&&rect.width>0;
          });
          return visible.every(img=>img.complete) && performance.getEntriesByName('screen-presented').length > 0;
        },null,{timeout:5200});
      }catch(e){failure=e.message.split('\n')[0].slice(0,90)}
      // Allow late rendering, lazy resources and the API waterfall to finish.
      await doc.waitForLoadState('networkidle',{timeout:9000}).catch(()=>{failure='network did not settle'});
      const metrics=await doc.evaluate(timing);
      const signature=await doc.evaluate(()=>({chars:document.body.innerText.length,
        top:document.body.innerText.split('\n').filter(t=>t.length>2).slice(0,12).join('|').slice(-133),
        last:document.body.innerText.slice(-100).replaceAll('\n','|')}));
      const record={key:item.key,variant,view,pass,cache,...metrics,
        calls:server.calls.map(c=>c.path),issues:[...new Set([...errors,...server.misses,...(failure?[failure]:[])])]};
      if(!metrics.textLength||metrics.broken||!metrics.visibleReady||!metrics.finalPath.startsWith(item.path.split('#')[0]))record.issues.push('screen not ready');
      if(isDebug||record.issues.length)console.log(item.key,metrics.ready,metrics.transfer,metrics.api,metrics.images,record.issues.join(';'),signature.top,signature.last);
      appendFileSync(file,JSON.stringify(record)+'\n');
    }
  }finally{await ctx.close()}
}

test('production screen performance comparison on private fixtures', {timeout: 3_600_000}, async ()=>{
  const media=makeMedia(archive);
  const browser=await chromium.launch({headless:true,executablePath:existsSync(chrome)?chrome:undefined,
    args:['--disable-background-networking','--disable-component-update','--disable-extensions','--disable-sync']});
  try{
    console.log('browser',browser.version(),'results',file);
    await prepareImages(browser,media);
    for (const view of isDebug?['desktop']:[which.replace('return-','')]) {
      for(let pass=1;pass<=Number(repeats);pass++){
        for (const variant of isDebug||which.startsWith('return-')?[which.endsWith('before')?'before':'after']:pass%2?['before','after']:['after','before']) {
          for(const site of ['admin','shop']){
            const server=await serve(media,site,variant,delayMs);
            try {
              for(const item of selected.filter(s=>s.site===site))await measure(browser,server,item,view,pass,variant);
              console.log(view,pass,variant,site,'finished');
            } finally {server.close()}
          }
        }
      }
    }
  }finally{await browser.close()}
});
