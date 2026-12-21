import { ApiError } from '../../shared/api/http-client';
import { OUT_OF_STOCK_MESSAGE, PRODUCT_UNAVAILABLE_MESSAGE } from '../../stores/cart.store';

export function checkoutErrorMessage(error: unknown, uncertain: boolean, inventoryEnabled = true) {
  const reference = error instanceof ApiError && error.requestId ? ` מזהה פנייה: ${error.requestId}.` : '';
  if (error instanceof ApiError && error.code === 'ORIGIN_NOT_ALLOWED') {
    const requestReference = error.requestId ? ` מזהה פנייה: ${error.requestId}.` : '';
    return `החנות אינה מורשית לפנות לשרת מהכתובת הנוכחית.${requestReference} יש לבדוק את הגדרת CORS ולהפעיל מחדש את השרת.`;
  }
  if (error instanceof ApiError && error.code === 'PENDING_ORDER_EDIT_NOT_CONFIGURED') return 'עריכת ההזמנה אינה זמינה עד השלמת עדכון המסד בידי מנהלת החנות. לא נשמר שינוי ולא בוצע חיוב.';
  if (error instanceof ApiError && error.code === 'STOCK_UNAVAILABLE') return inventoryEnabled ? OUT_OF_STOCK_MESSAGE : PRODUCT_UNAVAILABLE_MESSAGE;
  if (error instanceof ApiError && error.code === 'BUNDLE_COMPOSITION_CHANGED') return 'הרכב מארז קבוע השתנה. יש לעדכן את המארז בעגלה או להסיר אותו לפני המשך ההזמנה.';
  if (error instanceof ApiError && error.code === 'ORDER_NOT_EDITABLE') return 'כבר התחיל תשלום להזמנה זו או שההזמנה אינה ממתינה. לא ניתן לשנות אותה כאן.';
  if (error instanceof ApiError && error.code === 'ORDER_CHANGED') return 'ההזמנה השתנתה במקביל. טענו את פרטי ההזמנה העדכניים כדי להמשיך לעריכה או לתשלום.';
  if (error instanceof ApiError && error.code === 'MINIMUM_ORDER_NOT_MET') return 'סכום המוצרים נמוך ממינימום ההזמנה. הוסיפו מוצרים לעגלה כדי להמשיך; דמי המשלוח אינם נכללים במינימום.';
  if (error instanceof ApiError && error.status === 503) return `מצטערים, יש תקלה זמנית בחנות. נשמח לראותכם מאוחר יותר.${reference} אפשר לנסות שוב את אותה בקשה לאחר חזרת השירות.`;
  if (uncertain) return 'לא ניתן לאמת אם ההזמנה נשמרה. נסו שוב כאן עם אותה בקשה; אל תפתחו הזמנה נוספת ואל תרעננו את הדף.';
  if (error instanceof ApiError && error.status === 422) return 'לא ניתן להזמין במועד, באזור או בכמות שבחרתם. בדקו את פרטי המשלוח, המינימום והזמינות.';
  return `מצטערים, יש תקלה בחנות. נשמח לראותכם מאוחר יותר.${reference} הפריטים נשארים בעגלה.`;
}
