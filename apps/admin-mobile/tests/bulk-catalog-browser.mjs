// Synthetic data and API interception only. Build into node_modules/.cache/bulk-catalog-browser first.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const runtimeModules = process.argv[2];
if (!runtimeModules) throw new Error('Supply the bundled Node package directory.');
const require = createRequire(resolve(runtimeModules, 'playwright/package.json'));
const { chromium } = require('playwright');
const root = resolve(fileURLToPath(new URL('../node_modules/.cache/bulk-catalog-browser/', import.meta.url)));
const target = 'http://bulk-catalog-qa.test';
const category = { categoryId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', name:'קטגוריית ניסוי', sortOrder:0, status:'active' };
const products = [
  { productId:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', name:'שוקולד', description:'שוקולד מריר', pricePerUnit:'10.00', setSize:6, status:'active', version:'1' },
  { productId:'cccccccc-cccc-4ccc-8ccc-cccccccccccc', name:'וניל', description:'קרם וניל', pricePerUnit:'12.00', setSize:4, status:'hidden', version:'2' },
].map(product => ({ ...product, categoryId:category.categoryId, availableItems:0, displayOrder:0, isVisible:true, visibilityReasons:[], images:[] }));
const types = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.svg':'image/svg+xml', '.png':'image/png' };
const browser = await chromium.launch({ headless:true, executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe' });
try {
  for (const width of [1200, 390]) {
    const page = await browser.newPage({ viewport:{ width, height:900 }, reducedMotion:'reduce' });
    await page.addInitScript(() => localStorage.setItem('zis_admin_access_token', 'qa-only-token'));
    let current = products.map(product => ({ ...product }));
    const saves = [];
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== target) return route.abort();
      if (url.pathname.startsWith('/api/')) {
        if (url.pathname === `/api/admin/categories/${category.categoryId}/products/bulk`) {
          if (route.request().method() === 'PATCH') {
            const body = route.request().postDataJSON(); saves.push(body.updates);
            current = current.map(product => { const update = body.updates.find(row => row.productId === product.productId); return update ? { ...product, ...update, version:'3' } : product; });
            return route.fulfill({ json:{ products:current.filter(product => body.updates.some(row => row.productId === product.productId)), updated:body.updates.length } });
          }
          return route.fulfill({ json:{ categoryId:category.categoryId, categoryName:category.name, products:current } });
        }
        const productPage = Number(url.searchParams.get('page') ?? 1);
        const responses = {
          '/api/admin/products':{ data:current.slice(productPage - 1, productPage), categories:[category], page:productPage, pageSize:1, totalItems:current.length },
          '/api/admin/bundles':[], '/api/admin/commerce/settings':{ business:{ inventoryEnabled:false }, shippingZones:[], shippingRules:[], closures:[] },
        };
        const response = responses[url.pathname];
        return route.fulfill({ status:response ? 200 : 404, json:response ?? { error:{ code:'NOT_FOUND' } } });
      }
      let file = resolve(root, '.' + decodeURIComponent(url.pathname));
      assert(file === root || file.startsWith(root+sep));
      if (!extname(file)) file = resolve(root,'index.html');
      try { await route.fulfill({ contentType:types[extname(file)], body:await readFile(file) }); }
      catch { await route.fulfill({ status:404, body:'' }); }
    });
    await page.goto(`${target}/catalog`);
    await page.getByRole('button',{ name:/קטגוריית ניסוי/ }).click();
    await page.getByRole('button',{ name:'עריכה מרוכזת', exact:true }).click();
    const editor = page.getByRole('dialog',{ name:/עריכה מרוכזת/ });
    await editor.getByRole('checkbox',{ name:'בחירת וניל', exact:true }).uncheck();
    await editor.getByLabel(/מחיר אחיד ליחידה/).fill('14.50');
    await editor.getByRole('button',{ name:'החלת מחיר', exact:true }).click();
    await editor.getByLabel('תיאור משותף',{ exact:true }).fill('קינוח אישי');
    await editor.getByRole('button',{ name:'החלת תיאור', exact:true }).click();
    assert.equal(await editor.getByLabel('תיאור שוקולד',{ exact:true }).inputValue(),'קינוח אישי\n\nשוקולד מריר');
    assert.equal(await editor.getByLabel('מחיר ליחידה עבור וניל',{ exact:true }).inputValue(),'12.00');
    await editor.getByLabel('תיאור שוקולד',{ exact:true }).fill('קינוח אישי\n\nשוקולד מריר וגימור חום');
    await editor.getByLabel('מחיר ליחידה עבור וניל',{ exact:true }).fill('11.50');
    await editor.getByRole('checkbox',{ name:'בחירת וניל', exact:true }).check();
    await editor.getByLabel('כמות אחידה לסט',{ exact:true }).fill('8');
    await editor.getByRole('button',{ name:'החלת כמות לסט', exact:true }).click();
    await editor.getByRole('textbox',{ name:'מצב פרסום אחיד', exact:true }).click();
    await page.getByRole('option',{ name:'מוסתר', exact:true }).click();
    await editor.getByRole('button',{ name:'החלת סטטוס', exact:true }).click();
    assert.equal(await editor.getByLabel('כמות לסט עבור שוקולד',{ exact:true }).inputValue(),'8');
    assert.equal(await editor.getByLabel('כמות לסט עבור וניל',{ exact:true }).inputValue(),'8');
    await editor.getByLabel('כמות לסט עבור וניל',{ exact:true }).fill('10');
    await editor.getByRole('textbox',{ name:'מצב פרסום עבור וניל', exact:true }).click();
    await page.getByRole('option',{ name:'טיוטה', exact:true }).click();
    await editor.getByRole('button',{ name:'תיאור מלא', exact:true }).first().click();
    const preview = page.getByRole('dialog',{ name:'תצוגה מקדימה של המוצר' });
    await preview.getByText(/שוקולד מריר וגימור חום/).waitFor();
    await preview.getByRole('button',{ name:'חזרה לעריכה' }).click();
    await editor.getByRole('button',{ name:'שמירת שינויים', exact:true }).click();
    const review = page.getByRole('dialog',{ name:'אישור עדכון 2 מוצרים' });
    assert.equal(saves.length,0);
    await review.getByText('יחידות לסט: 6 ← 8',{ exact:true }).waitFor();
    await review.getByText('מצב פרסום: פעיל ← מוסתר',{ exact:true }).waitFor();
    await review.getByRole('button',{ name:'אישור ושמירה', exact:true }).click();
    await editor.getByText('השמירה הושלמה עבור 2 מוצרים.',{ exact:true }).waitFor();
    assert.deepEqual(saves,[[{ productId:products[0].productId,version:'1',pricePerUnit:'14.50',description:'קינוח אישי\n\nשוקולד מריר וגימור חום',setSize:8,status:'hidden' },
      { productId:products[1].productId,version:'2',pricePerUnit:'11.50',setSize:10,status:'draft' }]]);
    await editor.getByRole('button',{ name:'חזרה לקטגוריה', exact:true }).click();
    await page.getByRole('button',{ name:'עריכה מרוכזת', exact:true }).waitFor();
    await page.getByText(/₪14\.50 ליחידה/).waitFor();
    await page.getByRole('button',{ name:'עריכת מוצר', exact:true }).first().click();
    const productNavigation = page.getByRole('button',{ name:/מעבר בין מוצרים/ });
    await productNavigation.click();
    await page.getByRole('menuitem',{ name:'וניל', exact:true }).click();
    const nameInput = page.getByRole('textbox',{ name:/שם המוצר/ });
    assert.equal(await nameInput.inputValue(),'וניל');
    await nameInput.fill('שינוי זמני');
    await productNavigation.click();
    page.once('dialog', dialog => dialog.dismiss());
    await page.getByRole('menuitem',{ name:'שוקולד', exact:true }).click();
    assert.equal(await nameInput.inputValue(),'שינוי זמני');
    await productNavigation.click();
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('menuitem',{ name:'שוקולד', exact:true }).click();
    assert.equal(await nameInput.inputValue(),'שוקולד');
    assert.equal(saves.length,1);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth > innerWidth),false);
    console.log(`Bulk catalog browser case ${width}px passed`);
    await page.close();
  }
} finally { await browser.close(); }
