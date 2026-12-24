import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCommand } from './chat.service.js';
test('delivery today excludes requests for newly created orders',()=>{
  assert.equal(parseCommand('פתחי את כל ההזמנות לאספקה היום')?.action,'today');
  assert.equal(parseCommand('פתחי הזמנות שנוצרו היום'),undefined);
});
test('preserves order identifiers and category draft fields',()=>{
  assert.deepEqual(parseCommand('פתחי הזמנה ZIS-1223'),{action:'order',number:'ZIS-1223'});
  assert.deepEqual(parseCommand('צרי קטגוריה בשם מארזי חג, מוסתרת, סדר 3'),{action:'category',name:'מארזי חג',hidden:true,sortOrder:3});
});
test('prepares only a recognized order transition',()=>{
  assert.deepEqual(parseCommand('העבירי הזמנה 1223 לסטטוס יצאה למשלוח, 2 מארזים'),{action:'transition',number:'1223',target:'in_transit',count:2});
  assert.equal(parseCommand('העבירי הזמנה 1223 לסטטוס אחר'),undefined);
});
