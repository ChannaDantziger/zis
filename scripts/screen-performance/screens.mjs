import {productId,orderId} from './fixtures.mjs';

const admin = [
  ['login','כניסה','/login'],
  ['home','מסלול היום','/'],
  ['orders','הזמנות','/orders'],
  ['order','פרטי הזמנה','/orders/'+orderId],
  ['tasks','משימות','/tasks'],
  ['notifications','התראות','/notifications'],
  ['inventory','מלאי (פעיל)','/inventory'],
  ['catalog','קטגוריות','/catalog'],
  ['list','רשימת מוצרים','/catalog','category'],
  ['product','עריכת מוצר','/catalog','product'],
  ['advanced','עריכת מוצר מתקדמת','/catalog','advanced'],
  ['category-edit','עריכת קטגוריה','/catalog','category-edit'],
  ['bundle','מארז חדש','/catalog','admin-bundle'],
  ['bulk','עריכה מרוכזת','/catalog','bulk'],
  ['faq','שאלות ותשובות','/faq'],
  ['gallery','גלריה','/gallery'],
  ['production','ייצור','/production'],
  ['print','הדפסת ייצור','/production/print'],
  ['packing','אריזה','/packing'],
  ['delivery','אספקה','/delivery'],
  ['settings','הגדרות חנות','/settings'],
  ['shipping','משלוחים ומחירים','/settings','shipping'],
];

const shop = [
  ['home','דף הבית','/'],
  ['catalog','קטלוג','/#catalog','catalog'],
  ['bundle','פרטי מארז','/#catalog','bundle'],
  ['product','פרטי מוצר','/products/'+productId],
  ['gallery','גלריית אירועים','/#gallery','gallery'],
  ['faq','שאלות ותשובות','/#faq','faq'],
  ['cart','סל קניות','/','cart'],
  ['checkout','ביצוע הזמנה','/checkout'],
  ['return','חזרה מתשלום','/payment/return'],
];
export const cases = Object.entries({admin,shop}).flatMap(([site,rows])=>
  rows.map(([id,label,path,view])=>({site,id,label,path,view,key:site+'-'+id})));
