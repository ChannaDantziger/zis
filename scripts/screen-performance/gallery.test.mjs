// Offline browser test for the two event galleries, using the same private fixture set.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import test from 'node:test';
import { makeMedia, serve } from './server.mjs';
import { cases } from './screens.mjs';
import { imageVariants } from '../../zis-api/dist/storage/image-variants.js';

const [runtime, archive] = process.argv.slice(2);
const { chromium } = createRequire(resolve(runtime,'playwright/package.json'))('playwright');

test('gallery thumbnails, Web detail on click and legacy fallback', {timeout:180000}, async () => {
  const media = makeMedia(archive);
  for (let i = 0; i < 24; i++) {
    const base = '/media/' + i;
    const png = media.get(base + '.png');
    const pair = await imageVariants(png, 'image/png');
    media.set(base + '.webp', pair.small);
    if (i < 18) continue;
    const event = '/media/event-' + i;
    media.set(event + '.png', png);
    media.set(event + '.webp', pair.small);
    media.set(event + '.web.webp', pair.large);
  }
  const browser = await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
  try {
    for (const site of ['admin', 'shop']) {
      for (const width of [1440, 390]) {
        for (const mode of ['original', 'converted']) {
          const app = await serve(media, site, 'after', 45, mode);
          const page = await browser.newPage({ viewport:{ width,height:900 }, serviceWorkers:'block' });
          try {
            await check(page, app, site, mode, width);
          } finally {
            await page.close();
            app.close();
          }
        }
      }
    }
  } finally { await browser.close(); }
});

async function check(page, app, site, mode, width) {
  const admin = site === 'admin';
  const converted = mode === 'converted';
  const hits = [];
  page.on('response', response => {
    const path = new URL(response.url()).pathname;
    if (/^\/media\/event-(18|19|20|21|22|23)\./.test(path)) hits.push([path,Number(response.headers()['content-length'])]);
  });
  if (admin) await page.addInitScript(()=>localStorage.setItem('zis_admin_access_token','synthetic-only-token'));
  const item = cases.find(s=>s.key===site+'-gallery');
  await page.goto(app.origin+item.path);
  const tiles = admin ? page.getByRole('button',{name:/הגדלת תמונת גלריה/})
    : page.locator('#gallery').getByRole('button',{name:/הגדלת/});
  await tiles.first().waitFor({timeout:6000});
  if (!admin) {
    await page.evaluate(()=>scrollTo(0,0));
    await page.waitForLoadState('networkidle');
    const top=await tiles.first().evaluate(el=>el.getBoundingClientRect().top);
    if (top>1060) assert.equal(hits.length,0, 'Offscreen grid should not fetch thumbnails');
  }
  assert.equal(await tiles.count(),6);
  for (const tile of await tiles.all()) {
    await tile.scrollIntoViewIfNeeded();
    await tile.locator('img').first().waitFor();
    await tile.locator('img').first().evaluate(img=>img.decode());
  }
  const preview = [...new Map(hits)];
  assert.equal(preview.length,6, JSON.stringify(preview.map(([path])=>path)));
  assert.ok(preview.every(([p])=>converted ? /\/event-\d+\.webp$/.test(p) : p.endsWith('.png')));
  console.log(site,width,mode,preview.reduce((sum,[,size])=>sum+size,0));
  await tiles.first().click();
  const dialog = page.getByRole('dialog');
  const big = dialog.locator('img').first();
  await big.waitFor();
  await big.evaluate(img=>img.decode());
  assert.equal(await big.getAttribute('src'),converted?'/media/event-18.web.webp':'/media/event-18.png');
  if (converted) assert.deepEqual(hits.filter(([p])=>p.endsWith('.web.webp')).map(([p])=>p),['/media/event-18.web.webp']);
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  assert.deepEqual(app.misses,[], JSON.stringify(app.misses.slice(0,4)));
  if (converted && width===1440) {
    await page.route('**/media/event-18.webp', route=>route.abort());
    await page.reload();
    await tiles.first().scrollIntoViewIfNeeded();
    const recovered=tiles.first().locator('img').first();
    await page.waitForFunction(()=>[...document.images].some(i=>i.src.endsWith('/media/event-18.web.webp') && i.complete && i.naturalWidth));
    assert.equal(await recovered.getAttribute('src'),'/media/event-18.web.webp');
  }
}
