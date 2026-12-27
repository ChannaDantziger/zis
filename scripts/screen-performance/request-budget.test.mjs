// Local builds only. No external API, credentials, order submissions or state changes.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import test from 'node:test';
import { serve } from './server.mjs';
const { chromium } = createRequire(resolve(process.argv[2], 'playwright/package.json'))('playwright');

test('one orders page per selection and FAQ only on demand', async () => {
  const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
  try {
    for (const site of ['admin','shop']) {
      const app=await serve(new Map(),site,'after');
      const page=await browser.newPage({viewport:{width:1440,height:900}});
      const paths=[];
      page.on('request',r=>paths.push(new URL(r.url())));
      const count=suffix=>paths.filter(url=>url.pathname.endsWith(suffix)).length;
      page.setDefaultTimeout(7000);
      try {
        // All test images are intercepted. Network counts here are for API reads only.
        await page.route('**/media/**',route=>route.fulfill({contentType:'image/svg+xml',
          body:'<svg xmlns="http://www.w3.org/2000/svg" width="96" height="80"></svg>'}));
        if(site==='admin') {
          await page.addInitScript(()=>localStorage.setItem('zis_admin_access_token','synthetic-only-token'));
          await page.goto(app.origin+'/orders');
          const tabs=page.locator('.orders-status-filters');
          const all=tabs.getByRole('button',{name:/הכול|הכל/});
          const pending=tabs.getByRole('button',{name:/ממתינה לתשלום/});
          await all.filter({hasText:'5'}).waitFor();
          assert.equal(await tabs.locator('.orders-status-count').count(),9);
          assert.equal(count('/admin/orders/page'),1);
          await pending.click();
          await pending.and(tabs.locator('[aria-pressed=true]')).waitFor();
          await page.waitForLoadState('networkidle');
          assert.equal(count('/admin/orders/page'),2);
          const filter=paths.filter(u=>u.pathname.endsWith('/admin/orders/page')).at(-1);
          assert.equal(filter.searchParams.get('paymentFilter'),'pending');
          assert.equal(filter.searchParams.get('includeStatusCounts'),'1');
          assert.equal((await tabs.locator('.orders-status-count').allTextContents()).join(','),'5,0,5,0,0,0,0,0,0');
          await all.click();
          await page.waitForLoadState('networkidle');
          assert.equal(count('/admin/orders/page'),3);
        } else {
          await page.goto(app.origin+'/');
          await page.waitForLoadState('networkidle');
          assert.equal(count('/faq'),0);
          const faq=page.locator('#faq');
          await faq.scrollIntoViewIfNeeded();
          await faq.getByRole('button').first().waitFor();
          assert.equal(count('/faq'),1);
          await page.goto(app.origin+'/#faq');
          await faq.getByRole('button').first().waitFor();
          assert.equal(count('/faq'),1);
        }
        assert.deepEqual(app.misses,[]);
      } finally {await page.close();app.close();}
    }
  } finally {await browser.close();}
});
